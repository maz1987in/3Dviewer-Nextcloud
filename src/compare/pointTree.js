/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A k-d tree of a point cloud, for the nearest point to a place: Compare's Changes between
 * two scans asks it once for every point of the other scan.
 *
 * Balanced: each node splits its points at the median along the longest side of their box,
 * down to leaves of at most LEAF points. The tree is implicit, so a node's children are
 * 2k + 1 and 2k + 2 and its points a range of one array; the points are copied in that order,
 * so a leaf's are read one after another. Only typed arrays are kept: a node is its axis
 * and the coordinate it splits at, which for 20 million points is about 21 MB beside the
 * 240 MB of the points. Nothing here is recursive, so no cloud is too large for the stack.
 *
 * A node whose points all lie at one place (empty returns written at 0, 0, 0, or a tile
 * written twice) is not split further: it is searched as the one point it is, so a pile of
 * a million duplicates costs one test, not a million.
 *
 * Given `inPlace`, the tree reorders the array it is given instead of copying it, which a
 * worker holding its own copy of a scan does to keep 240 MB fewer for 20 million points.
 */

const LEAF = 16
// The axis of a node whose points all lie at one place
const ONE_PLACE = 3

/**
 * How deep the tree goes for this many points.
 *
 * @param {number} count - Points
 * @return {number} Levels below the root
 */
function depthFor(count) {
	let depth = 0
	let size = count
	while (size > LEAF) {
		size = Math.ceil(size / 2)
		depth++
	}
	return depth
}

/**
 * Put the `k`th smallest of `order[lo..hi)`, by its coordinate on `axis`, at `k`, the smaller
 * before it and the larger after. Hoare's partition, which splits runs of equal coordinates
 * in the middle, so many points at one place do not make it quadratic.
 *
 * @param {Uint32Array} order - Point numbers
 * @param {Float32Array} positions - xyz per point
 * @param {number} axis - 0, 1 or 2
 * @param {number} lo - First of the range
 * @param {number} hi - One past its last
 * @param {number} k - The place wanted
 */
function select(order, positions, axis, lo, hi, k) {
	let left = lo
	let right = hi - 1
	while (right > left) {
		const middle = (left + right) >> 1
		// Median of three as the pivot
		const a = positions[order[left] * 3 + axis]
		const b = positions[order[middle] * 3 + axis]
		const c = positions[order[right] * 3 + axis]
		const pivot = a < b ? (b < c ? b : (a < c ? c : a)) : (a < c ? a : (b < c ? c : b))
		let i = left
		let j = right
		while (i <= j) {
			while (positions[order[i] * 3 + axis] < pivot) {
				i++
			}
			while (positions[order[j] * 3 + axis] > pivot) {
				j--
			}
			if (i <= j) {
				const swap = order[i]
				order[i] = order[j]
				order[j] = swap
				i++
				j--
			}
		}
		if (k <= j) {
			right = j
		} else if (k >= i) {
			left = i
		} else {
			return
		}
	}
}

/**
 * Reorder points in place so the `i`th is the `order[i]`th of before, a cycle at a time.
 *
 * @param {Float32Array} positions - xyz per point
 * @param {Uint32Array} order - The point each place takes
 */
function permute(positions, order) {
	const placed = new Uint8Array(order.length)
	for (let start = 0; start < order.length; start++) {
		if (placed[start]) {
			continue
		}
		const x = positions[start * 3]
		const y = positions[start * 3 + 1]
		const z = positions[start * 3 + 2]
		let at = start
		for (;;) {
			placed[at] = 1
			const from = order[at]
			if (from === start) {
				positions[at * 3] = x
				positions[at * 3 + 1] = y
				positions[at * 3 + 2] = z
				break
			}
			positions[at * 3] = positions[from * 3]
			positions[at * 3 + 1] = positions[from * 3 + 1]
			positions[at * 3 + 2] = positions[from * 3 + 2]
			at = from
		}
	}
}

/**
 * @param {Float32Array} positions - xyz per point; not changed, unless `inPlace`
 * @param {object} [options] - Options
 * @param {boolean} [options.inPlace] - Put the points in the tree's order in `positions`
 *   itself, rather than in a copy
 * @param {Float32Array[]} [options.alongside] - Three numbers per point that go with each
 *   point, such as its normal: put in the tree's order too, in place
 * @return {{count: number, nearestSq: function(number, number, number): number, nearestOtherSq: function(number, number, number): number, lastFound: function(): number}}
 *   The squared distance from a place to the nearest point (Infinity with no points), and to
 *   the nearest point not at that place; and the point the last search found, as its place
 *   in the tree's order (with `inPlace`, in `positions` itself), or -1
 */
