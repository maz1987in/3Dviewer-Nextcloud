/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The round hole or shaft a click is on, for its diameter. No format a mesh comes in says
 * which of its triangles were a cylinder, not even a CAD file once it is cut into them. So
 * it is followed from the click: along the rim, or over the wall, for as long as it stays on
 * one circle. Only the triangles in a box round the click are joined, twice as large each
 * time until all of the feature is in it: a hole in a large model costs what the hole does.
 */

import * as THREE from 'three'
import { MOST_TURN, OFF, across, fitBall, fitCircle, goesRound, grainOf } from './circleFit.js'
import { bendsAt, eachTriangle, gather, joinTriangles, planesBefore, readerOf } from './surfacePatch.js'
import { RIM_BEND } from './surfaceSnap.js'
import { curvesInRun } from '../drawings/curveCentres.js'

/** The most triangles joined for one click; a larger face is fitted by what is near it */
const MOST_TRIANGLES = 60000

const TURN = Math.cos(MOST_TURN)
/** Two triangles that turn less than this are one side of the wall */
const LEVEL = Math.cos(0.2 * Math.PI / 180)
/** How far a wall may lean from its axis: the sine of the angle */
const LEAN = 0.02
/**
 * How far off the circle so far the next point may be, as a part of the radius: the circle
 * through the first few sides is a rough one. goesRound has the last word.
 */
const NEXT = 0.04
/** And off the circle found, further along its axis: the other side of a thin pipe is no nearer */
const NEAR = 0.01
/** The most ways a wall may turn from one of its sides that are tried */
const MOST_TURNS = 8

/**
 * The triangles of a mesh in a box, joined.
 *
 * @param {object} on - Where the click is: `mesh`, `matrix`, and `at`, where its triangle begins
 * @param {THREE.Vector3} middle - The middle of the box
 * @param {number} reach - From there to its sides
 * @return {?object} The patch, with `face`, which of its triangles is the one clicked, and
 *   `whole(a, b)`, whether every triangle at an edge between two joined vertices, or at one
 *   vertex, is there. Null when they are too many
 */
function patchInBox(on, middle, reach) {
	const planes = [0, 1, 2].flatMap((axis) => [1, -1].map((way) => {
		const plane = [0, 0, 0, reach - way * middle.getComponent(axis)]
		plane[axis] = way
		return plane
	}))
	const reader = readerOf(on.mesh)
	const corners = []
	const taken = []
	if (!reader || !gather(corners, reader, planesBefore(planes, on.matrix, reader.scale), on.matrix.elements, MOST_TRIANGLES, taken)) {
		return null
	}
	const patch = joinTriangles(corners)
	const { vertices } = patch
	return {
		...patch,
		face: taken.indexOf(on.at),
		all: taken.length * 3 >= reader.end - reader.start - 2,
		// Where an edge goes through the box, all that meets there does. A long hole's sides are
		// joined by edges as long as it is, which a box as wide as it is reaches
		whole: (a, b = a) => {
			let [from, to] = [0, 1]
			for (let axis = 0; axis < 3; axis++) {
				const start = vertices[a * 3 + axis] - middle.getComponent(axis)
				const way = vertices[b * 3 + axis] - vertices[a * 3 + axis]
				if (way === 0) {
					if (Math.abs(start) > reach) {
						return false
					}
					continue
				}
				const [one, two] = [(-reach - start) / way, (reach - start) / way]
				from = Math.max(from, Math.min(one, two))
				to = Math.min(to, Math.max(one, two))
			}
			return from <= to
		},
	}
}

/**
 * Follow a feature in a box round a click, and in larger ones until all of it is found.
 *
 * @param {object} on - Where the click is, as for patchInBox
 * @param {THREE.Vector3} middle - The point clicked
 * @param {number} size - About how large one of its sides is
 * @param {function(object): {complete: boolean}} follow - Follows it in a patch
 * @return {?object} What `follow` found in the largest box that could be joined, with `cut` set
 *   where the feature goes on past it
 */
