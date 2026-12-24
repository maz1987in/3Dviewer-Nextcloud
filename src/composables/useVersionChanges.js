/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Compare's "Changes": the open model coloured where it differs from an earlier version of
 * the same file. Orange where material was added, purple where it was taken away, nothing
 * where the two agree to within a tolerance; the stronger the colour, the larger the change.
 *
 * The earlier version is measured where Overlay puts it: by the file's own coordinates, the
 * open model's placing applied to both. That holds whether Overlay is on or the two are side
 * by side, so the colours mean the same in either layout. The distances are measured in the
 * print-check worker (compare/versionChanges.js), and the colours are drawn the way Print
 * check draws thin walls: an overlay per part, in the scene beside the model
 * (printCheck/surfaceOverlay.js), so no export, thumbnail or render mode can see them. A flat
 * face is cut finer for them than the model has it, and what is no longer there (a boss, a
 * part, the face where a hole is now) is drawn faintly where it was (compare/changesSurface.js).
 *
 * Two scans are measured point to point instead (compare/cloudChanges.js): the open scan's
 * points with nothing near them in the earlier one are added, and the earlier scan's points
 * with nothing near them now are removed. They are measured in the open scan's own space, the
 * earlier one shifted by its origin less the open one's, as Overlay places it, and drawn as
 * two small clouds beside the scan in the scene (compare/cloudChangesOverlay.js), which follow
 * it every frame.
 *
 * A scan against a mesh is measured point to surface (compare/versionChanges
 * .measureSurfaceChanges): each point of the scan, whichever is open, by its signed distance
 * to the mesh, positive where the open model has material the compared one does not. The
 * points beyond the tolerance are drawn as two scans' are, over the open model. A model
 * holding both points and meshes is not measured.
 */

import { ref, isRef, toRaw } from 'vue'
import * as THREE from 'three'
import { createOverlaySet, compileQuietly } from '../printCheck/surfaceOverlay.js'
import { measureChanges, measureScanChanges, measureSurfaceChanges } from '../printCheck/printCheckClient.js'
import { changeTolerance } from '../compare/versionChanges.js'
import { ADDED_COLOR, REMOVED_COLOR, FAINTEST, STRONGEST } from '../compare/changeColours.js'
import { changeOn, createGoneOverlay, cutGeometry, goneChangeAt, pieceAt } from '../compare/changesSurface.js'
import { createCloudChangesOverlay, disposeCloudChangesOverlay, LEFT_OUT_NAME } from '../compare/cloudChangesOverlay.js'
import { withPartsTogether } from '../utils/viewerTransforms.js'
import { firstDrawn, isHelperMesh } from '../utils/modelScaleUtils.js'
import { comparisonModelRoot, originOf } from './useComparison.js'
import { logger } from '../utils/logger.js'

export { ADDED_COLOR, REMOVED_COLOR }
// The largest change is shown at full strength, but never one under this many tolerances,
// so a model with only small changes is not painted as if it had large ones
const MIN_RANGE_IN_TOLERANCES = 4
// Stands for "no earlier surface at all" in the colour data, where the GPU would turn
// Infinity into NaN between vertices
const FAR = 1e30

const read = (source) => toRaw(isRef(source) ? source.value : (typeof source === 'function' ? source() : source))

const IDLE = Object.freeze({ state: 'idle', progress: 0, tolerance: 0, automatic: true, largestAdded: 0, largestRemoved: 0, unchanged: false, scanMesh: false, farMm: null, leftOut: 0 })

/**
 * A model's meshes, the ones a tool draws over it left out.
 *
 * @param {THREE.Object3D} root - The model
 * @return {THREE.Mesh[]} Its meshes, in a fixed order
 */
function meshesOf(root) {
	const meshes = []
	root.traverse((child) => {
		if (child.isMesh && child.geometry?.attributes?.position && !child.userData?.viewerOverlay && !isHelperMesh(child)) {
			meshes.push(child)
		}
	})
	return meshes
}

