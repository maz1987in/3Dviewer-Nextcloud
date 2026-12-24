/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Which moves make a layer.
 *
 * Mostly those at one height, but not where the height changes while printing or cutting: a
 * vase climbs with every move, a scarf seam ramps up to its layer, a relief goes up and down.
 * A layer is an object to draw and a stop of the layer slider, so tens of thousands of them,
 * a move each, crawl and say nothing. The slicer's own marks say what a layer is there; a
 * file without them is cut by how far it climbs, or into batches.
 *
 * Plain module, no DOM and no three, as toolpath.js.
 */

// `;LAYER_CHANGE` in PrusaSlicer and OrcaSlicer, `; CHANGE_LAYER` in Bambu Studio,
// `;LAYER:0` in Cura and ideaMaker (below 0 for a raft), `; layer 1, Z = 0.2` in Simplify3D
const LAYER_MARK = /^;\s?(?:LAYER_CHANGE\b|CHANGE_LAYER\b|LAYER:\s?-?\d|layer \d+\b)/

// Heights closer than this are one; slicers write Z to 3 decimals at most
const SAME_HEIGHT = 1e-4
// A climb is cut at each layer height; this one, in millimetres, when the file shows none
const USUAL_LAYER = 0.2
const LAYER_RANGE = [0.04, 1]
// More sloped layers than this are a path that follows a surface, taken in batches of moves.
// A print may be thousands of layers high; a mill doesn't have hundreds of sloped passes
const MOST_PRINTED = 5000
const MOST_CUT = 500
const BATCH = 250
// The fewest moves that go round a part
const FEWEST_ROUND = 3

/**
 * @typedef {object} ToolpathRun
 * @property {number} z - The height its moves end at
 * @property {number} mark - How many layer marks came before it
 * @property {number[]} positions - Start and end points of its moves, three numbers each, Y up
 * @property {number[]} kinds - What each move is for
 */

/**
 * @param {string} comment - The line, from its semicolon
 * @return {boolean} Whether a slicer marks a layer's start with it
 */
export const isLayerMark = (comment) => LAYER_MARK.test(comment)

/**
 * @param {ToolpathRun} run - Moves
 * @return {boolean} Whether the first climbs or descends as it goes along; a mill's plunge,
 *   straight down, only starts a pass
 */
const startsSloped = ({ z, positions }) => Math.abs(positions[1] - z) > SAME_HEIGHT && (positions[0] !== positions[3] || positions[2] !== positions[5])

/**
 * @param {ToolpathRun} run - Moves
 * @return {{ count: number, turns: boolean }} How many of them are level, and whether those
 *   turn by a right angle or more
 */
function levelMoves({ positions }) {
	let count = 0
	let turns = false
	let dx = 0
	let dz = 0
	for (let i = 0; i < positions.length; i += 6) {
		if (Math.abs(positions[i + 1] - positions[i + 4]) <= SAME_HEIGHT) {
			const x = positions[i + 3] - positions[i]
			const z = positions[i + 5] - positions[i + 2]
			if (count === 0) {
				dx = x
				dz = z
			}
			count++
			// Not to the last digit: a right angle's corners are rounded in the file
			turns ||= x * dx + z * dz <= 0.01 * Math.hypot(x, z) * Math.hypot(dx, dz)
		}
	}
	return { count, turns }
}

/**
 * @param {ToolpathRun} run - Cutting moves that start on a slope
 * @return {boolean} Whether they are a pass at one depth, only entered by a ramp or a helix: it
 *   goes round something, or is long. A relief has level stretches too, short and straight on
 */
function isRampedPass(run) {
	const { count, turns } = levelMoves(run)
	return count >= BATCH || (count >= FEWEST_ROUND && turns)
}

/**
 * @param {ToolpathRun[]} runs - Runs next to each other
 * @param {number|null} z - The height they are shown at
 * @return {import('./toolpath.js').ToolpathLayer} Them, as one
 */