export function buildPointTree(positions, { inPlace = false, alongside = [] } = {}) {
	const count = Math.floor(positions.length / 3)
	const depth = depthFor(count)
	const nodes = 2 ** depth
	const axes = new Uint8Array(nodes)
	const splits = new Float32Array(nodes)
	const order = new Uint32Array(count)
	for (let i = 0; i < count; i++) {
		order[i] = i
	}

	// Build, a node at a time: [node, lo, hi] still to split
	const pending = [[0, 0, count]]
	while (pending.length) {
		const [node, lo, hi] = pending.pop()
		if (hi - lo <= LEAF) {
			continue
		}
		let minX = Infinity; let minY = Infinity; let minZ = Infinity
		let maxX = -Infinity; let maxY = -Infinity; let maxZ = -Infinity
		for (let i = lo; i < hi; i++) {
			const p = order[i] * 3
			const x = positions[p]; const y = positions[p + 1]; const z = positions[p + 2]
			if (x < minX) { minX = x }
			if (x > maxX) { maxX = x }
			if (y < minY) { minY = y }
			if (y > maxY) { maxY = y }
			if (z < minZ) { minZ = z }
			if (z > maxZ) { maxZ = z }
		}
		const spanX = maxX - minX
		const spanY = maxY - minY
		const spanZ = maxZ - minZ
		if (spanX === 0 && spanY === 0 && spanZ === 0) {
			axes[node] = ONE_PLACE
			continue
		}
		const axis = spanX >= spanY && spanX >= spanZ ? 0 : (spanY >= spanZ ? 1 : 2)
		const mid = (lo + hi) >> 1
		select(order, positions, axis, lo, hi, mid)
		axes[node] = axis
		splits[node] = positions[order[mid] * 3 + axis]
		pending.push([2 * node + 1, lo, mid], [2 * node + 2, mid, hi])
	}

	// The points in the tree's order
	let points = positions
	for (const other of alongside) {
		permute(other, order)
	}
	if (inPlace) {
		permute(positions, order)
	} else {
		points = new Float32Array(count * 3)
		for (let i = 0; i < count; i++) {
			const p = order[i] * 3
			points[i * 3] = positions[p]
			points[i * 3 + 1] = positions[p + 1]
			points[i * 3 + 2] = positions[p + 2]
		}
	}

	// One level of the stack per level of the tree, and the root
	const stackNode = new Int32Array(depth + 2)
	const stackLo = new Int32Array(depth + 2)
	const stackHi = new Int32Array(depth + 2)
	const stackBound = new Float64Array(depth + 2)

	let found = -1
	const nearest = (x, y, z, skipZero) => {
		let best = Infinity
		found = -1
		stackNode[0] = 0
		stackLo[0] = 0
		stackHi[0] = count
		stackBound[0] = 0
		let top = 1
		while (top > 0) {
			top--
			if (stackBound[top] >= best) {
				continue
			}
			const node = stackNode[top]
			const lo = stackLo[top]
			const hi = stackHi[top]
			const bound = stackBound[top]
			const onePlace = hi - lo > LEAF && axes[node] === ONE_PLACE
			if (hi - lo <= LEAF || onePlace) {
				for (let i = lo; i < (onePlace ? lo + 1 : hi); i++) {
					const dx = points[i * 3] - x
					const dy = points[i * 3 + 1] - y
					const dz = points[i * 3 + 2] - z
					const d = dx * dx + dy * dy + dz * dz
					if (d < best && !(skipZero && d === 0)) {
						best = d
						found = i
					}
				}
				continue
			}
			const mid = (lo + hi) >> 1
			const axis = axes[node]
			const diff = (axis === 0 ? x : (axis === 1 ? y : z)) - splits[node]
			const farBound = Math.max(bound, diff * diff)
			// The far side first onto the stack, so the near side is searched first
			if (diff < 0) {
				stackNode[top] = 2 * node + 2; stackLo[top] = mid; stackHi[top] = hi; stackBound[top] = farBound; top++
				stackNode[top] = 2 * node + 1; stackLo[top] = lo; stackHi[top] = mid; stackBound[top] = bound; top++
			} else {
				stackNode[top] = 2 * node + 1; stackLo[top] = lo; stackHi[top] = mid; stackBound[top] = farBound; top++
				stackNode[top] = 2 * node + 2; stackLo[top] = mid; stackHi[top] = hi; stackBound[top] = bound; top++
			}
		}
		return best
	}

	return {
		count,
		nearestSq: (x, y, z) => nearest(x, y, z, false),
		nearestOtherSq: (x, y, z) => nearest(x, y, z, true),
		lastFound: () => found,
	}
}
