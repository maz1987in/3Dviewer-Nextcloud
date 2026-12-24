<template>
	<div class="undrawn-stats">
		<p class="tdv-secondary undrawn-stats-note">
			{{ t('threedviewer', 'This file also holds things that aren\'t shown here:') }}
		</p>
		<div v-for="{ kind, label, value } in rows" :key="kind" class="stat-row">
			<span>{{ label }}:</span>
			<span class="tdv-value stat-value">{{ value }}</span>
		</div>
	</div>
</template>

<script>
import { displayCount } from '../utils/displayNumber.js'

/**
 * The statistics panel's rows for what of a DXF or DWG isn't drawn (drawings/undrawn.js),
 * so a plan with something missing isn't taken for the whole one. Loaded as its own chunk,
 * only when there is any.
 */
export default {
	name: 'UndrawnStats',

	props: {
		// What isn't drawn, kind by kind
		undrawn: { type: Array, required: true },
	},

	computed: {
		rows() {
			const labels = {
				sheets: this.t('threedviewer', 'Sheets'),
				external: this.t('threedviewer', 'Other drawings'),
				images: this.t('threedviewer', 'Images'),
				underlays: this.t('threedviewer', 'Underlays'),
				embedded: this.t('threedviewer', 'Embedded objects'),
				solids: this.t('threedviewer', 'Solids and surfaces'),
				dimensions: this.t('threedviewer', 'Dimensions'),
				tables: this.t('threedviewer', 'Tables'),
				construction: this.t('threedviewer', 'Construction lines'),
				tolerances: this.t('threedviewer', 'Tolerances'),
				other: this.t('threedviewer', 'Other objects'),
			}
			return this.undrawn.map(({ kind, count, names }) => ({
				kind,
				label: labels[kind],
				value: kind === 'external' ? names.join(', ') : displayCount(count),
			}))
		},
	},
}
</script>

<style scoped>
.undrawn-stats .undrawn-stats-note {
	margin: 6px 0;
	color: var(--tdv-hud-text-secondary);
}

/* A drawing's file name can be longer than the row */
.undrawn-stats .stat-value {
	min-width: 0;
	margin-inline-start: 12px;
	overflow-wrap: anywhere;
	text-align: end;
}
</style>
