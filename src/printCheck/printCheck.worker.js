/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The print-check worker: everything Print check does to every vertex or triangle, so the
 * page's thread only draws. The fit, overhangs, volume and area, and whether each part is
 * closed, are measured for one open Print check by a worker that keeps the model's
 * geometry between requests (a session); the wall thickness runs in a worker of its own.
 * three-mesh-bvh is imported here and nowhere else, so the viewer never downloads it
 * until someone runs a check.
 *
 * In:  { id, type: 'load', parts: [{ positions, index, surface }] }      a session's model
 *      { id, type: 'measure', matrices, axes, thresholdDeg, bedEpsilon } on that model
 *        , groups                                                         and its joined parts
 *      { id, type: 'closed', matrices, millimetresPerUnit }              on that model
 *      { id, type: 'bestSide', matrices, axes, thresholdDeg, bedEpsilon } on that model
 *      { id, type: 'analyze', parts: [{ positions, index }], scales, matrices,
 *        millimetresPerUnit }
 *      { id, type: 'thickness', parts: [{ positions, index, normals }], budget }
 *      { id, type: 'repair', parts: [{ positions, index }], millimetresPerUnit }
 *      { id, type: 'changes', parts: [{ positions, index }], split,     the open version's
 *        tolerance }                                                     parts, then the earlier's
 *      { id, type: 'cloudChanges', parts: [{ positions }, { positions }], matrices,
 *        millimetresPerUnit, toleranceMm }                               the open scan, then the
 *                                                                        earlier, each moved by
 *                                                                        its matrix
 *      { id, type: 'surfaceChanges', parts: [{ positions }, { positions, index }, …],
 *        matrix, millimetresPerUnit, sign, toleranceMm, farMm }          a scan's points, moved
 *                                                                        by the matrix, then a
 *                                                                        mesh's parts
 *      { id, type: 'align', parts: [{ positions, normals }, …] }       the model to move, then
 *                                                                        the one it fits, in mm,
 *                                                                        with normals for a mesh
 * Out: { id, type: 'progress', done, total } while a thickness check, a repair or a
 *      measurement of changes runs, then
 *      { id, type: 'result', result } or { id, type: 'error', message }
 *
 * The mesh analysis and the repair (meshAnalysis.js, meshRepair.js) are the same plain
 * modules the tests run. Meshes that are pieces of one surface (partGroups.js) are looked at
 * and mended as one, here and by the closed check. Each works on a copy of the model in a worker of its own, which is
 * ended to cancel it.
 *
 * Compare's "Changes" (compare/versionChanges.js) runs here too, in a worker of its own: it
 * needs three-mesh-bvh, which is loaded nowhere else. So does Changes between two scans
 * (compare/cloudChanges.js), which needs no more than its own k-d tree but shares the
 * client, the progress and the cancelling. A scan against a mesh is measured point to
 * surface here too (versionChanges.measureSurfaceChanges).
 */

import { edgeReport } from './closedMesh.js'
import { analyzeMesh } from './meshAnalysis.js'
import { repairMesh } from './meshRepair.js'
import { groupParts } from './partGroups.js'
import { measurePartThickness } from './thickness.js'
import { measureSurface } from './surfaceMeasures.js'
import { bestSide } from './bestSide.js'
import { measureChanges, measureSurfaceChanges } from '../compare/versionChanges.js'
import { measureCloudChanges } from '../compare/cloudChanges.js'
import { alignPoints } from '../compare/align.js'

/**
 * Move points by a matrix, in place.
 *
 * @param {Float32Array} positions - xyz per point
 * @param {?number[]} m - 16 numbers, column-major as three.js keeps them; none leaves them
 */
