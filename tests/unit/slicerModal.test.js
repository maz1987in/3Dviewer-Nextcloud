/**
 * Send to Slicer's dialog, mounted from its source with the uploads, the slicers and the
 * writers stood in for: which file goes, as placed or as it is; how long its link lasts;
 * and what happens to a file too large for a link.
 */
const { nextTick } = require('vue')
const THREE = require('three')
const { mountSfc } = require('./helpers/mountSfc.js')
const drawing = require('../../src/drawings/drawing.js')
const slicerExport = require('../../src/utils/slicerExport.js')
const { rememberOwnTransform, withOwnTransforms, MOVED_BY } = require('../../src/utils/viewerTransforms.js')
const { tempFiles, KEEP_MS } = require('../../src/utils/tempFiles.js')

const MB = 1024 * 1024
const translate = (app, text, vars = {}) => text.replace(/{(\w+)}/g, (_, key) => (key in vars ? String(vars[key]) : `{${key}}`))

let uploadTempFile
let deleteTempFile
let saveLastUsedSlicer
let written
let downloads
let mounted

const SLICERS = {
	orca: { id: 'orca', name: 'OrcaSlicer', supportLevel: 'full', linkFormats: ['stl', '3mf', 'obj'] },
	cura: { id: 'cura', name: 'Cura', supportLevel: 'full', linkFormats: ['stl'] },
}

/** A 3MF of one box 10 x 20 x 60 mm, its Z turned up as its loader does. */
function opened3mf() {
	const root = new THREE.Group()
	root.rotation.x = -Math.PI / 2
	root.add(new THREE.Mesh(new THREE.BoxGeometry(10, 20, 60), new THREE.MeshBasicMaterial()))
	root.updateMatrixWorld(true)
	return root
}

function open(props = {}) {
	mounted = mountSfc('SlicerModal', {
		isOpen: false,
		modelObject: opened3mf(),
		modelName: 'part',
		fileId: 7,
		filename: 'part.3mf',
		passthroughFormats: ['3mf', 'gcode'],
		exportUp: 'y',
		...props,
	}, {
		'./ViewerIcon.vue': { default: { template: '<i />', props: ['name', 'size'] } },
		'@nextcloud/l10n': { translate },
		'@nextcloud/router': { generateUrl: (url) => url },
		'@nextcloud/dialogs': { showWarning: () => {} },
		'../composables/useSlicerIntegration.js': {
			useSlicerIntegration: () => ({
				getSlicers: () => Object.values(SLICERS),
				getSlicerById: (id) => SLICERS[id],
				lastUsedSlicer: { value: null },
				error: { value: null },
				openInSlicer: () => {},
				saveLastUsedSlicer,
				clearError: () => {},
				revokeBlobUrl: () => {},
			}),
		},
		'../composables/useFocusTrap.js': { useFocusTrap: () => ({ activate: () => {}, deactivate: () => {} }) },
		'../utils/displayNumber.js': require('../../src/utils/displayNumber.js'),
		'../utils/logger.js': { logger: { info: () => {}, warn: () => {}, error: () => {} } },
		'../utils/slicerApi.js': { uploadTempFile, deleteTempFile },
		'../drawings/drawing.js': drawing,
		'../utils/slicerExport.js': {
			...slicerExport,
			parseInMillimetres: (object, millimetresPerUnit, parse, options) => slicerExport.parseInMillimetres(object, millimetresPerUnit, (model) => {
				written.push({ size: new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3()).toArray().map(Math.round), up: options.up })
				return parse(model)
			}, options),
		},
		'../utils/tempFiles.js': { tempFiles },
		'../utils/threeMFWriter.js': require('../../src/utils/threeMFWriter.js'),
		'three/examples/jsm/exporters/STLExporter.js': require('three/examples/jsm/exporters/STLExporter.js'),
		'../utils/viewerTransforms.js': { withOwnTransforms, MOVED_BY },
	})
	return mounted
}