function followAll(on, middle, size, follow) {
	let found = null
	for (let reach = size; ; reach *= 2) {
		const patch = patchInBox(on, middle, reach)
		if (!patch) {
			// As far round as there is room for: the last box may have shown little of the bend
			const last = found && patchInBox(on, middle, reach * 0.7)
			const most = last ? follow(last) : found
			return most && { ...most, cut: !most.complete }
		}
		found = follow(patch)
		if (found.complete || patch.all) {
			return found
		}
	}
}

const vertexOf = (patch, id) => new THREE.Vector3().fromArray(patch.vertices, id * 3)
const normalOf = (patch, face) => new THREE.Vector3().fromArray(patch.normals, face * 3)

/**
 * A rough circle through three of some points, well apart.
 *
 * @param {THREE.Vector3[]} points - The points
 * @return {?{centre: THREE.Vector3, radius: number, normal: THREE.Vector3}} The circle; null
 *   for points in line
 */
function circleAlong(points) {
	const three = points.length < 6
		? [points[0], points[points.length >> 1], points[points.length - 1]]
		: [0, 1, 2].map((third) => points[Math.floor(third * points.length / 3)])
	const normal = new THREE.Vector3().subVectors(three[1], three[0]).cross(new THREE.Vector3().subVectors(three[2], three[0]))
	if (normal.lengthSq() === 0) {
		return null
	}
	normal.normalize()
	const circle = fitCircle(three, normal)
	return circle && { ...circle, normal }
}

/**
 * The edges a rim may go along.
 *
 * @param {object} patch - From patchInBox
 * @param {number} bend - The cosine of what the surface bends by at least there
 * @return {Map<number, number[]>} For each joined vertex, those it goes on to
 */
function rimsIn(patch, bend) {
	const next = new Map()
	for (const edge of patch.edges.values()) {
		if (bendsAt(patch, edge, bend)) {
			next.set(edge.a, [...next.get(edge.a) ?? [], edge.b])
			next.set(edge.b, [...next.get(edge.b) ?? [], edge.a])
		}
	}
	return next
}

/**
 * Follow a rim both ways from one of its edges, past the second of its ends first.
 *
 * @param {object} patch - From patchInBox
 * @param {Map<number, number[]>} next - From rimsIn
 * @param {number[]} ends - The edge's ends, as joined vertices
 * @param {boolean} loose - Whether it may leave the circle its first sides are on: where the
 *   file's rounding bends those, only all of it together shows one
 * @return {{points: THREE.Vector3[], complete: boolean}} The points of the rim in order, and
 *   whether it was followed to its ends
 */
function followRim(patch, next, ends, loose) {
	const ids = [...ends]
	const points = ids.map((id) => vertexOf(patch, id))
	let complete = true
	const way = new THREE.Vector3()
	const turned = new THREE.Vector3()
	// The next vertex on from the end of the rim, the one that turns least from the last side
	const further = (from, to) => {
		way.subVectors(points[to], points[from]).normalize()
		const circle = points.length > 2 && !loose ? circleAlong(points) : null
		let best = null
		for (const id of next.get(ids[to]) ?? []) {
			if (id === ids[from]) {
				continue
			}
			const point = vertexOf(patch, id)
			const along = turned.subVectors(point, points[to]).normalize().dot(way)
			if (along < TURN || (best && along <= best.along)) {
				continue
			}
			if (circle) {
				turned.subVectors(point, circle.centre)
				if (Math.abs(turned.length() - circle.radius) > NEXT * circle.radius || Math.abs(turned.dot(circle.normal)) > NEXT * circle.radius) {
					continue
				}
			}
			best = { id, point, along }
		}
		return best
	}
	for (const forward of [true, false]) {
		for (;;) {
			const to = forward ? ids.length - 1 : 0
			if (!patch.whole(ids[to])) {
				complete = false
				break
			}
			const found = further(forward ? to - 1 : 1, to)
			if (!found) {
				break
			}
			if (found.id === ids[forward ? 0 : ids.length - 1]) {
				return { points, complete: true }
			}
			if (ids.includes(found.id)) {
				break
			}
			ids[forward ? 'push' : 'unshift'](found.id)
			points[forward ? 'push' : 'unshift'](found.point)
		}
	}
	return { points, complete }
}

