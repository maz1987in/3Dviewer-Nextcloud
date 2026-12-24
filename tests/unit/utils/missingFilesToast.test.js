/**
 * A model that opened without some of the files it names says so. It called every one of them
 * a texture, though a missing material (.mtl) or buffer (.bin) is none, and in Files it
 * counted with a sentence that has no plural forms.
 */

import { missingFilesToast } from '../../../src/utils/missingFilesToast.js'

describe('the notice for files a model names that could not be loaded', () => {
	it('is none when nothing is missing', () => {
		expect(missingFilesToast([], [])).toBeNull()
		expect(missingFilesToast(undefined, undefined)).toBeNull()
	})

	it('names the one texture that is missing', () => {
		expect(missingFilesToast(['wood.png'], [])).toEqual({
			type: 'warning',
			title: 'Model loaded with warnings',
			message: 'A texture could not be loaded: wood.png',
			timeout: 8000,
		})
	})

	it('counts textures, the loader\'s and the dependencies\' together', () => {
		expect(missingFilesToast(['wood.png'], ['maps/metal.JPG', 'stone.tga']).message)
			.toBe('3 textures could not be loaded')
	})

	it('does not call a material or a buffer a texture', () => {
		expect(missingFilesToast(['chair.mtl'], []).message).toBe('A file the model uses could not be loaded: chair.mtl')
		expect(missingFilesToast(['scene.bin', 'wood.png'], []).message).toBe('2 files the model uses could not be loaded')
	})

	it('calls a texture with # or ? in its name a texture', () => {
		expect(missingFilesToast(['wood#2.png', 'tile?.jpg'], []).message).toBe('2 textures could not be loaded')
	})

	it('counts a texture once that both its lookup and its loader missed, whatever the case', () => {
		expect(missingFilesToast(['WOOD.JPG'], ['wood.jpg']).message).toBe('A texture could not be loaded: WOOD.JPG')
	})

	it('counts a texture in a folder once, which its loader knows by its name alone', () => {
		expect(missingFilesToast(['textures/body.png'], ['Body.png']).message)
			.toBe('A texture could not be loaded: textures/body.png')
		// Two files of one name are two
		expect(missingFilesToast(['a/body.png', 'b/body.png'], ['body.png', 'eye.png']).message)
			.toBe('3 textures could not be loaded')
	})

	it('shows a file name as it is, not as HTML', () => {
		expect(missingFilesToast(['<b>a&b</b>.png'], []).message).toBe('A texture could not be loaded: <b>a&b</b>.png')
	})
})

describe('both viewers say it the same way', () => {
	const { readFileSync } = require('fs')
	const { join } = require('path')
	const source = (file) => readFileSync(join(__dirname, '..', '..', '..', 'src', file), 'utf8')

	it.each(['components/ThreeViewer.vue', 'views/ViewerComponent.vue'])('%s builds the notice from missingFilesToast', (file) => {
		const code = source(file)

		expect(code).toMatch(/missingFilesToast\(/)
		// Not a sentence of its own, which called a missing material a texture
		expect(code).not.toMatch(/textures? could not be loaded/)
	})
})
