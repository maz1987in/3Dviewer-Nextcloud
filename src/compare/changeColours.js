/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The colours of Compare's "Changes", for meshes and scans alike.
 */

/** Material added: orange. With purple, a pair told apart with any colour vision. */
export const ADDED_COLOR = 0xe66100
/** Material taken away: purple. */
export const REMOVED_COLOR = 0x9a6fd8
/** A scan's point left out as too far from the mesh: grey, neither added nor removed. */
export const LEFT_OUT_COLOR = 0x77767b
/** The colour's strength at the smallest change shown */
export const FAINTEST = 0.35
/** And at the largest */
export const STRONGEST = 0.85
