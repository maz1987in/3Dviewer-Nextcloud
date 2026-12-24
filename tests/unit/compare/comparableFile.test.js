/**
 * What the file picker offers to compare the open model with: every kind of model the viewer
 * can lay beside it, by the file's name. By its type, a 3MF or a STEP file was left out, and so
 * was any file uploaded before the server learned the app's types.
 */
import { getFilePickerBuilder } from '@nextcloud/dialogs'
import mapping from '../../../appinfo/mimetypemapping.json'
import { isComparable } from '../../../src/compare/comparableFile.js'
import { SPLAT_EXTENSIONS } from '../../../src/splats/splatExtensions.js'
import { useComparison } from '../../../src/composables/useComparison.js'

jest.mock('@nextcloud/dialogs', () => ({ getFilePickerBuilder: jest.fn() }), { virtual: true })

const file = (basename, mime = 'application/octet-stream') => ({ type: 'file', basename, mime })
// Laid beside nothing: splats and OpenSCAD designs. An .mtl is part of an OBJ
const NOT_COMPARED = [...SPLAT_EXTENSIONS, 'scad', 'mtl']

const kinds = Object.keys(mapping.mappings)

test.each(['3mf', 'step', ...kinds.filter((kind) => !NOT_COMPARED.includes(kind))])('a .%s file is offered', (extension) => {
	expect(isComparable(file(`part.${extension}`))).toBe(true)
	expect(isComparable(file(`PART.V2.${extension.toUpperCase()}`))).toBe(true)
})

test.each([...NOT_COMPARED, 'txt', 'zip', 'png'])('a .%s file is not', (extension) => {
	expect(isComparable(file(`part.${extension}`))).toBe(false)
})

test('a file named like a kind, with no extension, is not offered', () => {
	expect(isComparable(file('step'))).toBe(false)
})

test('folders are, to look inside them', () => {
	expect(isComparable({ type: 'folder', basename: 'parts' })).toBe(true)
})

test('the picker lists by that, not by the server\'s type', async () => {
	const builder = { build: () => ({ pick: () => Promise.resolve('/models/part.3mf') }) }
	for (const method of ['setMultiSelect', 'setMimeTypeFilter', 'setFilter', 'allowDirectories', 'addButton']) {
		builder[method] = jest.fn(() => builder)
	}
	getFilePickerBuilder.mockReturnValue(builder)
	global.t = (app, text) => text

	await expect(useComparison().openFilePicker()).resolves.toBe('/models/part.3mf')

	expect(builder.setMimeTypeFilter).not.toHaveBeenCalled()
	expect(builder.setFilter).toHaveBeenCalledWith(isComparable)
})
