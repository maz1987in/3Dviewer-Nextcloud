/**
 * Print check's state: what it draws (always in the scene, never in the model), what it
 * measures, and that it lets go of everything when it closes or the model changes.
 */
import { setCutPlanes } from '../../../src/utils/cutPlanes.js'
import * as THREE from 'three'
import { isRef, ref, nextTick } from 'vue'
import { usePrintCheck } from '../../../src/composables/usePrintCheck.js'
import { openSurfaceSession, analyzeParts, measureThickness, repairParts } from '../../../src/printCheck/printCheckClient.js'
import { measureSurface } from '../../../src/printCheck/surfaceMeasures.js'
import { bestSide } from '../../../src/printCheck/bestSide.js'
import { loadPrintCheckSettings, savePrintCheckSettings, flushPrintCheckSettings } from '../../../src/printCheck/printCheckSettings.js'
import { PRINT_CHECK_DEFAULTS } from '../../../src/printCheck/printers.js'
import { ownTransformOf } from '../../../src/utils/viewerTransforms.js'

jest.mock('../../../src/printCheck/printCheckClient.js', () => ({ openSurfaceSession: jest.fn(), analyzeParts: jest.fn(), measureThickness: jest.fn(), repairParts: jest.fn() }))

// The worker's session, answered on the page with the worker's own measurements; and the
// mesh analysis, which runs in a worker of its own, as `analyze(parts, scales)`
const checkClosed = jest.fn()
const analyze = jest.fn()
const closeSession = jest.fn()
const measureRequests = []
jest.mock('../../../src/printCheck/printCheckSettings.js', () => ({
	loadPrintCheckSettings: jest.fn(),
	savePrintCheckSettings: jest.fn(() => Promise.resolve()),
	flushPrintCheckSettings: jest.fn(() => Promise.resolve()),
	sanitizePrintCheckSettings: jest.requireActual('../../../src/printCheck/printCheckSettings.js').sanitizePrintCheckSettings,
}))

const CLOSED = { boundaryEdges: 0, nonManifoldEdges: 0, closed: true }
// What the worker's mesh analysis answers for a part with nothing wrong
const CLEAN = {
	triangles: 12, vertices: 36, joinableVertices: 28, nearVertices: 0, degenerateFaces: 0, duplicateFaces: 0, openEdges: 0,
	holes: { count: 0, fillable: 0, tooLarge: 0, complex: 0 }, nonManifoldEdges: 0, flippedFaces: 0, twistedEdges: 0,
	insideOutParts: 0, parts: 1, closed: true, volume: 1000, area: 600, tolerance: 1e-4, fixable: false,
}
const OPEN = { boundaryEdges: 4, nonManifoldEdges: 0, closed: false }

/** A deferred promise, to hold a worker call open. */
function deferred() {
	let resolve
	let reject
	const promise = new Promise((res, rej) => { resolve = res; reject = rej })
	return { promise, resolve, reject }
}

/** A 10 mm cube resting on y = 0, in a scene, with a camera and orbit controls. */
function setup({ filename = 'cube.stl', size = 10, fileId = 1, mmPerUnit = () => 1, renderer = null, repairExport = null } = {}) {
	const cameras = { current: null }
	const scene = new THREE.Scene()
	const root = new THREE.Group()
	const geometry = new THREE.BoxGeometry(size, size, size)
	geometry.translate(0, size / 2, 0)
	const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial())
	root.add(mesh)
	scene.add(root)
	root.updateMatrixWorld(true)
	const camera = new THREE.PerspectiveCamera()
	camera.position.set(30, 30, 30)
	cameras.current = camera
	const controls = {
		target: new THREE.Vector3(),
		_quat: new THREE.Quaternion(),
		_quatInverse: new THREE.Quaternion(),
		update: jest.fn(),
	}
	const modelRoot = ref(root)
	const printCheck = usePrintCheck({
		scene: () => scene,
		modelRoot,
		camera: () => cameras.current,
		controls: () => controls,
		mmPerUnit,
		filename: () => filename,
		fileId: () => (isRef(fileId) ? fileId.value : fileId),
		renderer: () => renderer,
		repairExport,
	})
	return { scene, root, mesh, camera, cameras, controls, modelRoot, printCheck }
}

/** Every object in the scene that is not part of the model. */
function overlays(scene, root) {
	return scene.children.filter((child) => child !== root)
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
// For a test on fake timers: let the session's answers in
const settle = async () => {
	for (let i = 0; i < 5; i++) {
		await Promise.resolve()
	}
}

beforeEach(() => {
	jest.clearAllMocks()
	loadPrintCheckSettings.mockReturnValue({ ...PRINT_CHECK_DEFAULTS, custom: { ...PRINT_CHECK_DEFAULTS.custom } })
	checkClosed.mockResolvedValue([CLOSED])
	analyze.mockResolvedValue([CLEAN])
	measureRequests.length = 0
	openSurfaceSession.mockImplementation((parts) => ({
		measure: (request) => {
			measureRequests.push(request)
			return Promise.resolve(measureSurface(parts, request))
		},
		checkClosed: () => checkClosed(parts),
		bestSide: (request) => Promise.resolve(bestSide(parts, request)),
		close: closeSession,
	}))
	analyzeParts.mockImplementation((parts, { scales }) => analyze(parts, scales))
})

test('open adds overlays to the scene, none under the model root', async () => {
	const { scene, root, printCheck } = setup()
	printCheck.open()
	await flush()

	expect(printCheck.active.value).toBe(true)
	const added = overlays(scene, root)
	expect(added.length).toBeGreaterThanOrEqual(3) // box, bed, overhang overlay
	expect(added.every((object) => object.userData.viewerOverlay)).toBe(true)
	let underRoot = 0
	root.traverse((child) => { if (child.userData.viewerOverlay) underRoot++ })
	expect(underRoot).toBe(0)
	expect(printCheck.fit.value.fits).toBe(true)
	expect(printCheck.overhang.value.share).toBe(0)

	printCheck.close()
	expect(overlays(scene, root)).toEqual([])
	expect(printCheck.active.value).toBe(false)
})

test("a cube that doesn't fit turns the box red", async () => {
	const { scene, root, printCheck } = setup({ size: 20 })
	printCheck.open()
	printCheck.setPrinter('custom')
	printCheck.setCustom({ width: 10, depth: 10, height: 10 })
	await flush()

	expect(printCheck.fit.value.fits).toBe(false)
	expect(printCheck.fit.value.over.width).toBeCloseTo(10, 6)
	const box = overlays(scene, root).find((object) => object.isLineSegments)
	expect(box.material.uniforms.uColor.value.getHex()).toBe(0xe53935)
	expect(savePrintCheckSettings).toHaveBeenCalled()
})

test('z-up changes camera.up and close restores it', () => {
	const { camera, controls, printCheck } = setup()
	printCheck.open()
	printCheck.setUp('z')
	expect(camera.up.toArray()).toEqual([0, 0, 1])
	const expected = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0))
	expect(controls._quat.angleTo(expected)).toBeLessThan(1e-6)

	printCheck.close()
	expect(camera.up.toArray()).toEqual([0, 1, 0])
	expect(controls._quat.angleTo(new THREE.Quaternion())).toBeLessThan(1e-6)
})

test('the up choice is remembered per file for the session', () => {
	const first = setup({ fileId: 7 })
	first.printCheck.open()
	first.printCheck.setUp('z')
	first.printCheck.close()

	const again = setup({ fileId: 7 })
	again.printCheck.open()
	expect(again.printCheck.up.value).toBe('z')
	again.printCheck.close()

	const other = setup({ fileId: 8 })
	other.printCheck.open()
	expect(other.printCheck.up.value).toBe('y')
})

test('estimate waits for the closed check', async () => {
	const check = deferred()
	checkClosed.mockReturnValue(check.promise)
	const { printCheck } = setup()
	printCheck.open()

	expect(printCheck.closed.value).toBe('checking')
	expect(printCheck.estimate.value).toBeNull()
	check.resolve([CLOSED])
	await flush()

	expect(printCheck.closed.value).toBe('closed')
	// A 10 mm cube at the default 20% PLA
	expect(printCheck.estimate.value.grams).toBeCloseTo(0.96224, 4)
})

test('open model gives no estimate and counts open parts', async () => {
	checkClosed.mockResolvedValue([OPEN])
	const { printCheck } = setup()
	printCheck.open()
	await flush()

	expect(printCheck.closed.value).toBe('open')
	expect(printCheck.openParts.value).toBe(1)
	expect(printCheck.estimate.value).toBeNull()
})