const dialog = () => document.querySelector('.slicer-modal')
const button = (name) => [...dialog().querySelectorAll('button')].find((el) => (el.getAttribute('aria-label') ?? el.textContent.trim()) === name)
const wait = async (ms) => {
	await jest.advanceTimersByTimeAsync(ms)
	await nextTick()
}
const show = async () => {
	mounted.props.isOpen = true
	await nextTick()
}
const hide = async () => {
	mounted.props.isOpen = false
	await nextTick()
}

beforeEach(() => {
	jest.useFakeTimers()
	written = []
	downloads = []
	let sent = 0
	uploadTempFile = jest.fn(async (name) => ({ success: true, downloadUrl: `https://cloud.test/s/${++sent}`, fileId: sent, filename: name }))
	deleteTempFile = jest.fn(async () => {})
	saveLastUsedSlicer = jest.fn()
	global.fetch = jest.fn(async () => ({ ok: true, blob: async () => new Blob(['the original']) }))
	URL.createObjectURL = jest.fn(() => 'blob:x')
	URL.revokeObjectURL = jest.fn()
	jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function() { downloads.push(this.download) })
	Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: jest.fn(async () => {}) } })
})

afterEach(() => {
	mounted?.unmount()
	mounted = null
	document.body.replaceChildren()
	jest.useRealTimers()
	jest.restoreAllMocks()
	delete global.fetch
})

