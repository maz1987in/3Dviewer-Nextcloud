/**
 * Send to Slicer's dialog, mounted from its source with the uploads, the slicers and the
 * writers stood in for: how long the link of a file sent lasts, and what
 * happens to a file too large for a link.
 */
const { nextTick } = require('vue')
const THREE = require('three')
const { mountSfc } = require('./helpers/mountSfc.js')
const slicerExport = require('../../src/utils/slicerExport.js')
const { tempFiles, KEEP_MS } = require('../../src/utils/tempFiles.js')

const MB = 1024 * 1024
const translate = (app, text, vars = {}) => text.replace(/{(\w+)}/g, (_, key) => (key in vars ? String(vars[key]) : `{${key}}`))

let uploadTempFile
let deleteTempFile
let saveLastUsedSlicer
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
		'../utils/logger.js': { logger: { info: () => {}, warn: () => {}, error: () => {} } },
		'../utils/slicerApi.js': { uploadTempFile, deleteTempFile },
		'../utils/slicerExport.js': slicerExport,
		'../utils/tempFiles.js': { tempFiles },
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
