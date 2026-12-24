/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Print check: whether the open model fits a printer, where it overhangs, roughly how much
 * filament it takes, the slicer's own numbers for a G-code file, on request how thick its
 * walls are, and what is wrong with the mesh for printing, which a repair can mend.
 *
 * Nothing here changes the model. The build box, the bed, the overhang shading and the
 * thickness colours are objects in the scene, beside the model (printCheck/surfaceOverlay.js),
 * so exports, thumbnails and render modes never see them. Sizes are measured the way an
 * export writes the model: parts together, placed as the user placed it. Everything is let
 * go of when Print check closes or the model changes, and a worker still running is ended.
 *
 * A repair does not replace the model on screen. It works on a copy, in a worker, and keeps
 * the repaired meshes here until they are saved or downloaded, Print check closes, the model
 * is moved or the repair is undone; the viewer, Export, the measurements and the file in
 * Nextcloud stay as they were. What the repair added (the faces that fill holes) is drawn
 * over the model in green, which can be switched off.
 *
 * Nothing that goes through every vertex or triangle runs on the page's thread: the card
 * opens at once, and the fit, overhangs and filament fill in as the print-check worker
 * answers (printCheckClient.openSurfaceSession). The shading's shaders are compiled before
 * they are first drawn (surfaceOverlay.compileQuietly), so no step stops the page.
 */

import { ref, shallowRef, shallowReactive, computed, isRef, toRaw, watch } from 'vue'
import * as THREE from 'three'
import { bedAxes, fitReport } from '../printCheck/buildVolume.js'
import { createOverhangMaterial, createFlatMaterial, setOverhangThreshold } from '../printCheck/overhang.js'
import { createOverlaySet, compileQuietly } from '../printCheck/surfaceOverlay.js'
import { modelClosed } from '../printCheck/closedMesh.js'
import { combineReports, combineSummaries, MAX_HOLE_EDGES } from '../printCheck/meshReport.js'
import { estimateFilament } from '../printCheck/filament.js'
import { findSlicerSummary } from '../printCheck/slicerSummary.js'
import { openSurfaceSession, analyzeParts, measureThickness, repairParts } from '../printCheck/printCheckClient.js'
import { measuredObjects, surfacePart } from '../printCheck/surfaceMeasures.js'
import { loadPrintCheckSettings, savePrintCheckSettings, flushPrintCheckSettings, sanitizePrintCheckSettings } from '../printCheck/printCheckSettings.js'
import { PRINTERS, MATERIALS, NEAR_THIN_FACTOR, BED_EPSILON_MM } from '../printCheck/printers.js'
import { MOVED_BY, rememberOwnTransform, withPartsTogether } from '../utils/viewerTransforms.js'
import { isHelperMesh, raycastHit } from '../utils/modelScaleUtils.js'
import { copiesOf, drawnParts, placedSurface, placeOf } from '../utils/drawnMeshes.js'
import { layOnFace } from '../printCheck/layOnFace.js'
import { isDrafting } from '../drawings/drawing.js'
import { logger } from '../utils/logger.js'

const FIT_COLOUR = 0x9e9e9e
const OVER_COLOUR = 0xe53935
// The faces a repair added to fill holes
const REPAIRED_COLOUR = 0x43a047
const RECOMPUTE_DELAY_MS = 200
// A press and release further apart than this turned the view: it is not a click on a face
const CLICK_SLOP_PX = 5

const IDLE_THICKNESS = Object.freeze({ state: 'idle', progress: 0, share: 0, sampled: false, warnOpen: false })
const IDLE_REPAIR = Object.freeze({ state: 'idle', progress: 0, summary: null, after: null, highlight: true, holeLimit: MAX_HOLE_EDGES })

// The up axis chosen for each file, for this session only
const upChoices = shallowReactive(new Map())

/**
 * @param {unknown} source - A ref, a getter or a value
 * @return {unknown} Its current value; a three.js object as itself, never a Vue proxy, so
 *   identity checks against meshes from the scene hold
 */
const read = (source) => toRaw(isRef(source) ? source.value : (typeof source === 'function' ? source() : source))

/**
 * The parts of a model Print check measures: its meshes, overlays and a drawing's text left out.
 *
 * @param {?THREE.Object3D} root - The model
 * @return {THREE.Mesh[]} The meshes, in a fixed order
 */
function partsOf(root) {
	const meshes = []
	root?.traverse((child) => {
		if (child.isMesh && child.geometry?.attributes?.position && !child.userData?.viewerOverlay && !isDrafting(child)) {
			meshes.push(child)
		}
	})
	return meshes
}

/**
 * What the worker is sent of some parts. A geometry drawn in many places is the same part
 * each time, so the model is held once whichever the number of its copies.
 *
 * @param {object[]} parts - From drawnMeshes.drawnParts
 * @return {object[]} A surfaceMeasures.surfacePart for each
 */
function surfacesOf(parts) {
	const made = new Map()
	return parts.map(({ object, geometry }) => {
		const kind = object.isMesh ? 'surface' : 'other'
		const known = made.get(geometry) ?? {}
		known[kind] ??= surfacePart({ isMesh: object.isMesh, geometry })
		made.set(geometry, known)
		return known[kind]
	})
}

/**
 * Each triangle's area in the world.
 *
 * @param {object} part - From drawnMeshes.drawnParts, its mesh's world matrix up to date
 * @return {Float64Array} One area per triangle
 */
function triangleAreas(part) {
	const { position } = part.geometry.attributes
	const { index } = part.geometry
	const place = placeOf(part)
	const count = (index ? index.count : position.count) / 3
	const areas = new Float64Array(count)
	const a = new THREE.Vector3()
	const b = new THREE.Vector3()
	const c = new THREE.Vector3()
	for (let t = 0; t < count; t++) {
		a.fromBufferAttribute(position, index ? index.getX(t * 3) : t * 3).applyMatrix4(place)
		b.fromBufferAttribute(position, index ? index.getX(t * 3 + 1) : t * 3 + 1).applyMatrix4(place)
		c.fromBufferAttribute(position, index ? index.getX(t * 3 + 2) : t * 3 + 2).applyMatrix4(place)
		const area = b.sub(a).cross(c.sub(a)).length() / 2
		areas[t] = Number.isFinite(area) ? area : 0
	}
	return areas
}

/**
 * @param {object[]} parts - From drawnMeshes.drawnParts
 * @param {THREE.Object3D} mesh - A mesh
 * @param {number} [copy] - Which copy of it, as a raycast hit's `instanceId` has it
 * @return {number} Where its part is in the list, or -1
 */