function join(runs, z) {
	if (runs.length === 1) {
		return { z, positions: runs[0].positions, kinds: runs[0].kinds }
	}
	const positions = []
	const kinds = []
	for (const run of runs) {
		for (const value of run.positions) {
			positions.push(value)
		}
		for (const kind of run.kinds) {
			kinds.push(kind)
		}
	}
	return { z, positions, kinds }
}

/**
 * How high a layer is, from the steps between the heights the file prints level at.
 *
 * @param {ToolpathRun[]} runs - The runs
 * @return {number} In millimetres
 */
function layerHeight(runs) {
	const steps = []
	let top = null
	for (const run of runs) {
		// A layer may start with a move that climbs into it
		if (levelMoves(run).count * 2 > run.kinds.length) {
			// Less than a layer is a vase whose heights are rounded
			if (top !== null && run.z - top > LAYER_RANGE[0] - SAME_HEIGHT) {
				steps.push(run.z - top)
			}
			top = Math.max(top ?? run.z, run.z)
		}
	}
	steps.sort((a, b) => a - b)
	const step = steps[Math.floor(steps.length / 2)] ?? USUAL_LAYER
	return Math.min(LAYER_RANGE[1], step)
}

/**
 * Runs without marks: one a layer, but a climb is one until it is a layer high.
 *
 * @param {ToolpathRun[]} runs - The runs
 * @param {boolean} extrudes - Whether they print, or cut
 * @return {Array<{ runs: ToolpathRun[], z: number|null }>} Them, by layer
 */
function byHeight(runs, extrudes) {
	const groups = []
	const height = layerHeight(runs)
	let group = null
	for (const run of runs) {
		const sloped = startsSloped(run) && (extrudes || !isRampedPass(run))
		if (extrudes && sloped && group && run.z <= group.top + SAME_HEIGHT && run.z > group.top - height - SAME_HEIGHT) {
			group.runs.push(run)
			group.z = Math.max(group.z, run.z)
		} else {
			// A level layer is as high as it is; a climb goes on from where it starts
			group = { runs: [run], z: run.z, sloped, top: sloped ? run.positions[1] + height : run.z }
			groups.push(group)
		}
	}
	return groups.filter(({ sloped }) => sloped).length > (extrudes ? MOST_PRINTED : MOST_CUT) ? inBatches(groups) : groups
}

/**
 * A path that follows a surface: its moves in batches, which are at no one height.
 *
 * @param {Array<{ runs: ToolpathRun[], z: number, sloped: boolean }>} groups - Its layers by height
 * @return {Array<{ runs: ToolpathRun[], z: number|null }>} The level ones as they are, the rest in batches
 */
function inBatches(groups) {
	const batches = []
	let batch = null
	for (const group of groups) {
		// A single level move is the plunge into what follows
		if (!group.sloped && group.runs[0].kinds.length > 1) {
			batch = null
			batches.push(group)
			continue
		}
		if (batch === null || batch.moves >= BATCH) {
			batch = { runs: [], z: null, moves: 0 }
			batches.push(batch)
		}
		for (const run of group.runs) {
			batch.runs.push(run)
			batch.moves += run.kinds.length
		}
	}
	return batches
}

/**
 * The layers a file's moves make.
 *
 * @param {ToolpathRun[]} runs - Its moves in order, a run for each height and mark
 * @param {boolean} extrudes - Whether they print, or cut
 * @return {Array<import('./toolpath.js').ToolpathLayer>} The layers
 */
export function layersOf(runs, extrudes) {
	const marked = new Map()
	for (const run of runs) {
		if (run.mark > 0) {
			marked.has(run.mark) ? marked.get(run.mark).push(run) : marked.set(run.mark, [run])
		}
	}
	// One mark is a file's beginning, not a layer's
	const groups = marked.size > 1
		? [
			// A purge line, before the first layer
			...byHeight(runs.filter(({ mark }) => mark === 0), extrudes),
			// A layer with ramps, or a turn of a vase, is as high as it gets
			...[...marked.values()].map((layer) => ({ runs: layer, z: layer.reduce((top, { z }) => Math.max(top, z), -Infinity) })),
		]
		: byHeight(runs, extrudes)
	return groups.map((group) => join(group.runs, group.z))
}
