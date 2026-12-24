/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Finds the edges of a model's shapes when the page has time for it: a small model's on the
 * page, a larger one's in a worker, so the page answers meanwhile. Each shape is worked out
 * once and kept with it, so switching Edges off and on is instant.
 */

import { facesOf } from '../loaders/brepFaces.js'
import { logger } from '../utils/logger.js'
import { createEdgesWorker } from './createEdgesWorker.js'
import { featureEdges } from './featureEdges.js'
import { trianglesOf } from './outlinedMeshes.js'

/** Up to this many triangles, starting a worker takes longer than the work, some 10 ms. */
const ON_PAGE_TRIANGLES = 20_000

// geometry -> its lines, as featureEdges gives them
const found = new WeakMap()

/** @return {Promise<void>} Settled when the page is idle, or after a second at most */
function whenIdle() {
	return new Promise((resolve) => {
		if (typeof window.requestIdleCallback === 'function') {
			window.requestIdleCallback(() => resolve(), { timeout: 1000 })
		} else {
			setTimeout(resolve, 50)
		}
	})
}

/**
 * A shape's arrays, copies of its own: they are given away to the worker, and an array read
 * from a GLB is a window on the whole file, all of which would be copied with it.
 *
 * @param {THREE.BufferGeometry} geometry - The shape
 * @return {{positions: Float32Array, index: ?ArrayBufferView, faceOf: ?Uint32Array}} What featureEdges takes
 */
function arraysOf(geometry) {
	const position = geometry.attributes.position
	let positions
	if (position.array instanceof Float32Array && position.itemSize === 3 && !position.isInterleavedBufferAttribute) {
		positions = position.array.slice(0, position.count * 3)
	} else {
		// Interleaved, or small whole numbers, as a compressed glTF has them
		positions = new Float32Array(position.count * 3)
		for (let i = 0; i < position.count; i++) {
			positions[i * 3] = position.getX(i)
			positions[i * 3 + 1] = position.getY(i)
			positions[i * 3 + 2] = position.itemSize > 2 ? position.getZ(i) : 0
		}
	}
	return { positions, index: geometry.index?.array.slice() ?? null, faceOf: facesOf(geometry)?.slice() ?? null }
}

/**
 * @param {Worker} worker - A worker of edges.worker.js, with nothing else asked of it
 * @param {object} arrays - arraysOf a shape, given away
 * @param {AbortSignal} signal - Stops the wait
 * @return {Promise<Uint32Array>} Its lines
 */
function ask(worker, arrays, signal) {
	return new Promise((resolve, reject) => {
		const stop = () => reject(signal.reason)
		signal.addEventListener('abort', stop, { once: true })
		const settle = (settled) => (value) => {
			signal.removeEventListener('abort', stop)
			settled(value)
		}
		worker.onmessage = ({ data }) => (data.lines ? settle(resolve)(data.lines) : settle(reject)(new Error(data.message)))
		worker.onerror = (event) => settle(reject)(new Error(event?.message || 'The edges worker failed'))
		worker.postMessage(arrays, Object.values(arrays).filter(Boolean).map((array) => array.buffer))
	})
}

/**
 * @param {THREE.BufferGeometry[]} geometries - Different shapes
 * @param {AbortSignal} signal - Stops it, and ends the worker
 * @param {function(THREE.BufferGeometry, Uint32Array): void} onFound - Told each shape's
 *   lines as they are found: pairs of its vertices
 * @return {Promise<void>} Settled when all are found; rejects when stopped
 */
export async function findEdges(geometries, signal, onFound) {
	const missing = geometries.filter((geometry) => !found.has(geometry))
	geometries.filter((geometry) => found.has(geometry)).forEach((geometry) => onFound(geometry, found.get(geometry)))
	if (missing.length === 0) {
		return
	}
	await whenIdle()
	signal.throwIfAborted()

	let worker = null
	if (missing.reduce((sum, geometry) => sum + trianglesOf(geometry), 0) > ON_PAGE_TRIANGLES) {
		try {
			worker = createEdgesWorker()
		} catch (error) {
			logger.warn('findEdges', 'No worker to find edges in; the page does it', error)
		}
	}
	// What the page has worked through without a pause
	let onPage = 0
	try {
		for (const geometry of missing) {
			let lines = null
			if (worker) {
				try {
					lines = await ask(worker, arraysOf(geometry), signal)
				} catch (error) {
					signal.throwIfAborted()
					logger.warn('findEdges', 'The worker could not find the edges; the page does it', error)
					worker.terminate()
					worker = null
				}
			}
			if (!lines) {
				onPage += trianglesOf(geometry)
				if (onPage > ON_PAGE_TRIANGLES) {
					await whenIdle()
					signal.throwIfAborted()
					onPage = trianglesOf(geometry)
				}
				lines = featureEdges(arraysOf(geometry))
			}
			found.set(geometry, lines)
			onFound(geometry, lines)
		}
	} finally {
		worker?.terminate()
	}
}