test('switching model ends the worker and its running check', async () => {
	const check = deferred()
	checkClosed.mockReturnValue(check.promise)
	const { scene, root, modelRoot, printCheck } = setup()
	printCheck.open()

	modelRoot.value = new THREE.Group()
	await nextTick()

	expect(closeSession).toHaveBeenCalledTimes(1)
	expect(overlays(scene, root)).toEqual([])
	expect(printCheck.active.value).toBe(false)
	expect(printCheck.closed.value).toBeNull()
})

test('a late worker result after close is ignored', async () => {
	const check = deferred()
	checkClosed.mockReturnValue(check.promise)
	const { printCheck } = setup()
	printCheck.open()
	printCheck.close()

	check.resolve([CLOSED])
	await flush()

	expect(printCheck.closed.value).toBeNull()
	expect(printCheck.estimate.value).toBeNull()
})

test('refits and re-estimates when the unit changes', async () => {
	const unit = ref(1)
	const { printCheck } = setup({ mmPerUnit: unit })
	printCheck.open()
	await flush()
	expect(printCheck.fit.value.size.width).toBeCloseTo(10, 6)
	const grams = printCheck.estimate.value.grams

	unit.value = 25.4
	printCheck.unitChanged()

	expect(printCheck.fit.value.size.width).toBeCloseTo(254, 6)
	expect(printCheck.estimate.value.grams).toBeGreaterThan(grams * 1000)
})

test('gizmo change recomputes the fit, debounced', async () => {
	jest.useFakeTimers()
	const { root, printCheck } = setup()
	printCheck.open()
	await settle()
	expect(printCheck.fit.value.size.width).toBeCloseTo(10, 6)

	root.scale.setScalar(3)
	printCheck.modelMoved()
	printCheck.modelMoved()
	await settle()
	expect(printCheck.fit.value.size.width).toBeCloseTo(10, 6)
	jest.advanceTimersByTime(200)
	await settle()
	expect(printCheck.fit.value.size.width).toBeCloseTo(30, 6)
	expect(measureRequests).toHaveLength(2)
	jest.useRealTimers()
})

test('gcode shows only the slicer summary', () => {
	const { root, scene, printCheck } = setup({ filename: 'print.gcode' })
	root.userData.slicerSummary = { slicer: 'Cura 5.7.1', printSeconds: 3723, filamentMm: 1520.35, filamentGrams: null }
	printCheck.open()

	expect(printCheck.kind.value).toBe('gcode')
	expect(printCheck.slicerSummary.value.printSeconds).toBe(3723)
	expect(overlays(scene, root)).toEqual([])
	expect(checkClosed).not.toHaveBeenCalled()
})

test('thickness: a run colours, measures and reports the thin share', async () => {
	const { scene, root, printCheck } = setup({ size: 0.5 })
	const triangles = 12
	measureThickness.mockImplementation((parts, { onProgress }) => {
		onProgress(1, 1)
		return Promise.resolve([{ thickness: new Float32Array(24).fill(0.5), triangleThickness: new Float32Array(triangles).fill(0.5), sampled: false }])
	})
	printCheck.open()
	await flush()
	const before = overlays(scene, root).length

	await printCheck.runThickness()

	expect(printCheck.thickness.value.state).toBe('done')
	expect(printCheck.thickness.value.share).toBeCloseTo(1, 9)
	expect(printCheck.thickness.value.sampled).toBe(false)
	expect(overlays(scene, root).length).toBe(before + 1)
	const hit = { object: root.children[0], faceIndex: 3 }
	expect(printCheck.thicknessAt(hit)).toBeCloseTo(0.5, 9)
})

test('thickness: cancel stops the run', async () => {
	let signal
	measureThickness.mockImplementation((parts, options) => {
		signal = options.signal
		return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))))
	})
	const { printCheck } = setup()
	printCheck.open()
	const running = printCheck.runThickness()
	expect(printCheck.thickness.value.state).toBe('running')

	printCheck.cancelThickness()
	await running

	expect(signal.aborted).toBe(true)
	expect(printCheck.thickness.value.state).toBe('cancelled')
})

test('thickness on an open model carries the warning', async () => {
	checkClosed.mockResolvedValue([OPEN])
	measureThickness.mockResolvedValue([{ thickness: new Float32Array(24).fill(10), triangleThickness: new Float32Array(12).fill(10), sampled: true }])
	const { printCheck } = setup()
	printCheck.open()
	await flush()
	await printCheck.runThickness()
	expect(printCheck.thickness.value.warnOpen).toBe(true)
	expect(printCheck.thickness.value.sampled).toBe(true)
	expect(printCheck.thickness.value.share).toBe(0)
})

test('a model that moved is noticed on the next frame, whatever moved it', async () => {
	jest.useFakeTimers()
	const { root, printCheck } = setup()
	printCheck.open()
	printCheck.onFrame()
	root.scale.setScalar(2)
	root.updateMatrixWorld(true)
	printCheck.onFrame()
	jest.advanceTimersByTime(200)
	await settle()
	expect(printCheck.fit.value.size.width).toBeCloseTo(20, 6)
	jest.useRealTimers()
})

test('the thickness colours are cut by the renderer\'s own clipping planes', async () => {
	const { scene, root, printCheck } = setup({ size: 0.5 })
	measureThickness.mockResolvedValue([{ thickness: new Float32Array(24).fill(0.5), triangleThickness: new Float32Array(12).fill(0.5), sampled: false }])
	printCheck.open()
	await flush()
	const before = new Set(overlays(scene, root))
	await printCheck.runThickness()
	const added = overlays(scene, root).filter((object) => !before.has(object))
	expect(added).toHaveLength(1)
	expect(added[0].material.clipping).toBe(true)
})

test('typed values are kept in range, on screen and when saved', () => {
	const { printCheck } = setup()
	printCheck.open()
	printCheck.setMinThickness(0)
	expect(printCheck.settings.value.minThickness).toBe(0.1)
	printCheck.setInfill(500)
	expect(printCheck.settings.value.infill).toBe(100)
	printCheck.setCustom({ width: Number.NaN })
	expect(printCheck.settings.value.custom.width).toBe(PRINT_CHECK_DEFAULTS.custom.width)
	const saved = savePrintCheckSettings.mock.calls.at(-1)[0]
	expect(saved.minThickness).toBe(0.1)
	expect(saved.infill).toBe(100)
})

test('z up follows a projection toggle, and close puts both cameras back', () => {
	const { camera, cameras, printCheck } = setup()
	printCheck.open()
	printCheck.setUp('z')
	const other = new THREE.OrthographicCamera()
	cameras.current = other
	printCheck.onFrame()
	expect(other.up.toArray()).toEqual([0, 0, 1])
	expect(camera.up.toArray()).toEqual([0, 1, 0])

	printCheck.close()
	expect(other.up.toArray()).toEqual([0, 1, 0])
	expect(camera.up.toArray()).toEqual([0, 1, 0])
})

test('close puts the turned camera back even when the projection changed since the last frame', () => {
	const { camera, cameras, printCheck } = setup()
	printCheck.open()
	printCheck.setUp('z')
	cameras.current = new THREE.OrthographicCamera()
	printCheck.close()
	expect(camera.up.toArray()).toEqual([0, 1, 0])
	expect(cameras.current.up.toArray()).toEqual([0, 1, 0])
})

test('where no wall was met, the colour data holds a large finite value, never Infinity', async () => {
	const { scene, root, printCheck } = setup({ size: 0.5 })
	const perVertex = new Float32Array(24).fill(0.5)
	perVertex[3] = Infinity
	measureThickness.mockResolvedValue([{ thickness: perVertex, triangleThickness: new Float32Array(12).fill(0.5), sampled: false }])
	printCheck.open()
	await flush()
	const before = new Set(overlays(scene, root))
	await printCheck.runThickness()
	const [overlay] = overlays(scene, root).filter((object) => !before.has(object))
	const values = [...overlay.geometry.attributes.thickness.array]
	expect(values.every(Number.isFinite)).toBe(true)
	expect(values[3]).toBeGreaterThan(1e20)
})

test('closing the viewer sends a settings change still waiting to be saved', () => {
	const { printCheck } = setup()
	printCheck.open()
	printCheck.setInfill(40)
	printCheck.dispose()
	expect(flushPrintCheckSettings).toHaveBeenCalled()
})

