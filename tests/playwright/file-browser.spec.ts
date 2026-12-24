/**
 * The app's own file browser, over a server that answers for the index: what lies in the
 * home folder itself is shown beside the folders, and what others change while the browser
 * is open shows without a reload, at the place the person is at.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: Awaited<ReturnType<typeof startServer>>

test.beforeAll(async () => {
	server = await startServer()
})

test.afterAll(async () => {
	await server.close()
})

const file = (id: number, path: string) => ({
	id,
	name: path.split('/').at(-1),
	path,
	folder_path: path.split('/').slice(0, -1).join('/'),
	extension: 'stl',
	size: 20480,
	mtime: 1760000000,
})

/**
 * Open the browser's By Folders view, over an index with these models of the team's folder.
 * @param page - the page
 * @param team - names of the models in the shared folder, read at each request
 */
async function browse(page: Page, team: () => string[]) {
	const tree = () => [{ type: 'folder', name: 'team', path: 'team', children: [], files: team().map((name, i) => file(20 + i, `team/${name}`)) }]
	let refreshed = () => {}
	const refresh = new Promise<void>((resolve) => { refreshed = resolve })
	await page.route('**/apps/threedviewer/api/files/list*', (route) => {
		const folder = new URL(route.request().url()).searchParams.get('folder')
		return route.fulfill({ json: folder ? { files: tree()[0].files, folders: [] } : { folders: tree(), files: [file(10, 'bracket.stl'), file(11, 'housing.stl')] } })
	})
	await page.route('**/apps/threedviewer/api/files/index', async (route) => {
		await refresh
		await route.fulfill({ json: { status: 'success', changed: true } })
	})
	await page.route('**/apps/threedviewer/settings', (route) => route.fulfill({ json: { settings: {} } }))
	await openViewer(page, server.url, { id: 7101, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', openPanel: false })
	await page.getByText('By Folders', { exact: true }).click()
	return refreshed
}

test('By Folders shows the models of the home folder beside its folders', async ({ page }) => {
	await browse(page, () => ['gear.stl'])

	await expect(page.locator('.folder-name')).toHaveText(['team'])
	await expect(page.locator('.file-card .file-name')).toHaveText(['bracket.stl', 'housing.stl'])
	await page.getByRole('searchbox').fill('brack')
	await expect(page.locator('.file-name')).toHaveText(['bracket.stl'])
})

test('a model a colleague adds shows in the open folder', async ({ page }) => {
	let team = ['gear.stl']
	const refreshed = await browse(page, () => team)
	await page.locator('.folder-card', { hasText: 'team' }).click()
	await expect(page.locator('.file-name')).toHaveText(['gear.stl'])

	team = ['axle.stl', 'gear.stl']
	refreshed()

	await expect(page.locator('.file-name')).toHaveText(['axle.stl', 'gear.stl'])
	await expect(page.locator('.file-browser-header h2')).toHaveText('team')
})

for (const [mode, background, text] of [['dark', '#ffffff', '#222222'], ['light', '#181818', '#ebebeb']] as const) {
	test(`the folder's name in the path can be read in the viewer's ${mode} theme on the other Nextcloud theme`, async ({ page }) => {
		// The path is made of Nextcloud's buttons, which take the page's text colour
		await page.addInitScript(([chosen, background, main]) => {
			localStorage.setItem('threedviewer:theme', chosen)
			document.addEventListener('DOMContentLoaded', () => {
				const style = document.createElement('style')
				style.textContent = `:root { --color-main-background: ${background}; --color-main-text: ${main}; }`
				document.head.prepend(style)
			})
		}, [mode, background, text])
		await browse(page, () => ['gear.stl'])
		await page.locator('.folder-card', { hasText: 'team' }).click()
		const name = page.locator('.breadcrumbs-wrapper').getByText('team', { exact: true }).last()
		await expect(name).toBeVisible()

		const contrast = await name.evaluate((el) => {
			const luminance = (colour: string) => {
				const [r, g, b] = colour.match(/[\d.]+/g)!.slice(0, 3).map((v) => Number(v) / 255 <= 0.03928 ? Number(v) / 255 / 12.92 : ((Number(v) / 255 + 0.055) / 1.055) ** 2.4)
				return 0.2126 * r + 0.7152 * g + 0.0722 * b
			}
			const [hi, lo] = [getComputedStyle(el).color, getComputedStyle(el.closest('.breadcrumbs-wrapper')!).backgroundColor].map(luminance).sort((a, b) => b - a)
			return (hi + 0.05) / (lo + 0.05)
		})
		expect(contrast).toBeGreaterThan(4.5)
	})
}
