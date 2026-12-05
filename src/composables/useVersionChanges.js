/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Compare's "Changes": the open model coloured where it differs from an earlier version of
 * the same file. Orange where material was added, purple where it was taken away, nothing
 * where the two agree to within a tolerance; the stronger the colour, the larger the change.
 *
 * The earlier version is measured where Overlay puts it: by the file's own coordinates, the
 * open model's placing applied to both. That holds whether Overlay is on or the two are side
 * by side, so the colours mean the same in either layout. The distances are measured in the
 * print-check worker (compare/versionChanges.js), and the colours are drawn the way Print
 * check draws thin walls: an overlay per part, in the scene beside the model
 * (printCheck/surfaceOverlay.js), so no export, thumbnail or render mode can see them.
 */

import { ref, isRef, toRaw } from 'vue'
import * as THREE from 'three'
import { createOverlaySet, compileQuietly } from '../printCheck/surfaceOverlay.js'
import { measureChanges } from '../printCheck/printCheckClient.js'
import { changeTolerance } from '../compare/versionChanges.js'
import { withPartsTogether } from '../utils/viewerTransforms.js'
import { isHelperMesh } from '../utils/modelScaleUtils.js'
import { comparisonModelRoot } from './useComparison.js'
import { logger } from '../utils/logger.js'

/** Material added: orange. With purple, a pair told apart with any colour vision. */
export const ADDED_COLOR = 0xe66100
/** Material taken away: purple. */
export const REMOVED_COLOR = 0x9a6fd8
// The colour's strength at the smallest change shown, and at the largest
const FAINTEST = 0.35
const STRONGEST = 0.85
// The largest change is shown at full strength, but never one under this many tolerances,
// so a model with only small changes is not painted as if it had large ones
const MIN_RANGE_IN_TOLERANCES = 4
// Stands for "no earlier surface at all" in the colour data, where the GPU would turn
// Infinity into NaN between vertices
const FAR = 1e30

const read = (source) => toRaw(isRef(source) ? source.value : (typeof source === 'function' ? source() : source))

const IDLE = Object.freeze({ state: 'idle', progress: 0, tolerance: 0, largestAdded: 0, largestRemoved: 0, unchanged: false })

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
 * @return {THREE.ShaderMaterial} The material
 */
