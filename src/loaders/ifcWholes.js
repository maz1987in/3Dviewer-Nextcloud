/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What the elements of an IFC model are pieces of: a panel of a curtain wall, a flight of a
 * stair, a member of a steel assembly. IFC puts the whole in a storey and gives its pieces
 * to it, so a piece has no storey of its own; a space is a piece of its storey the same way.
 *
 * Plain module, no DOM.
 */

/** How many wholes within wholes are followed; IFC files have two or three. */
const MAX_DEPTH = 16

/**
 * Follow each element that no storey, building or space holds up to one that does.
 *
 * @param {Iterable<number>} expressIDs - The elements the model drew
 * @param {Map<number, number>} containerOf - What holds each element, added to: a piece of a
 *   storey is held by it
 * @param {Map<number, number>} pieceOf - From each piece to its whole, as the file says
 * @param {(expressID: number) => 'whole'|'place'|'none'} kindOf - Whether a whole is
 *   something built, a place such as a storey, or neither (the project)
 * @return {Map<number, number>} From each piece to the whole it is listed in, with no
 *   circles, and no longer than MAX_DEPTH
 */
export function wholesOf(expressIDs, containerOf, pieceOf, kindOf) {
	const wholeOf = new Map()
	const depths = new Map()
	for (const expressID of expressIDs) {
		if (containerOf.has(expressID) || depths.has(expressID)) {
			continue
		}
		const chain = [expressID]
		while (chain.length <= MAX_DEPTH) {
			const piece = chain.at(-1)
			const whole = pieceOf.get(piece)
			if (whole === undefined || chain.includes(whole)) {
				break
			}
			const kind = kindOf(whole)
			if (kind === 'place') {
				containerOf.set(piece, whole)
			}
			if (kind !== 'whole') {
				break
			}
			chain.push(whole)
			if (containerOf.has(whole) || depths.has(whole)) {
				break
			}
		}
		// From the outermost in, so that a chain that joins one already followed counts it
		let depth = depths.get(chain.at(-1)) ?? 0
		depths.set(chain.at(-1), depth)
		for (let i = chain.length - 2; i >= 0; i--) {
			depth = depth < MAX_DEPTH ? depth + 1 : 0
			depths.set(chain[i], depth)
			if (depth > 0) {
				wholeOf.set(chain[i], chain[i + 1])
			}
		}
	}
	return wholeOf
}
