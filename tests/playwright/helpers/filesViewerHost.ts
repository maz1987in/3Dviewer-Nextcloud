/**
 * A stand-in for the Viewer app of Nextcloud 31-35: it takes the handler the built
 * main.js registers, mounts the handler's own component (ViewerWrapper) for a file and its
 * neighbours, and pages between them as the app's Viewer.vue does. Each file keeps its
 * component while it is the one shown or beside it; only `active` changes, and the ones not
 * shown are moved out of the window, still laid out. The boxes around them are sized as in the
 * app: as much room is left below a file as its title bar takes above it.
 */
import type { Page } from '@playwright/test'

export type HostedFile = {
	id: number, name: string, body: string | Buffer,
	// Holds the download's answer back until it resolves
	gate?: Promise<void>,
	// What the app passes in place of the file's own props, for a file that is not one in Files
	props?: Record<string, unknown>,
}

const HTML = `<!doctype html><html><head data-user="alice" data-user-displayname="alice"><meta charset="utf-8"><title>Files</title>
	<meta name="requesttoken" content="test-token">
	<link rel="stylesheet" href="/css/threedviewer-main.css">
	<style>
		html, body { margin: 0; height: 100%; }
		:root { --header-height: 50px; }
		.modal-mask { position: fixed; inset: 0; z-index: 9998; background: rgb(0 0 0 / 92%); color: #fff; }
		.modal-header { position: absolute; z-index: 10001; top: 0; inset-inline: 0; height: var(--header-height); }
		.modal-wrapper { display: flex; height: 100%; }
		.modal-wrapper > button { position: absolute; z-index: 10000; top: calc(50% - 150px); height: 300px; padding: 0; border: 0; background: transparent; color: #fff; }
		.prev { inset-inline-start: 2px; }
		.next { inset-inline-end: 2px; }
		.button-vue__icon { display: flex; width: 34px; height: 34px; }
		.modal-container { position: absolute; top: var(--header-height); bottom: var(--header-height); width: 100%; }
		.modal-container__content { width: 100%; height: 100%; overflow: auto; }
		#viewer, .viewer__file { width: 100%; height: 100%; }
		.viewer__file--hidden { position: absolute; z-index: -1; left: -10000px; }
	</style>
	</head><body><div class="modal-mask viewer"><div class="modal-header"></div><div class="modal-wrapper modal-wrapper--full">
		<button class="prev" aria-label="Previous"><span class="button-vue__icon"></span></button>
		<div class="modal-container"><div class="modal-container__content"><div id="viewer"></div></div></div>
		<button class="next" aria-label="Next"><span class="button-vue__icon"></span></button>
	</div></div>
	<script>
		window._oc_webroot = ''
		window._oc_config = {}
		window.OC = { config: { version: 'test' }, webroot: '', requestToken: 'test-token', filePath: function (_app, type, file) { return '/' + (type ? type + '/' : '') + file } }
		window.OCP = {}
		window.OCA = { Viewer: { handlers: {}, registerHandler: function (handler) { window.__handler = handler } } }
	</script>
	<script type="module" src="/js/threedviewer-main.mjs"></script>
	</body></html>`

/**
 * Open the page and mount a component per file, the first of them shown.
 * @param page - the page
 * @param url - the server's URL (viewerServer.ts)
 * @param files - the files, in the folder's order
 * @param routes - answers of the spec's own, which go before the ones here
 */
export async function openInFilesViewer(page: Page, url: string, files: HostedFile[], routes = async () => {}) {
	// The draw calls made by each file's canvas
	await page.addInitScript(() => {
		const draws: Record<string, number> = (window as any).__draws = {}
		for (const name of ['drawElements', 'drawArrays'] as const) {
			const draw = WebGL2RenderingContext.prototype[name] as (...args: unknown[]) => void
			;(WebGL2RenderingContext.prototype as any)[name] = function(...args: unknown[]) {
				const id = (this.canvas as HTMLElement).closest?.<HTMLElement>('.viewer__file')?.dataset.id
				if (id) draws[id] = (draws[id] ?? 0) + 1
				return draw.apply(this, args)
			}
		}
	})
	await page.route('**/files.html', (route) => route.fulfill({ contentType: 'text/html', body: HTML }))
	await page.route(/\/apps\/threedviewer\/(api\/(file-settings|thumb)|settings)/, (route) => route.fulfill({ contentType: 'application/json', body: '{}' }))
	for (const file of files) {
		await page.route(`**/apps/threedviewer/api/file/${file.id}`, async (route) => {
			await file.gate
			// The page may have given the download up meanwhile
			await route.fulfill({ contentType: 'application/octet-stream', body: file.body }).catch(() => {})
		})
	}
	await routes()
	await page.goto(`${url}files.html`)
	await page.waitForFunction(() => Boolean((window as any).__handler))
	await page.evaluate(async (list) => {
		const component = (await (window as any).__handler.component()).default
		const shown: Record<string, any> = {}
		for (const [index, { id, name, props }] of list.entries()) {
			const place = document.createElement('div')
			place.className = `viewer__file viewer__file--${index === 0 ? 'active' : 'hidden'}`
			place.dataset.id = String(id)
			const element = document.createElement('div')
			// The styles of the component's own render function
			component.render((_tag: string, { style }: { style: Record<string, string> }) => {
				for (const [name, value] of Object.entries(style)) name.startsWith('--') ? element.style.setProperty(name, value) : ((element.style as any)[name] = value)
			})
			place.append(element)
			document.getElementById('viewer')!.append(place)
			const instance: any = {
				davPath: '', filename: `/Models/${name}`, basename: name, mime: 'model/stl', fileid: id, active: index === 0, files: [],
				...props,
				$refs: { container: element }, $el: element, $emit: (...event: unknown[]) => instance.emitted.push(event), emitted: [], place,
			}
			for (const [method, body] of Object.entries<any>(component.methods)) instance[method] = body.bind(instance)
			shown[id] = instance
			component.mounted.call(instance)
		}
		;(window as any).__files = shown
		;(window as any).__show = (id: number) => {
			for (const [key, instance] of Object.entries(shown)) {
				const active = Number(key) === id
				if (instance.active === active) continue
				instance.active = active
				instance.place.classList.toggle('viewer__file--hidden', !active)
				instance.place.classList.toggle('viewer__file--active', active)
				component.watch.active.call(instance, active)
			}
		}
	}, files.map(({ id, name, props }) => ({ id, name, props })))
}

/** Page to a file, as the Viewer app's arrows do. */
export const showFile = (page: Page, id: number) => page.evaluate((file) => (window as any).__show(file), id)

/** One file's part of the page. */
export const fileOf = (page: Page, id: number) => page.locator(`.viewer__file[data-id="${id}"]`)

/** The draw calls a file's canvas made since the last time this was asked. */
export const drawsOf = (page: Page, id: number) => page.evaluate((file) => {
	const draws = (window as any).__draws
	const count = draws[file] ?? 0
	draws[file] = 0
	return count
}, id)

/** What a file's component said to the Viewer app, as [event, value] pairs. */
export const emittedBy = (page: Page, id: number): Promise<unknown[][]> => page.evaluate((file) => (window as any).__files[file].emitted, id)