describe('nothing per vertex on the page', () => {
	/** What Print check draws, visible or not. */
	const drawn = (scene, root) => overlays(scene, root).map((object) => object.visible)

	test('the card has its state at once; the fit and overhangs come from the worker', async () => {
		const { printCheck } = setup()
		printCheck.open()

		expect(printCheck.active.value).toBe(true)
		expect(printCheck.fit.value).toBeNull()
		expect(printCheck.overhang.value).toBeNull()
		expect(openSurfaceSession).toHaveBeenCalledTimes(1)
		expect(measureRequests).toHaveLength(1)
		await flush()
		expect(printCheck.fit.value.size.width).toBeCloseTo(10, 6)
		expect(printCheck.overhang.value.share).toBe(0)
	})

	test('the build volume and shading stay hidden until their shaders are compiled', async () => {
		jest.useFakeTimers()
		// No KHR_parallel_shader_compile: compiled, then given time
		const renderer = { compile: jest.fn(), extensions: { has: () => false } }
		const { scene, root, printCheck } = setup({ renderer })
		printCheck.open()
		await settle()

		expect(printCheck.fit.value).not.toBeNull()
		expect(drawn(scene, root)).toEqual([false, false, false])
		// The box, the bed and the overhang overlay share one material: the box and the bed one
		// shader, compiled once, and the overlay another, as its geometry has normals
		expect(renderer.compile).toHaveBeenCalledTimes(2)
		expect(renderer.compile.mock.calls.map(([object]) => Boolean(object.geometry.attributes.normal))).toEqual([false, true])
		printCheck.onFrame()
		expect(drawn(scene, root)).toEqual([false, false, false])

		jest.advanceTimersByTime(1500)
		await settle()
		printCheck.onFrame()
		expect(drawn(scene, root)).toEqual([true, true, true])
		printCheck.close()
		jest.useRealTimers()
	})

	test('with KHR_parallel_shader_compile they show when the driver says the shaders are ready', async () => {
		const ready = deferred()
		const renderer = { compile: jest.fn(), compileAsync: jest.fn(() => ready.promise), extensions: { has: (name) => name === 'KHR_parallel_shader_compile' } }
		const { scene, root, printCheck } = setup({ renderer })
		printCheck.open()
		await flush()
		expect(drawn(scene, root)).toEqual([false, false, false])
		expect(renderer.compile).not.toHaveBeenCalled()

		ready.resolve()
		await flush()
		expect(drawn(scene, root)).toEqual([true, true, true])
	})

	test('closing while the worker measures leaves nothing behind, and its late answer is dropped', async () => {
		const answer = deferred()
		openSurfaceSession.mockImplementation(() => ({ measure: () => answer.promise, checkClosed: () => new Promise(() => {}), analyze: () => new Promise(() => {}), close: closeSession }))
		const { scene, root, printCheck } = setup()
		printCheck.open()
		expect(overlays(scene, root)).toHaveLength(3)

		printCheck.close()
		expect(closeSession).toHaveBeenCalledTimes(1)
		expect(overlays(scene, root)).toEqual([])

		answer.resolve({ extent: { min: [0, 0, 0], max: [1, 1, 1] }, overhangArea: 1, totalArea: 2, volume: 1, area: 6 })
		await flush()
		expect(printCheck.fit.value).toBeNull()
		expect(printCheck.overhang.value).toBeNull()
		expect(overlays(scene, root)).toEqual([])
	})

	test('only the latest of several measurements counts', async () => {
		const answers = []
		openSurfaceSession.mockImplementation(() => ({
			measure: () => new Promise((resolve) => answers.push(resolve)),
			checkClosed: () => Promise.resolve([CLOSED]),
			analyze: () => Promise.resolve([CLEAN]),
			close: closeSession,
		}))
		const { printCheck } = setup({ fileId: 42 })
		printCheck.open()
		printCheck.setUp('z')
		answers[1]({ extent: { min: [0, 0, 0], max: [3, 3, 3] }, overhangArea: 0, totalArea: 1, volume: 1, area: 6 })
		await flush()
		answers[0]({ extent: { min: [0, 0, 0], max: [1, 1, 1] }, overhangArea: 0, totalArea: 1, volume: 1, area: 6 })
		await flush()
		expect(printCheck.fit.value.size.width).toBe(3)
	})

	test('a worker that cannot measure says so', async () => {
		openSurfaceSession.mockImplementation(() => ({ measure: () => Promise.reject(new Error('out of memory')), checkClosed: () => Promise.resolve([CLOSED]), analyze: () => Promise.resolve([CLEAN]), close: closeSession }))
		const { printCheck } = setup()
		printCheck.open()
		await flush()
		expect(printCheck.measureFailed.value).toBe(true)
		expect(printCheck.fit.value).toBeNull()
	})

	test('Z up is measured along Z, and the Y-up numbers are not shown meanwhile', async () => {
		// A file of its own: the up axis is remembered per file
		const { printCheck } = setup({ fileId: 41 })
		printCheck.open()
		await flush()
		printCheck.setUp('z')
		expect(printCheck.fit.value).toBeNull()
		expect(printCheck.overhang.value).toBeNull()
		expect(measureRequests.at(-1).axes.up).toEqual([0, 0, 1])
		await flush()
		expect(printCheck.fit.value.size.height).toBeCloseTo(10, 6)
	})

	test('a new angle is measured after the slider settles; a new printer needs no measuring', async () => {
		jest.useFakeTimers()
		const { printCheck } = setup()
		printCheck.open()
		await settle()
		printCheck.setPrinter('custom')
		expect(measureRequests).toHaveLength(1)

		printCheck.setOverhangAngle(30)
		printCheck.setOverhangAngle(31)
		expect(measureRequests).toHaveLength(1)
		jest.advanceTimersByTime(200)
		expect(measureRequests).toHaveLength(2)
		expect(measureRequests[1].thresholdDeg).toBe(31)
		jest.useRealTimers()
	})

	test('the estimate follows the model when it is scaled', async () => {
		jest.useFakeTimers()
		const { root, printCheck } = setup()
		printCheck.open()
		await settle()
		const grams = printCheck.estimate.value.grams
		root.scale.setScalar(2)
		printCheck.modelMoved()
		jest.advanceTimersByTime(200)
		await settle()
		expect(printCheck.estimate.value.grams).toBeGreaterThan(grams * 4)
		jest.useRealTimers()
	})
})

