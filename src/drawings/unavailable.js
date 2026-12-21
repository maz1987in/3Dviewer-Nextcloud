/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The tools that are off for a flat drawing, and why, in the order the tools panel shows
 * them. The panel lists these in the drawing's section (DrawingControls), and each gated
 * control is described by its line, `tdv-unavailable-{key}`; utils/offTools.js holds the
 * same keys.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'

export const DRAWING_UNAVAILABLE = Object.freeze([
	{
		key: 'shading',
		label: t('threedviewer', 'Shading and wireframe'),
		note: t('threedviewer', 'A drawing is lines and text, with no surface to shade.'),
	},
	{
		key: 'printCheck',
		label: t('threedviewer', 'Print check'),
		note: t('threedviewer', 'A drawing is flat, so there\'s nothing to check for printing.'),
	},
	{
		key: 'exploded',
		label: t('threedviewer', 'Exploded view'),
		note: t('threedviewer', 'A drawing is flat, with no parts to pull apart.'),
	},
	{
		key: 'export',
		label: t('threedviewer', 'Export'),
		note: t('threedviewer', 'Export saves meshes, and a drawing is lines.'),
	},
	{
		key: 'ar',
		label: t('threedviewer', 'View in AR'),
		note: t('threedviewer', 'A drawing is flat, with nothing to stand in a room.'),
	},
])