/**
 * The circle that the points of a rim are on.
 *
 * @param {THREE.Vector3[]} points - The points, in order
 * @param {?THREE.Matrix4} rounded - What the part is drawn with, where the rounding of its file
 *   is to be allowed for
 * @return {?{centre: THREE.Vector3, radius: number, normal: THREE.Vector3, points: THREE.Vector3[]}}
 *   The circle; null when they are not on one
 */
function circleOf(points, rounded) {
	if (points.length < 5) {
		return null
	}
	// The way the rim turns, all of it together
	const normal = new THREE.Vector3()
	const middle = points[0]
	points.forEach((point, i) => {
		const other = points[(i + 1) % points.length]
		normal.add(new THREE.Vector3().subVectors(point, middle).cross(new THREE.Vector3().subVectors(other, middle)))
	})
	if (normal.lengthSq() === 0) {
		return null
	}
	normal.normalize()
	const circle = fitCircle(points, normal)
	const grain = circle && rounded ? grainDrawn(points, circle.radius, rounded) : 0
	const flat = circle && points.every((point) => Math.abs(normal.dot(new THREE.Vector3().subVectors(point, circle.centre))) <= circle.radius * OFF + grain)
	return flat && goesRound(points, circle, normal, grain) ? { ...circle, normal, points } : null
}

/**
 * How far off the rounding of a file may put points of it, as they are drawn.
 *
 * @param {THREE.Vector3[]} points - The points
 * @param {number} radius - The radius of their circle
 * @param {THREE.Matrix4} matrix - What they are drawn with
 * @return {number} How far
 */
function grainDrawn(points, radius, matrix) {
	const scale = matrix.getMaxScaleOnAxis()
	const back = matrix.clone().invert()
	return grainOf(points.map((point) => point.clone().applyMatrix4(back)), radius / scale) * scale
}

/**
 * The rim an edge is part of.
 *
 * @param {object} edge - From surfaceSnap's edgesUnder: `mesh`, `matrix`, `at`, and `ends`, which
 *   corners of the triangle there it runs between
 * @param {number} [bend] - The cosine of what the surface bends by at least along it
 * @return {?{centre: THREE.Vector3, radius: number, normal: THREE.Vector3, points: THREE.Vector3[]}}
 *   The circle, and points on it; null when it is no rim of anything round
 */
export function rimOf(edge, bend = TURN) {
	const start = new THREE.Vector3()
	const [from, to] = edge.points
	const found = followAll(edge, start.lerpVectors(from, to, 0.5), Math.max(from.distanceTo(to), Number.MIN_VALUE), (patch) => {
		const [a, b] = edge.ends.map((corner) => patch.ids[patch.face * 3 + corner])
		if (a === b) {
			return { round: null, complete: true }
		}
		const next = rimsIn(patch, bend)
		let complete = true
		// The last side of an arc goes on into a straight edge as gently as round the arc: from
		// its other end the arc comes first, and tells that edge from it
		for (const [ends, loose] of [[[a, b], false], [[b, a], false], [[a, b], true]]) {
			const rim = followRim(patch, next, ends, loose)
			const round = circleOf(rim.points, loose ? edge.matrix : null)
			if (round) {
				return { round, complete: rim.complete }
			}
			complete &&= rim.complete
		}
		return { round: null, complete }
	})
	return found?.round ?? null
}

/**
 * Grow a wall from one of its triangles.
 *
 * @param {object} patch - From patchInBox
 * @param {THREE.Matrix4} matrix - What it is drawn with
 * @return {{points: THREE.Vector3[], axis: ?THREE.Vector3, circle: ?object, round: boolean, complete: boolean}}
 *   The best of what it may be: the wall's corners, its axis and the circle round it, and
 *   whether it is round
 */