const partAt = (parts, mesh, copy = 0) => parts.findIndex((part) => part.object === mesh && part.copyIndex === copy)

// Stands for "no wall met" in the colour data: the GPU interpolates between vertices, and
// Infinity there turns into NaN along edges, which the shader would draw as near-thin
const NO_WALL = 1e30

/**
 * @param {?Float32Array} perVertex - Thickness per vertex, Infinity where no wall was met
 * @param {number} count - The part's vertex count, for a part that wasn't measured
 * @return {Float32Array} The same, finite throughout
 */
function colourData(perVertex, count) {
	return perVertex ? perVertex.map((value) => (Number.isFinite(value) ? value : NO_WALL)) : new Float32Array(count).fill(NO_WALL)
}

/**
 * The material that colours thin walls: red under the minimum, yellow close to it, and
 * nothing elsewhere. Reads the overlay's per-vertex `thickness`, in scene units.
 *
 * @param {number} minimum - The minimum, in scene units
 * @param {?THREE.Plane[]} clippingPlanes - The model's open cut, if any
 * @return {THREE.ShaderMaterial} The material
 */
function createThicknessMaterial(minimum, clippingPlanes = null) {
	const material = new THREE.ShaderMaterial({
		uniforms: {
			uMin: { value: minimum },
			uNear: { value: minimum * NEAR_THIN_FACTOR },
		},
		vertexShader: `
			#include <common>
			#include <clipping_planes_pars_vertex>
			attribute float thickness;
			varying float vThickness;
			void main() {
				vThickness = thickness;
				vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
				gl_Position = projectionMatrix * mvPosition;
				#include <clipping_planes_vertex>
			}
		`,
		fragmentShader: `
			#include <common>
			#include <clipping_planes_pars_fragment>
			uniform float uMin;
			uniform float uNear;
			varying float vThickness;
			void main() {
				#include <clipping_planes_fragment>
				if (vThickness >= uNear) discard;
				gl_FragColor = vThickness < uMin ? vec4(0.898, 0.224, 0.208, 0.75) : vec4(0.984, 0.753, 0.176, 0.7);
			}
		`,
		transparent: true,
		depthWrite: false,
		polygonOffset: true,
		polygonOffsetFactor: -2,
		polygonOffsetUnits: -2,
		// The cross-section cuts with the renderer's planes; a ShaderMaterial only gets them with this
		clipping: true,
	})
	if (clippingPlanes?.length) {
		material.clippingPlanes = clippingPlanes
	}
	return material
}

/**
 * @param {object} viewer - What Print check works on; each a ref, a getter or a value
 * @param {unknown} viewer.scene - The scene
 * @param {unknown} viewer.modelRoot - The open model
 * @param {unknown} viewer.camera - The camera
 * @param {unknown} viewer.controls - The orbit controls
 * @param {unknown} viewer.mmPerUnit - Millimetres per scene unit
 * @param {unknown} viewer.filename - The open file's name
 * @param {unknown} viewer.fileId - The open file's id
 * @param {unknown} [viewer.renderer] - The renderer, to compile the shading's shaders
 *   before it is first drawn
 * @param {unknown} [viewer.repairExport] - What a repaired file needs: `canSave` (may it be
 *   written next to the model), `userId`, `folder`, `modelName`, `notify(toast)` and
 *   `download(blob, name)`; `downloadOff` when whoever shared the model turned that off
 * @param {() => void} [viewer.onLaid] - Told when a lay, or its undo, has turned the model
 * @return {object} Print check's state and methods
 */
