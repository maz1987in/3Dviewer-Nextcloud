/**
 * The bundled OpenSCAD build (openscad/): the viewer gives it a larger stack through two
 * functions the build names with a letter or two, which change with every build.
 */
import { readFileSync, readdirSync } from 'fs'
import { createHash } from 'crypto'
import { join } from 'path'
import { ENGINE, FONTS, LIBRARIES } from '../../../src/openscad/limits.js'

jest.mock('../../../openscad/openscad.js', () => ({ __esModule: true, default: jest.fn() }))

const folder = join(__dirname, '..', '..', '..', 'openscad')
const glue = readFileSync(join(folder, 'openscad.js'), 'utf8')

it('has the functions that give it a stack under the names the viewer calls', async () => {
	const { ENGINE_EXPORTS } = await import('../../../src/openscad/drawDesign.js')
	const named = (name) => glue.match(new RegExp(`\\b_{1,2}${name}=(?:Module\\["_\\w+"\\]=)?wasmExports\\["(\\w+)"\\]`))?.[1]
	expect(named('emscripten_builtin_memalign')).toBe(ENGINE_EXPORTS.memalign)
	expect(named('emscripten_stack_restore')).toBe(ENGINE_EXPORTS.stackRestore)
})

it('ships the files the viewer asks for, as its README lists them', () => {
	const readme = readFileSync(join(folder, 'README.md'), 'utf8')
	const shipped = readdirSync(folder).filter((name) => /\.(?:js|wasm|zip)$/.test(name)).sort()
	expect(shipped).toHaveLength(5)
	expect(shipped).toEqual([ENGINE, FONTS, ...Object.values(LIBRARIES), 'openscad.js'].sort())
	for (const name of shipped) {
		expect(readme).toContain(`${createHash('sha256').update(readFileSync(join(folder, name))).digest('hex')}  ${name}`)
	}
})

it('fetches only files that Nextcloud\'s own rules let the web server serve', () => {
	// Of the .htaccess Nextcloud ships; any other extension is answered 404 by its front page
	const served = /\.(css|js|mjs|svg|gif|ico|jpg|jpeg|png|webp|html|otf|ttf|woff2?|map|webm|mp4|mp3|ogg|wav|flac|wasm|tflite)$/
	for (const name of [ENGINE, FONTS, ...Object.values(LIBRARIES)]) {
		expect(name).toMatch(served)
	}
})