function followWall(patch, matrix) {
	// Each triangle's neighbours, over edges the surface goes on across
	const beside = Array.from({ length: patch.faces }, () => [])
	const open = new Uint8Array(patch.faces)
	for (const edge of patch.edges.values()) {
		if (!patch.whole(edge.a, edge.b)) {
			// What else meets here may not be in the box
			edge.faces.forEach((face) => { open[face] = 1 })
		}
		if (edge.faces.length === 2 && !bendsAt(patch, edge, TURN)) {
			const [f, g] = edge.faces
			beside[f].push(g)
			beside[g].push(f)
		}
	}
	const grow = (accepts) => {
		const taken = new Uint8Array(patch.faces)
		taken[patch.face] = 1
		const faces = [patch.face]
		for (const face of faces) {
			for (const other of beside[face]) {
				if (!taken[other] && accepts(other)) {
					taken[other] = 1
					faces.push(other)
				}
			}
		}
		return faces
	}
	const cornersOf = (faces) => [...new Set(faces.flatMap((f) => [patch.ids[f * 3], patch.ids[f * 3 + 1], patch.ids[f * 3 + 2]]))].map((id) => vertexOf(patch, id))

	const first = normalOf(patch, patch.face)
	const side = grow((face) => Math.abs(normalOf(patch, face).dot(first)) > LEVEL)
	const onSide = new Set(side)
	// The sides next to this one, each a different way the wall may turn
	const turns = []
	for (const face of side) {
		for (const other of beside[face]) {
			const axis = onSide.has(other) ? null : normalOf(patch, other).cross(first).normalize()
			if (axis?.lengthSq() > 0 && turns.length < MOST_TURNS && !turns.some((turn) => Math.abs(turn.axis.dot(axis)) > LEVEL)) {
				turns.push({ axis, face: other })
			}
		}
	}

	let best = { points: [], axis: null, circle: null, round: false }
	let complete = !side.some((face) => open[face])
	// Loose as a rim is followed loose: its first sides may not show the circle it is on
	const follow = (turn, loose) => {
		let { axis } = turn
		let faces = [...side, turn.face]
		let points = cornersOf(faces)
		let circle = threeSided(points, axis)
		const from = new THREE.Vector3()
		const onCircle = (id) => {
			from.fromArray(patch.vertices, id * 3).sub(circle.centre)
			return Math.abs(from.addScaledVector(axis, -from.dot(axis)).length() - circle.radius) <= NEXT * circle.radius
		}
		for (let round = 0; (circle || loose) && round < 16; round++) {
			const grown = grow((face) => Math.abs(normalOf(patch, face).dot(axis)) < LEAN
				&& (loose || (onCircle(patch.ids[face * 3]) && onCircle(patch.ids[face * 3 + 1]) && onCircle(patch.ids[face * 3 + 2]))))
			if (grown.length <= faces.length) {
				break
			}
			faces = grown
			points = cornersOf(faces)
			// Two sides far round from each other give the axis better than neighbours do
			const furthest = faces.reduce((most, face) => {
				const cross = normalOf(patch, face).cross(first)
				return cross.lengthSq() > most.lengthSq() ? cross : most
			}, new THREE.Vector3())
			axis = furthest.normalize()
			circle = fitCircle(points, axis)
		}
		complete &&= !faces.some((face) => open[face])
		const round = circle !== null && goesRound(points, circle, axis, loose ? grainDrawn(points, circle.radius, matrix) : 0)
		if (round > best.round || (round === best.round && points.length > best.points.length)) {
			best = { points, axis, circle, round }
		}
	}
	turns.forEach((turn) => follow(turn, false))
	if (!best.round) {
		turns.forEach((turn) => follow(turn, true))
	}
	return { ...best, complete }
}

/**
 * The circle through the corners of two sides of a wall: three places, seen along its axis.
 *
 * @param {THREE.Vector3[]} points - The corners
 * @param {THREE.Vector3} axis - The axis
 * @return {?{centre: THREE.Vector3, radius: number}} The circle
 */
function threeSided(points, axis) {
	const [u, v] = across(axis)
	const seen = points.map((point) => [point.dot(u), point.dot(v)])
	const furthest = (from) => seen.reduce((best, [x, y], i) => {
		const away = Math.hypot(x - from[0], y - from[1])
		return away > best.away ? { i, away } : best
	}, { i: 0, away: -1 }).i
	const one = furthest(seen[0])
	const two = furthest(seen[one])
	const [ax, ay] = seen[one]
	const [bx, by] = [seen[two][0] - ax, seen[two][1] - ay]
	const third = seen.reduce((best, [x, y], i) => {
		const off = Math.abs(bx * (y - ay) - by * (x - ax))
		return off > best.off ? { i, off } : best
	}, { i: -1, off: 0 }).i
	return third < 0 ? null : fitCircle([points[one], points[two], points[third]], axis)
}

