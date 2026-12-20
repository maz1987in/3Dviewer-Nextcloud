/**
 * Which formats are loaded with the files they name is decided in one place: the `multiFile`
 * flag of each format in viewer-config.js (MULTI_FILE_FORMATS). The viewer, the Files viewer
 * and Compare each kept a list of their own, and the viewer's and Compare's left out X3D, so
 * an X3D's textures were not loaded on the app's own page or in Compare. Read out of the
 * sources, as the other wiring tests are.
 */

const { readFileSync } = require('fs')
const { join } = require('path')

const source = (file) => readFileSync(join(__dirname, '..', '..', 'src', file), 'utf8')

describe('the formats loaded with the files they name', () => {
	it.each([
		['composables/useModelLoading.js', 'const isMultiFile = MULTI_FILE_FORMATS.includes(extension)'],
		['views/ViewerComponent.vue', 'const isMultiFile = MULTI_FILE_FORMATS.includes(extension)'],
		['composables/useComparison.js', 'if (!MULTI_FILE_FORMATS.includes(extension)) {'],
	])('%s takes them from viewer-config', (file, check) => {
		const text = source(file)
		expect(text).toContain(check)
		expect(text).toMatch(/import \{[^}]*\bMULTI_FILE_FORMATS\b[^}]*\} from '\.\.\/config\/viewer-config\.js'/)
		expect(text).not.toMatch(/\[\s*'obj',\s*'gltf'/)
	})

	it('are every format that names files beside it, X3D and the loose USD stages among them', async () => {
		const { MULTI_FILE_FORMATS } = await import('../../src/config/viewer-config.js')
		expect([...MULTI_FILE_FORMATS].sort()).toEqual(['3ds', 'dae', 'fbx', 'gltf', 'obj', 'scad', 'usd', 'usda', 'usdc', 'x3d'])
	})
})
