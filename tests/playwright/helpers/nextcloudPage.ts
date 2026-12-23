/**
 * Puts Nextcloud's own page around the viewer that viewerServer serves: its 50px header,
 * the box its content is laid out in, and the variables and default form controls the
 * layout is written against. For specs about what lies over what: the bare page has the
 * viewer at the top of the window, where nothing meets the tools panel as it does in Nextcloud.
 *
 * Call it before openViewer.
 */
import type { Page } from '@playwright/test'

export type NextcloudPage = { rtl?: boolean, dark?: boolean }

/**
 * Nextcloud 34's values, light and dark. Its button rules keep the weight they have there:
 * they win over a plain class of ours, on hover above all.
 */
const styles = (dark: boolean) => `<style>
:root {
	--header-height: 50px; --default-clickable-area: 34px; --default-grid-baseline: 4px;
	--app-navigation-width: 300px; --navigation-width: 300px;
	--border-radius-element: 8px; --border-radius-large: 10px; --border-radius-container: 12px;
	--animation-quick: 100ms; --animation-slow: 300ms;
	--color-primary: #00679e; --color-primary-element: #00679e; --color-primary-element-hover: #005a8a;
	--color-primary-element-text: #fff;
	--color-primary-element-light: ${dark ? '#14232c' : '#e5eff5'}; --color-primary-element-light-text: ${dark ? '#cce1ec' : '#00293f'};
	--color-primary-element-light-hover: ${dark ? '#1c2f3a' : '#d8eaf5'};
	--color-main-background: ${dark ? '#171717' : '#fff'}; --color-main-background-translucent: ${dark ? 'rgb(23 23 23 / 97%)' : 'rgb(255 255 255 / 97%)'};
	--color-main-background-blur: ${dark ? 'rgb(23 23 23 / 85%)' : 'rgb(255 255 255 / 80%)'};
	--color-main-text: ${dark ? '#ebebeb' : '#222'}; --color-text-maxcontrast: ${dark ? '#999' : '#6b6b6b'};
	--color-background-hover: ${dark ? '#212121' : '#f5f5f5'}; --color-background-dark: ${dark ? '#292929' : '#ededed'};
	--color-border: ${dark ? '#292929' : '#ededed'}; --color-border-dark: ${dark ? '#3b3b3b' : '#dbdbdb'};
	--color-border-maxcontrast: ${dark ? '#646464' : '#7d7d7d'};
}
* { box-sizing: border-box; }
html, body { position: absolute; width: 100%; height: 100%; margin: 0; overflow: hidden; }
body { font: 15px/1.5 system-ui, sans-serif; color: var(--color-main-text); background: #00679e; }
#nextcloud-header { position: fixed; inset: 0 0 auto; z-index: 2000; height: 50px; background: #00679e; }
#content-vue { position: fixed !important; inset: 50px 0 0 !important; width: 100% !important; height: calc(100% - 50px) !important; margin: 0 !important; overflow: hidden; background: var(--color-main-background); }
:where(select, input, textarea) { min-height: 34px; margin: 3px; padding: 8px 14px; border: 1px solid transparent; border-radius: 8px; font-size: 15px; }
button:not(.button-vue, [class^="vs__"]) { min-height: 34px; margin: 3px; margin-inline-start: 0; padding: 8px 12px; border: none; border-radius: 8px; font-size: 15px; font-weight: bold; background-color: var(--color-primary-element-light); color: var(--color-primary-element-light-text); }
button:not(.button-vue, [class^="vs__"]):hover, button:not(.button-vue, [class^="vs__"]):focus { background-color: var(--color-primary-element-light-hover); }
</style>`

/**
 * @param page - the page
 * @param look - `rtl` for a right-to-left language, `dark` for the dark theme
 */
export async function nextcloudPage(page: Page, { rtl = false, dark = false }: NextcloudPage = {}) {
	await page.route((url) => url.pathname === '/' && url.searchParams.has('page'), async (route) => {
		const response = await route.fetch()
		const body = (await response.text())
			.replace('<html>', rtl ? '<html lang="ar" dir="rtl">' : '<html lang="en">')
			.replace('</head>', `<meta name="viewport" content="width=device-width, initial-scale=1">${styles(dark)}</head>`)
			.replace('<body>', `<body data-themes="${dark ? 'dark' : 'light'}" data-theme-${dark ? 'dark' : 'light'}><div id="nextcloud-header"></div>`)
		await route.fulfill({ response, body })
	})
	// Unanswered, the viewer waits for the user's settings
	await page.route('**/apps/threedviewer/settings', (route) => route.fulfill({
		status: 200, contentType: 'application/json', body: '{"settings":{}}',
	}))
}

/**
 * What lies over the middle of the elements a selector finds: empty when each can be pressed.
 * An element off the screen counts as covered.
 * @param page - the page
 * @param selector - the elements
 */
export function covered(page: Page, selector: string): Promise<string[]> {
	return page.evaluate((query) => {
		const found = [...document.querySelectorAll(query)] as HTMLElement[]
		if (!found.length) return [`nothing matches ${query}`]
		return found.flatMap((element) => {
			const box = element.getBoundingClientRect()
			const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
			return element.contains(top) ? [] : [`${element.textContent?.trim() || element.getAttribute('aria-label') || query}: ${top ? top.className : 'off the screen'}`]
		})
	}, selector)
}