// The least and the most of numbers too many to hand to Math.min as arguments
const bounds = (numbers) => numbers.reduce(([least, most], value) => [Math.min(least, value), Math.max(most, value)], [Infinity, -Infinity])

/**
 * The rim of a chamfer, which bends less than others do. The lines where a
 * rounding was cut into bands go round as well and bend as much, so one side of it has to be
 * flat across the axis, or straight along it.
 *
 * @param {object[]} edges - Edges near a click, from surfaceSnap's edgesUnder
 * @return {?object} The circle, as rimOf gives it; null when none is a rim
 */
export function softRimOf(edges) {
	for (const edge of edges) {
		const rim = rimOf(edge, RIM_BEND)
		if (rim && edge.normals.some((normal) => {
			const along = Math.abs(normal.dot(rim.normal))
			return along < LEAN || along > Math.sqrt(1 - LEAN * LEAN)
		})) {
			return rim
		}
	}
	return null
}

/**
 * How far along its axis a wall goes that was too finely cut to be joined whole: as far as
 * triangles on its circle follow each other without a gap.
 *
 * @param {object} on - Where the click is, as for patchInBox
 * @param {{axis: THREE.Vector3, circle: object}} wall - What the joined part of it shows
 * @param {number[]} joined - The ends of that part, along the axis from the circle's centre
 * @return {number[]} The wall's ends
 */
function wallEnds(on, { axis, circle }, [least, most]) {
	const starts = []
	const ends = []
	const corner = new THREE.Vector3()
	const normal = new THREE.Vector3()
	const side = new THREE.Vector3()
	eachTriangle(readerOf(on.mesh), on.matrix, (p) => {
		let [start, end] = [Infinity, -Infinity]
		for (let i = 0; i < 9; i += 3) {
			corner.fromArray(p, i).sub(circle.centre)
			const at = corner.dot(axis)
			if (Math.abs(corner.addScaledVector(axis, -at).length() - circle.radius) > NEAR * circle.radius) {
				return
			}
			start = Math.min(start, at)
			end = Math.max(end, at)
		}
		normal.set(p[3] - p[0], p[4] - p[1], p[5] - p[2]).cross(side.set(p[6] - p[0], p[7] - p[1], p[8] - p[2]))
		if (Math.abs(normal.dot(axis)) < LEAN * normal.length()) {
			starts.push(start)
			ends.push(end)
		}
	})
	// Sorted apart, the last of the first few to end is before the next to start only at a gap
	const [from, to] = [starts, ends].map((list) => Float64Array.from(list).sort())
	const touch = OFF * circle.radius
	const middle = (least + most) / 2
	let first = 0
	for (let i = 0; i < from.length; i++) {
		if (i + 1 === from.length || from[i + 1] > to[i] + touch) {
			if (from[first] <= middle && middle <= to[i]) {
				return [from[first], to[i]]
			}
			first = i + 1
		}
	}
	return [least, most]
}

/**
 * The round wall a click is on.
 *
 * @param {object} hit - A raycaster's hit on a mesh
 * @param {THREE.Vector3} eye - Where it is seen from
 * @return {?{centre: THREE.Vector3, radius: number, normal: THREE.Vector3, points: THREE.Vector3[]}}
 *   The circle at the end of the wall nearer the eye, or round the middle of a ball, and the
 *   wall's corners; null when it is not round
 */
