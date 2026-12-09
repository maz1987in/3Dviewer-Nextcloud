/**
 * Nextcloud's Viewer replaces a viewer that reports an error with its own "Error loading
 * {name}". The light viewer keeps a model that did not open to itself, and says why.
 */
import { BASE_URL, INDEX, PASSWORD, USER } from './env'
import { expect, test } from './helpers'

const REMOTE = 'e2e-empty.stl'

test.beforeAll(async () => {
	// A binary STL's header and a count of no triangles
	const response = await fetch(`${BASE_URL}/remote.php/dav/files/${encodeURIComponent(USER)}/${REMOTE}`, {
		method: 'PUT',
		headers: { Authorization: 'Basic ' + Buffer.from(`${USER}:${PASSWORD}`).toString('base64') },
		body: new Uint8Array(84),
	})
	expect([201, 204]).toContain(response.status)
})

test('a model with nothing to draw says so in Files, not "Error loading"', async ({ page }) => {
	await page.goto(`${INDEX}/apps/files/`)
	await page.waitForFunction(() => (window as any).OCA?.Viewer?.availableHandlers?.some((handler: { id: string }) => handler.id === 'threedviewer'))
	await page.locator(`[data-cy-files-list-row-name="${REMOTE}"]`).locator('[data-cy-files-list-row-name-link]').click()

	const alert = page.locator('.threedviewer-error[role="alert"]')
	await expect(alert).toBeVisible({ timeout: 30000 })
	await expect(alert).toContainText('This file has no model to show.')
	await expect(alert).toContainText('No geometry was found in this STL file.')
	await expect(page.getByText(`Error loading ${REMOTE}`)).toHaveCount(0)
})