function createChangeMaterial(tolerance, range, clippingPlanes = null) {
	const added = new THREE.Color(ADDED_COLOR)
	const removed = new THREE.Color(REMOVED_COLOR)
	const material = new THREE.ShaderMaterial({
		uniforms: {
			uTolerance: { value: tolerance },
			uRange: { value: range },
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
			uniform vec3 uAdded;
			uniform vec3 uRemoved;
			varying float vChange;
			void main() {
				#include <clipping_planes_fragment>
				float size = abs(vChange);
				if (size <= uTolerance) discard;
				float strength = clamp((size - uTolerance) / max(uRange - uTolerance, 1e-12), 0.0, 1.0);
				gl_FragColor = vec4(vChange > 0.0 ? uAdded : uRemoved, ${FAINTEST.toFixed(2)} + strength * ${(STRONGEST - FAINTEST).toFixed(2)});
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
	let controller = null
	let measured = null
	// Bumped by clear(): a run that settles after it has nothing left to draw on
	let generation = 0

	const unit = () => read(mmPerUnit) || 1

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
	const startHover = (openRoot) => {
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
					const hit = raycaster.intersectObject(openRoot, true).find((candidate) => candidate.object.isMesh && !candidate.object.userData?.viewerOverlay)
					hoverMm.value = hit ? changeAt(hit) : null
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
		measured = null
	}

	/**
	 * Measure the open model against the earlier version and colour what changed.
	 *
	 * @param {THREE.Object3D} openRoot - The open model
	 * @param {THREE.Object3D} comparisonWrapper - The earlier version, as Compare holds it
	 * @return {Promise<void>} Settled when done, cancelled or failed; never rejects
	 */
	const run = async (openRoot, comparisonWrapper) => {
		openRoot = toRaw(openRoot)
		comparisonWrapper = toRaw(comparisonWrapper)
		if (!openRoot || !comparisonWrapper || state.value.state === 'running') {
			return
		}
		const started = ++generation
		dropColours()
		controller = new AbortController()
		state.value = { ...IDLE, state: 'running' }

		const meshes = meshesOf(openRoot)
		const earlierRoot = comparisonModelRoot(comparisonWrapper)
		const { current, earlier, diagonal } = withPartsTogether(openRoot, () => {
			openRoot.updateMatrixWorld(true)
			comparisonWrapper.updateMatrixWorld(true)
			// The earlier version's root gets the open model's placing, as Overlay gives it
			const toOpen = openRoot.matrixWorld.clone().multiply(earlierRoot.matrixWorld.clone().invert())
			const box = new THREE.Box3()
			meshes.forEach((mesh) => box.expandByObject(mesh))
			return {
				current: meshes.map((mesh) => partOf(mesh, mesh.matrixWorld)),
				earlier: meshesOf(earlierRoot).map((mesh) => partOf(mesh, toOpen.clone().multiply(mesh.matrixWorld))),
				diagonal: box.isEmpty() ? 0 : box.getSize(new THREE.Vector3()).length(),
			}
		})
		const tolerance = changeTolerance(diagonal, unit())

		try {
			const result = await measureChanges(current, earlier, {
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
			const finiteLargest = [result.largestAdded, result.largestRemoved].filter(Number.isFinite)
			const range = Math.max(MIN_RANGE_IN_TOLERANCES * tolerance, ...finiteLargest)
			const unchanged = result.largestAdded <= tolerance && result.largestRemoved <= tolerance
			state.value = {
				state: 'done',
				progress: 1,
				tolerance: tolerance * unit(),
				largestAdded: result.largestAdded * unit(),
				largestRemoved: result.largestRemoved * unit(),
				unchanged,
			}
			measured = { meshes, distance: result.distance }
			if (unchanged) {
				return
			}
			const byMesh = new Map(meshes.map((mesh, i) => [mesh, result.distance[i]]))
			const target = read(scene)
			const set = createOverlaySet(target, openRoot,
				(mesh) => createChangeMaterial(tolerance, range, (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.clippingPlanes ?? null),
				(mesh) => {
					const values = byMesh.get(mesh)
					const data = values ? values.map((value) => (Number.isFinite(value) ? value : FAR)) : new Float32Array(mesh.geometry.attributes.position.count)
					return { change: new THREE.BufferAttribute(data, 1) }
				},
				{ held: true })
			colours = set
			startHover(openRoot)
			// Shown once its shader is compiled, as Print check's colours are
			compileQuietly(read(renderer), read(camera), target, set.overlays.map(({ object }) => object)).then(() => {
				if (colours === set) {
					set.hold(false)
				}
			})
		} catch (error) {
			if (started !== generation) {
				return
			}
			if (error?.name === 'AbortError') {
				state.value = { ...IDLE, state: 'cancelled' }
			} else {
				logger.warn('useVersionChanges', 'Could not measure what changed between the versions', error)
				state.value = { ...IDLE, state: 'error' }
			}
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
	const sync = () => colours?.sync()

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
		const corners = [0, 1, 2].map((k) => (index ? index.getX(hit.faceIndex * 3 + k) : hit.faceIndex * 3 + k))
		const position = hit.object.geometry.attributes.position
		const [a, b, c] = corners.map((v) => new THREE.Vector3().fromBufferAttribute(position, v).applyMatrix4(hit.object.matrixWorld))
		const weights = THREE.Triangle.getBarycoord(hit.point, a, b, c, new THREE.Vector3())
		if (!weights) {
			return null
		}
		const value = values[corners[0]] * weights.x + values[corners[1]] * weights.y + values[corners[2]] * weights.z
		return Number.isFinite(value) ? value * unit() : null
	}

	return { state, hoverMm, run, cancel, clear, sync, changeAt }
}