describe('a model turned in the viewer', () => {
	const laid = () => {
		const root = opened3mf()
		rememberOwnTransform(root, MOVED_BY.gizmo)
		root.rotation.x = 0
		root.updateMatrixWorld(true)
		return root
	}
	// The part's size in the 3MF sent, as the slicer reads it
	const sentSize = async (blob) => {
		const { unzipSync, strFromU8 } = jest.requireActual('three/examples/jsm/libs/fflate.module.js')
		const bytes = await new Promise((resolve) => {
			const reader = new FileReader()
			reader.onload = () => resolve(new Uint8Array(reader.result))
			reader.readAsArrayBuffer(blob)
		})
		const files = unzipSync(Uint8Array.from(bytes))
		const xml = strFromU8(files['3D/3dmodel.model'])
		const vertices = [...xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map((m) => new THREE.Vector3(...m.slice(1).map(Number)))
		return new THREE.Box3().setFromPoints(vertices).getSize(new THREE.Vector3()).toArray().map(Math.round)
	}

	test('is offered as placed here, which is sent, or as its file', async () => {
		open({ modelObject: laid() })
		await show()
		expect(button('As placed here').getAttribute('aria-pressed')).toBe('true')
		expect(button('3MF').getAttribute('aria-pressed')).toBe('true')

		button('Open in OrcaSlicer').click()
		await wait(1000)
		expect(global.fetch).not.toHaveBeenCalled()
		const [name, blob] = uploadTempFile.mock.calls[0]
		expect(name).toBe('part_for_OrcaSlicer.3mf')
		// Lying: 60 along the bed, not up
		expect((await sentSize(blob))[2]).toBe(20)
	})

	test('goes as its file when that is chosen, and is put back afterwards for a slicer that needs a copy', async () => {
		const root = laid()
		open({ modelObject: root })
		await show()
		button('The original file').click()
		await nextTick()
		expect(button('3MF')).toBeUndefined()

		button('Open in OrcaSlicer').click()
		await wait(1000)
		expect(global.fetch).toHaveBeenCalledTimes(1)
		expect(uploadTempFile.mock.calls[0][0]).toBe('part.3mf')

		// Cura opens no 3MF from a link: its copy stands as the file does
		await hide()
		await show()
		button('The original file').click()
		await nextTick()
		button('Open in Cura').click()
		await wait(1000)
		expect(uploadTempFile.mock.calls[1][0]).toBe('part_for_Cura.stl')
		expect(written).toEqual([{ size: [10, 60, 20], up: 'y' }])
		expect(root.rotation.x).toBeCloseTo(0, 10)
	})

	test('is its file again, with nothing to choose, once put back as it was', async () => {
		const root = laid()
		open({ modelObject: root })
		await show()
		await hide()
		root.rotation.x = -Math.PI / 2
		await show()
		expect(button('As placed here')).toBeUndefined()
		expect(button('STL')).toBeUndefined()
		button('Open in OrcaSlicer').click()
		await wait(1000)
		expect(global.fetch).toHaveBeenCalledTimes(1)
	})

	test('G-code goes as it is, with nothing to choose', async () => {
		open({ modelObject: laid(), filename: 'part.gcode' })
		await show()
		expect(button('As placed here')).toBeUndefined()
	})

	test('a file converted anyway has nothing to choose either', async () => {
		open({ modelObject: laid(), filename: 'part.stl' })
		await show()
		expect(button('As placed here')).toBeUndefined()
		expect(button('STL').getAttribute('aria-pressed')).toBe('true')
		expect(button('3MF')).toBeUndefined()
	})
})

describe('the link of a file sent', () => {
	const send = async () => {
		await show()
		button('Open in OrcaSlicer').click()
		await wait(1000)
	}
	const row = () => dialog()?.querySelector('.share-link-input') ?? null

	test('works for an hour, and goes from the dialog with the file', async () => {
		open()
		await send()
		expect(row().value).toBe('https://cloud.test/s/1')
		await wait(10 * 60 * 1000)
		expect(deleteTempFile).not.toHaveBeenCalled()
		expect(row()).not.toBeNull()
		await wait(KEEP_MS)
		expect(deleteTempFile).toHaveBeenCalledWith(1)
		expect(row()).toBeNull()
		expect(dialog().textContent).not.toContain('expires after 24 hours')
	})

	test('works on once it was copied, by the button or by hand', async () => {
		open()
		await send()
		button('Copy link').click()
		await wait(KEEP_MS * 2)
		expect(deleteTempFile).not.toHaveBeenCalled()

		await hide()
		await send()
		row().dispatchEvent(new Event('copy', { bubbles: true }))
		await wait(KEEP_MS * 2)
		expect(deleteTempFile).not.toHaveBeenCalled()
	})

	test('is not shown again when the dialog is opened again', async () => {
		open()
		await send()
		await hide()
		await show()
		expect(row()).toBeNull()
	})
})

describe('a file over the 50 MB a link can carry', () => {
	const sized = (size) => {
		const blob = new Blob(['x'])
		Object.defineProperty(blob, 'size', { value: size })
		global.fetch = jest.fn(async () => ({ ok: true, blob: async () => blob }))
	}

	test('is downloaded, and the dialog says why', async () => {
		sized(51 * MB)
		open()
		await show()
		button('Open in OrcaSlicer').click()
		await wait(0)
		expect(downloads).toEqual(['part.3mf'])
		expect(uploadTempFile).not.toHaveBeenCalled()
		expect(dialog().querySelector('.error-state')).toBeNull()
		expect(dialog().textContent).toContain('Too large to send by link, so it was downloaded. Open it in OrcaSlicer.')
		expect(saveLastUsedSlicer).toHaveBeenCalledWith('orca')
		await wait(5000)
		expect(mounted.events).toEqual([['success', [{ slicerId: 'orca', method: 'download' }]]])
	})

	test('ends quietly when the dialog was closed meanwhile', async () => {
		sized(51 * MB)
		open()
		await show()
		button('Open in OrcaSlicer').click()
		await wait(0)
		await hide()
		await wait(5000)
		expect(mounted.events).toEqual([])
	})

	test('one just under it is sent', async () => {
		sized(50 * MB)
		open()
		await show()
		button('Open in OrcaSlicer').click()
		await wait(0)
		expect(uploadTempFile).toHaveBeenCalledTimes(1)
		expect(downloads).toEqual([])
	})
})

test('the toast after a send names no format, and is translated', () => {
	const app = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'src', 'App.vue'), 'utf8')
	const onSuccess = /onSlicerSuccess\(\{[\s\S]*?\n\t\t\},/.exec(app)[0]
	expect(onSuccess).toContain("this.t('threedviewer', 'Model sent to the slicer')")
	expect(onSuccess).toContain("this.t('threedviewer', 'File downloaded')")
})