export function wallOf(hit, eye) {
	const mesh = hit.object
	const matrix = mesh.matrixWorld.clone()
	if (mesh.isInstancedMesh) {
		mesh.getMatrixAt(hit.instanceId, matrix)
		matrix.premultiply(mesh.matrixWorld)
	}
	const on = { mesh, matrix, at: hit.faceIndex * 3 }
	const { a, b, c } = hit.face
	const position = mesh.geometry.getAttribute('position')
	const [p, q, r] = [a, b, c].map((id) => new THREE.Vector3().fromBufferAttribute(position, id).applyMatrix4(matrix))
	const sides = [p.distanceTo(q), q.distanceTo(r), r.distanceTo(p)]
	// From one side's width up: a box as large as a long hole would hold much else
	const size = Math.max(Math.min(...sides), Math.max(...sides) / 1000)
	const found = size > 0 ? followAll(on, hit.point, size, (patch) => followWall(patch, matrix)) : null
	if (!found?.round) {
		return null
	}
	const { points, axis, circle } = found
	const offset = new THREE.Vector3()
	const along = points.map((point) => axis.dot(offset.subVectors(point, circle.centre)))
	let [least, most] = bounds(along)
	// A band round a ball is nearly a wall: its corners are all as far from one point, and only
	// about as far from an axis. So are those of a wall one side high, but the band narrows
	const middle = (least + most) / 2
	if (along.some((at) => Math.abs(at - middle) < 0.9 * (most - middle))) {
		const ball = fitBall(points)
		const off = (from, radius, flat) => points.reduce((sum, point) => {
			offset.subVectors(point, from)
			return Math.max(sum, Math.abs((flat ? offset.cross(axis) : offset).length() - radius))
		}, 0)
		if (ball && off(ball.centre, ball.radius, false) < off(circle.centre, circle.radius, true) / 5) {
			return { ...ball, normal: axis, points }
		}
	}
	if (found.cut) {
		[least, most] = wallEnds(on, found, [least, most])
	}
	const [near] = [least, most]
		.map((at) => circle.centre.clone().addScaledVector(axis, at))
		.sort((one, other) => one.distanceTo(eye) - other.distanceTo(eye))
	return { centre: near, radius: circle.radius, normal: axis, points }
}

/**
 * The circle or arc of a drawing a line of it is part of (drawings/curveCentres.js).
 *
 * @param {object} hit - A raycaster's hit on the drawing's lines
 * @return {?{centre: THREE.Vector3, radius: number, normal: THREE.Vector3, points: THREE.Vector3[]}}
 *   The circle, and points on it; null when the line is not curved
 */
export function curveOf(hit) {
	const { array } = hit.object.geometry.getAttribute('position')
	// Two vertices a segment, run after run: a run goes on while one ends where the next begins
	const at = (vertex) => [array[vertex * 3], array[vertex * 3 + 1], array[vertex * 3 + 2]]
	const joined = (vertex) => at(vertex).every((value, i) => value === array[(vertex + 1) * 3 + i])
	const clicked = hit.index - hit.index % 2
	let first = clicked
	let last = clicked
	while (first >= 2 && joined(first - 1)) {
		first -= 2
	}
	while (last + 3 < array.length / 3 && joined(last + 1)) {
		last += 2
	}
	const run = [at(first)]
	for (let segment = first; segment <= last; segment += 2) {
		run.push(at(segment + 1))
	}
	const largest = run.reduce((most, point) => Math.max(most, ...point.map(Math.abs)), 0)
	const place = (clicked - first) / 2
	const curve = curvesInRun(run, largest * 2e-6).find(({ start, end }) => start <= place && place < end)
	if (!curve) {
		return null
	}
	const points = run.slice(curve.start, curve.end + 1).map((point) => new THREE.Vector3(...point).applyMatrix4(hit.object.matrixWorld))
	const circle = circleAlong(points)
	return circle && { ...circle, points }
}

/**
 * Three points on a circle that say where it is: two opposite each other, across the view so
 * that the line between them shows its size, and a third a quarter round.
 *
 * @param {object} round - From rimOf, wallOf or curveOf
 * @param {THREE.Vector3} eye - Where it is seen from
 * @return {THREE.Vector3[]} The three
 */
export function pointsRound(round, eye) {
	const { centre, radius, normal, points } = round
	const sight = new THREE.Vector3().subVectors(centre, eye)
	const wanted = new THREE.Vector3().crossVectors(normal, sight).normalize()
	// Through a corner of the part, so that the first is on it: a point follows what it is on
	const out = new THREE.Vector3()
	let best = across(normal)[0]
	let most = -1
	for (const point of points) {
		out.subVectors(point, centre)
		out.addScaledVector(normal, -out.dot(normal)).normalize()
		const along = Math.abs(out.dot(wanted))
		if (along > most) {
			most = along
			best = out.clone()
		}
	}
	return [
		centre.clone().addScaledVector(best, radius),
		centre.clone().addScaledVector(best, -radius),
		centre.clone().addScaledVector(new THREE.Vector3().crossVectors(normal, best), radius),
	]
}