describe('mesh problems and repair', () => {
	const { analyzeMesh } = jest.requireActual('../../../src/printCheck/meshAnalysis.js')
	const { repairMesh } = jest.requireActual('../../../src/printCheck/meshRepair.js')
	const { edgeReport } = jest.requireActual('../../../src/printCheck/closedMesh.js')

	/** The worker's analysis and repair, run here on the same plain modules. */
	function useRealMeshWork() {
		analyze.mockImplementation((parts, scales) => Promise.resolve(parts.map((part, i) => analyzeMesh({ positions: part.positions, index: part.index, millimetresPerUnit: scales[i] }))))
		repairParts.mockImplementation((parts, { millimetresPerUnit, onProgress }) => {
			onProgress?.(1, 2)
			return Promise.resolve(parts.map((part) => {
				const result = repairMesh({ positions: part.positions, index: part.index, millimetresPerUnit })
				return { ...result, closedReport: edgeReport({ positions: result.positions, index: result.index }) }
			}))
		})
	}

	/** The test cube with its -z face (the last two triangles) left out. */
	function setupOpenCube(options) {
		const result = setup(options)
		const geometry = result.mesh.geometry
		geometry.setIndex(Array.from(geometry.index.array).slice(0, -6))
		return result
	}

	test('the analysis is asked for with the millimetres in a unit of each part, and its counts are kept', async () => {
		useRealMeshWork()
		const { printCheck } = setup({ mmPerUnit: () => 25.4 })
		expect(printCheck.problems.value.state).toBe('idle')
		printCheck.open()
		// Started once the closed check answers
		expect(printCheck.problems.value.state).toBe('waiting')
		await flush()
		expect(analyze.mock.calls[0][1]).toEqual([25.4])
		expect(printCheck.problems.value.state).toBe('done')
		expect(printCheck.problems.value.report).toMatchObject({ closed: true, fixable: false, holes: { count: 0 } })
	})

	test('an analysis that fails says so, and one cut short by closing says nothing', async () => {
		analyze.mockRejectedValue(new Error('out of memory'))
		const { printCheck } = setup()
		printCheck.open()
		await flush()
		expect(printCheck.problems.value).toEqual({ state: 'error', report: null })

		analyze.mockRejectedValue(new DOMException('cancelled', 'AbortError'))
		const second = setup().printCheck
		second.open()
		await flush()
		expect(second.problems.value.state).toBe('checking')
	})

	test('a model with nothing to fix has nothing to repair', async () => {
		useRealMeshWork()
		const { printCheck } = setup()
		printCheck.open()
		await flush()
		await printCheck.runRepair()
		expect(repairParts).not.toHaveBeenCalled()
		expect(printCheck.repair.value.state).toBe('idle')
	})

	test('a repair fills the hole, re-checks the result, and the card shows the new state', async () => {
		useRealMeshWork()
		checkClosed.mockResolvedValue([OPEN])
		const { scene, root, printCheck } = setupOpenCube()
		printCheck.open()
		await flush()
		expect(printCheck.problems.value.report).toMatchObject({ fixable: true, holes: { count: 1, fillable: 1 } })
		expect(printCheck.closed.value).toBe('open')
		expect(printCheck.estimate.value).toBeNull()
		const before = overlays(scene, root).length

		await printCheck.runRepair()
		await flush()

		expect(repairParts.mock.calls[0][1].millimetresPerUnit).toBe(1)
		const repair = printCheck.repair.value
		expect(repair.state).toBe('done')
		expect(repair.summary).toMatchObject({ filledHoles: 1, addedFaces: 2 })
		expect(repair.after).toMatchObject({ closed: true, openEdges: 0 })
		// The closed check ran on the repaired meshes, so the card says closed and the estimate is there
		expect(printCheck.closed.value).toBe('closed')
		expect(printCheck.openParts.value).toBe(0)
		expect(printCheck.estimate.value.grams).toBeGreaterThan(0)
		// What was added is drawn over the model, beside it in the scene and never under it
		const added = overlays(scene, root).slice(before)
		expect(added).toHaveLength(1)
		expect(added[0].userData.viewerOverlay).toBe(true)
		expect(added[0].geometry.attributes.position.count).toBe(6)
		expect(added[0].visible).toBe(true)
		let underRoot = 0
		root.traverse((child) => { if (child.userData.viewerOverlay) underRoot++ })
		expect(underRoot).toBe(0)
		// And the model itself is as it was loaded
		expect(root.children[0].geometry.index.count).toBe(30)
	})

	test('the repaired model is written as an STL of its real size, ready to save or download', async () => {
		useRealMeshWork()
		checkClosed.mockResolvedValue([OPEN])
		const { printCheck } = setupOpenCube({ size: 20, fileId: 720 })
		printCheck.open()
		await flush()
		expect(await printCheck.buildRepairedFile('stl')).toBeNull()
		await printCheck.runRepair()

		const file = await printCheck.buildRepairedFile('stl')
		expect(file.extension).toBe('stl')
		// 12 triangles of 50 bytes after an 84-byte header
		expect(file.blob.size).toBe(84 + 12 * 50)
		const bytes = new Uint8Array(await new Promise((resolve) => {
			const reader = new FileReader()
			reader.onload = () => resolve(reader.result)
			reader.readAsArrayBuffer(file.blob)
		}))
		const view = new DataView(bytes.buffer)
		expect(view.getUint32(80, true)).toBe(12)
		let largest = 0
		for (let t = 0; t < 12; t++) {
			for (let k = 0; k < 9; k++) {
				largest = Math.max(largest, Math.abs(view.getFloat32(84 + t * 50 + 12 + k * 4, true)))
			}
		}
		// A 20 mm cube resting on y = 0, centred: the real size, not a unit cube
		expect(largest).toBeCloseTo(20, 4)
		// Standing on the bed as a slicer has it: its height along z, from 0 to 20
		const heights = []
		for (let t = 0; t < 12; t++) {
			for (let k = 0; k < 3; k++) {
				heights.push(view.getFloat32(84 + t * 50 + 12 + k * 12 + 8, true))
			}
		}
		expect(Math.min(...heights)).toBeCloseTo(0, 4)
		expect(Math.max(...heights)).toBeCloseTo(20, 4)
	})

	test('the 3MF carries the unit', async () => {
		useRealMeshWork()
		checkClosed.mockResolvedValue([OPEN])
		const { printCheck } = setupOpenCube({ mmPerUnit: () => 1000 })
		printCheck.open()
		await flush()
		await printCheck.runRepair()
		expect(repairParts.mock.calls[0][1].millimetresPerUnit).toBe(1000)
		const file = await printCheck.buildRepairedFile('3mf')
		expect(file.extension).toBe('3mf')
		expect(file.blob.size).toBeGreaterThan(100)
	})

	test('undo puts back what the card showed before, and the overlay goes', async () => {
		useRealMeshWork()
		checkClosed.mockResolvedValue([OPEN])
		const { scene, root, printCheck } = setupOpenCube()
		printCheck.open()
		await flush()
		const before = overlays(scene, root).length
		await printCheck.runRepair()
		await flush()
		expect(overlays(scene, root).length).toBe(before + 1)

		printCheck.undoRepair()

		expect(printCheck.repair.value.state).toBe('idle')
		expect(printCheck.closed.value).toBe('open')
		expect(printCheck.openParts.value).toBe(1)
		expect(printCheck.estimate.value).toBeNull()
		expect(overlays(scene, root).length).toBe(before)
		expect(await printCheck.buildRepairedFile('stl')).toBeNull()
		// And it can be done again
		await printCheck.runRepair()
		expect(printCheck.repair.value.state).toBe('done')
	})

	test('the faces a repair added can be hidden and shown', async () => {
		useRealMeshWork()
		const { scene, root, printCheck } = setupOpenCube()
		printCheck.open()
		await flush()
		await printCheck.runRepair()
		await flush()
		const overlay = overlays(scene, root).find((object) => object.name === 'Print check repair')
		printCheck.setRepairHighlight(false)
		expect(overlay.visible).toBe(false)
		expect(printCheck.repair.value.highlight).toBe(false)
		printCheck.setRepairHighlight(true)
		expect(overlay.visible).toBe(true)
	})

	test('cancel stops a repair, which can be started again', async () => {
		useRealMeshWork()
		let signal
		repairParts.mockImplementationOnce((parts, options) => {
			signal = options.signal
			return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))))
		})
		const { printCheck } = setupOpenCube()
		printCheck.open()
		await flush()
		const running = printCheck.runRepair()
		expect(printCheck.repair.value.state).toBe('running')
		// Asking again while it runs starts nothing more
		printCheck.runRepair()
		expect(repairParts).toHaveBeenCalledTimes(1)

		printCheck.cancelRepair()
		await running
		expect(signal.aborted).toBe(true)
		expect(printCheck.repair.value.state).toBe('cancelled')

		await printCheck.runRepair()
		expect(printCheck.repair.value.state).toBe('done')
	})

	test('progress is kept while it runs', async () => {
		useRealMeshWork()
		const answer = deferred()
		repairParts.mockImplementationOnce((parts, options) => {
			options.onProgress(250, 1000)
			return answer.promise
		})
		const { printCheck } = setupOpenCube()
		printCheck.open()
		await flush()
		const running = printCheck.runRepair()
		expect(printCheck.repair.value.progress).toBeCloseTo(0.25, 9)
		answer.reject(new DOMException('x', 'AbortError'))
		await running
	})

	test('a repair that fails says so', async () => {
		useRealMeshWork()
		repairParts.mockRejectedValueOnce(new Error('out of memory'))
		const { printCheck } = setupOpenCube()
		printCheck.open()
		await flush()
		await printCheck.runRepair()
		expect(printCheck.repair.value.state).toBe('error')
	})

	test('moving the model drops the repair, as the repaired meshes are where it was', async () => {
		useRealMeshWork()
		const { root, scene, printCheck } = setupOpenCube()
		printCheck.open()
		await flush()
		await printCheck.runRepair()
		expect(printCheck.repair.value.state).toBe('done')

		root.position.x = 5
		root.updateMatrixWorld(true)
		printCheck.onFrame()

		expect(printCheck.repair.value.state).toBe('idle')
		expect(overlays(scene, root).some((object) => object.name === 'Print check repair')).toBe(false)
	})

	test('a model moved while the repair ran is not repaired where it no longer is', async () => {
		useRealMeshWork()
		const answer = deferred()
		repairParts.mockImplementationOnce(() => answer.promise)
		const { root, printCheck } = setupOpenCube()
		printCheck.open()
		await flush()
		const running = printCheck.runRepair()
		root.position.x = 5
		root.updateMatrixWorld(true)
		answer.resolve([])
		await running
		expect(printCheck.repair.value.state).toBe('idle')
	})

	test('closing lets go of the repaired meshes and the overlay, and ends a repair still running', async () => {
		useRealMeshWork()
		const { scene, root, printCheck } = setupOpenCube()
		printCheck.open()
		await flush()
		await printCheck.runRepair()
		printCheck.close()
		expect(overlays(scene, root)).toEqual([])
		expect(printCheck.repair.value.state).toBe('idle')
		expect(printCheck.problems.value.state).toBe('idle')
		expect(await printCheck.buildRepairedFile('stl')).toBeNull()

		let signal
		repairParts.mockImplementationOnce((parts, options) => {
			signal = options.signal
			return new Promise(() => {})
		})
		printCheck.open()
		await flush()
		printCheck.runRepair()
		printCheck.close()
		expect(signal.aborted).toBe(true)
	})
})

