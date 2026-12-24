/**
 * Edges composable
 * Draws the outlines of the models on screen over their shading (edges/modelEdges.js),
 * which is loaded the first time a model shows them
 */

import { toRaw } from 'vue'
import { logger } from '../utils/logger.js'

/**
 * @param {object} [options] - Options
 * @param {{triangles: number, meshes: number}} [options.limits] - The largest model that gets
 *   edges; the full viewer's by default (edges/outlinedMeshes.js)
 */
export function useModelEdges({ limits } = {}) {
	// model -> what ends its edges
	const drawn = new Map()

	const draw = async (scene, root, signal) => {
		try {
			const { drawModelEdges } = await import('../edges/modelEdges.js')
			await drawModelEdges(scene, root, { signal, limits })
		} catch (error) {
			logger.warn('useModelEdges', 'Could not draw the edges', error)
		}
	}

	/**
	 * Draw the edges of these models, and of no other.
	 *
	 * @param {THREE.Scene} scene - The scene they are in
	 * @param {Array<?THREE.Object3D>} models - The models; empty for none
	 * @return {Promise<void>} Settled once they are drawn
	 */
	const show = async (scene, models) => {
		const wanted = new Set(models.filter(Boolean).map(toRaw))
		for (const [root, controller] of drawn) {
			if (!wanted.has(root)) {
				controller.abort()
				drawn.delete(root)
			}
		}
		const added = [...wanted].filter((root) => !drawn.has(root))
		await Promise.all(added.map((root) => {
			const controller = new AbortController()
			drawn.set(root, controller)
			return draw(toRaw(scene), root, controller.signal)
		}))
	}

	/** Take every edge away. */
	const clear = () => {
		drawn.forEach((controller) => controller.abort())
		drawn.clear()
	}

	return { show, clear }
}
