/**
 * A logged-in user opens models on a real Nextcloud with the app installed in custom_apps/,
 * the way the App Store installs it.
 *
 * STL needs nothing but the app's own bundle. STEP (OpenCascade) and 3DM (rhino3dm) each load
 * a WebAssembly decoder from the app's directory and start it under the server's
 * Content-Security-Policy, which is what #169, #188 and #204 broke. USDZ opens from Files only
 * once the app has mapped .usdz to its type, and draws a texture from inside its package as a
 * blob: image. Every test also runs under the guard in helpers.ts: no CSP violation, and no 404
 * for the app's own files.
 */
import {
	INDEX, MODELS, expect, expectModelShown, expectServed, expectStandaloneLoaded, readState, test, waitForModelHandler,
} from './helpers'

for (const model of Object.values(MODELS)) {
	test.describe(`${model.kind.toUpperCase()}`, () => {
		test(`opens ${model.remote} from the Files app`, async ({ page, guard }) => {
			await page.goto(`${INDEX}/apps/files/`)
			// The app's script registers its handler with the Viewer app after the page has
			// painted. A click before that opens an empty Viewer, which is a race in the test,
			// not something a person who waits for the list to appear would meet.
			await waitForModelHandler(page)
			const row = page.locator(`[data-cy-files-list-row-name="${model.remote}"]`)
			await row.locator('[data-cy-files-list-row-name-link]').click()

			await expectModelShown(page)
			if (model.decoder) {
				expectServed(guard, model.decoder)
			}
		})

		test(`opens ${model.remote} on the app's own page`, async ({ page, guard }) => {
			await page.goto(`${INDEX}/apps/threedviewer/f/${readState().fileIds[model.kind]}`)

			await expectStandaloneLoaded(page)
			if (model.decoder) {
				expectServed(guard, model.decoder)
			}
		})
	})
}

test('the preview reaches the bottom of the window, and the arrows beside it can be seen', async ({ page }) => {
	await page.goto(`${INDEX}/apps/files/`)
	await waitForModelHandler(page)
	await page.locator(`[data-cy-files-list-row-name="${MODELS.stl.remote}"] [data-cy-files-list-row-name-link]`).click()
	await expectModelShown(page)

	const canvas = page.locator('.threedviewer-wrapper').filter({ has: page.locator('.viewer-bottom-actions') }).locator('canvas.threedviewer-canvas')
	const window = page.viewportSize()!
	await expect.poll(() => canvas.evaluate((element) => {
		const { left, right, bottom } = element.getBoundingClientRect()
		return [left, right, bottom].map(Math.round)
	})).toEqual([0, window.width, window.height])
	// Its top is right below the title bar, which hides nothing of it
	// (Nextcloud 31 keeps another app's dialog in the page, with a title bar of its own)
	const modal = page.locator('.modal-mask').filter({ has: page.locator('.viewer-bottom-actions') })
	const header = await modal.locator('.modal-header').evaluate((element) => element.getBoundingClientRect().bottom)
	const top = await canvas.evaluate((element) => element.getBoundingClientRect().top)
	expect(top).toBeGreaterThanOrEqual(header - 1)
	expect(top).toBeLessThan(header + 20)

	// Nor is any of it cut off: what is seen right above the window's bottom edge is the picture
	expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, [window.width / 3, window.height - 5])).toContain('threedviewer-canvas')

	const arrow = modal.locator('.prev, .next').locator('.button-vue__icon').first()
	await expect(arrow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.55)')
})

test('the navigation icon is served', async ({ page }) => {
	// The icon is requested when the apps menu opens; Nextcloud 31 has no menu where the window
	// has room for the apps, and shows them in the header. Where Nextcloud writes its URL is the
	// server's doing (#211): on a custom_apps install it must not be under /apps/threedviewer/.
	const icon = page.waitForResponse((response) => /threedviewer.*\/app\.svg$|theming\/img\/threedviewer\//.test(response.url()))
	await page.goto(`${INDEX}/apps/files/`)
	const menu = page.getByRole('button', { name: 'Open apps menu' }).first()
	await expect(menu.or(page.locator('.app-menu a[href*="/apps/threedviewer"]')).first()).toBeVisible()
	if (await menu.isVisible()) {
		await menu.click()
	}

	const response = await icon
	expect(response.status(), response.url()).toBe(200)
})
