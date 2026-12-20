<template>
	<!-- What the gated tools elsewhere in the panel point at (aria-describedby) -->
	<div class="drawing-unavailable">
		<span id="tdv-unavailable-heading" class="tool-label-small">{{ t('threedviewer', 'Not available for drawings') }}</span>
		<ul aria-labelledby="tdv-unavailable-heading">
			<li v-for="item in unavailable" :id="`tdv-unavailable-${item.key}`" :key="item.key">
				{{ item.label }}: {{ item.note }}
			</li>
		</ul>
	</div>
</template>

<script>
import { DRAWING_UNAVAILABLE } from '../drawings/unavailable.js'

/**
 * The tools panel's section for a flat drawing: the tools that are off for it, and why. Its
 * own chunk, loaded when one opens. Its layers are in Parts.
 */
export default {
	name: 'DrawingControls',

	data() {
		return { unavailable: DRAWING_UNAVAILABLE }
	},
}
</script>

<style scoped>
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
