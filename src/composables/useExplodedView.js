/**
 * Exploded view composable
 * Animates multi-mesh models outward from their common centroid
 *
 * Each part's own position is recorded in the registry of what viewer tools move
 * (viewerTransforms) before it is first moved, so a thumbnail, and an export, can put
 * the parts back together.
 */

import { ref, shallowRef, computed, toRaw } from 'vue'
import { Vector3, Box3 } from 'three'
import { logger } from '../utils/logger.js'
import { MOVED_BY, ownTransformOf, rememberOwnTransform } from '../utils/viewerTransforms.js'

export function useExplodedView() {
	const isActive = ref(false)
	const factor = ref(0) // 0 = assembled, 1 = fully exploded
	const meshData = ref([]) // { mesh, originalPos, direction }
	const modelRef = shallowRef(null)
	const centroid = new Vector3()
	// How many exports have the parts put back together: two at once must both finish
	// before the model explodes again
	let suspended = 0
	// Which model the count is for: a new one starts a count of its own, and an export
	// still running on the last one must not use it up
	let generation = 0

	const hasMeshes = computed(() => meshData.value.length > 1)

	/**
	 * Collect all meshes and compute explosion directions from centroid
	 * @param {THREE.Object3D} model
	 */
	const init = (model) => {
		if (!model) return
		modelRef.value = model
		// An export still running holds the model it started with; this one is shown
		suspended = 0
		generation++

		// Collect all meshes
		const meshes = []
		model.traverse((child) => {
			if (child.isMesh) {
				meshes.push(child)
			}
		})

		if (meshes.length < 2) {
			logger.info('useExplodedView', 'Model has fewer than 2 meshes, exploded view not useful')
			meshData.value = []
			// Nothing to take apart: the tool goes off rather than stay on with no effect
			isActive.value = false
			factor.value = 0
			return
		}

		// Compute centroid of all mesh centers
		centroid.set(0, 0, 0)
		const box = new Box3()
		const meshCenter = new Vector3()

		const entries = meshes.map((mesh) => {
			// Where the model puts the part, whatever moved it since
			rememberOwnTransform(mesh, MOVED_BY.exploded)
			const originalPos = ownTransformOf(mesh).position.clone()
			box.setFromObject(mesh)
			box.getCenter(meshCenter)
			return {
				mesh,
				center: meshCenter.clone(),
				originalPos,
			}
		})

		// Average of all mesh centers = model centroid
		entries.forEach((e) => centroid.add(e.center))
		centroid.divideScalar(entries.length)

		// Compute model size for scaling explosion distance
		const modelBox = new Box3().setFromObject(model)
		const modelSize = modelBox.getSize(new Vector3())
		const maxDim = Math.max(modelSize.x, modelSize.y, modelSize.z) || 1

		// For each mesh, compute direction from centroid and scale by model size
		meshData.value = entries.map((e) => {
			const direction = new Vector3().subVectors(e.center, centroid)
			const dist = direction.length()
			// Normalise direction; if mesh is at centroid, push it along a random axis
			if (dist < 0.001) {
				direction.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
			}
			direction.normalize()
			// Scale explosion distance proportional to model size
			direction.multiplyScalar(maxDim * 0.8)
			// The move was found in the world, and a position is in its parent's frame: a
			// root scaled into another unit (a USDZ stage, an FBX) or turned upright (Z-up)
			// would otherwise move its parts by its own scale, along its own axes
			const parent = e.mesh.parent
			if (parent) {
				const start = parent.worldToLocal(centroid.clone())
				direction.copy(parent.worldToLocal(centroid.clone().add(direction)).sub(start))
			}
			return {
				mesh: e.mesh,
				originalPos: e.originalPos,
				direction,
			}
		})

		// A view left exploded stays exploded for the next model, by the same amount, as
		// the panel shows it
		if (isActive.value) {
			applyExplosion()
		}

		logger.info('useExplodedView', 'Initialized', { meshCount: meshData.value.length })
	}

	/**
	 * Set the explosion factor and move meshes
	 * @param {number} newFactor 0..1
	 */
	const setFactor = (newFactor) => {
		factor.value = Math.max(0, Math.min(1, newFactor))
		applyExplosion()
	}

	/**
	 * Apply current factor to mesh positions
	 */
	/*
	 * Annotations and measurements follow the part they are on: they are told before the
	 * parts move, so each point is matched to its part where both still are.
	 */
	let beforeMove = null
	const onBeforeMove = (callback) => { beforeMove = callback }

	/**
	 * Each part, placed as it is now and as it is with the parts together: its parent's
	 * world matrix and its own, its position put back where the model has it.
	 *
	 * @return {Array<{mesh: object, placement: Matrix4, assembled: Matrix4}>}
	 */
	const parts = () => meshData.value.map(({ mesh: entry, originalPos }) => {
		// The mesh itself: its triangles are read, and a proxy would slow every read
		const mesh = toRaw(entry)
		mesh.updateWorldMatrix(true, false)
		const own = mesh.matrix.clone().setPosition(originalPos)
		const assembled = mesh.parent ? mesh.parent.matrixWorld.clone().multiply(own) : own
		return { mesh, placement: mesh.matrixWorld.clone(), assembled }
	})

	const applyExplosion = () => {
		if (meshData.value.length > 0) {
			beforeMove?.()
		}
		// While an export has the parts together, the slider moves nothing until it ends
		const amount = suspended > 0 ? 0 : factor.value
		meshData.value.forEach(({ mesh, originalPos, direction }) => {
			mesh.position.set(
				originalPos.x + direction.x * amount,
				originalPos.y + direction.y * amount,
				originalPos.z + direction.z * amount,
			)
		})
	}

	/**
	 * Move the parts for an export and bring their matrices up to date at once: USDZ
	 * reads each object's `matrix` as its export starts, and only microtasks run before
	 * that, so no frame of the viewer would refresh them first.
	 */
	const moveForExport = () => {
		applyExplosion()
		modelRef.value?.updateMatrixWorld(true)
	}

	/**
	 * Whether the parts are apart. Only then has an export anything to put back: moving
	 * them otherwise would put every mesh at its loaded position, out of the pose a
	 * paused animation holds them in, which nothing would restore.
	 * @return {boolean}
	 */
	const isApart = () => isActive.value && factor.value > 0

	/**
	 * Put the parts back together for a while (an export written asynchronously, say)
	 * without leaving exploded view; `resume` explodes them again by the current amount.
	 * Counted whether or not the parts are apart, so the slider stays still until the
	 * last export is done.
	 * @return {number} The token to hand `resume`
	 */
	const suspend = () => {
		if (suspended++ === 0 && isApart()) {
			moveForExport()
		}
		return generation
	}

	/**
	 * End one suspension. A token from before the current model was loaded does
	 * nothing: its export held the last model, whose count was dropped.
	 * @param {number} token - What `suspend` returned
	 */
	const resume = (token) => {
		if (token !== generation || suspended === 0) {
			return
		}
		if (--suspended === 0 && isApart()) {
			moveForExport()
		}
	}

	/**
	 * Toggle exploded view on/off
	 */
	const toggle = () => {
		if (!hasMeshes.value) return
		isActive.value = !isActive.value
		if (!isActive.value) {
			// Reset to assembled
			factor.value = 0
			applyExplosion()
		} else {
			// Default to half-exploded
			factor.value = 0.5
			applyExplosion()
		}
		logger.info('useExplodedView', 'Toggled', { active: isActive.value })
	}

	/**
	 * Clean up and reset positions
	 */
	const dispose = () => {
		// Restore original positions
		meshData.value.forEach(({ mesh, originalPos }) => {
			mesh.position.copy(originalPos)
		})
		meshData.value = []
		modelRef.value = null
		isActive.value = false
		factor.value = 0
		logger.info('useExplodedView', 'Disposed')
	}

	return {
		isActive,
		factor,
		hasMeshes,
		init,
		parts,
		onBeforeMove,
		setFactor,
		toggle,
		suspend,
		resume,
		dispose,
	}
}
