/**
 * @jest-environment node
 *
 * Each chosen part written to a file of its own: the files' names, the set skipping a part
 * the format cannot hold, and the set zipped for one download. (The node environment, as
 * fflate cannot read a jsdom Uint8Array, and a jsdom Blob cannot be read back.)
 */
import * as THREE from 'three'
import { unzipSync, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js'
import { partFileNames, exportEach, zipped, exportPartsEach, writePartsEach, eachPartPercentage } from '../../src/utils/eachPartExport.js'
import { ExportSaveError, NothingToExportError } from '../../src/utils/exportErrors.js'
import { useExport } from '../../src/composables/useExport.js'

jest.mock('../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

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

describe('exportPartsEach, with the STL export itself', () => {
	/** Bolt, and Body with Wheel inside it, and a Wire of lines: all boxes but the wire */
	function model() {
		const box = (name) => {
			const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
			mesh.name = name
			return mesh
		}
		const root = new THREE.Group()
		const body = box('Body')
		body.add(box('Wheel'))
		const wire = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]))
		wire.name = 'Wire'
		root.add(box('Bolt'), body, wire)
		new THREE.Scene().add(root)
		root.updateMatrixWorld(true)
		return { root, node: (name) => root.getObjectByName(name) }
	}
	const triangles = (bytes) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(80, true)
	const stl = (root) => (name, options) => useExport().exportAsSTL(root, name, options)

	test('downloads one ZIP of a file per part, each with its part and what is inside it alone', async () => {
		const { root, node } = model()
		const download = jest.fn()

		await exportPartsEach([{ node: node('Bolt'), label: 'Bolt' }, { node: node('Body'), label: 'Body' }], { base: 'm', ext: 'stl' }, stl(root), { download })

		expect(download).toHaveBeenCalledTimes(1)
		const [blob, name] = download.mock.calls[0]
		expect(name).toBe('m-parts.zip')
		const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()))
		expect(Object.keys(entries)).toEqual(['m - Bolt.stl', 'm - Body.stl'])
		expect(triangles(entries['m - Bolt.stl'])).toBe(12)
		expect(triangles(entries['m - Body.stl'])).toBe(24)
	})

	test('saves each file through the save, in order, and leaves out a part STL cannot hold', async () => {
		const { root, node } = model()
		const saved = []
		const onFile = jest.fn(async (blob, name) => saved.push([name, triangles(new Uint8Array(await blob.arrayBuffer()))]))
		const download = jest.fn()

		const files = await exportPartsEach([{ node: node('Wire'), label: 'Wire' }, { node: node('Wheel'), label: 'Wheel' }, { node: node('Bolt'), label: 'Bolt' }],
			{ base: 'm', ext: 'stl' }, stl(root), { onFile, download })

		expect(saved).toEqual([['m - Wheel.stl', 12], ['m - Bolt.stl', 12]])
		expect(files).toHaveLength(2)
		expect(download).not.toHaveBeenCalled()
	})
})

describe('exportPartsEach, when a save fails or there is no part', () => {
	const write = async (name, { onFile }) => onFile(new Blob([name]), `${name}.stl`)
	const parts = ['A', 'B', 'C'].map((label) => ({ node: label, label }))

	test('a save failing part-way says how many of the set were saved before it', async () => {
		const onFile = jest.fn(async (blob, name) => {
			if (name === 'm - B.stl') {
				throw new ExportSaveError({ response: { status: 507 } })
			}
		})

		const onProgress = jest.fn()

		await expect(exportPartsEach(parts, { base: 'm', ext: 'stl' }, write, { onFile, download: jest.fn(), onProgress }))
			.rejects.toMatchObject({ name: 'ExportSaveError', saved: 1, total: 3 })
		expect(onFile).toHaveBeenCalledTimes(2)
		// Not shown complete before the toast says it failed
		expect(onProgress).not.toHaveBeenCalledWith(expect.objectContaining({ step: 'done' }))
	})

	test('with no part at all, nothing is written, and it says so as an export of nothing would', async () => {
		const download = jest.fn()
		const onFile = jest.fn()

		await expect(exportPartsEach([], { base: 'm', ext: 'stl' }, write, { download })).rejects.toMatchObject({ name: 'NothingToExportError', format: 'STL' })
		const onProgress = jest.fn()
		await expect(exportPartsEach([], { base: 'm', ext: 'stl' }, write, { onFile, download, onProgress })).rejects.toMatchObject({ name: 'NothingToExportError' })
		expect(onProgress).not.toHaveBeenCalledWith(expect.objectContaining({ step: 'done' }))
		expect(download).not.toHaveBeenCalled()
		expect(onFile).not.toHaveBeenCalled()
	})
})

describe('the page while each part is written', () => {
	test('the browser gets a turn before each part, so the export\'s progress is drawn and the page answers', async () => {
		const events = []
		const parts = [{ node: {}, label: 'Bolt' }, { node: {}, label: 'Nut' }]
		const written = exportEach(parts, { base: 'm', ext: 'stl' }, async (part) => {
			events.push(part.label)
			return { blob: new Blob(['x']), name: part.label }
		})
		setTimeout(() => events.push('a turn'), 0)
		await written
		expect(events).toEqual(['Bolt', 'a turn', 'Nut'])
	})
})

