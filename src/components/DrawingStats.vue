<template>
	<div class="drawing-stats">
		<div class="stat-row">
			<span>{{ t('threedviewer', 'Layers') }}:</span>
			<span class="tdv-value stat-value">{{ displayCount(stats.drawing.layers) }}</span>
		</div>
		<div class="stat-row">
			<span>{{ t('threedviewer', 'Line segments') }}:</span>
			<span class="tdv-value stat-value">{{ displayCount(stats.drawing.segments) }}</span>
		</div>
	</div>
</template>

<script>
import { displayCount } from '../utils/displayNumber.js'

/**
 * The statistics panel's geometry rows for a flat drawing: a DXF's layers and lines, where
 * a mesh has vertices and faces. Loaded as its own chunk, only when a drawing opens.
 */
export default {
	name: 'DrawingStats',

	props: {
		// useModelStats' statistics for a drawing
		stats: { type: Object, required: true },
	},

	methods: { displayCount },
}
</script>