export function usePrintCheck({ scene, modelRoot, camera, controls, mmPerUnit, filename, fileId, renderer = null, repairExport = null, onLaid = null }) {
	const active = ref(false)
	const settings = ref(null)
	const up = ref('y')
	const kind = ref('mesh')
	const fit = ref(null)
	const overhang = ref(null)
	const closed = ref(null)
	const openParts = ref(0)
	const estimate = ref(null)
	const slicerSummary = shallowRef(null)
	// The worker could not measure the model: the fit and overhangs will not come
	const measureFailed = ref(false)
	const thickness = ref(IDLE_THICKNESS)
	// What is wrong with the mesh (meshAnalysis), and what a repair did about it
	const problems = ref({ state: 'idle', report: null })
	const repairState = ref(IDLE_REPAIR)
	// A repaired file is being made or saved
	const fileBusy = ref(false)
	// A repaired file is saved only where Export's is (a logged-in user who may add files to
	// the folder) and downloaded wherever Export downloads
	const canSaveRepaired = computed(() => !!read(repairExport)?.canSave)
	const repair = computed(() => ({ ...repairState.value, busy: fileBusy.value, canSave: canSaveRepaired.value, downloadOff: !!read(repairExport)?.downloadOff }))

	// What open() made, all of it let go of by teardown()
	let helpers = []
	let buildBox = null
	let buildBed = null
	let overhangSet = null
	// The worker holding the model, what was measured on it last, and which request that is
	let session = null
	let sessionParts = []
	// Those of them that are pieces of one surface (partGroups.js), once the closed check has
	// said which: their volume is measured of them together
	let joinedParts = []
	let measured = null
	let measureRequest = 0
	// The build volume and shading are drawn once their shaders are compiled
	let shadersReady = false
	let thicknessSet = null
	let thicknessResults = null
	let thicknessParts = []
	let thicknessController = null
	// The model's scale when its walls were measured
	const thicknessScale = new THREE.Vector3()
	// Cancels the mesh analysis, which runs in a worker of its own
	let analysisController = null
	// The repair in its worker, and its result: the repaired meshes (in the world, as an export
	// writes them), the green overlay of what filled holes, and what to put back on undo
	let repairController = null
	let repairResult = null
	let repairOverlay = null
	let repairOverlayReady = false
	let repairedTotals = null
	let beforeRepair = null
	let recomputeTimer = null
	let savedUp = null
	// The camera whose up Print check turned, and `savedUp` is that camera's own
	let upCamera = null
	// Bumped by every open and teardown; a worker result for an earlier one is dropped
	let generation = 0
	// The model's world matrix when the fit was last measured
	const lastPlacement = new THREE.Matrix4()
	// Lay on a face: whether a click on the model is asked for, and the transforms the lays
	// replaced, the last one last
	const laying = ref(false)
	const canUndoLay = ref(false)
	let layUndo = []
	// Where the last lay or undo left the model: moved from there by anything else, the undo
	// steps would throw that move away, so they are forgotten
	const layPlacement = new THREE.Matrix4()
	// Lay on the best side: whether the worker is finding it, and whether it found the model
	// already on it, which the card says until the model moves or a setting changes
	const findingBestSide = ref(false)
	const alreadyBest = ref(false)
	// The last search failed: said until the next press, a lay, or the model moving
	const bestSideFailed = ref(false)
	// Where the last press on the canvas was, to tell a click from a drag
	let pressedAt = null

	const fileKey = () => `${read(fileId) ?? ''}:${read(filename) ?? ''}`
	// Which way is up in the files written of the model: the open file's choice, Print check
	// open or not, as it is where the person laid the model down
	const chosenUp = computed(() => upChoices.get(fileKey()) ?? 'y')
	const volume = () => {
		const chosen = settings.value
		if (chosen.printerId === 'custom') {
			return chosen.custom
		}
		return PRINTERS.find((printer) => printer.id === chosen.printerId) ?? PRINTERS[0]
	}

	const disposeHelpers = () => {
		helpers.forEach((object) => {
			object.removeFromParent()
			object.geometry?.dispose()
			object.material?.dispose()
		})
		helpers = []
	}

	const updateEstimate = () => {
		if (closed.value !== 'closed' || !(measured || repairedTotals)) {
			estimate.value = null
			return
		}
		// As filament.modelVolumeAndArea gives them, from the worker's measurement in scene units;
		// of the repaired meshes, once the model has been repaired
		const unit = read(mmPerUnit) || 1
		const { volume, area } = repairedTotals ?? measured
		const volumeMm3 = volume * unit ** 3
		const areaMm2 = area * unit ** 2
		const density = MATERIALS.find((material) => material.id === settings.value.material)?.density ?? MATERIALS[0].density
		estimate.value = estimateFilament({ volumeMm3, areaMm2, infillPercent: settings.value.infill, density })
	}

	/**
	 * The build box and the bed: made once, hidden until there is something to show, and
	 * moved after that, so measuring again never makes a shader to compile.
	 */
	const makeBuildVolume = () => {
		const target = read(scene)
		if (!target) {
			return
		}
		// Drawn with the overhang shading's own material (createFlatMaterial): one shader for both,
		// and one for the shading, whose geometry has normals; two to compile, not three
		buildBox = new THREE.LineSegments(
			new THREE.BufferGeometry().setFromPoints(Array.from({ length: 24 }, () => new THREE.Vector3())),
			createFlatMaterial({ color: FIT_COLOUR, opacity: 1 }),
		)
		// Both faces of the plate as triangles of their own: a material drawing both sides
		// would be a shader of its own
		buildBed = new THREE.Mesh(
			new THREE.BufferGeometry().setFromPoints(Array.from({ length: 12 }, () => new THREE.Vector3())),
			createFlatMaterial({ color: FIT_COLOUR, opacity: 0.15 }),
		)
		for (const object of [buildBox, buildBed]) {
			object.userData.viewerOverlay = true
			object.name = 'Print check build volume'
			object.visible = false
			target.add(object)
			helpers.push(object)
		}
	}

	/**
	 * Show the build volume and the shading once both their shaders and a measurement are in.
	 */
	const reveal = () => {
		if (!shadersReady || !measured) {
			return
		}
		if (buildBox && buildBed) {
			buildBox.visible = true
			buildBed.visible = true
		}
		overhangSet?.hold(false)
	}

	/**
	 * Put the build box and the bed around the model's footprint, resting at its lowest point.
	 * @param {object} extent - As from modelExtentMm
	 * @param {object} axes - From bedAxes
	 */
	const drawBuildVolume = (extent, axes) => {
		if (!buildBox || !buildBed) {
			return
		}
		const unit = read(mmPerUnit) || 1
		const { width, depth, height } = volume()
		const centreW = (extent.min.x + extent.max.x) / 2
		const centreD = (extent.min.z + extent.max.z) / 2
		const bed = extent.min.y
		const w = width / unit / 2
		const d = depth / unit / 2
		const h = height / unit
		const at = (sw, su, sd) => new THREE.Vector3()
			.addScaledVector(axes.width, centreW + sw * w)
			.addScaledVector(axes.up, bed + su * h)
			.addScaledVector(axes.depth, centreD + sd * d)
		const corners = [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]].map(([sw, su, sd]) => at(sw, su, sd))
		const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]

		buildBox.geometry.setFromPoints(edges.flatMap(([a, b]) => [corners[a], corners[b]]))
		const [c0, c1, c2, c3] = corners
		buildBed.geometry.setFromPoints([c0, c1, c2, c0, c2, c3, c0, c2, c1, c0, c3, c2])
		for (const object of [buildBox, buildBed]) {
			// Culling goes by the bounding sphere, which moving the points leaves where it was
			object.geometry.computeBoundingSphere()
		}
		buildBox.material.uniforms.uColor.value.setHex(fit.value?.fits === false ? OVER_COLOUR : FIT_COLOUR)
	}

	/**
	 * The last measured extent in millimetres, as `modelExtentMm` gives it.
	 * @return {object} Sizes in mm, and `min` and `max` along the bed's axes in scene units
	 */
	const extentMm = () => {
		const unit = read(mmPerUnit) || 1
		const extent = measured.extent
		if (!extent) {
			return { width: 0, depth: 0, height: 0, min: new THREE.Vector3(), max: new THREE.Vector3() }
		}
		const min = new THREE.Vector3().fromArray(extent.min)
		const max = new THREE.Vector3().fromArray(extent.max)
		return { width: (max.x - min.x) * unit, depth: (max.z - min.z) * unit, height: (max.y - min.y) * unit, min, max }
	}

	/**
	 * Hold the last measured size against the chosen printer, and redraw the box.
	 */
	const showFit = () => {
		if (!active.value || !measured || kind.value === 'gcode') {
			return
		}
		const extent = extentMm()
		fit.value = { size: { width: extent.width, depth: extent.depth, height: extent.height }, ...fitReport(extent, volume()) }
		drawBuildVolume(extent, bedAxes(measured.up))
	}

	/**
	 * Take in what the worker measured.
	 * @param {object} result - From surfaceMeasures.measureSurface
	 * @param {object} request - What was asked: `up`, `bedEpsilon`
	 */
	const applyMeasurement = (result, request) => {
		measured = { ...result, up: request.up }
		measureFailed.value = false
		showFit()
		if (kind.value === 'mesh') {
			const { overhangArea, totalArea } = result
			overhang.value = { share: totalArea > 0 ? overhangArea / totalArea : 0 }
			const axes = bedAxes(request.up)
			const bedHeight = result.extent ? result.extent.min[1] : 0
			overhangSet?.overlays.forEach(({ object }) => {
				object.material.uniforms.uUp.value.copy(axes.up)
				object.material.uniforms.uBedHeight.value = bedHeight
				object.material.uniforms.uBedEpsilon.value = request.bedEpsilon
				setOverhangThreshold(object.material, settings.value.overhangAngle)
			})
			updateEstimate()
		}
		reveal()
	}

	/**
	 * Where the session's parts are, as an export writes them: parts together.
	 * @param {THREE.Object3D} root - The model
	 * @return {Float64Array[]} Each part's world matrix, 16 elements
	 */
	const sessionPlaces = (root) => withPartsTogether(root, () => {
		root.updateMatrixWorld(true)
		return sessionParts.map((part) => Float64Array.from(placeOf(part).elements))
	})

	/**
	 * Measure the fit and the overhangs again, in the worker; the card keeps what it shows
	 * until the answer comes.
	 */
	const recompute = () => {
		const root = read(modelRoot)
		if (!active.value || !root || !session || kind.value === 'gcode') {
			return
		}
		const axes = bedAxes(up.value)
		const unit = read(mmPerUnit) || 1
		const matrices = sessionPlaces(root)
		lastPlacement.copy(root.matrixWorld)
		alreadyBest.value = false
		bestSideFailed.value = false
		const request = { up: up.value, bedEpsilon: BED_EPSILON_MM / unit }
		const asked = ++measureRequest
		const opened = generation
		session.measure({
			matrices,
			axes: { up: axes.up.toArray(), width: axes.width.toArray(), depth: axes.depth.toArray() },
			thresholdDeg: settings.value.overhangAngle,
			bedEpsilon: request.bedEpsilon,
			groups: joinedParts,
		}).then((result) => {
			// A later request's answer is on its way, and is the one that counts
			if (opened === generation && asked === measureRequest) {
				applyMeasurement(result, request)
			}
		}, (error) => {
			if (opened === generation && asked === measureRequest && error?.name !== 'AbortError') {
				logger.warn('usePrintCheck', 'Could not measure the model', error)
				measureFailed.value = true
			}
		})
	}

	const recomputeSoon = () => {
		clearTimeout(recomputeTimer)
		recomputeTimer = setTimeout(recompute, RECOMPUTE_DELAY_MS)
	}

	/**
	 * Point the camera's up, and the orbit with it, along `axis`.
	 * @param {THREE.Vector3} axis - The new up
	 */
	const orbitAbout = (axis) => {
		const cam = read(camera)
		const orbit = read(controls)
		if (!cam) {
			return
		}
		cam.up.copy(axis)
		// OrbitControls works out its orbit from camera.up once, when it is made
		if (orbit?._quat && orbit?._quatInverse) {
			orbit._quat.setFromUnitVectors(cam.up, new THREE.Vector3(0, 1, 0))
			orbit._quatInverse.copy(orbit._quat).invert()
		}
		cam.lookAt(orbit?.target ?? new THREE.Vector3())
		orbit?.update?.()
	}

	/**
	 * Toggling the projection swaps in the viewer's other camera, which still has its own
	 * up: the one that was turned goes back, and the new one is turned instead.
	 */
	const followCamera = () => {
		const cam = read(camera)
		if (!savedUp || !upCamera || !cam || cam === upCamera) {
			return
		}
		upCamera.up.copy(savedUp)
		savedUp = cam.up.clone()
		upCamera = cam
		if (up.value === 'z') {
			orbitAbout(new THREE.Vector3(0, 0, 1))
		}
	}

	/**
	 * Let go of the repaired meshes and the overlay of what they added.
	 */
	const forgetRepair = () => {
		repairController?.abort()
		repairController = null
		repairResult = null
		repairedTotals = null
		beforeRepair = null
		if (repairOverlay) {
			repairOverlay.removeFromParent()
			repairOverlay.geometry.dispose()
			repairOverlay.material.dispose()
			repairOverlay = null
			repairOverlayReady = false
		}
		repairState.value = IDLE_REPAIR
	}

	const teardown = () => {
		followCamera()
		laying.value = false
		layUndo = []
		canUndoLay.value = false
		findingBestSide.value = false
		alreadyBest.value = false
		bestSideFailed.value = false
		generation++
		thicknessController?.abort()
		thicknessController = null
		analysisController?.abort()
		analysisController = null
		forgetRepair()
		session?.close()
		session = null
		sessionParts = []
		joinedParts = []
		measured = null
		shadersReady = false
		clearTimeout(recomputeTimer)
		disposeHelpers()
		buildBox = null
		buildBed = null
		overhangSet?.dispose()
		thicknessSet?.dispose()
		overhangSet = null
		thicknessSet = null
		thicknessResults = null
		thicknessParts = []
		if (savedUp) {
			orbitAbout(savedUp)
			savedUp = null
		}
		upCamera = null
		active.value = false
		fit.value = null
		overhang.value = null
		closed.value = null
		openParts.value = 0
		estimate.value = null
		slicerSummary.value = null
		measureFailed.value = false
		thickness.value = IDLE_THICKNESS
		problems.value = { state: 'idle', report: null }
	}

	/**
	 * Find what is wrong with the mesh, once for the model that is open: a setting that
	 * changes, or the model moving, does not ask again. It runs in a worker of its own, so
	 * the measurements a setting asks for are answered meanwhile; closing Print check or
	 * changing the model ends it.
	 */
	const runAnalysis = () => {
		if (!session || kind.value !== 'mesh' || !['waiting', 'error'].includes(problems.value.state)) {
			return
		}
		const opened = generation
		problems.value = { state: 'checking', report: null }
		const surfaces = sessionParts.filter((part) => part.object.isMesh)
		const places = sessionPlaces(read(modelRoot)).filter((_, i) => sessionParts[i].object.isMesh)
		// Each part's own unit, in millimetres
		const unit = read(mmPerUnit) || 1
		analysisController = new AbortController()
		analyzeParts(surfacesOf(surfaces), {
			scales: places.map((place) => unit * new THREE.Matrix4().fromArray(place).getMaxScaleOnAxis()),
			matrices: places,
			millimetresPerUnit: unit,
			signal: analysisController.signal,
		})
			.then((reports) => {
				if (opened === generation) {
					problems.value = { state: 'done', report: combineReports(reports) }
				}
			})
			.catch((error) => {
				if (opened === generation && error?.name !== 'AbortError') {
					logger.warn('usePrintCheck', 'Could not check the mesh for problems', error)
					problems.value = { state: 'error', report: null }
				}
			})
	}

	/**
	 * Open Print check on the model now open.
	 */
	const open = () => {
		const root = read(modelRoot)
		const target = read(scene)
		if (!root || !target || active.value) {
			return
		}
		generation++
		const opened = generation
		settings.value = loadPrintCheckSettings()
		up.value = upChoices.get(fileKey()) ?? 'y'
		active.value = true

		const summary = findSlicerSummary(root)
		const name = String(read(filename) ?? '').toLowerCase()
		const meshes = partsOf(root)
		kind.value = summary || name.endsWith('.gcode') || name.endsWith('.gco') ? 'gcode' : (meshes.length ? 'mesh' : 'points')
		if (kind.value === 'gcode') {
			slicerSummary.value = summary ?? { slicer: null, printSeconds: null, filamentMm: null, filamentGrams: null }
			return
		}

		const cam = read(camera)
		savedUp = cam ? cam.up.clone() : null
		upCamera = cam ?? null
		if (up.value === 'z') {
			orbitAbout(new THREE.Vector3(0, 0, 1))
		}

		makeBuildVolume()
		if (kind.value === 'mesh') {
			// Held out of sight until it has a bed to measure from and its shader is compiled
			overhangSet = createOverlaySet(target, root, (mesh) => {
				const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
				return createOverhangMaterial({
					up: bedAxes(up.value).up,
					thresholdDeg: settings.value.overhangAngle,
					bedHeight: 0,
					bedEpsilon: 0,
					clippingPlanes: material?.clippingPlanes ?? null,
				})
			}, undefined, { held: true })
		}
		compileQuietly(read(renderer), read(camera), target, [...helpers, ...(overhangSet?.overlays.map(({ object }) => object) ?? [])]).then(() => {
			if (opened === generation) {
				shadersReady = true
				reveal()
			}
		})

		// The worker gets a copy of the model once, and measures it for every request after
		sessionParts = withPartsTogether(root, () => {
			root.updateMatrixWorld(true)
			return measuredObjects(root).flatMap(drawnParts)
		})
		session = openSurfaceSession(surfacesOf(sessionParts))
		recompute()

		if (kind.value === 'mesh') {
			closed.value = 'checking'
			session.checkClosed({ matrices: sessionPlaces(root), millimetresPerUnit: read(mmPerUnit) || 1 })
				.then((reports) => {
					if (opened !== generation) {
						return
					}
					const result = modelClosed(reports)
					closed.value = result.closed ? 'closed' : 'open'
					openParts.value = result.openParts
					joinedParts = reports.map((report) => report.members).filter((members) => members?.length > 1)
					if (joinedParts.length) {
						// What was measured was each piece's own volume, which is nobody's
						measured = null
						recompute()
					}
					updateEstimate()
				})
				.catch((error) => {
					if (opened === generation && error?.name !== 'AbortError') {
						logger.warn('usePrintCheck', 'Could not check whether the model is closed', error)
						closed.value = null
					}
				})
				// What is wrong with the mesh, once the first measurements are in, so the
				// analysis never holds them up
				.finally(() => {
					if (opened === generation) {
						runAnalysis()
					}
				})
			problems.value = { state: 'waiting', report: null }
		}
	}

	const close = () => {
		if (!active.value) {
			return
		}
		teardown()
		flushPrintCheckSettings()
	}

	const updateThinShare = () => {
		if (!thicknessResults) {
			return
		}
		const unit = read(mmPerUnit) || 1
		const minimum = settings.value.minThickness
		let thin = 0
		let total = 0
		thicknessResults.forEach((result, part) => {
			const areas = triangleAreas(thicknessParts[part])
			areas.forEach((area, t) => {
				total += area
				if (result.triangleThickness[t] * unit < minimum) {
					thin += area
				}
			})
		})
		thickness.value = { ...thickness.value, share: total > 0 ? thin / total : 0 }
	}

	/**
	 * Change the settings, keep them, and redo what depends on them.
	 * @param {object} change - The fields that change
	 */
	const change = (change) => {
		if (!settings.value) {
			return
		}
		// A typed value is held to the same range as a stored one
		settings.value = sanitizePrintCheckSettings({ ...settings.value, ...change })
		savePrintCheckSettings(settings.value)
	}

	// The size is measured already: only what it is held against changes
	const setPrinter = (id) => {
		change({ printerId: id })
		showFit()
	}
	const setCustom = (size) => {
		change({ custom: { ...settings.value.custom, ...size } })
		showFit()
	}
	const setOverhangAngle = (degrees) => {
		change({ overhangAngle: degrees })
		overhangSet?.overlays.forEach(({ object }) => setOverhangThreshold(object.material, degrees))
		recomputeSoon()
	}
	const setInfill = (percent) => {
		change({ infill: percent })
		updateEstimate()
	}
	const setMaterial = (id) => {
		change({ material: id })
		updateEstimate()
	}
	// The thickness overlay's limits, in scene units, from the minimum in millimetres
	const applyThicknessLimits = () => {
		const mm = settings.value.minThickness
		const unit = read(mmPerUnit) || 1
		thicknessSet?.overlays.forEach(({ object }) => {
			object.material.uniforms.uMin.value = mm / unit
			object.material.uniforms.uNear.value = (mm * NEAR_THIN_FACTOR) / unit
		})
		updateThinShare()
	}
	const setMinThickness = (mm) => {
		change({ minThickness: mm })
		applyThicknessLimits()
	}

	/**
	 * The file's unit changed (the user chose one, or the saved one arrived): measure the
	 * fit, the filament and the thickness limits again in the new millimetres.
	 */
	const unitChanged = () => {
		if (!active.value) {
			return
		}
		// Sizes and filament scale at once; what counts as resting on the bed is measured again
		showFit()
		updateEstimate()
		applyThicknessLimits()
		recompute()
	}

	const setUp = (axis) => {
		if (!active.value || (axis !== 'y' && axis !== 'z')) {
			return
		}
		followCamera()
		up.value = axis
		upChoices.set(fileKey(), axis)
		orbitAbout(axis === 'z' ? new THREE.Vector3(0, 0, 1) : (savedUp ?? new THREE.Vector3(0, 1, 0)))
		// What was measured along the other axis is not shown meanwhile
		if (measured && measured.up !== axis) {
			fit.value = null
			overhang.value = null
		}
		recompute()
	}

	/**
	 * Measure the walls in a worker and colour the thin ones.
	 * @return {Promise<void>} Settled when done, cancelled or failed
	 */
	const runThickness = async () => {
		const root = read(modelRoot)
		if (!active.value || kind.value !== 'mesh' || !root || thickness.value.state === 'running') {
			return
		}
		const started = generation
		thicknessSet?.dispose()
		thicknessSet = null
		const controller = new AbortController()
		thicknessController = controller
		root.getWorldScale(thicknessScale)
		thickness.value = { state: 'running', progress: 0, share: 0, sampled: false, warnOpen: false }
		const { drawn, parts } = withPartsTogether(root, () => {
			root.updateMatrixWorld(true)
			// In the world, so a scaled model's walls are measured at the size it is shown
			const all = partsOf(root).flatMap(drawnParts)
			return { drawn: all, parts: all.map((part) => placedSurface(part, placeOf(part))) }
		})
		try {
			const results = await measureThickness(parts, {
				signal: controller.signal,
				onProgress: (done, total) => {
					if (started === generation) {
						thickness.value = { ...thickness.value, progress: total > 0 ? done / total : 0 }
					}
				},
			})
			if (started !== generation || thicknessController !== controller) {
				return
			}
			thicknessResults = results
			thicknessParts = drawn
			const unit = read(mmPerUnit) || 1
			const minimum = settings.value.minThickness / unit
			const colours = createOverlaySet(read(scene), root,
				(mesh) => createThicknessMaterial(minimum, (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.clippingPlanes ?? null),
				(mesh, copy) => ({ thickness: new THREE.BufferAttribute(colourData(results[partAt(drawn, mesh, copy)]?.thickness, mesh.geometry.attributes.position.count), 1) }),
				{ held: true })
			thicknessSet = colours
			// Shown once its shader is compiled, as the overhang shading is
			compileQuietly(read(renderer), read(camera), read(scene), colours.overlays.map(({ object }) => object)).then(() => {
				if (thicknessSet === colours) {
					colours.hold(false)
				}
			})
			thickness.value = {
				state: 'done',
				progress: 1,
				share: 0,
				sampled: results.some((result) => result.sampled),
				warnOpen: closed.value === 'open',
			}
			updateThinShare()
		} catch (error) {
			// Let go of meanwhile: closed, or scaled
			if (started !== generation || thicknessController !== controller) {
				return
			}
			if (error?.name === 'AbortError') {
				thickness.value = { ...thickness.value, state: 'cancelled' }
			} else {
				logger.warn('usePrintCheck', 'Could not measure the wall thickness', error)
				thickness.value = { ...thickness.value, state: 'error' }
			}
		} finally {
			if (thicknessController === controller) {
				thicknessController = null
			}
		}
	}

	const cancelThickness = () => thicknessController?.abort()

	/**
	 * A scaled model's walls are not as thick as they were measured, and the ones measured on
	 * one axis may have been scaled on another: the result goes, and the check is offered again.
	 * @param {THREE.Object3D} root - The model
	 */
	const forgetThicknessIfScaled = (root) => {
		if (!thicknessResults && !thicknessController) {
			return
		}
		const scale = root.getWorldScale(new THREE.Vector3())
		if (scale.distanceTo(thicknessScale) <= thicknessScale.length() * 1e-6) {
			return
		}
		const running = thicknessController
		thicknessController = null
		running?.abort()
		thicknessSet?.dispose()
		thicknessSet = null
		thicknessResults = null
		thicknessParts = []
		thickness.value = IDLE_THICKNESS
	}

	/**
	 * The wall thickness where the pointer is.
	 * @param {?{object: THREE.Object3D, faceIndex: number}} hit - A raycast hit on the model
	 * @return {?number} Millimetres, or null when not measured there
	 */
	const thicknessAt = (hit) => {
		if (!thicknessResults || !hit || hit.faceIndex == null) {
			return null
		}
		const part = partAt(thicknessParts, hit.object, hit.instanceId)
		const value = part >= 0 ? thicknessResults[part].triangleThickness[hit.faceIndex] : undefined
		return Number.isFinite(value) ? value * (read(mmPerUnit) || 1) : null
	}

	/**
	 * The faces a repair added, as one mesh in the world, drawn over the model in green.
	 * @param {Array<{positions: Float32Array, index: Uint32Array, patchStart: number}>} parts - The repaired meshes
	 * @return {?THREE.Mesh} The overlay, or null when nothing was added
	 */
	const makePatchOverlay = (parts) => {
		let triangles = 0
		parts.forEach(({ index, patchStart }) => { triangles += index.length / 3 - patchStart })
		if (triangles <= 0) {
			return null
		}
		const positions = new Float32Array(triangles * 9)
		let at = 0
		parts.forEach((part) => {
			for (let i = part.patchStart * 3; i < part.index.length; i++) {
				const v = part.index[i] * 3
				positions[at++] = part.positions[v]
				positions[at++] = part.positions[v + 1]
				positions[at++] = part.positions[v + 2]
			}
		})
		const geometry = new THREE.BufferGeometry()
		geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
		const overlay = new THREE.Mesh(geometry, createFlatMaterial({ color: REPAIRED_COLOUR, opacity: 0.85 }))
		overlay.userData.viewerOverlay = true
		overlay.name = 'Print check repair'
		overlay.visible = false
		read(scene).add(overlay)
		return overlay
	}

	/**
	 * Take in what the repair made.
	 * @param {Array<object>} results - From printCheckClient.repairParts
	 */
	const applyRepair = (results) => {
		repairResult = { parts: results.map(({ positions, index, patchStart }) => ({ positions, index, patchStart })) }
		const after = combineReports(results.map((result) => result.after))
		const summary = combineSummaries(results.map((result) => result.summary))

		// The closed-mesh check, run on the result: the card shows the new state
		beforeRepair = { closed: closed.value, openParts: openParts.value }
		const verdict = modelClosed(results.map((result) => result.closedReport))
		closed.value = verdict.closed ? 'closed' : 'open'
		openParts.value = verdict.openParts
		repairedTotals = { volume: after.volume, area: after.area }
		updateEstimate()

		repairOverlay = makePatchOverlay(repairResult.parts)
		if (repairOverlay) {
			const shown = repairOverlay
			// Shown once its shader is compiled, as the shading is
			compileQuietly(read(renderer), read(camera), read(scene), [shown]).then(() => {
				if (repairOverlay === shown) {
					repairOverlayReady = true
					shown.visible = repairState.value.highlight
				}
			})
		}
		repairState.value = { ...IDLE_REPAIR, state: 'done', progress: 1, summary, after, triangles: after.triangles }
	}

	/**
	 * Repair the model in a worker, on a copy: weld, drop faces with no area and duplicates,
	 * turn faces and parts the right way, and fill the holes that can be filled.
	 * @return {Promise<void>} Settled when done, cancelled or failed
	 */
	const runRepair = async () => {
		const root = read(modelRoot)
		if (!active.value || kind.value !== 'mesh' || !root || repairState.value.state === 'running' || repairState.value.state === 'done' || !problems.value.report?.fixable) {
			return
		}
		const started = generation
		repairController = new AbortController()
		repairState.value = { ...IDLE_REPAIR, state: 'running' }
		// As an export writes the model: in the world, parts together, placed as the user placed it
		const parts = withPartsTogether(root, () => {
			root.updateMatrixWorld(true)
			return partsOf(root).flatMap(drawnParts).map((part) => placedSurface(part, placeOf(part)))
		})
		lastPlacement.copy(root.matrixWorld)
		const placed = root.matrixWorld.clone()
		try {
			const results = await repairParts(parts, {
				millimetresPerUnit: read(mmPerUnit) || 1,
				signal: repairController.signal,
				onProgress: (done, total) => {
					if (started === generation && repairState.value.state === 'running') {
						repairState.value = { ...repairState.value, progress: total > 0 ? done / total : 0 }
					}
				},
			})
			if (started === generation) {
				// A model moved meanwhile is no longer where the repaired meshes are
				if (read(modelRoot)?.matrixWorld.equals(placed)) {
					applyRepair(results)
				} else {
					repairState.value = IDLE_REPAIR
				}
			}
		} catch (error) {
			if (started !== generation) {
				return
			}
			if (error?.name === 'AbortError') {
				repairState.value = { ...IDLE_REPAIR, state: 'cancelled' }
			} else {
				logger.warn('usePrintCheck', 'Could not repair the model', error)
				repairState.value = { ...IDLE_REPAIR, state: 'error' }
			}
		} finally {
			if (started === generation) {
				repairController = null
			}
		}
	}

	const cancelRepair = () => repairController?.abort()

	/**
	 * Go back to the model as it was loaded: the repaired meshes go, and the closed check
	 * and the estimate show what they did before.
	 */
	const undoRepair = () => {
		if (repairState.value.state !== 'done') {
			return
		}
		const before = beforeRepair
		forgetRepair()
		if (before) {
			closed.value = before.closed
			openParts.value = before.openParts
		}
		updateEstimate()
	}

	/**
	 * @param {boolean} shown - Whether to draw the faces the repair added over the model
	 */
	const setRepairHighlight = (shown) => {
		if (repairState.value.state !== 'done') {
			return
		}
		repairState.value = { ...repairState.value, highlight: !!shown }
		if (repairOverlay && repairOverlayReady) {
			repairOverlay.visible = !!shown
		}
	}

	/**
	 * The repaired model as a file, written the way Export writes it.
	 * @param {string} format - 'stl' or '3mf'
	 * @return {Promise<?{blob: Blob, extension: string}>} The file; null when there is no repaired model, or nothing in it
	 */
	const buildRepairedFile = async (format) => {
		if (!repairResult) {
			return null
		}
		const { buildRepairedFile: build } = await import('../printCheck/repairedModel.js')
		return build(repairResult.parts, format, { millimetresPerUnit: read(mmPerUnit) || 1, up: up.value })
	}

	/**
	 * The repaired model as a file, downloaded or saved next to the model, with a toast.
	 * @param {string} format - 'stl' or '3mf'
	 * @param {object} [options] - Options
	 * @param {boolean} [options.save] - Write it into the model's folder instead
	 * @return {Promise<void>} Settled when it is out, or its failure has been shown
	 */
	const exportRepaired = async (format, { save = false } = {}) => {
		const context = read(repairExport)
		if (!repairResult || !context || fileBusy.value || (save ? !context.canSave : context.downloadOff)) {
			return
		}
		fileBusy.value = true
		try {
			const { exportRepairedModel } = await import('../printCheck/exportRepaired.js')
			await exportRepairedModel({ check: { buildRepairedFile }, format, save, ...context })
		} finally {
			fileBusy.value = false
		}
	}

	/**
	 * What the card's repair controls ask for.
	 * @param {string} action - 'check', 'run', 'cancel', 'undo', 'highlight', 'save' or 'download'
	 * @param {boolean|string} [value] - What goes with it: whether to show the green faces, or a file format
	 * @return {?Promise<void>} Settled when it is done, for the ones that take time
	 */
	const repairAction = (action, value) => {
		switch (action) {
		case 'check': return runAnalysis()
		case 'run': return runRepair()
		case 'cancel': return cancelRepair()
		case 'undo': return undoRepair()
		case 'highlight': return setRepairHighlight(value)
		case 'save': return exportRepaired(value, { save: true })
		case 'download': return exportRepaired(value)
		}
	}

	/**
	 * Ask for a face of the model to lay it on, or stop asking. Only for a mesh, while open.
	 *
	 * @param {boolean} on - Whether to ask
	 */
	const setLaying = (on) => {
		laying.value = Boolean(on) && active.value && kind.value === 'mesh'
	}

	/**
	 * A press on the canvas, so a drag that turns the view is not taken for a click on a face.
	 *
	 * @param {PointerEvent} event - The press
	 */
	const notePointerDown = (event) => {
		pressedAt = { x: event.clientX, y: event.clientY }
	}

	/**
	 * Turn the model so `down` points at the bed, as a step Undo lay puts back.
	 *
	 * @param {THREE.Object3D} root - The model
	 * @param {THREE.Vector3} down - A world direction
	 */
	const layDown = (root, down) => {
		// The gizmo's placing: Reset turns it back, a thumbnail draws the model as loaded
		rememberOwnTransform(root, MOVED_BY.gizmo)
		layUndo.push(layOnFace(root, down, bedAxes(up.value)))
		layPlacement.copy(root.matrixWorld)
		canUndoLay.value = true
		alreadyBest.value = false
		bestSideFailed.value = false
		onLaid?.()
	}

	/**
	 * A click on the canvas while a face is asked for: the model is laid on the face clicked,
	 * and asking ends. A click on nothing changes nothing, and asking goes on.
	 *
	 * @param {MouseEvent} event - The click
	 * @param {THREE.Camera} view - The camera it was made through
	 * @return {boolean} Whether Print check took the click, so no other tool gets it
	 */
	const layAt = (event, view) => {
		const root = read(modelRoot)
		const start = pressedAt
		pressedAt = null
		if (!laying.value || !root) {
			return false
		}
		if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_SLOP_PX) {
			return true
		}
		const hit = raycastHit(event, view, root, {
			filterMesh: (mesh) => mesh.isMesh && !mesh.userData?.viewerOverlay && !isHelperMesh(mesh) && !isDrafting(mesh),
			useCache: false,
			maxDistance: Infinity,
		})
		if (!hit?.face) {
			return true
		}
		// The face's direction as it is drawn: a scaled or exploded part's own
		const place = placeOf({ object: hit.object, copy: copiesOf(hit.object)[hit.instanceId ?? 0] })
		const normal = hit.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(place)).normalize()
		// Toward the side that was clicked: a face wound the wrong way, drawn from both sides,
		// has its normal on the side behind it. Not a face seen through an open cut: that is the
		// inside of a wall, whose own normal points the way the wall would be laid
		const looking = view.isOrthographicCamera
			? view.getWorldDirection(new THREE.Vector3())
			: hit.point.clone().sub(view.getWorldPosition(new THREE.Vector3()))
		if (!hit.throughCut && normal.dot(looking) > 0) {
			normal.negate()
		}
		layDown(root, normal)
		laying.value = false
		return true
	}

	/**
	 * Lay the model on the flat side with the least overhang (printCheck/bestSide.js), found
	 * in the session's worker. A model already on it is left, and `alreadyBest` says so. An
	 * answer for a Print check since closed, another model, a model moved meanwhile, or
	 * another way up, overhang angle or unit is dropped: the side was for what was asked. A
	 * search that fails sets `bestSideFailed`.
	 *
	 * @return {Promise<void>} Settled once laid, or left
	 */
	const layBestSide = async () => {
		const root = read(modelRoot)
		if (!active.value || !root || !session || kind.value !== 'mesh' || findingBestSide.value) {
			return
		}
		const axes = bedAxes(up.value)
		const unit = read(mmPerUnit) || 1
		const matrices = sessionPlaces(root)
		const placement = root.matrixWorld.clone()
		const opened = generation
		const asked = { up: up.value, angle: settings.value.overhangAngle, unit }
		const askedFor = () => asked.up === up.value && asked.angle === settings.value.overhangAngle && asked.unit === (read(mmPerUnit) || 1)
		laying.value = false
		alreadyBest.value = false
		bestSideFailed.value = false
		findingBestSide.value = true
		try {
			const result = await session.bestSide({
				matrices,
				axes: { up: axes.up.toArray(), width: axes.width.toArray(), depth: axes.depth.toArray() },
				thresholdDeg: settings.value.overhangAngle,
				bedEpsilon: BED_EPSILON_MM / unit,
			})
			if (opened !== generation || read(modelRoot) !== root || !root.matrixWorld.equals(placement) || !askedFor()) {
				return
			}
			if (result.better) {
				layDown(root, new THREE.Vector3().fromArray(result.down))
			} else {
				alreadyBest.value = true
			}
		} catch (error) {
			if (opened === generation && error?.name !== 'AbortError') {
				logger.warn('usePrintCheck', 'Could not find the best side', error)
				bestSideFailed.value = true
			}
		} finally {
			if (opened === generation) {
				findingBestSide.value = false
			}
		}
	}

	/** Put the model back as it was before the last lay. */
	const undoLay = () => {
		const root = read(modelRoot)
		const was = layUndo.pop()
		canUndoLay.value = layUndo.length > 0
		if (!root || !was) {
			return
		}
		alreadyBest.value = false
		root.position.copy(was.position)
		root.quaternion.copy(was.quaternion)
		root.scale.copy(was.scale)
		root.updateMatrixWorld(true)
		layPlacement.copy(root.matrixWorld)
		onLaid?.()
	}

	/**
	 * Called every frame: overlays follow their parts, and a model that moved (the
	 * transform gizmo, or anything else) is measured again once it settles.
	 */
	const onFrame = () => {
		if (!active.value) {
			return
		}
		followCamera()
		overhangSet?.sync()
		thicknessSet?.sync()
		const root = read(modelRoot)
		if (root && !root.matrixWorld.equals(lastPlacement)) {
			lastPlacement.copy(root.matrixWorld)
			// "Already on its best side" was said of where it was
			alreadyBest.value = false
			bestSideFailed.value = false
			if (layUndo.length > 0 && !root.matrixWorld.equals(layPlacement)) {
				layUndo = []
				canUndoLay.value = false
			}
			recomputeSoon()
			forgetThicknessIfScaled(root)
			// The repaired meshes are where the model was, and the model has moved
			if (repairState.value.state === 'done') {
				undoRepair()
			}
		}
	}

	// A different model, or none: everything made for the last one goes
	const stopWatching = watch(() => read(modelRoot), (next, previous) => {
		if (next !== previous && active.value) {
			teardown()
		}
	})

	const dispose = () => {
		const wasActive = active.value
		teardown()
		stopWatching()
		// The viewer is going: a change still waiting for its debounce is sent now
		if (wasActive) {
			flushPrintCheckSettings()
		}
	}

	return {
		active,
		settings,
		up,
		chosenUp,
		kind,
		fit,
		overhang,
		closed,
		openParts,
		estimate,
		slicerSummary,
		measureFailed,
		thickness,
		problems,
		repair,
		open,
		close,
		toggle: () => (active.value ? close() : open()),
		setPrinter,
		setCustom,
		setUp,
		setOverhangAngle,
		setInfill,
		setMaterial,
		setMinThickness,
		runThickness,
		cancelThickness,
		runRepair,
		cancelRepair,
		undoRepair,
		setRepairHighlight,
		buildRepairedFile,
		repairAction,
		thicknessAt,
		laying,
		canUndoLay,
		findingBestSide,
		alreadyBest,
		bestSideFailed,
		layBestSide,
		setLaying,
		layAt,
		notePointerDown,
		undoLay,
		modelMoved: recomputeSoon,
		unitChanged,
		onFrame,
		dispose,
	}
}