describe('the set\'s progress', () => {
	const write = async (name, { onFile }) => onFile(new Blob([name]), `${name}.stl`)
	const parts = ['Bolt', 'Nut'].map((label) => ({ node: label, label }))

	test('says which part is written, then each file saved, then that the set is done', async () => {
		const onProgress = jest.fn()

		await exportPartsEach(parts, { base: 'm', ext: 'stl' }, write, { onFile: jest.fn(), download: jest.fn(), onProgress })

		expect(onProgress.mock.calls.map(([step]) => step)).toEqual([
			{ step: 'part', index: 0, total: 2, label: 'Bolt' },
			{ step: 'part', index: 1, total: 2, label: 'Nut' },
			{ step: 'save', index: 0, total: 2 },
			{ step: 'save', index: 1, total: 2 },
			{ step: 'done', total: 2 },
		])
	})

	test('says the files are zipped before the download, and the set done after it', async () => {
		const events = []
		const onProgress = jest.fn(({ step }) => events.push(step))
		const download = jest.fn(() => events.push('download'))

		await exportPartsEach(parts, { base: 'm', ext: 'stl' }, write, { download, onProgress })

		expect(events).toEqual(['part', 'part', 'zip', 'download', 'done'])
	})

	test('counts the files saved, not the parts, when a part had nothing the format holds', async () => {
		const onProgress = jest.fn()
		const skipping = async (name, options) => {
			if (name.endsWith('Bolt')) {
				throw new NothingToExportError('STL')
			}
			return write(name, options)
		}

		await exportPartsEach(parts, { base: 'm', ext: 'stl' }, skipping, { onFile: jest.fn(), download: jest.fn(), onProgress })

		expect(onProgress.mock.calls.map(([step]) => step).filter(({ step }) => step === 'save')).toEqual([{ step: 'save', index: 0, total: 1 }])
	})

	test('says which part comes before the browser\'s turn, so the page shows it while the part is written', async () => {
		const events = []
		const written = exportEach(parts, { base: 'm', ext: 'stl' }, async (part) => {
			events.push(`write ${part.label}`)
			return { blob: new Blob(['x']), name: part.label }
		}, (index) => events.push(`part ${index}`))
		setTimeout(() => events.push('a turn'), 0)
		await written
		// The test's turn is queued after the set's first: it falls before the second part
		expect(events).toEqual(['part 0', 'write Bolt', 'part 1', 'a turn', 'write Nut'])
	})

	test.each([
		[{ step: 'part', index: 0, total: 2 }, 0, 0],
		[{ step: 'part', index: 0, total: 2 }, 100, 40],
		[{ step: 'part', index: 1, total: 2 }, 50, 60],
		[{ step: 'part', index: 2, total: 3 }, 100, 80],
		[{ step: 'save', index: 0, total: 2 }, 0, 80],
		[{ step: 'save', index: 1, total: 2 }, 0, 90],
		[{ step: 'zip' }, 0, 90],
		// Once the files are saved or downloaded, the bar is full, as a single export's is
		[{ step: 'done', total: 2 }, 0, 100],
		[{ step: 'part', index: 0, total: 1 }, 250, 80],
	])('the bar for the set at %j, the single export at %d%%: %d%%', (step, inner, expected) => {
		expect(eachPartPercentage(step, inner)).toBe(expected)
	})
})

describe('writePartsEach, the viewer\'s call', () => {
	test('picks the format\'s export and downloads the set through the export\'s own download', async () => {
		const root = new THREE.Group()
		const bolt = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
		bolt.name = 'Bolt'
		root.add(bolt)
		new THREE.Scene().add(root)
		root.updateMatrixWorld(true)
		const exporter = { ...useExport(), downloadFile: jest.fn() }
		const exportAsSTL = jest.spyOn(exporter, 'exportAsSTL')

		const files = await writePartsEach(exporter, root, [{ node: bolt, label: 'Bolt' }], { format: 'STL', base: 'm', millimetresPerUnit: 1, shownOnly: true })

		expect(files.map(({ name }) => name)).toEqual(['m - Bolt.stl'])
		// Each file without the pauses that let one export's progress be read: a part takes what it takes
		expect(exportAsSTL).toHaveBeenCalledWith(root, 'm - Bolt', expect.objectContaining({ shownOnly: true, millimetresPerUnit: 1, chosen: [bolt], paced: false }))
		expect(exporter.downloadFile).toHaveBeenCalledWith(expect.any(Blob), 'm-parts.zip')
	})

	test('passes the set\'s progress through', async () => {
		const root = new THREE.Group()
		const bolt = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
		root.add(bolt)
		root.updateMatrixWorld(true)
		const onProgress = jest.fn()

		await writePartsEach({ ...useExport(), downloadFile: jest.fn() }, root, [{ node: bolt, label: 'Bolt' }], { format: 'STL', base: 'm', onProgress })

		expect(onProgress).toHaveBeenCalledWith({ step: 'part', index: 0, total: 1, label: 'Bolt' })
		expect(onProgress).toHaveBeenCalledWith({ step: 'zip' })
	})

	test('a format with no export of its own is refused', async () => {
		await expect(writePartsEach(useExport(), new THREE.Group(), [{ node: null, label: 'A' }], { format: 'zip', base: 'm' })).rejects.toThrow('Unsupported export format: zip')
	})
})