/**
 * A model's point clouds, the ones a tool draws over it left out.
 *
 * @param {THREE.Object3D} root - The model
 * @return {THREE.Points[]} Its clouds, in a fixed order
 */
function cloudsOf(root) {
	const clouds = []
	root.traverse((child) => {
		if (child.isPoints && child.geometry?.attributes?.position && !child.userData?.viewerOverlay) {
			clouds.push(child)
		}
	})
	return clouds
}

/**
 * A model's clouds as one array of positions, in the root's own space, and the matrix that
 * takes them on into the space they are measured in. A scan is one cloud, at its root: its
 * own array is handed over as it is (the worker gets a copy) with the matrix.
 *
 * @param {THREE.Object3D} root - The model
 * @param {THREE.Points[]} clouds - Its clouds
 * @param {THREE.Matrix4} onward - From the root's space into the space measured in
 * @return {{positions: Float32Array, matrix: number[]}} What to send
 */
function cloudPositions(root, clouds, onward) {
	root.updateMatrixWorld(true)
	const toRoot = (cloud) => root.matrixWorld.clone().invert().multiply(cloud.matrixWorld)
	const drawn = (cloud) => Math.min(cloud.geometry.attributes.position.count, cloud.geometry.drawRange.count)
	if (clouds.length === 1) {
		const cloud = clouds[0]
		const count = drawn(cloud)
		return { positions: cloud.geometry.attributes.position.array.subarray(0, count * 3), matrix: onward.clone().multiply(toRoot(cloud)).toArray() }
	}
	const positions = new Float32Array(clouds.reduce((sum, cloud) => sum + drawn(cloud), 0) * 3)
	const point = new THREE.Vector3()
	let at = 0
	for (const cloud of clouds) {
		const matrix = toRoot(cloud)
		const attribute = cloud.geometry.attributes.position
		for (let i = 0; i < drawn(cloud); i++) {
			point.fromBufferAttribute(attribute, i).applyMatrix4(matrix)
			positions[at++] = point.x
			positions[at++] = point.y
			positions[at++] = point.z
		}
	}
	return { positions, matrix: onward.toArray() }
}

/**
 * Whether an object is drawn: it and every object above it are visible.
 *
 * @param {THREE.Object3D} object - The object
 * @return {boolean} Whether it is shown
 */
function isShown(object) {
	for (let node = object; node; node = node.parent) {
		if (!node.visible) {
			return false
		}
	}
	return true
}

/**
 * How large a few pixels are at a point, in world units.
 *
 * @param {THREE.Camera} camera - The camera
 * @param {number} height - The canvas's height, in CSS pixels
 * @param {THREE.Vector3} at - The point
 * @param {number} pixels - How many pixels
 * @return {number} World units
 */
function pixelsAt(camera, height, at, pixels) {
	if (camera.isOrthographicCamera) {
		return ((camera.top - camera.bottom) / (camera.zoom || 1) / Math.max(height, 1)) * pixels
	}
	const distance = camera.position.distanceTo(at)
	const fov = THREE.MathUtils.degToRad(camera.fov ?? 50)
	return ((2 * distance * Math.tan(fov / 2)) / Math.max(height, 1)) * pixels
}

/**
 * A mesh's geometry as plain arrays, its positions moved by `matrix`.
 *
 * @param {THREE.Mesh} mesh - The mesh
 * @param {THREE.Matrix4} matrix - Where its vertices go
 * @return {{positions: Float32Array, index: ?Uint32Array}} The part
 */
function partOf(mesh, matrix) {
	const attribute = mesh.geometry.attributes.position
	const positions = new Float32Array(attribute.count * 3)
	const vertex = new THREE.Vector3()
	for (let i = 0; i < attribute.count; i++) {
		vertex.fromBufferAttribute(attribute, i).applyMatrix4(matrix)
		positions[i * 3] = vertex.x
		positions[i * 3 + 1] = vertex.y
		positions[i * 3 + 2] = vertex.z
	}
	const index = mesh.geometry.index ? Uint32Array.from(mesh.geometry.index.array) : null
	return { positions, index }
}

