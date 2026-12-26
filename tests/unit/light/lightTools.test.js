/**
 * The light viewer's tools on a real scene: what a click does in each tab, what closing the
 * panel keeps, what a link carries, and that letting go leaves the model as it was.
 */
import { nextTick } from 'vue'
import * as THREE from 'three'
import { createLightTools } from '../../../src/light/lightTools.js'
import { clearRaycastCache } from '../../../src/utils/modelScaleUtils.js'
import { cutPlanes, setCutPlanes } from '../../../src/utils/cutPlanes.js'
import { openIfcProperties } from '../../../src/loaders/ifcProperties.js'
import { capturePartsShown, hidePartsOf } from '../../../src/utils/partsInView.js'

jest.mock('../../../src/loaders/ifcProperties.js', () => ({ openIfcProperties: jest.fn() }))

const SIZE = 800

const flushPromises = () => new Promise((resolve) => { setTimeout(resolve) })
async function waitFor(done) {
	for (let i = 0; i < 200 && !done(); i++) {
		await flushPromises()
	}
	expect(Boolean(done())).toBe(true)
}

beforeAll(() => {
	window.HTMLCanvasElement.prototype.getContext = function getContext() {
		return { canvas: this, measureText: (text) => ({ width: String(text).length * 20 }), fillRect() {}, clearRect() {}, fillText() {}, beginPath() {}, rect() {}, fill() {} }
	}
})
beforeEach(() => clearRaycastCache())
afterEach(() => setCutPlanes(null))

/** Two 10 mm cubes side by side, seen from the front */
function setup(options = {}) {
	const canvas = document.createElement('canvas')
	canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: SIZE, height: SIZE })
	const renderer = { domElement: canvas, clippingPlanes: [], localClippingEnabled: false }
	const scene = new THREE.Scene()
	const root = new THREE.Group()
	const cube = (name, x) => {
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshStandardMaterial())
		mesh.name = name
		mesh.position.x = x
		return mesh
	}
	const left = cube('Left', -10)
	const right = cube('Right', 10)
	root.add(left, right)
	scene.add(root)
	scene.updateMatrixWorld(true)
	const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000)
	camera.position.set(0, 0, 60)
	camera.updateMatrixWorld(true)
	const controls = { target: new THREE.Vector3(), update() {} }
	const tools = createLightTools({
		scene,
		renderer,
		model: root,
		camera: () => camera,
		controls: () => controls,
		units: () => ({ scale: 1, perFileUnit: 1, unit: 'millimeters' }),
		...options,
	})
	const at = (x, y, z) => {
		const seen = new THREE.Vector3(x, y, z).project(camera)
		return { clientX: (seen.x + 1) / 2 * SIZE, clientY: (1 - seen.y) / 2 * SIZE, bubbles: true }
	}
	const click = (...point) => {
		canvas.dispatchEvent(new MouseEvent('pointerdown', at(...point)))
		canvas.dispatchEvent(new MouseEvent('click', at(...point)))
	}
	const drag = (from, to) => {
		canvas.dispatchEvent(new MouseEvent('pointerdown', at(...from)))
		canvas.dispatchEvent(new MouseEvent('pointermove', at(...to)))
		canvas.dispatchEvent(new MouseEvent('click', at(...to)))
	}
	return { tools, scene, root, left, right, renderer, camera, controls, click, drag }
}

describe('measuring', () => {
	it('takes a distance from two clicks, at the model\'s own size and unit', () => {
		const { tools, click } = setup()
		tools.setTab('measure')
		click(5.05, 4.95, 5)
		click(14.95, 4.95, 5)
		expect(tools.measurement.measurements.value).toHaveLength(1)
		expect(tools.measurement.measurements.value[0].distance).toBeCloseTo(10, 4)
		expect(tools.measurement.measurements.value[0].formatted).toMatch(/^10[.,]000\smm$/)
		expect(tools.kept.value).toEqual({ measurements: true, cut: false, parts: false })
	})

	it('takes no point from a drag, nor from a click in another tab or with the panel closed', () => {
		const { tools, click, drag } = setup()
		tools.setTab('measure')
		drag([5, 4, 5], [14, 4, 5])
		tools.setTab('crossSection')
		click(5, 4, 5)
		tools.setTab(null)
		click(5, 4, 5)
		expect(tools.measurement.points.value).toHaveLength(0)
	})

	it('keeps what was measured when the panel is closed, but not a point half way', () => {
		const { tools, click } = setup()
		tools.setTab('measure')
		click(5, 4, 5)
		click(14, 4, 5)
		click(5, 4, 5)
		tools.setTab(null)
		expect(tools.measurement.measurements.value).toHaveLength(1)
		expect(tools.measurement.points.value).toHaveLength(0)
	})

	it('reads in the unit chosen for the file once that is known', () => {
		let scale = 1
		const { tools, click } = setup({ units: () => ({ scale, perFileUnit: scale, unit: 'millimeters' }) })
		tools.setTab('measure')
		click(5.05, 4.95, 5)
		click(14.95, 4.95, 5)
		scale = 25.4
		tools.unitsChanged()
		expect(tools.measurement.measurements.value[0].formatted).toMatch(/^254[.,]000\smm$/)
	})
})

