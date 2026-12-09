/**
 * Nextcloud's Viewer replaces a viewer that reports an error with its own "Error loading
 * {name}". The light viewer keeps a model that did not open to itself, and says why.
 */
import { BASE_URL, INDEX, PASSWORD, USER } from './env'
import { expect, test } from './helpers'

const DAV = `${BASE_URL}/remote.php/dav/files/${encodeURIComponent(USER)}`
const AUTHORIZATION = 'Basic ' + Buffer.from(`${USER}:${PASSWORD}`).toString('base64')

const FILES = [
	// A binary STL's header and a count of no triangles
	{ name: 'e2e-empty.stl', body: new Uint8Array(84), format: 'STL' },
	// Opened with the files it names, so through another path than a single-file format
	{ name: 'e2e-empty.obj', body: '# no vertices or faces\n', format: 'OBJ' },
]

test.beforeAll(async () => {
	for (const file of FILES) {
		const response = await fetch(`${DAV}/${file.name}`, { method: 'PUT', headers: { Authorization: AUTHORIZATION }, body: file.body })
		expect([201, 204]).toContain(response.status)
	}
})

test.afterAll(async () => {
	for (const file of FILES) {
		await fetch(`${DAV}/${file.name}`, { method: 'DELETE', headers: { Authorization: AUTHORIZATION } })
	}
})

for (const file of FILES) {
	test(`an empty ${file.format} file says why in Files, not "Error loading"`, async ({ page }) => {
		await page.goto(`${INDEX}/apps/files/`)
		await page.waitForFunction(() => (window as any).OCA?.Viewer?.availableHandlers?.some((handler: { id: string }) => handler.id === 'threedviewer'))
		await page.locator(`[data-cy-files-list-row-name="${file.name}"]`).locator('[data-cy-files-list-row-name-link]').click()

		const alert = page.locator('.threedviewer-error[role="alert"]')
		await expect(alert).toBeVisible({ timeout: 30000 })
		await expect(alert).toContainText('This file has no model to show.')
		await expect(alert).toContainText(`No geometry was found in this ${file.format} file.`)
		await expect(page.getByText(`Error loading ${file.name}`)).toHaveCount(0)
	})
}
