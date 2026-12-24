/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * How large a model gets edges. Finding them in this many triangles takes a worker about a
 * second on a desktop, and each mesh is one more thing to draw in every frame.
 */
export const EDGE_LIMITS = Object.freeze({ triangles: 2_000_000, meshes: 4000 })

/**
 * For the viewer in Files and on public links, which is often a phone's, where drawing each
 * mesh twice costs far more, and which has no switch to turn them off.
 */
export const LIGHT_EDGE_LIMITS = Object.freeze({ triangles: 500_000, meshes: 500 })
