/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * When Compare offers Changes. Two models are measured where Overlay lays them on each other:
 * an earlier version shares the open file's coordinates, and another file does once it is
 * aligned. Two meshes are measured vertex to surface, two scans point to point, and a scan
 * against a mesh point to surface. A model holding both points and meshes is not measured.
 */

/**
 * @param {?{points: number, meshes: number}} model - A model's counts, as the diff table has them
 * @return {?string} 'scan' or 'mesh', or null for a model of both kinds or neither
 */
function kindOf(model) {
	const points = model?.points > 0
	const meshes = model?.meshes > 0
	if (points === meshes) {
		return null
	}
	return points ? 'scan' : 'mesh'
}

/**
 * @param {?{original: object, comparison: object}} stats - The diff table's counts of each model
 * @param {object} compared - What is compared
 * @param {?string} compared.source - 'version' for an earlier version, 'file' for another file
 * @param {boolean} compared.aligned - Whether Align has placed it
 * @return {boolean} Whether Changes is offered
 */
export function changesOffered(stats, { source, aligned }) {
	if (!stats || !(source === 'version' || (source && aligned))) {
		return false
	}
	return kindOf(stats.original) !== null && kindOf(stats.comparison) !== null
}