describe('handing over the repaired file', () => {
	const { analyzeMesh } = jest.requireActual('../../../src/printCheck/meshAnalysis.js')
	const { repairMesh } = jest.requireActual('../../../src/printCheck/meshRepair.js')
	const { edgeReport } = jest.requireActual('../../../src/printCheck/closedMesh.js')

	function useRealMeshWork() {
		analyze.mockImplementation((parts, scales) => Promise.resolve(parts.map((part, i) => analyzeMesh({ positions: part.positions, index: part.index, millimetresPerUnit: scales[i] }))))
		repairParts.mockImplementation((parts, { millimetresPerUnit }) => Promise.resolve(parts.map((part) => {
			const result = repairMesh({ positions: part.positions, index: part.index, millimetresPerUnit })
			return { ...result, closedReport: edgeReport({ positions: result.positions, index: result.index }) }
		})))
	}

	/** An open cube, with the export context the viewer gives. */
	function setupExport({ canSave = true, downloadOff = false } = {}) {
		const context = { canSave, downloadOff, userId: 'alice', folder: '/models', modelName: 'cube.stl', notify: jest.fn(), download: jest.fn() }
		const result = setup({ repairExport: () => context })
		const geometry = result.mesh.geometry
		geometry.setIndex(Array.from(geometry.index.array).slice(0, -6))
		return { ...result, context }
	}

	test('is offered nothing before there is a repaired model', async () => {
		useRealMeshWork()
		const { printCheck, context } = setupExport()
		printCheck.open()
		await flush()
		await printCheck.repairAction('download', 'stl')
		expect(context.download).not.toHaveBeenCalled()
		expect(context.notify).not.toHaveBeenCalled()
	})

	test('downloads the repaired STL, and is busy meanwhile', async () => {
		useRealMeshWork()
		const { printCheck, context } = setupExport()
		printCheck.open()
		await flush()
		await printCheck.runRepair()
		expect(printCheck.repair.value.busy).toBe(false)

		const exporting = printCheck.repairAction('download', 'stl')
		expect(printCheck.repair.value.busy).toBe(true)
		// A second press while it is made does nothing more
		printCheck.repairAction('download', 'stl')
		await exporting

		expect(printCheck.repair.value.busy).toBe(false)
		expect(context.download).toHaveBeenCalledTimes(1)
		expect(context.download.mock.calls[0][1]).toBe('cube (repaired).stl')
		expect(context.download.mock.calls[0][0].size).toBe(84 + 12 * 50)
	})

	test('the card\'s events do the same', async () => {
		useRealMeshWork()
		const { printCheck, context } = setupExport()
		printCheck.open()
		await flush()
		printCheck.repairAction('run')
		await flush()
		await flush()
		expect(printCheck.repair.value.state).toBe('done')
		printCheck.repairAction('highlight', false)
		expect(printCheck.repair.value.highlight).toBe(false)
		await printCheck.repairAction('download', '3mf')
		expect(context.download.mock.calls[0][1]).toBe('cube (repaired).3mf')
		printCheck.repairAction('undo')
		expect(printCheck.repair.value.state).toBe('idle')
		expect(printCheck.repairAction('cancel')).toBeUndefined()
		expect(printCheck.repairAction('nonsense')).toBeUndefined()
	})

	test('a model shared without download gives no file, and the card is told', async () => {
		useRealMeshWork()
		const { printCheck, context } = setupExport({ canSave: false, downloadOff: true })
		printCheck.open()
		await flush()
		await printCheck.runRepair()
		expect(printCheck.repair.value.downloadOff).toBe(true)
		await printCheck.repairAction('download', 'stl')
		expect(context.download).not.toHaveBeenCalled()
	})

	test('saving is only for where Export may save, and the card is told', async () => {
		useRealMeshWork()
		const denied = setupExport({ canSave: false })
		denied.printCheck.open()
		await flush()
		await denied.printCheck.runRepair()
		expect(denied.printCheck.repair.value.canSave).toBe(false)
		await denied.printCheck.repairAction('save', 'stl')
		expect(denied.context.notify).not.toHaveBeenCalled()
		expect(denied.context.download).not.toHaveBeenCalled()

		const allowed = setupExport({ canSave: true })
		allowed.printCheck.open()
		await flush()
		expect(allowed.printCheck.repair.value.canSave).toBe(true)
	})
})

describe('when the mesh is checked for problems', () => {
	test('once for the model, whatever setting changes or wherever it moves', async () => {
		jest.useFakeTimers()
		const { root, printCheck } = setup()
		printCheck.open()
		await settle()
		expect(analyze).toHaveBeenCalledTimes(1)

		printCheck.setOverhangAngle(60)
		printCheck.setUp('z')
		printCheck.setPrinter('custom')
		printCheck.setInfill(30)
		printCheck.setMaterial('petg')
		printCheck.unitChanged()
		root.scale.setScalar(2)
		printCheck.modelMoved()
		jest.advanceTimersByTime(500)
		await settle()

		// The measurements were asked for again, the mesh analysis was not
		expect(measureRequests.length).toBeGreaterThan(2)
		expect(analyze).toHaveBeenCalledTimes(1)
		expect(printCheck.problems.value.state).toBe('done')
		jest.useRealTimers()
	})

	test('a large model is checked on opening too, once', async () => {
		const { mesh, printCheck } = setup()
		// 230 x 230 squares: 105,800 triangles
		mesh.geometry = new THREE.PlaneGeometry(10, 10, 230, 230)
		printCheck.open()
		await flush()
		expect(analyze).toHaveBeenCalledTimes(1)
		expect(analyze.mock.calls[0][0][0].index.length).toBe(105800 * 3)
		expect(printCheck.problems.value.state).toBe('done')
		printCheck.repairAction('check')
		expect(analyze).toHaveBeenCalledTimes(1)
	})

	test('starts once the closed check has answered, so the first measurements are never held up', async () => {
		const closedAnswer = deferred()
		checkClosed.mockReturnValue(closedAnswer.promise)
		const { printCheck } = setup()
		printCheck.open()
		await flush()
		expect(analyze).not.toHaveBeenCalled()
		expect(printCheck.problems.value.state).toBe('waiting')

		closedAnswer.resolve([CLOSED])
		await flush()
		expect(analyze).toHaveBeenCalledTimes(1)
		expect(printCheck.problems.value.state).toBe('done')
	})

	test('starts even when the closed check fails', async () => {
		checkClosed.mockRejectedValue(new Error('out of memory'))
		const { printCheck } = setup()
		printCheck.open()
		await flush()
		expect(analyze).toHaveBeenCalledTimes(1)
	})

	test('a measurement asked for while it runs is answered meanwhile', async () => {
		jest.useFakeTimers()
		analyze.mockReturnValue(new Promise(() => {}))
		const { printCheck } = setup()
		printCheck.open()
		await settle()
		expect(printCheck.problems.value.state).toBe('checking')
		const before = measureRequests.length

		printCheck.setOverhangAngle(60)
		jest.advanceTimersByTime(500)
		await settle()

		expect(measureRequests.length).toBe(before + 1)
		expect(printCheck.overhang.value).not.toBeNull()
		expect(printCheck.problems.value.state).toBe('checking')
		jest.useRealTimers()
	})

	test('closing Print check ends a check still running', async () => {
		analyze.mockReturnValue(new Promise(() => {}))
		const { printCheck } = setup()
		printCheck.open()
		await flush()
		const { signal } = analyzeParts.mock.calls[0][1]
		expect(signal.aborted).toBe(false)

		printCheck.close()
		expect(signal.aborted).toBe(true)
		expect(printCheck.problems.value.state).toBe('idle')
	})

	test('a check that failed can be asked for again, and one asked for after closing does nothing', async () => {
		analyze.mockRejectedValueOnce(new Error('out of memory'))
		const { printCheck } = setup()
		printCheck.open()
		await flush()
		expect(printCheck.problems.value.state).toBe('error')
		printCheck.repairAction('check')
		await flush()
		expect(printCheck.problems.value.state).toBe('done')
		printCheck.close()
		printCheck.repairAction('check')
		expect(printCheck.problems.value.state).toBe('idle')
	})
})

