<template>
	<div class="drawing-controls">
		<p v-if="sheets > 0" class="tdv-secondary drawing-note">
			{{ n('threedviewer', 'This drawing also has %n sheet laid out for printing, which isn\'t shown here.', 'This drawing also has %n sheets laid out for printing, which aren\'t shown here.', sheets) }}
		</p>
		<!-- What the gated tools elsewhere in the panel point at (aria-describedby) -->
		<div class="drawing-unavailable">
			<span id="tdv-unavailable-heading" class="tool-label-small">{{ t('threedviewer', 'Not available for drawings') }}</span>
			<ul aria-labelledby="tdv-unavailable-heading">
				<li v-for="item in unavailable" :id="`tdv-unavailable-${item.key}`" :key="item.key">
					{{ item.label }}: {{ item.note }}
				</li>
			</ul>
		</div>
	</div>
</template>

<script>
import { DRAWING_UNAVAILABLE } from '../drawings/unavailable.js'

/**
 * The tools panel's section for a flat drawing: how many of its sheets aren't shown, so that
 * a title block isn't looked for in vain, and the tools that are off for it, and why. Its own
 * chunk, loaded when one opens. Its layers are in Parts.
 */
export default {
	name: 'DrawingControls',

	props: {
		// How many sheets with something on them the file has that aren't drawn
		sheets: { type: Number, default: 0 },
	},

	data() {
		return { unavailable: DRAWING_UNAVAILABLE }
	},
}
</script>

<style scoped>
.drawing-note {
	margin: 0 0 8px;
}

.drawing-unavailable ul {
	margin: 4px 0 0;
	padding-inline-start: 18px;
	color: var(--tdv-color-text-secondary);
	font-size: var(--tdv-font-size-secondary);
}

.drawing-unavailable li + li {
	margin-top: 4px;
}
</style>