describe('the cut', () => {
	it('spans the model, and measuring passes through what it takes away', async () => {
		const { tools, renderer, click } = setup()
		tools.clipping.setAxis('x')
		tools.clipping.toggle()
		await nextTick()
		expect(renderer.clippingPlanes).toHaveLength(1)
		// Halfway between the outer faces, at -15 and 15
		expect(renderer.clippingPlanes[0].constant).toBeCloseTo(0, 5)
		tools.setTab('measure')
		click(-10, 0, 5)
		expect(tools.measurement.points.value).toHaveLength(0)
		click(10, 0, 5)
		expect(tools.measurement.points.value).toHaveLength(1)
	})

	it('goes into a link and comes out of it', () => {
		const from = setup()
		expect(from.tools.cutInView()).toBeNull()
		from.tools.showCut({ mode: 'plane', axis: 'z', position: 0.25, flipped: true })
		const cut = from.tools.cutInView()
		expect(cut).toEqual({ mode: 'plane', axis: 'z', position: 0.25, flipped: true })
		const to = setup()
		to.tools.showCut(cut)
		expect(to.renderer.clippingPlanes[0].normal.toArray()).toEqual(from.renderer.clippingPlanes[0].normal.toArray())
		expect(to.renderer.clippingPlanes[0].constant).toBeCloseTo(from.renderer.clippingPlanes[0].constant, 6)
	})

	it('is set aside for View in AR, and put back', () => {
		const { tools, renderer, left } = setup()
		tools.clipping.toggle()
		expect(left.material.side).toBe(THREE.DoubleSide)
		const putBack = tools.hold()
		expect(renderer.clippingPlanes).toHaveLength(0)
		expect(left.material.side).toBe(THREE.FrontSide)
		putBack()
		expect(renderer.clippingPlanes).toHaveLength(1)
		expect(left.material.side).toBe(THREE.DoubleSide)
	})
})