describe('laying the model on its best side', () => {
	/** A 2 × 40 × 40 plate stood on an edge, resting on y = 0 */
	const standingPlate = (mesh) => {
		const geometry = new THREE.BoxGeometry(2, 40, 40)
		geometry.translate(0, 20, 0)
		mesh.geometry = geometry
	}

	test('a plate stood on its edge is laid flat, on its floor, with an undo step', async () => {
		const { root, mesh, printCheck } = setup({ fileId: 950 })
		standingPlate(mesh)
		printCheck.open()
		await flush()

		await printCheck.layBestSide()

		const box = new THREE.Box3().setFromObject(root)
		expect(box.max.y - box.min.y).toBeCloseTo(2, 6)
		expect(box.min.y).toBeCloseTo(0, 6)
		expect(printCheck.canUndoLay.value).toBe(true)
		expect(printCheck.alreadyBest.value).toBe(false)
		expect(printCheck.findingBestSide.value).toBe(false)
		// The gizmo's placing, as a lay on a face records it
		expect(ownTransformOf(root).quaternion.equals(new THREE.Quaternion())).toBe(true)

		printCheck.undoLay()
		expect(new THREE.Box3().setFromObject(root).max.y).toBeCloseTo(40, 6)
	})

	test('a cube on a face is left where it is, and the card is told so until the model moves', async () => {
		const { root, printCheck } = setup({ fileId: 951 })
		printCheck.open()
		await flush()

		await printCheck.layBestSide()

		expect(root.quaternion.equals(new THREE.Quaternion())).toBe(true)
		expect(printCheck.alreadyBest.value).toBe(true)
		expect(printCheck.canUndoLay.value).toBe(false)

		root.rotation.x = 0.5
		root.updateMatrixWorld(true)
		printCheck.onFrame()
		expect(printCheck.alreadyBest.value).toBe(false)
	})

	test('while it works it is not asked again; an answer after closing, or after a move, lays nothing', async () => {
		const answer = deferred()
		const asked = jest.fn(() => answer.promise)
		openSurfaceSession.mockImplementation((parts) => ({
			measure: (request) => Promise.resolve(measureSurface(parts, request)),
			checkClosed: () => checkClosed(parts),
			bestSide: asked,
			close: closeSession,
		}))
		const { root, mesh, printCheck } = setup({ fileId: 952 })
		standingPlate(mesh)
		printCheck.open()
		await flush()

		const working = printCheck.layBestSide()
		expect(printCheck.findingBestSide.value).toBe(true)
		printCheck.layBestSide()
		expect(asked).toHaveBeenCalledTimes(1)

		printCheck.close()
		answer.resolve({ down: [1, 0, 0], better: true, overhangArea: 0, contactArea: 1600, totalArea: 3520, current: { overhangArea: 0, contactArea: 80 } })
		await working
		expect(root.quaternion.equals(new THREE.Quaternion())).toBe(true)
		expect(printCheck.findingBestSide.value).toBe(false)

		// Moved by the gizmo while the side was found: the side was for where it was
		const later = deferred()
		asked.mockImplementation(() => later.promise)
		printCheck.open()
		await flush()
		const again = printCheck.layBestSide()
		root.position.x += 5
		root.updateMatrixWorld(true)
		later.resolve({ down: [1, 0, 0], better: true, overhangArea: 0, contactArea: 1600, totalArea: 3520, current: { overhangArea: 0, contactArea: 80 } })
		await again
		expect(root.quaternion.equals(new THREE.Quaternion())).toBe(true)
		expect(printCheck.canUndoLay.value).toBe(false)
	})
})

describe('laying the model on its best side, when things change or fail', () => {
	const plate = (mesh) => {
		const geometry = new THREE.BoxGeometry(2, 40, 40)
		geometry.translate(0, 20, 0)
		mesh.geometry = geometry
	}
	const answer = { down: [1, 0, 0], better: true, overhangArea: 0, contactArea: 1600, totalArea: 3520, current: { overhangArea: 0, contactArea: 80 } }
	const withSearch = (bestSide) => openSurfaceSession.mockImplementation((parts) => ({
		measure: (request) => Promise.resolve(measureSurface(parts, request)),
		checkClosed: () => checkClosed(parts),
		bestSide,
		close: closeSession,
	}))

	test('an answer that comes after the way up changed lays nothing: it was best for the other way', async () => {
		const later = deferred()
		withSearch(() => later.promise)
		const { root, mesh, printCheck } = setup({ fileId: 960 })
		plate(mesh)
		printCheck.open()
		await flush()

		const working = printCheck.layBestSide()
		printCheck.setUp('z')
		later.resolve(answer)
		await working

		expect(root.quaternion.equals(new THREE.Quaternion())).toBe(true)
		expect(printCheck.canUndoLay.value).toBe(false)
		expect(printCheck.findingBestSide.value).toBe(false)
	})

	test('an answer that comes after the overhang angle changed lays nothing', async () => {
		const later = deferred()
		withSearch(() => later.promise)
		const { root, mesh, printCheck } = setup({ fileId: 961 })
		plate(mesh)
		printCheck.open()
		await flush()

		const working = printCheck.layBestSide()
		printCheck.setOverhangAngle(60)
		later.resolve(answer)
		await working

		expect(root.quaternion.equals(new THREE.Quaternion())).toBe(true)
		expect(printCheck.canUndoLay.value).toBe(false)
	})

	test('an answer that comes after the unit changed lays nothing', async () => {
		const later = deferred()
		withSearch(() => later.promise)
		let unit = 1
		const { root, mesh, printCheck } = setup({ fileId: 962, mmPerUnit: () => unit })
		plate(mesh)
		printCheck.open()
		await flush()

		const working = printCheck.layBestSide()
		unit = 25.4
		printCheck.unitChanged()
		later.resolve(answer)
		await working

		expect(root.quaternion.equals(new THREE.Quaternion())).toBe(true)
	})

	test('a search that fails says so, until the next press', async () => {
		const search = jest.fn(() => Promise.reject(new Error('out of memory')))
		withSearch(search)
		const { mesh, printCheck } = setup({ fileId: 963 })
		plate(mesh)
		printCheck.open()
		await flush()

		await printCheck.layBestSide()
		expect(printCheck.bestSideFailed.value).toBe(true)
		expect(printCheck.findingBestSide.value).toBe(false)

		search.mockImplementation(() => Promise.resolve(answer))
		const again = printCheck.layBestSide()
		expect(printCheck.bestSideFailed.value).toBe(false)
		await again
	})

	test('the failure is no longer said once the way up changes: it was for the other way', async () => {
		withSearch(() => Promise.reject(new Error('out of memory')))
		const { mesh, printCheck } = setup({ fileId: 965 })
		plate(mesh)
		printCheck.open()
		await flush()

		await printCheck.layBestSide()
		expect(printCheck.bestSideFailed.value).toBe(true)
		printCheck.setUp('z')
		expect(printCheck.bestSideFailed.value).toBe(false)
	})

	test('a search stopped by closing is not a failure', async () => {
		const later = deferred()
		withSearch(() => later.promise)
		const { mesh, printCheck } = setup({ fileId: 964 })
		plate(mesh)
		printCheck.open()
		await flush()

		const working = printCheck.layBestSide()
		printCheck.close()
		later.reject(new Error('worker ended'))
		await working
		expect(printCheck.bestSideFailed.value).toBe(false)
	})
})