function transformPoints(positions, m) {
	if (!m) {
		return
	}
	for (let i = 0; i + 2 < positions.length; i += 3) {
		const x = positions[i]
		const y = positions[i + 1]
		const z = positions[i + 2]
		const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1
		positions[i] = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w
		positions[i + 1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w
		positions[i + 2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w
	}
}

// The session's model, from 'load'
let held = []

self.onmessage = (event) => {
	const { id, type, parts, budget, scales, millimetresPerUnit, toleranceMm, farMm, split, tolerance, matrices, matrix, sign } = event.data
	try {
		if (type === 'load') {
			held = parts
			self.postMessage({ id, type: 'result', result: true })
			return
		}
		if (type === 'measure') {
			self.postMessage({ id, type: 'result', result: measureSurface(held, event.data) })
			return
		}
		if (type === 'bestSide') {
			self.postMessage({ id, type: 'result', result: bestSide(held, event.data) })
			return
		}
		if (type === 'closed') {
			// A part drawn many times is sent as the same part each time, and gone through once
			const known = new Map()
			held.forEach((part) => part.surface && !known.has(part) && known.set(part, edgeReport(part)))
			const surfaces = held.map((_, i) => i).filter((i) => held[i].surface)
			const reports = groupParts(surfaces.map((i) => held[i]), {
				matrices: matrices && surfaces.map((i) => matrices[i]),
				millimetresPerUnit,
				mayBeOpen: (i) => !!matrices && !known.get(held[surfaces[i]]).closed,
			}).map(({ members, mesh }) => ({
				...(mesh ? edgeReport(mesh) : known.get(held[surfaces[members[0]]])),
				members: members.map((i) => surfaces[i]),
			}))
			self.postMessage({ id, type: 'result', result: reports })
			return
		}
		if (type === 'analyze') {
			// What is wrong with each mesh, in a worker of its own (see printCheckClient.analyzeParts);
			// `scales` is the millimetres in one of each part's own units
			const known = new Map()
			const own = parts.map((part, i) => {
				const key = scales?.[i]
				if (!known.has(part)) {
					known.set(part, new Map())
				}
				const at = known.get(part)
				if (!at.has(key)) {
					at.set(key, analyzeMesh({ positions: part.positions, index: part.index, millimetresPerUnit: key }))
				}
				return at.get(key)
			})
			// Parts that are open on their own may be closed together, which their places tell
			const result = groupParts(parts, { matrices, millimetresPerUnit, mayBeOpen: (i) => !!matrices && own[i].openEdges > 0 })
				.map(({ members, mesh }) => (mesh ? analyzeMesh({ ...mesh, millimetresPerUnit }) : own[members[0]]))
			self.postMessage({ id, type: 'result', result })
			return
		}
		if (type === 'repair') {
			const meshes = groupParts(parts, { millimetresPerUnit }).map(({ members, mesh }) => mesh ?? parts[members[0]])
			const repaired = meshes.map((part, i) => {
				const result = repairMesh({ positions: part.positions, index: part.index, millimetresPerUnit }, {
					onProgress: (fraction) => self.postMessage({ id, type: 'progress', done: Math.round(((i + fraction) / meshes.length) * 1000), total: 1000 }),
				})
				// The closed-mesh check, run on the result
				return { ...result, closedReport: edgeReport({ positions: result.positions, index: result.index }) }
			})
			self.postMessage({ id, type: 'result', result: repaired }, repaired.flatMap((part) => [part.positions.buffer, part.index.buffer]))
			return
		}
		if (type === 'changes') {
			const result = measureChanges(parts.slice(0, split), parts.slice(split), {
				tolerance,
				onProgress: (done, total) => self.postMessage({ id, type: 'progress', done, total }),
			})
			const arrays = [...result.distance, ...result.cut.flatMap((cut) => Object.values(cut ?? {})), ...Object.values(result.gone ?? {})]
			self.postMessage({ id, type: 'result', result }, arrays.map((values) => values.buffer))
			return
		}
		if (type === 'align') {
			// Compare's Align (compare/align.js): beside Changes, with its k-d tree
			const result = alignPoints(parts[0].positions, parts[1].positions, {
				sourceNormals: parts[0].normals,
				targetNormals: parts[1].normals,
				onProgress: (done, total) => self.postMessage({ id, type: 'progress', done, total }),
			})
			self.postMessage({ id, type: 'result', result })
			return
		}
		if (type === 'cloudChanges') {
			// The arrays are this worker's own copies: moved, then reordered, in place
			parts.forEach((part, i) => transformPoints(part.positions, matrices?.[i]))
			const result = measureCloudChanges(parts[0].positions, parts[1].positions, {
				millimetresPerUnit,
				toleranceMm,
				onProgress: (done, total) => self.postMessage({ id, type: 'progress', done, total }),
			})
			const buffers = [result.added.positions, result.added.change, result.removed.positions, result.removed.change].map((values) => values.buffer)
			self.postMessage({ id, type: 'result', result }, buffers)
			return
		}
		if (type === 'surfaceChanges') {
			// A scan against a mesh: the scan's points, this worker's own copy, moved in place
			transformPoints(parts[0].positions, matrix)
			const result = measureSurfaceChanges(parts[0].positions, parts.slice(1), {
				millimetresPerUnit,
				toleranceMm,
				farMm,
				sign,
				onProgress: (done, total) => self.postMessage({ id, type: 'progress', done, total }),
			})
			const buffers = [result.added.positions, result.added.change, result.removed.positions, result.removed.change, result.far.positions].map((values) => values.buffer)
			self.postMessage({ id, type: 'result', result }, buffers)
			return
		}
		if (type === 'thickness') {
			const total = parts.reduce((sum, part) => sum + Math.floor((part.index ? part.index.length : part.positions.length / 3) / 3), 0)
			let before = 0
			const result = parts.map((part) => {
				const measured = measurePartThickness(part, {
					budget,
					onProgress: (done, partTotal) => self.postMessage({ id, type: 'progress', done: before + done, total: Math.max(total, before + partTotal) }),
				})
				before += Math.floor((part.index ? part.index.length : part.positions.length / 3) / 3)
				return measured
			})
			self.postMessage({ id, type: 'result', result }, result.flatMap((part) => [part.thickness.buffer, part.triangleThickness.buffer]))
			return
		}
		throw new Error(`Unknown print-check job: ${type}`)
	} catch (error) {
		self.postMessage({ id, type: 'error', message: error?.message || String(error) })
	}
}