describe('parts', () => {
	it('are listed when their tab is first opened, and a click on the model chooses one', () => {
		const { tools, click } = setup()
		expect(tools.parts.summary.loaded).toBe(false)
		tools.setTab('parts')
		expect(tools.parts.rows.map((row) => row.label)).toEqual(['Left', 'Right'])
		click(10, 0, 5)
		expect(tools.parts.selection.label).toBe('Right')
	})

	it('stay hidden with the panel closed, and go into a link', () => {
		const { tools, right } = setup()
		tools.setTab('parts')
		tools.parts.toggleHidden(tools.parts.rows[1].id)
		tools.setTab(null)
		expect(right.visible).toBe(false)
		expect(tools.kept.value.parts).toBe(true)
		expect(tools.partsInView()).toEqual({ count: 2, runs: [1, 1] })
		tools.parts.showAll()
		expect(right.visible).toBe(true)
		expect(tools.partsInView()).toBeNull()
	})

	/** What the viewer hides for a link before there is a list, as ViewerComponent does */
	function linked() {
		const link = { shown: null, showAll: null }
		return {
			link,
			hide(root, part) {
				part.visible = false
				link.shown = capturePartsShown(root)
				part.visible = true
				link.showAll = hidePartsOf(root, link.shown)
			},
			linkedParts() {
				const { shown, showAll } = link
				showAll?.()
				link.shown = link.showAll = null
				return shown
			},
		}
	}

	it('take over what a link hid once they are listed, and not before', async () => {
		const { link, hide, linkedParts } = linked()
		const { tools, root, right } = setup({ linkedParts })
		hide(root, right)
		tools.setTab('measure')
		expect(link.shown).not.toBeNull()
		tools.setTab('parts')
		await flushPromises()
		expect(link.shown).toBeNull()
		expect(right.visible).toBe(false)
		expect(tools.kept.value.parts).toBe(true)
		tools.parts.showAll()
		expect(right.visible).toBe(true)
	})

	it('take over what a link hides after they are listed', async () => {
		const { hide, linkedParts } = linked()
		const { tools, root, right } = setup({ linkedParts })
		tools.setTab('parts')
		await flushPromises()
		hide(root, right)
		tools.takeLinkedParts()
		await flushPromises()
		expect(right.visible).toBe(false)
		expect(tools.parts.summary.hidden).toBe(1)
		expect(tools.partsInView()).toEqual({ count: 2, runs: [1, 1] })
	})

	it('leave what a link hid hidden while an IFC file is read for their names', async () => {
		const { link, hide, linkedParts } = linked()
		let giveUp
		openIfcProperties.mockReturnValue(new Promise((resolve, reject) => { giveUp = reject }))
		const { tools, root, left, right } = setup({ linkedParts, sourceFile: () => new Blob(['ISO-10303-21;']) })
		left.userData.ifc = { expressID: 1 }
		right.userData.ifc = { expressID: 2 }
		hide(root, right)
		tools.setTab('parts')
		await flushPromises()
		expect(tools.parts.summary.loaded).toBe(false)
		expect(right.visible).toBe(false)
		expect(link.shown).not.toBeNull()
		giveUp(new Error('unreadable'))
		await waitFor(() => tools.parts.summary.loaded)
		await flushPromises()
		expect(right.visible).toBe(false)
		expect(tools.kept.value.parts).toBe(true)
	})

	it('say when what is drawn changes', async () => {
		const partsChanged = jest.fn()
		const { tools } = setup({ partsChanged })
		tools.setTab('parts')
		await nextTick()
		partsChanged.mockClear()
		tools.parts.toggleHidden(tools.parts.rows[0].id)
		await nextTick()
		expect(partsChanged).toHaveBeenCalled()
	})

	it('move the camera to the one asked for, at once for whoever wants less motion', () => {
		window.matchMedia = () => ({ matches: true })
		const { tools, camera, controls } = setup()
		tools.setTab('parts')
		tools.parts.zoomToPart(tools.parts.rows[1].id)
		expect(controls.target.toArray()).toEqual([10, 0, 0])
		expect(camera.position.x).toBeCloseTo(10, 5)
		delete window.matchMedia
	})
})

it('remembers the tab the panel was closed on', () => {
	const { tools } = setup()
	tools.setTab('crossSection')
	tools.setTab(null)
	expect(tools.lastTab.value).toBe('crossSection')
})

it('goes on with a redrawn design: the cut stays, and what was of the old shape goes', async () => {
	const { tools, scene, root, renderer, click } = setup()
	tools.setTab('measure')
	click(5, 4, 5)
	click(14, 4, 5)
	tools.clipping.setAxis('x')
	tools.clipping.toggle()
	await nextTick()
	const next = new THREE.Group()
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(100, 10, 10), new THREE.MeshStandardMaterial())
	mesh.position.x = 100
	next.add(mesh)
	scene.remove(root)
	scene.add(next)
	next.updateMatrixWorld(true)
	tools.takeModel(next)
	expect(tools.measurement.measurements.value).toHaveLength(0)
	expect(renderer.clippingPlanes[0].constant).toBeCloseTo(-100, 5)
	expect(mesh.material.side).toBe(THREE.DoubleSide)
})

it('ends a cut on a design redrawn as a flat drawing, which has none', async () => {
	const { tools, renderer } = setup()
	tools.clipping.toggle()
	const flat = new THREE.Group()
	flat.userData.tdvDrawing = { flat: true }
	flat.add(new THREE.LineSegments(new THREE.PlaneGeometry(5, 5), new THREE.LineBasicMaterial()))
	tools.takeModel(flat)
	expect(tools.kept.value.cut).toBe(false)
	expect(renderer.clippingPlanes).toHaveLength(0)
})

it('leaves the model and the page as they were when it is let go', () => {
	const { tools, scene, left, right, renderer, click } = setup()
	tools.setTab('parts')
	tools.parts.toggleHidden(tools.parts.rows[0].id)
	tools.clipping.toggle()
	tools.setTab('measure')
	tools.dispose()
	expect(left.visible).toBe(true)
	expect(right.material.side).toBe(THREE.FrontSide)
	expect(renderer.clippingPlanes).toHaveLength(0)
	expect(cutPlanes()).toEqual([])
	expect(scene.children).toHaveLength(1)
	click(5, 4, 5)
	expect(tools.measurement.points.value).toHaveLength(0)
})