describe('laying the model on a face', () => {
	// Each test opens a file of its own id: Print check remembers the up chosen for each file
	// Looking at the cube's +z face from in front of it
	const lookingAtFront = () => {
		const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
		camera.position.set(0, 5, 40)
		camera.lookAt(0, 5, 0)
		camera.updateMatrixWorld(true)
		return camera
	}
	const clickAt = (x, y) => ({
		target: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) },
		clientX: x,
		clientY: y,
	})
	const facing = (mesh, local) => {
		mesh.updateWorldMatrix(true, false)
		return local.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)).normalize()
	}

	test('asking for a face, a click on one lays the model on it and stops asking', async () => {
		const { root, mesh, printCheck } = setup({ fileId: 900 })
		printCheck.open()
		await flush()

		printCheck.setLaying(true)
		expect(printCheck.laying.value).toBe(true)
		expect(printCheck.layAt(clickAt(50, 50), lookingAtFront())).toBe(true)

		const front = facing(mesh, new THREE.Vector3(0, 0, 1))
		expect(front.y).toBeCloseTo(-1, 6)
		// Still standing on the floor it stood on
		const box = new THREE.Box3().setFromObject(root)
		expect(box.min.y).toBeCloseTo(0, 6)
		expect(printCheck.laying.value).toBe(false)
		expect(printCheck.canUndoLay.value).toBe(true)
		// Recorded as the gizmo's placing, so Reset and thumbnails know the model's own
		expect(ownTransformOf(root).quaternion.equals(new THREE.Quaternion())).toBe(true)
	})

	test('a click on nothing keeps asking, and is taken so nothing else gets it', async () => {
		const { root, printCheck } = setup({ fileId: 900 })
		printCheck.open()
		await flush()
		printCheck.setLaying(true)

		expect(printCheck.layAt(clickAt(1, 1), lookingAtFront())).toBe(true)

		expect(printCheck.laying.value).toBe(true)
		expect(root.quaternion.equals(new THREE.Quaternion())).toBe(true)
	})

	test('a drag that turns the view and ends over the model lays nothing, and keeps asking', async () => {
		const { root, printCheck } = setup({ fileId: 900 })
		printCheck.open()
		await flush()
		printCheck.setLaying(true)

		printCheck.notePointerDown({ clientX: 20, clientY: 50 })
		expect(printCheck.layAt(clickAt(50, 50), lookingAtFront())).toBe(true)
		expect(printCheck.laying.value).toBe(true)
		expect(root.quaternion.equals(new THREE.Quaternion())).toBe(true)

		// A press and release in one place is a click
		printCheck.notePointerDown({ clientX: 49, clientY: 51 })
		expect(printCheck.layAt(clickAt(50, 50), lookingAtFront())).toBe(true)
		expect(printCheck.laying.value).toBe(false)
	})

	test('not asking, a click is left to the others', async () => {
		const { root, printCheck } = setup({ fileId: 900 })
		printCheck.open()
		await flush()

		expect(printCheck.layAt(clickAt(50, 50), lookingAtFront())).toBe(false)
		expect(root.quaternion.equals(new THREE.Quaternion())).toBe(true)
	})

	test('Undo puts the model back, one lay at a time', async () => {
		const { root, printCheck } = setup({ fileId: 900 })
		printCheck.open()
		await flush()
		const start = root.matrix.clone()
		printCheck.setLaying(true)
		printCheck.layAt(clickAt(50, 50), lookingAtFront())
		const first = root.matrix.clone()
		printCheck.setLaying(true)
		printCheck.layAt(clickAt(50, 50), lookingAtFront())

		printCheck.undoLay()
		root.matrix.elements.forEach((value, i) => expect(value).toBeCloseTo(first.elements[i], 9))
		expect(printCheck.canUndoLay.value).toBe(true)
		printCheck.undoLay()
		root.matrix.elements.forEach((value, i) => expect(value).toBeCloseTo(start.elements[i], 9))
		expect(printCheck.canUndoLay.value).toBe(false)
	})

	test('a move after a lay, with the gizmo or its Reset, forgets the undo steps rather than undoing the move', async () => {
		const { root, printCheck } = setup({ fileId: 900 })
		printCheck.open()
		await flush()
		printCheck.setLaying(true)
		printCheck.layAt(clickAt(50, 50), lookingAtFront())
		// The lay itself is no move of anyone else's
		printCheck.onFrame()
		expect(printCheck.canUndoLay.value).toBe(true)

		root.position.x += 50
		root.updateMatrixWorld(true)
		printCheck.onFrame()
		expect(printCheck.canUndoLay.value).toBe(false)
		const moved = root.matrix.clone()
		printCheck.undoLay()
		expect(root.matrix.equals(moved)).toBe(true)
	})

	test('a face drawn wound the wrong way is laid by the side that was clicked, not the one behind it', async () => {
		const { mesh, printCheck } = setup({ fileId: 900 })
		const index = mesh.geometry.index
		for (let i = 0; i < index.count; i += 3) {
			const b = index.getX(i + 1)
			index.setX(i + 1, index.getX(i + 2))
			index.setX(i + 2, b)
		}
		mesh.material.side = THREE.DoubleSide
		printCheck.open()
		await flush()
		printCheck.setLaying(true)

		printCheck.layAt(clickAt(50, 50), lookingAtFront())

		expect(facing(mesh, new THREE.Vector3(0, 0, 1)).y).toBeCloseTo(-1, 6)
	})

	test('with the cut open, the inside of a far wall clicked through it is the face laid, not the near one cut away', async () => {
		const { mesh, printCheck } = setup({ fileId: 900 })
		// The cross-section draws both sides, and keeps what is behind the cube's middle
		mesh.material.side = THREE.DoubleSide
		mesh.updateWorldMatrix(true, false)
		const middle = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3())
		setCutPlanes(() => [new THREE.Plane(new THREE.Vector3(0, 0, -1), middle.z)])
		printCheck.open()
		await flush()
		printCheck.setLaying(true)

		printCheck.layAt(clickAt(50, 50), lookingAtFront())

		expect(facing(mesh, new THREE.Vector3(0, 0, -1)).y).toBeCloseTo(-1, 6)
		setCutPlanes(null)
	})

	test('closing stops asking and forgets the undo steps; the model stays as it was laid', async () => {
		const { root, printCheck } = setup({ fileId: 900 })
		printCheck.open()
		await flush()
		printCheck.setLaying(true)
		printCheck.layAt(clickAt(50, 50), lookingAtFront())
		printCheck.setLaying(true)
		const laid = root.quaternion.clone()

		printCheck.close()

		expect(printCheck.laying.value).toBe(false)
		expect(printCheck.canUndoLay.value).toBe(false)
		expect(root.quaternion.equals(laid)).toBe(true)
	})

	test('another model stops asking and forgets the undo steps', async () => {
		const { root, modelRoot, printCheck } = setup({ fileId: 900 })
		printCheck.open()
		await flush()
		printCheck.setLaying(true)
		printCheck.layAt(clickAt(50, 50), lookingAtFront())
		printCheck.setLaying(true)

		modelRoot.value = root.clone()
		await nextTick()

		expect(printCheck.laying.value).toBe(false)
		expect(printCheck.canUndoLay.value).toBe(false)
	})

	test('a G-code toolpath is never laid on a face', () => {
		const { printCheck } = setup({ filename: 'part.gcode' })
		printCheck.open()

		printCheck.setLaying(true)

		expect(printCheck.laying.value).toBe(false)
	})
})

describe('a model drawn otherwise than its geometry has it', () => {
	/** Signed volume of a part as the worker is sent it: positive when its faces point out. */
	const volumeOf = ({ positions, index }) => {
		const at = (i) => new THREE.Vector3().fromArray(positions, (index ? index[i] : i) * 3)
		let volume = 0
		for (let i = 0; i < (index ? index.length : positions.length / 3); i += 3) {
			volume += at(i).dot(at(i + 1).cross(at(i + 2))) / 6
		}
		return volume
	}

	/** The test cube, drawn three times along x instead: 10 mm wide, at 0, 20 and 50. */
	function setupCopies(options) {
		const result = setup(options)
		const copies = new THREE.InstancedMesh(result.mesh.geometry, result.mesh.material, 3)
		;[0, 20, 50].forEach((x, i) => copies.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0)))
		result.root.remove(result.mesh)
		result.root.add(copies)
		return { ...result, copies }
	}

	test('every copy of a repeated part is measured and shaded', async () => {
		const { scene, root, printCheck } = setupCopies()
		const without = setup()
		without.printCheck.open()
		printCheck.open()
		await flush()

		expect(printCheck.fit.value.size.width).toBeCloseTo(60, 6)
		// One copy of the geometry for the worker, whichever the number of its places
		const [parts] = openSurfaceSession.mock.calls.at(-1)
		expect(parts).toHaveLength(3)
		expect(new Set(parts.map((part) => part.positions)).size).toBe(1)
		expect(printCheck.estimate.value.grams).toBeCloseTo(without.printCheck.estimate.value.grams * 3, 6)
		expect(analyze.mock.calls.at(-1)[0]).toHaveLength(3)
		expect(overlays(scene, root).length).toBe(overlays(without.scene, without.root).length + 2)
	})

	test('the walls of a mirrored part are measured inward, and those of every copy', async () => {
		measureThickness.mockImplementation((parts) => Promise.resolve(parts.map((part, i) => ({
			thickness: new Float32Array(24).fill(i + 1), triangleThickness: new Float32Array(12).fill(i + 1), sampled: false,
		}))))
		const mirrored = setup()
		mirrored.mesh.scale.x = -1
		mirrored.printCheck.open()
		await mirrored.printCheck.runThickness()
		expect(volumeOf(measureThickness.mock.calls[0][0][0])).toBeCloseTo(1000, 3)

		const { copies, printCheck } = setupCopies()
		printCheck.open()
		await printCheck.runThickness()
		expect(measureThickness.mock.calls[1][0]).toHaveLength(3)
		expect(printCheck.thicknessAt({ object: copies, instanceId: 2, faceIndex: 0 })).toBe(3)
		printCheck.setMinThickness(1.5)
		expect(printCheck.thickness.value.share).toBeCloseTo(1 / 3, 9)
	})

	test('a repair is given the mirrored part facing out, and every copy', async () => {
		analyze.mockResolvedValue([{ ...CLEAN, fixable: true }])
		repairParts.mockReturnValue(new Promise(() => {}))
		const mirrored = setup()
		mirrored.mesh.scale.x = -1
		mirrored.printCheck.open()
		await flush()
		mirrored.printCheck.runRepair()
		expect(volumeOf(repairParts.mock.calls[0][0][0])).toBeCloseTo(1000, 3)

		const { printCheck } = setupCopies()
		printCheck.open()
		await flush()
		printCheck.runRepair()
		expect(repairParts.mock.calls[1][0].map((part) => Math.min(...part.positions.filter((value, i) => i % 3 === 0)))).toEqual([-5, 15, 45])
	})

	test('a part a morph target stretches is measured stretched', async () => {
		const { mesh, printCheck } = setup()
		const long = mesh.geometry.attributes.position.clone()
		long.array.forEach((value, i) => { long.array[i] = i % 3 === 0 ? value * 3 : value })
		mesh.geometry.morphAttributes.position = [long]
		mesh.updateMorphTargets()
		mesh.morphTargetInfluences[0] = 1
		printCheck.open()
		await flush()

		expect(printCheck.fit.value.size.width).toBeCloseTo(30, 6)
	})

	test('a repeated part is laid on the face clicked of the copy clicked', async () => {
		const { root, copies, printCheck, camera } = setupCopies({ fileId: 900 })
		// The copy at 20 lies on its side: its own +y points along -x
		copies.setMatrixAt(1, new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(20, 5, 0))
		copies.computeBoundingSphere()
		root.updateMatrixWorld(true)
		printCheck.open()
		await flush()
		printCheck.setLaying(true)
		camera.position.set(12.5, 60, 0)
		camera.lookAt(12.5, 0, 0)
		camera.updateMatrixWorld(true)
		const target = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) }

		printCheck.layAt({ target, clientX: 50, clientY: 50 }, camera)

		// Clicked from above, so what was the top is the bottom now: the model is upside down
		expect(new THREE.Vector3(0, 1, 0).applyQuaternion(root.quaternion).y).toBeCloseTo(-1, 6)
		// Every copy is above the floor the first stood on
		expect(new THREE.Box3().setFromObject(root).min.y).toBeCloseTo(0, 6)
	})
})

