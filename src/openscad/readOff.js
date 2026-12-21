/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The model OpenSCAD writes (OFF, with a colour on each face), as triangles by colour. The
 * viewer's own OFF loader reads other programs' files, whose face colours can't be told
 * from the next face; OpenSCAD writes one face to a line.
 */

import earcut from 'earcut'

/** What OpenSCAD draws a face in that the design gives no colour. */
const YELLOW = '249 215 44'

/**
 * Cut a face of more than three corners into triangles. It may be concave, as a
 * polyhedron()'s can be, so it is cut in the plane it faces most.
 *
 * @param {number[]} corners - Its corners' places in `points`
 * @param {Float64Array} points - Every point's x, y and z
 * @return {number[]} The triangles' corners, three to each
 */
function triangulate(corners, points) {
	const normal = [0, 0, 0]
	corners.forEach((corner, i) => {
		const a = corner * 3
		const b = corners[(i + 1) % corners.length] * 3
		normal[0] += (points[a + 1] - points[b + 1]) * (points[a + 2] + points[b + 2])
		normal[1] += (points[a + 2] - points[b + 2]) * (points[a] + points[b])
		normal[2] += (points[a] - points[b]) * (points[a + 1] + points[b + 1])
	})
	const size = normal.map(Math.abs)
	const along = size.indexOf(Math.max(...size))
	// The two other axes, in the order that keeps a face seen from its front counter-clockwise
	const u = (along + 1) % 3
	const v = (along + 2) % 3
	const sign = normal[along] < 0 ? -1 : 1
	const flat = corners.flatMap((corner) => [points[corner * 3 + u] * sign, points[corner * 3 + v]])
	const cut = earcut(flat)
	const out = []
	for (let i = 0; i < cut.length; i += 3) {
		const [a, b, c] = [cut[i], cut[i + 1], cut[i + 2]]
		const area = (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[c * 2] - flat[a * 2]) * (flat[b * 2 + 1] - flat[a * 2 + 1])
		out.push(corners[a], corners[area < 0 ? c : b], corners[area < 0 ? b : c])
	}
	return out
}

/**
 * @param {string} text - What OpenSCAD wrote
 * @return {{color: number[], positions: Float32Array}[]} For each colour (red, green, blue
 *   and, when it is see-through, alpha, 0 to 255), its triangles' corners, with Y up
 */
export function readOff(text) {
	const lines = text.split('\n')
	const [pointCount, faceCount] = lines[1].split(' ').map(Number)
	const points = new Float64Array(pointCount * 3)
	for (let i = 0; i < pointCount; i++) {
		const [x, y, z] = lines[2 + i].split(' ')
		points[i * 3] = x
		points[i * 3 + 1] = y
		points[i * 3 + 2] = z
	}
	const byColor = new Map()
	for (let i = 0; i < faceCount; i++) {
		const [count, ...rest] = lines[2 + pointCount + i].trim().split(' ')
		const corners = rest.slice(0, count).map(Number)
		const color = rest.slice(count).join(' ') || YELLOW
		if (!byColor.has(color)) {
			byColor.set(color, [])
		}
		const triangles = byColor.get(color)
		for (const corner of corners.length === 3 ? corners : triangulate(corners, points)) {
			triangles.push(corner)
		}
	}
	return [...byColor].map(([color, corners]) => {
		const positions = new Float32Array(corners.length * 3)
		corners.forEach((corner, i) => {
			// From OpenSCAD's Z up to the viewer's Y up
			positions[i * 3] = points[corner * 3]
			positions[i * 3 + 1] = points[corner * 3 + 2]
			positions[i * 3 + 2] = -points[corner * 3 + 1]
		})
		return { color: color.split(' ').map(Number), positions }
	})
}