/**
 * The material that colours changes. Reads the overlay's per-vertex `change`: the signed
 * distance to the earlier surface, in scene units.
 *
 * @param {number} tolerance - Changes this small or smaller are not drawn, in scene units
 * @param {number} range - The change drawn at full strength, in scene units
 * @param {?THREE.Plane[]} clippingPlanes - The model's open cut, if any
 * @param {number} [strongest] - How strong the largest change is, from 0 to 1
 * @return {THREE.ShaderMaterial} The material
 */
function createChangeMaterial(tolerance, range, clippingPlanes = null, strongest = STRONGEST) {
	const added = new THREE.Color(ADDED_COLOR)
	const removed = new THREE.Color(REMOVED_COLOR)
	const material = new THREE.ShaderMaterial({
		uniforms: {
			uTolerance: { value: tolerance },
			uRange: { value: range },
			uStrongest: { value: strongest },
			uAdded: { value: new THREE.Vector3(added.r, added.g, added.b) },
			uRemoved: { value: new THREE.Vector3(removed.r, removed.g, removed.b) },
		},
		vertexShader: `
			#include <common>
			#include <clipping_planes_pars_vertex>
			attribute float change;
			varying float vChange;
			void main() {
				vChange = change;
				vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
				gl_Position = projectionMatrix * mvPosition;
				#include <clipping_planes_vertex>
			}
		`,
		fragmentShader: `
			#include <common>
			#include <clipping_planes_pars_fragment>
			uniform float uTolerance;
			uniform float uRange;
			uniform float uStrongest;
			uniform vec3 uAdded;
			uniform vec3 uRemoved;
			varying float vChange;
			void main() {
				#include <clipping_planes_fragment>
				float size = abs(vChange);
				if (size <= uTolerance) discard;
				float strength = clamp((size - uTolerance) / max(uRange - uTolerance, 1e-12), 0.0, 1.0);
				gl_FragColor = vec4(vChange > 0.0 ? uAdded : uRemoved, mix(${FAINTEST.toFixed(2)}, uStrongest, strength));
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
 * @param {object} viewer - What it works with; each a ref, a getter or a value
 * @param {unknown} viewer.scene - The scene
 * @param {unknown} viewer.camera - The camera, to compile the colours' shader before it is drawn
 * @param {unknown} viewer.renderer - The renderer, likewise
 * @param {unknown} viewer.mmPerUnit - Millimetres in one scene unit
 * @return {object} `state`, `hoverMm` (the change under the pointer, in millimetres, while
 *   colours are shown), `run(openRoot, comparisonWrapper)`, `cancel()`, `clear()`, `sync()`
 *   and `changeAt(hit)`
 */
export function useVersionChanges({ scene, camera, renderer, mmPerUnit }) {
	const state = ref({ ...IDLE })
	const hoverMm = ref(null)
	let colours = null
	// What of the earlier version is no longer there
	let gone = null
	// Two scans' colours: { group, openRoot, cloud, mmPerLocal }
	let scanColours = null
	let controller = null
	let measured = null
	// Bumped by clear(): a run that settles after it has nothing left to draw on
	let generation = 0
	// The smallest change coloured, as chosen for this run, in millimetres; null: automatic
	let chosenMm = null
	// For a scan against a mesh, how far a point may be from it before it is left out, in
	// millimetres; null leaves none out
	let farMm = null

	const unit = () => read(mmPerUnit) || 1

	/**
	 * A run that stopped: cancelled, or failed.
	 *
	 * @param {Error} error - Why
	 * @param {number} started - The run's generation
	 */
	const failed = (error, started) => {
		if (started !== generation) {
			return
		}
		// A scan against a mesh keeps its far field, with its size, as the key keeps the
		// smallest change's
		const { scanMesh, farMm: far } = state.value
		const kept = { scanMesh, farMm: scanMesh ? far : null }
		if (error?.name === 'AbortError') {
			state.value = { ...IDLE, ...kept, state: 'cancelled' }
		} else {
			logger.warn('useVersionChanges', 'Could not measure what changed between the versions', error)
			state.value = { ...IDLE, ...kept, state: 'error' }
		}
	}

	// Pointing at the coloured model reads the change there, once a frame at most
	let hover = null
	const raycaster = new THREE.Raycaster()
	const pointer = new THREE.Vector2()
	const nextFrame = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16))
	const stopHover = () => {
		hover?.canvas.removeEventListener('pointermove', hover.onMove)
		hover = null
		hoverMm.value = null
	}
	/**
	 * Read the change under the pointer, at most once a frame.
	 *
	 * @param {function(THREE.Camera, HTMLCanvasElement): ?number} pick - The change, in
	 *   millimetres, where `raycaster` (set from the pointer) meets the model
	 */
	const startHover = (pick) => {
		const canvas = read(renderer)?.domElement
		if (!canvas?.addEventListener) {
			return
		}
		let waiting = false
		let last = null
		const listening = {
			canvas,
			onMove: (event) => {
				last = event
				if (waiting) {
					return
				}
				waiting = true
				nextFrame(() => {
					waiting = false
					const view = read(camera)
					if (hover !== listening || !view) {
						return
					}
					const rect = canvas.getBoundingClientRect()
					pointer.set(((last.clientX - rect.left) / rect.width) * 2 - 1, -((last.clientY - rect.top) / rect.height) * 2 + 1)
					raycaster.setFromCamera(pointer, view)
					hoverMm.value = pick(view, canvas, rect)
				})
			},
		}
		hover = listening
		canvas.addEventListener('pointermove', listening.onMove)
	}

	const dropColours = () => {
		stopHover()
		colours?.dispose()
		colours = null
		gone?.dispose()
		gone = null
		if (scanColours) {
			disposeCloudChangesOverlay(scanColours.group)
			scanColours = null
		}
		measured = null
	}

	/** Keep two scans' colours on the open scan: its place, its visibility, its point size. */
	const syncScanColours = () => {
		const { group, openRoot, cloud } = scanColours
		group.matrix.copy(openRoot.matrixWorld)
		group.matrixWorldNeedsUpdate = true
		group.visible = isShown(openRoot)
		for (const points of group.children) {
			points.material.size = cloud.material.size + 1
		}
	}

	/**
	 * Pointing at a coloured point reads its change: within 6 pixels of it, at the scan's depth.
	 *
	 * @param {THREE.Camera} view - The camera
	 * @param {HTMLCanvasElement} canvas - The canvas
	 * @param {DOMRect} rect - Where the canvas is
	 * @return {?number} Millimetres, positive when added and negative when removed
	 */
	const pickScanChange = (view, canvas, rect) => {
		if (!scanColours) {
			return null
		}
		const { group, mmPerLocal } = scanColours
		// Its matrix is set by sync; its world matrix otherwise waits for the next render
		group.updateMatrixWorld(true)
		// Only the coloured points have a change to read: the points left out (a bench, a room)
		// are often most of the scan, and one nearer the eye would hide a colour's reading
		const coloured = group.children.filter((points) => points.name !== LEFT_OUT_NAME)
		// Six pixels where the colours are: over the open model, which may be the mesh
		const sphere = new THREE.Sphere()
		for (const points of coloured) {
			if (!points.geometry.boundingSphere) {
				points.geometry.computeBoundingSphere()
			}
			sphere.union(points.geometry.boundingSphere)
		}
		// In world units: three.js (from r188) turns the threshold into the points' own units
		// by their world scale, the open root's (a loader's rescale) included
		raycaster.params.Points.threshold = pixelsAt(view, rect.height, sphere.center.applyMatrix4(group.matrixWorld), 6)
		// The point drawn, past what the cross-section cuts away
		const hit = firstDrawn(raycaster.intersectObjects(coloured, false))
		const value = hit ? hit.object.geometry.getAttribute('change').getX(hit.index) : NaN
		return Number.isFinite(value) ? value * mmPerLocal : null
	}

	/**
	 * Report what was measured point by point, and draw the points coloured over the open model.
	 *
	 * @param {object} result - measureCloudChanges' or measureSurfaceChanges' result, in the
	 *   open root's own units
	 * @param {THREE.Object3D} openRoot - The open model
	 * @param {THREE.Points} cloud - The scan the points are from: the colours are a pixel larger
	 * @param {number} mmPerLocal - Millimetres in one unit of the open root's own space
	 * @param {?THREE.Plane[]} clippingPlanes - The open model's cut, if any
	 * @param {boolean} [scanMesh] - A scan against a mesh: the key offers to leave far points out
	 */
	const showPointChanges = (result, openRoot, cloud, mmPerLocal, clippingPlanes, scanMesh = false) => {
		const unchanged = result.added.change.length === 0 && result.removed.change.length === 0
		state.value = {
			state: 'done',
			progress: 1,
			tolerance: result.tolerance * mmPerLocal,
			automatic: chosenMm === null,
			largestAdded: result.largestAdded * mmPerLocal,
			largestRemoved: result.largestRemoved * mmPerLocal,
			unchanged,
			scanMesh,
			farMm: scanMesh ? farMm : null,
			leftOut: result.leftOut ?? 0,
		}
		// The points left out are drawn grey even with nothing else coloured
		if (unchanged && !(result.far?.positions.length > 0)) {
			return
		}
		const group = createCloudChangesOverlay(result, {
			size: cloud.material.size,
			sizeAttenuation: cloud.material.sizeAttenuation,
			clippingPlanes,
		})
		scanColours = { group, openRoot, cloud, mmPerLocal }
		syncScanColours()
		read(scene).add(group)
		// With only points left out, nothing is coloured to read
		if (!unchanged) {
			startHover(pickScanChange)
		}
	}

	/**
	 * Measure what was added and removed between two scans, and colour it.
	 *
	 * @param {THREE.Object3D} openRoot - The open scan
	 * @param {THREE.Object3D} earlierRoot - The earlier scan, inside Compare's wrapper
	 * @param {number} started - This run's generation
	 * @param {THREE.Matrix4|null} placing - From the earlier root's space into the open
	 *   root's, as Align found it; null for the files' own coordinates
	 */
	const runScans = async (openRoot, earlierRoot, started, placing) => {
		const openClouds = cloudsOf(openRoot)
		openRoot.updateMatrixWorld(true)
		earlierRoot.updateMatrixWorld(true)
		// Measured in the open root's own space; the earlier scan's root is put there as
		// Overlay puts it: where Align fitted it, or shifted by its origin less the open one's
		const onward = placing ?? new THREE.Matrix4().makeTranslation(originOf(earlierRoot).sub(originOf(openRoot)))
		const open = cloudPositions(openRoot, openClouds, new THREE.Matrix4())
		const earlier = cloudPositions(earlierRoot, cloudsOf(earlierRoot), onward)
		const mmPerLocal = unit() * openRoot.matrixWorld.getMaxScaleOnAxis()

		const result = await measureScanChanges(open.positions, earlier.positions, {
			matrices: [open.matrix, earlier.matrix],
			millimetresPerUnit: mmPerLocal,
			toleranceMm: chosenMm,
			signal: controller.signal,
			onProgress: (done, total) => {
				if (started === generation) {
					state.value = { ...state.value, progress: total > 0 ? done / total : 0 }
				}
			},
		})
		if (started !== generation) {
			return
		}
		showPointChanges(result, openRoot, openClouds[0], mmPerLocal, openClouds[0].material.clippingPlanes ?? null)
	}

	/**
	 * Measure each point of a scan against a mesh's surface, one of them open, and colour the
	 * points that are off it.
	 *
	 * @param {THREE.Object3D} openRoot - The open model
	 * @param {THREE.Object3D} earlierRoot - The compared model, inside Compare's wrapper
	 * @param {number} started - This run's generation
	 * @param {THREE.Matrix4|null} placing - From the compared root's space into the open
	 *   root's, as Align found it; null for the files' own coordinates
	 */
	const runScanAgainstMesh = async (openRoot, earlierRoot, started, placing) => {
		const scanIsOpen = cloudsOf(openRoot).length > 0
		const scanRoot = scanIsOpen ? openRoot : earlierRoot
		const meshRoot = scanIsOpen ? earlierRoot : openRoot
		openRoot.updateMatrixWorld(true)
		earlierRoot.updateMatrixWorld(true)
		// Measured in the open root's own space; the compared root is put there as Overlay puts
		// it: where Align fitted it, or shifted by its origin less the open one's
		const onward = placing ?? new THREE.Matrix4().makeTranslation(originOf(earlierRoot).sub(originOf(openRoot)))
		const clouds = cloudsOf(scanRoot)
		const points = cloudPositions(scanRoot, clouds, scanIsOpen ? new THREE.Matrix4() : onward)
		const meshes = meshesOf(meshRoot)
		const surfaces = withPartsTogether(meshRoot, () => {
			meshRoot.updateMatrixWorld(true)
			const toSpace = (scanIsOpen ? onward.clone() : new THREE.Matrix4()).multiply(meshRoot.matrixWorld.clone().invert())
			return meshes.map((mesh) => partOf(mesh, toSpace.clone().multiply(mesh.matrixWorld)))
		})
		const mmPerLocal = unit() * openRoot.matrixWorld.getMaxScaleOnAxis()

		const result = await measureSurfaceChanges(points.positions, surfaces, {
			matrix: points.matrix,
			millimetresPerUnit: mmPerLocal,
			sign: scanIsOpen ? 1 : -1,
			toleranceMm: chosenMm,
			farMm,
			signal: controller.signal,
			onProgress: (done, total) => {
				if (started === generation) {
					state.value = { ...state.value, progress: total > 0 ? done / total : 0 }
				}
			},
		})
		if (started !== generation) {
			return
		}
		const material = scanIsOpen ? clouds[0].material : (Array.isArray(meshes[0]?.material) ? meshes[0].material[0] : meshes[0]?.material)
		showPointChanges(result, openRoot, clouds[0], mmPerLocal, material?.clippingPlanes ?? null, true)
	}

	/**
	 * Measure the open model against the earlier version and colour what changed.
	 *
	 * @param {THREE.Object3D} openRoot - The open model
	 * @param {THREE.Object3D} comparisonWrapper - The earlier version, as Compare holds it
	 * @param {THREE.Matrix4|null} [placing] - From the compared root's space into the open
	 *   root's, as Compare's placingOf gives it after Align; null for the files' own coordinates
	 * @param {object} [options] - Options
	 * @param {?number} [options.toleranceMm] - The smallest change coloured, in millimetres, as
	 *   chosen in the key; none, 0 or less for the automatic size
	 * @param {?number} [options.farMm] - For a scan against a mesh, points further than this
	 *   from the mesh, in millimetres, are left out; none, 0 or less leaves none out
	 * @return {Promise<void>} Settled when done, cancelled or failed; never rejects
	 */
	const run = async (openRoot, comparisonWrapper, placing = null, { toleranceMm = null, farMm: far = null } = {}) => {
		openRoot = toRaw(openRoot)
		comparisonWrapper = toRaw(comparisonWrapper)
		if (!openRoot || !comparisonWrapper || state.value.state === 'running') {
			return
		}
		const earlierRoot = comparisonModelRoot(comparisonWrapper)
		const kind = (root) => {
			const points = cloudsOf(root).length > 0
			const meshes = meshesOf(root).length > 0
			return points && meshes ? 'both' : (points ? 'scan' : 'mesh')
		}
		const openKind = kind(openRoot)
		const earlierKind = kind(earlierRoot)
		if (openKind === 'both' || earlierKind === 'both') {
			// Which of its points or its surface to measure would be a guess
			return
		}
		const started = ++generation
		chosenMm = Number.isFinite(toleranceMm) && toleranceMm > 0 ? toleranceMm : null
		farMm = Number.isFinite(far) && far > 0 ? far : null
		dropColours()
		controller = new AbortController()
		// The key's field for far points is there from the start, so it keeps the keyboard
		const scanMesh = (openKind === 'scan') !== (earlierKind === 'scan')
		state.value = { ...IDLE, state: 'running', scanMesh, farMm: scanMesh ? farMm : null }

		if (openKind === 'scan' || earlierKind === 'scan') {
			try {
				await (openKind === earlierKind ? runScans : runScanAgainstMesh)(openRoot, earlierRoot, started, placing)
			} catch (error) {
				failed(error, started)
			} finally {
				if (started === generation) {
					controller = null
				}
			}
			return
		}

		const meshes = meshesOf(openRoot)
		const { current, earlier, diagonal, placed } = withPartsTogether(openRoot, () => {
			openRoot.updateMatrixWorld(true)
			comparisonWrapper.updateMatrixWorld(true)
			// The earlier version's root gets the open model's placing, as Overlay gives it, and
			// where Align fitted it within that
			const toOpen = openRoot.matrixWorld.clone().multiply(placing ?? new THREE.Matrix4()).multiply(earlierRoot.matrixWorld.clone().invert())
			const box = new THREE.Box3()
			meshes.forEach((mesh) => box.expandByObject(mesh))
			return {
				current: meshes.map((mesh) => partOf(mesh, mesh.matrixWorld)),
				earlier: meshesOf(earlierRoot).map((mesh) => partOf(mesh, toOpen.clone().multiply(mesh.matrixWorld))),
				diagonal: box.isEmpty() ? 0 : box.getSize(new THREE.Vector3()).length(),
				placed: openRoot.matrixWorld.clone(),
			}
		})
		const tolerance = chosenMm === null ? changeTolerance(diagonal, unit()) : chosenMm / unit()

		try {
			const result = await measureChanges(current, earlier, {
				tolerance,
				signal: controller.signal,
				onProgress: (done, total) => {
					if (started === generation) {
						state.value = { ...state.value, progress: total > 0 ? done / total : 0 }
					}
				},
			})
			if (started !== generation) {
				return
			}
			// Of the changes on the open model: a part taken away far from the rest would leave
			// every other change at its faintest
			let range = MIN_RANGE_IN_TOLERANCES * tolerance
			for (const values of result.distance) {
				for (const value of values) {
					if (Number.isFinite(value)) {
						range = Math.max(range, Math.abs(value))
					}
				}
			}
			const unchanged = result.largestAdded <= tolerance && result.largestRemoved <= tolerance
			state.value = {
				state: 'done',
				progress: 1,
				tolerance: tolerance * unit(),
				automatic: chosenMm === null,
				largestAdded: result.largestAdded * unit(),
				largestRemoved: result.largestRemoved * unit(),
				unchanged,
				scanMesh: false,
				farMm: null,
				leftOut: 0,
			}
			measured = { meshes, distance: result.distance, cut: [], position: [] }
			if (unchanged) {
				return
			}
			const byMesh = new Map(meshes.map((mesh, i) => [mesh, i]))
			const finite = (values) => values.map((value) => (Number.isFinite(value) ? value : Math.sign(value) * FAR))
			const planesOf = (mesh) => (Array.isArray(mesh?.material) ? mesh.material[0] : mesh?.material)?.clippingPlanes ?? null
			const target = read(scene)
			const set = createOverlaySet(target, openRoot,
				(mesh) => createChangeMaterial(tolerance, range, planesOf(mesh)),
				(mesh) => {
					const i = byMesh.get(mesh)
					if (i === undefined) {
						return { change: new THREE.BufferAttribute(new Float32Array(mesh.geometry.attributes.position.count), 1) }
					}
					const change = new THREE.BufferAttribute(finite(result.distance[i]), 1)
					const cut = result.cut?.[i]
					if (!cut) {
						return { change }
					}
					const finer = cutGeometry(mesh.geometry, cut)
					measured.cut[i] = cut
					measured.position[i] = finer.position
					return { change, ...finer }
				},
				{ held: true })
			colours = set
			if (result.gone) {
				gone = createGoneOverlay(target, openRoot, { ...result.gone, change: finite(result.gone.change) }, placed, createChangeMaterial(tolerance, range, planesOf(meshes[0]), FAINTEST))
			}
			const drawnGone = gone
			startHover(() => {
				const hit = firstDrawn(raycaster.intersectObject(openRoot, true), (candidate) => candidate.object.isMesh && !candidate.object.userData?.viewerOverlay)
				// What is no longer there is read where it is nearer the eye than the model
				const off = drawnGone ? firstDrawn(raycaster.intersectObject(drawnGone.object, false), (candidate) => Math.abs(goneChangeAt(candidate)) > tolerance) : null
				if (off && !(hit && hit.distance <= off.distance)) {
					const change = goneChangeAt(off)
					return Math.abs(change) < FAR ? change * unit() : null
				}
				return hit ? changeAt(hit) : null
			})
			// Shown once its shader is compiled, as Print check's colours are
			compileQuietly(read(renderer), read(camera), target, [...set.overlays, ...(drawnGone ? [drawnGone] : [])].map(({ object }) => object)).then(() => {
				if (colours === set) {
					set.hold(false)
					drawnGone?.hold(false)
				}
			})
		} catch (error) {
			failed(error, started)
		} finally {
			if (started === generation) {
				controller = null
			}
		}
	}

	const cancel = () => controller?.abort()

	/** Stop any run and take the colours away. */
	const clear = () => {
		generation++
		controller?.abort()
		controller = null
		dropColours()
		state.value = { ...IDLE }
	}

	/** Keep the colours with their parts: shown only while the part is. */
	const sync = () => {
		colours?.sync()
		gone?.sync()
		if (scanColours) {
			syncScanColours()
		}
	}

	/**
	 * The change where the pointer is.
	 *
	 * @param {?{object: THREE.Object3D, faceIndex: number, point: THREE.Vector3}} hit - A raycast hit on the open model
	 * @return {?number} Millimetres, positive where material was added; null where not measured
	 */
	const changeAt = (hit) => {
		if (!measured || !hit || !Number.isInteger(hit.faceIndex) || !hit.point) {
			return null
		}
		const part = measured.meshes.indexOf(hit.object)
		if (part < 0) {
			return null
		}
		const values = measured.distance[part]
		const index = hit.object.geometry.index
		const cut = measured.cut[part]
		const point = hit.object.worldToLocal(hit.point.clone())
		const corners = cut
			? pieceAt(measured.position[part], cut, hit.faceIndex, point)
			: [0, 1, 2].map((k) => (index ? index.getX(hit.faceIndex * 3 + k) : hit.faceIndex * 3 + k))
		const value = changeOn(values, corners, cut ? measured.position[part] : hit.object.geometry.attributes.position, point)
		return Number.isFinite(value) ? value * unit() : null
	}

	return { state, hoverMm, run, cancel, clear, sync, changeAt }
}