describe('a solid whose sides are meshes of their own', () => {
	/** The test cube, its first three sides in one mesh and the others in another. */
	function setupHalves() {
		const result = setup()
		const { geometry } = result.mesh
		const corners = Array.from(geometry.index.array)
		const rest = geometry.clone()
		geometry.setIndex(corners.slice(0, 18))
		rest.setIndex(corners.slice(18))
		// A part to the front, so the two are not simply all there is
		const other = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(30, 0.5, 0), result.mesh.material)
		result.root.add(other, new THREE.Mesh(rest, result.mesh.material))
		result.root.updateMatrixWorld(true)
		return result
	}

	test('is estimated as the one solid it is, once the closed check has said so', async () => {
		const answer = deferred()
		checkClosed.mockReturnValue(answer.promise)
		const whole = setup()
		whole.printCheck.open()
		const { printCheck } = setupHalves()
		printCheck.open()
		await flush()
		answer.resolve([{ ...CLOSED, members: [0, 2] }, { ...CLOSED, members: [1] }])
		await Promise.resolve()
		// What each half encloses on its own is nobody's volume
		expect(printCheck.estimate.value).toBeNull()
		await flush()

		expect(printCheck.closed.value).toBe('closed')
		expect(measureRequests.at(-1).groups).toEqual([[0, 2]])
		// The cube's 1000 mm3 and the small one's 1
		printCheck.setInfill(100)
		whole.printCheck.setInfill(100)
		expect(printCheck.estimate.value.grams / whole.printCheck.estimate.value.grams).toBeCloseTo(1.001, 4)
	})

	test('the closed check and the analysis are told where the parts are', async () => {
		const { printCheck } = setupHalves()
		const asked = []
		const { openSurfaceSession: open } = jest.requireMock('../../../src/printCheck/printCheckClient.js')
		const make = open.getMockImplementation()
		open.mockImplementation((parts) => ({ ...make(parts), checkClosed: (request) => { asked.push(request); return Promise.resolve([CLOSED]) } }))
		printCheck.open()
		await flush()

		expect(asked[0].matrices).toHaveLength(3)
		expect(asked[0].millimetresPerUnit).toBe(1)
		const [, options] = analyzeParts.mock.calls.at(-1)
		expect(options.matrices).toHaveLength(3)
		expect(options.millimetresPerUnit).toBe(1)
	})
})

describe('wall thickness, and the model scaled', () => {
	const measuredAt = (value) => ({ thickness: new Float32Array(24).fill(value), triangleThickness: new Float32Array(12).fill(value), sampled: false })

	test('a result measured at another scale goes, and is offered again; moving and turning keep it', async () => {
		measureThickness.mockResolvedValue([measuredAt(2)])
		const { scene, root, printCheck } = setup()
		printCheck.open()
		await flush()
		const before = overlays(scene, root).length
		await printCheck.runThickness()
		expect(overlays(scene, root).length).toBe(before + 1)

		root.position.set(3, 4, 5)
		root.rotation.set(0.3, 1.2, -0.4)
		root.updateMatrixWorld(true)
		printCheck.onFrame()
		expect(printCheck.thickness.value.state).toBe('done')

		root.scale.setScalar(0.25)
		root.updateMatrixWorld(true)
		printCheck.onFrame()
		expect(printCheck.thickness.value).toMatchObject({ state: 'idle', share: 0 })
		expect(printCheck.thicknessAt({ object: root.children[0], faceIndex: 0 })).toBeNull()
		expect(overlays(scene, root).length).toBe(before)
	})

	test('a check still running when the model is scaled is ended', async () => {
		measureThickness.mockImplementation((parts, { signal }) => new Promise((resolve, reject) => {
			signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')))
		}))
		const { root, printCheck } = setup()
		printCheck.open()
		await flush()
		const running = printCheck.runThickness()
		root.scale.x = 2
		root.updateMatrixWorld(true)
		printCheck.onFrame()
		await running

		expect(measureThickness.mock.calls[0][1].signal.aborted).toBe(true)
		expect(printCheck.thickness.value.state).toBe('idle')
	})
})

describe('which way is up, for the files written of the model', () => {
	test('is the open file\'s choice, kept once Print check has closed, and Y up for another file', () => {
		const file = ref(701)
		const { printCheck } = setup({ fileId: file })
		expect(printCheck.chosenUp.value).toBe('y')
		printCheck.open()
		printCheck.setUp('z')
		expect(printCheck.chosenUp.value).toBe('z')
		printCheck.close()
		expect(printCheck.chosenUp.value).toBe('z')
		file.value = 702
		expect(printCheck.chosenUp.value).toBe('y')
	})

	test('a pillar laid on its widest side on the Z up bed is written lying on it', async () => {
		const { STLExporter } = jest.requireActual('three/examples/jsm/exporters/STLExporter.js')
		const { STLLoader } = jest.requireActual('three/examples/jsm/loaders/STLLoader.js')
		const { parseInMillimetres } = jest.requireActual('../../../src/utils/slicerExport.js')
		const { root, mesh, printCheck } = setup({ fileId: 703 })
		mesh.geometry = new THREE.BoxGeometry(10, 20, 60)
		printCheck.open()
		printCheck.setUp('z')
		await flush()
		await printCheck.layBestSide()

		const bytes = parseInMillimetres(root, 1, (model) => new STLExporter().parse(model, { binary: true }), { up: printCheck.chosenUp.value })
		const geometry = new STLLoader().parse(bytes.buffer)
		geometry.computeBoundingBox()
		expect(geometry.boundingBox.getSize(new THREE.Vector3()).z).toBeCloseTo(10, 3)
	})

	test('goes into the repaired file', async () => {
		analyze.mockResolvedValue([{ ...CLEAN, fixable: true }])
		const { positions, index } = { positions: Float32Array.from(new THREE.BoxGeometry(1, 2, 6).attributes.position.array), index: Uint32Array.from(new THREE.BoxGeometry(1, 2, 6).index.array) }
		repairParts.mockResolvedValue([{ positions, index, patchStart: 12, summary: {}, after: CLEAN, closedReport: CLOSED }])
		const { printCheck } = setup({ fileId: 704 })
		printCheck.open()
		printCheck.setUp('z')
		await flush()
		await printCheck.runRepair()
		const { blob } = await printCheck.buildRepairedFile('stl')
		const bytes = await new Promise((resolve) => {
			const reader = new FileReader()
			reader.onload = () => resolve(reader.result)
			reader.readAsArrayBuffer(blob)
		})
		const { STLLoader } = jest.requireActual('three/examples/jsm/loaders/STLLoader.js')
		const geometry = new STLLoader().parse(bytes)
		geometry.computeBoundingBox()
		expect(geometry.boundingBox.max.z).toBeCloseTo(3, 5)
	})
})
