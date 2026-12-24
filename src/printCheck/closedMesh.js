/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Whether a part is closed: every edge shared by exactly two triangles, so it has an
 * inside a slicer can fill. Vertices at the same place are welded first, as an STL has no
 * shared ones: every triangle has its own three. Print check asks it in a worker, of any
 * mesh; the statistics (utils/modelMeasures.js) on the page's own thread as a model opens,
 * so only of indexed meshes up to 500,000 triangles.
 *
 * Plain module, no DOM and no three.js, so the worker can import it.
 */

import { measureBounds, weldVertices } from './meshWeld.js'

/**
 * Count a part's open and over-shared edges.
 *
 * @param {object} part - The part's geometry
 * @param {Float32Array|Float64Array} part.positions - xyz per vertex
 * @param {?(Uint16Array|Uint32Array)} part.index - Three vertex indices per triangle, or
 *   null for one triangle per three vertices
 * @param {number} [part.tolerance] - Vertices this close, as a fraction of the part's
 *   largest extent, are the same vertex
 * @return {{boundaryEdges: number, nonManifoldEdges: number, closed: boolean}} The counts;
 *   closed when there are none of either and at least one triangle
 */
export function edgeReport({ positions, index = null, tolerance = 1e-6 }) {
	const bounds = measureBounds(positions)
	// Of all three axes together: corners far from the origin are as coarse as they are far
	const extent = Math.max(...bounds.max) - Math.min(...bounds.min) || 1
	const { ids, count } = weldVertices(positions, extent * tolerance, bounds)

	const triangles = Math.floor((index ? index.length : ids.length) / 3)
	// One number an edge, the same from either side: sorted, an edge's uses are neighbours,
	// which counts them several times faster than a map of a large part's edges would
	const edges = new Float64Array(triangles * 3)
	let used = 0
	const addEdge = (a, b) => {
		edges[used++] = a < b ? a * count + b : b * count + a
	}
	for (let t = 0; t < triangles; t++) {
		const a = ids[index ? index[t * 3] : t * 3]
		const b = ids[index ? index[t * 3 + 1] : t * 3 + 1]
		const c = ids[index ? index[t * 3 + 2] : t * 3 + 2]
		// A broken vertex, or a triangle collapsed to a line or a point, has no edges to share
		if (a < 0 || b < 0 || c < 0 || a === b || b === c || a === c) {
			continue
		}
		addEdge(a, b)
		addEdge(b, c)
		addEdge(c, a)
	}

	const sorted = edges.subarray(0, used).sort()
	let boundaryEdges = 0
	let nonManifoldEdges = 0
	for (let start = 0, end; start < used; start = end) {
		end = start + 1
		while (end < used && sorted[end] === sorted[start]) {
			end++
		}
		if (end - start === 1) {
			boundaryEdges++
		} else if (end - start > 2) {
			nonManifoldEdges++
		}
	}
	return { boundaryEdges, nonManifoldEdges, closed: used > 0 && boundaryEdges === 0 && nonManifoldEdges === 0 }
}

/**
 * Whether a whole model is closed: every part is.
 *
 * @param {Array<{closed: boolean}>} reports - One edgeReport per part
 * @return {{closed: boolean, openParts: number}} Closed, and how many parts are not
 */
export function modelClosed(reports) {
	const openParts = reports.filter((report) => !report.closed).length
	return { closed: reports.length > 0 && openParts === 0, openParts }
}
