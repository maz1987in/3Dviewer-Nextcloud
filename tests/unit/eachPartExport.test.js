/**
 * @jest-environment node
 *
 * Each chosen part written to a file of its own: the files' names, the set skipping a part
 * the format cannot hold, and the set zipped for one download. (The node environment, as
 * fflate cannot read a jsdom Uint8Array, and a jsdom Blob cannot be read back.)
 */
import { unzipSync, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js'
import { partFileNames, exportEach, zipped } from '../../src/utils/eachPartExport.js'
import { NothingToExportError } from '../../src/utils/exportErrors.js'

describe('partFileNames', () => {
	test('names each file after the model and the part', () => {
		expect(partFileNames(['Bolt', 'Nut'], 'bracket', 'stl')).toEqual(['bracket - Bolt.stl', 'bracket - Nut.stl'])
	})

	test('a character a file name cannot hold becomes a dash, and spaces around are trimmed', () => {
		expect(partFileNames(['  a/b\\c:d*e?f"g<h>i|j\u0007k  '], 'm', 'stl')).toEqual(['m - a-b-c-d-e-f-g-h-i-j-k.stl'])
	})

	test('a part with no name is called by its place in the set', () => {
		expect(partFileNames(['Bolt', '', '   '], 'm', 'obj')).toEqual(['m - Bolt.obj', 'm - part 2.obj', 'm - part 3.obj'])
	})

	test('a name already in the set is numbered, whatever its case', () => {
		expect(partFileNames(['Bolt', 'bolt', 'Bolt', 'Bolt (2)'], 'm', 'stl'))
			.toEqual(['m - Bolt.stl', 'm - bolt (2).stl', 'm - Bolt (3).stl', 'm - Bolt (2) (2).stl'])
	})

	test('a part\'s name is cut at 80 characters', () => {
		const [name] = partFileNames(['x'.repeat(200)], 'm', 'stl')
		expect(name).toBe(`m - ${'x'.repeat(80)}.stl`)
	})
})

describe('exportEach', () => {
	const parts = [{ node: 'a', label: 'A' }, { node: 'b', label: 'B' }, { node: 'c', label: 'C' }]
	const file = (name) => ({ blob: new Blob([name]), name })

	test('writes each part under its name, in order', async () => {
		const writeOne = jest.fn(async (part, filename) => file(`${filename}.stl`))

		const files = await exportEach(parts, { base: 'm', ext: 'stl' }, writeOne)

		expect(writeOne.mock.calls.map(([part, filename]) => [part.node, filename])).toEqual([['a', 'm - A'], ['b', 'm - B'], ['c', 'm - C']])
		expect(files.map(({ name }) => name)).toEqual(['m - A.stl', 'm - B.stl', 'm - C.stl'])
	})

	test('leaves out a part the format cannot hold', async () => {
		const files = await exportEach(parts, { base: 'm', ext: 'stl' }, async (part, filename) => {
			if (part.node === 'b') {
				throw new NothingToExportError('STL')
			}
			return file(`${filename}.stl`)
		})

		expect(files.map(({ name }) => name)).toEqual(['m - A.stl', 'm - C.stl'])
	})

	test('with nothing in any part, says so as one export would', async () => {
		await expect(exportEach(parts, { base: 'm', ext: 'stl' }, async () => {
			throw new NothingToExportError('STL')
		})).rejects.toMatchObject({ name: 'NothingToExportError', format: 'STL' })
	})

	test('stops at any other failure', async () => {
		const writeOne = jest.fn(async (part, filename) => {
			if (part.node === 'b') {
				throw new Error('out of memory')
			}
			return file(`${filename}.stl`)
		})

		await expect(exportEach(parts, { base: 'm', ext: 'stl' }, writeOne)).rejects.toThrow('out of memory')
		expect(writeOne).toHaveBeenCalledTimes(2)
	})
})

describe('zipped', () => {
	test('holds every file under its name', async () => {
		const blob = await zipped([{ blob: new Blob(['one']), name: 'm - A.stl' }, { blob: new Blob(['two']), name: 'm - B.stl' }])

		expect(blob.type).toBe('application/zip')
		const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()))
		expect(Object.keys(entries)).toEqual(['m - A.stl', 'm - B.stl'])
		expect(strFromU8(entries['m - B.stl'])).toBe('two')
	})
})
