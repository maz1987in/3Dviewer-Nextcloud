/**
 * Saved settings the viewer cannot use never reach it: a field of view saved empty drew
 * nothing at all, for every model.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { usableSettings, withinRange } from '../../../src/config/viewer-config.js'

test('a value saved empty is left out, so the default is used', () => {
	expect(usableSettings({ camera: { fov: null, near: 0.5 }, theme: { mode: null } })).toEqual({ camera: { near: 0.5 } })
})

test('a number out of its range is brought into it, and one with no range is kept', () => {
	expect(usableSettings({ camera: { fov: 3, far: 1e6 }, animation: { autoRotate: { speed: 99 } }, grid: { defaultSize: 500 } }))
		.toEqual({ camera: { fov: 30, far: 1e6 }, animation: { autoRotate: { speed: 10 } }, grid: { defaultSize: 500 } })
	expect(withinRange('camera.fov', 500)).toBe(120)
	expect(withinRange('camera.near', 500)).toBe(500)
})

test('a number saved as something else is left out', () => {
	expect(usableSettings({ camera: { fov: 'wide' } })).toEqual({})
})

test('a group PHP sends as an empty list is left out, and a list chosen empty is kept', () => {
	expect(usableSettings({ camera: [], slicer: { passthroughFormats: [] } })).toEqual({ slicer: { passthroughFormats: [] } })
})

test('good settings come through as they are', () => {
	const settings = { camera: { fov: 60 }, grid: { visible: false }, slicer: { passthroughFormats: ['stl'] }, printCheck: { printerId: 'custom', custom: { width: 200 } } }
	expect(usableSettings(settings)).toEqual(settings)
})

test('the viewer reads the saved settings through it', () => {
	const app = readFileSync(join(__dirname, '..', '..', '..', 'src', 'App.vue'), 'utf8')
	expect(app).toMatch(/const settings = usableSettings\(response\.data\.settings \|\| \{\}\)/)
})
