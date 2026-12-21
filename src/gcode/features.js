/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What a move of a print is for: an outer wall, infill, support. Slicers say so in a
 * comment before the moves, each in its own words, and colour their previews by it.
 *
 * Plain module, no DOM and no Vue: the G-code loader that uses it also runs in the
 * thumbnail worker.
 */

/**
 * The kinds told apart, in the order a legend lists them, with their colours: close to
 * those PrusaSlicer uses, so a print looks as its owner knows it. A move's kind is kept
 * as its place in this list.
 */
export const FEATURES = [
	{ id: 'other', color: '#8a9199' },
	{ id: 'outerWall', color: '#ff7d38' },
	{ id: 'innerWall', color: '#e0b41c' },
	{ id: 'overhang', color: '#3d5afe' },
	{ id: 'infill', color: '#b8322a' },
	{ id: 'solidInfill', color: '#9654cc' },
	{ id: 'topSurface', color: '#f2506e' },
	{ id: 'bridge', color: '#4d9bd6' },
	{ id: 'support', color: '#2fb344' },
	{ id: 'supportInterface', color: '#0f7a3d' },
	{ id: 'adhesion', color: '#00998a' },
]

const KIND = Object.fromEntries(FEATURES.map(({ id }, kind) => [id, kind]))

// The first that matches counts: "Support material interface" before "Support material",
// "Overhang perimeter" before "Perimeter", "Top solid infill" before "Solid infill"
const NAMES = [
	[/support.*(?:interface|transition)|dense support/, KIND.supportInterface],
	[/support/, KIND.support],
	[/overhang/, KIND.overhang],
	[/bridge/, KIND.bridge],
	[/skirt|brim|raft|tower|pillar/, KIND.adhesion],
	[/external|outer/, KIND.outerWall],
	[/perimeter|wall/, KIND.innerWall],
	[/top|ironing/, KIND.topSurface],
	[/solid|skin|bottom|shell/, KIND.solidInfill],
	[/fill/, KIND.infill],
]

// `;TYPE:` in PrusaSlicer, OrcaSlicer and Cura, `; FEATURE: ` in Bambu Studio,
// `; feature ` in Simplify3D
const COMMENT = /^;\s?(?:TYPE:|FEATURE:|feature )\s*([^\r\n]{1,64})/

/**
 * The kind a comment says the moves after it are.
 *
 * @param {string} comment - The line, from its semicolon
 * @return {number|null} A place in FEATURES, or null for any other comment
 */
export function featureOf(comment) {
	const name = COMMENT.exec(comment)?.[1].toLowerCase()
	if (name === undefined) {
		return null
	}
	return NAMES.find(([pattern]) => pattern.test(name))?.[1] ?? KIND.other
}

// A layer's line object -> the kind of each of its moves. Beside the objects rather than
// in their userData, which an export writes into the file.
const kindsOfLine = new WeakMap()

/**
 * @param {THREE.LineSegments} line - A layer's moves
 * @param {Uint8Array} kinds - The kind of each move
 */
export function setKinds(line, kinds) {
	kindsOfLine.set(line, kinds)
}

/**
 * @param {THREE.LineSegments} line - A layer's moves
 * @return {Uint8Array|undefined} The kind of each, for a file that says
 */
export function kindsOf(line) {
	return kindsOfLine.get(line)
}

/**
 * The kinds of move a toolpath has, for its legend.
 *
 * @param {THREE.Object3D} toolpath - The `GCodeToolpath` group the G-code loader makes
 * @return {Array<{ id: string, color: string }>} From FEATURES; empty for a file that does not say
 */
export function featuresIn(toolpath) {
	const found = new Set()
	for (const line of toolpath.children) {
		kindsOf(line)?.forEach((kind) => found.add(kind))
	}
	return FEATURES.filter((feature, kind) => found.has(kind))
}
