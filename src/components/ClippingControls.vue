<template>
	<div class="clipping">
		<!-- Mode switch: single plane vs 6-plane box -->
		<div class="axis-buttons clipping-mode-switch">
			<button class="axis-btn"
				:class="{ 'active': mode === 'plane' }"
				:aria-pressed="mode === 'plane' ? 'true' : 'false'"
				:title="t('threedviewer', 'Single cross-section plane')"
				@click="$emit('set-mode', 'plane')">
				{{ t('threedviewer', 'Plane') }}
			</button>
			<button class="axis-btn"
				:class="{ 'active': mode === 'box' }"
				:aria-pressed="mode === 'box' ? 'true' : 'false'"
				:title="t('threedviewer', '6-plane clipping box')"
				@click="$emit('set-mode', 'box')">
				{{ t('threedviewer', 'Box') }}
			</button>
		</div>

		<!-- Plane mode: single axis + position slider -->
		<template v-if="mode === 'plane'">
			<div class="axis-buttons">
				<button v-for="a in ['x','y','z']"
					:key="a"
					class="axis-btn"
					:class="{ 'active': axis === a }"
					:aria-pressed="axis === a ? 'true' : 'false'"
					@click="$emit('set-axis', a)">
					{{ a.toUpperCase() }}
				</button>
				<button class="axis-btn"
					:class="{ 'active': flipped }"
					:aria-pressed="flipped ? 'true' : 'false'"
					:title="t('threedviewer', 'Flip direction')"
					@click="$emit('flip')">
					<ViewerIcon name="flipDirection" :size="16" />
				</button>
			</div>
			<input type="range"
				class="clipping-slider"
				min="-1"
				max="1"
				step="0.01"
				:aria-label="t('threedviewer', 'Position')"
				:value="position"
				@input="$emit('set-position', parseFloat($event.target.value))">
		</template>

		<!-- Box mode: three axis rows, each with a −/+ pair of sliders
		     representing the offset inward from the min/max face. -->
		<template v-else>
			<div class="clipping-box-grid">
				<div v-for="side in ['x', 'y', 'z']" :key="side" class="clipping-box-row">
					<div class="clipping-box-label">
						{{ side.toUpperCase() }}
					</div>
					<div class="clipping-box-pair">
						<span class="clipping-box-sublabel">−</span>
						<input type="range"
							class="clipping-slider clipping-slider-box"
							min="0"
							max="1"
							step="0.01"
							:value="boxOffsets[side + 'Min']"
							:aria-label="t('threedviewer', '{axis} min face offset', { axis: side.toUpperCase() })"
							@input="$emit('set-box-offset', { face: side + 'Min', value: parseFloat($event.target.value) })">
					</div>
					<div class="clipping-box-pair">
						<span class="clipping-box-sublabel">+</span>
						<input type="range"
							class="clipping-slider clipping-slider-box"
							min="0"
							max="1"
							step="0.01"
							:value="boxOffsets[side + 'Max']"
							:aria-label="t('threedviewer', '{axis} max face offset', { axis: side.toUpperCase() })"
							@input="$emit('set-box-offset', { face: side + 'Max', value: parseFloat($event.target.value) })">
					</div>
				</div>
			</div>
			<button class="axis-btn clipping-box-reset"
				:title="t('threedviewer', 'Reset all 6 box faces')"
				@click="$emit('reset-box')">
				{{ t('threedviewer', 'Reset box') }}
			</button>
		</template>
	</div>
</template>

<script>
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import ViewerIcon from './ViewerIcon.vue'

/**
 * Where the cross-section cuts (composables/useClippingPlane.js): one plane along an axis, or a
 * box. Shown while it is on, in the full viewer's tools panel and in the light viewer's.
 */
export default {
	name: 'ClippingControls',

	components: { ViewerIcon },

	props: {
		mode: { type: String, default: 'plane' }, // 'plane' | 'box'
		axis: { type: String, default: 'y' },
		position: { type: Number, default: 0 },
		flipped: { type: Boolean, default: false },
		// 0..1 for each face. Keys match useClippingPlane.
		boxOffsets: {
			type: Object,
			default: () => ({ xMin: 0, xMax: 0, yMin: 0, yMax: 0, zMin: 0, zMax: 0 }),
		},
	},

	emits: ['set-mode', 'set-axis', 'set-position', 'flip', 'set-box-offset', 'reset-box'],

	methods: { t },
}
</script>

<style scoped>
.axis-buttons {
	display: flex;
	gap: 4px;
	margin-bottom: 8px;
}

.axis-btn.axis-btn {
	flex: 1;
	padding: 4px 8px;
	border: 1px solid var(--tdv-color-border);
	border-radius: 4px;
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
	cursor: pointer;
	font-size: 12px;
	font-weight: 600;
	text-align: center;
	transition: all 0.15s ease;
}

.axis-btn.axis-btn:hover { background: var(--tdv-color-hover-bg); }

.axis-btn.axis-btn.active {
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
	border-color: var(--tdv-color-primary);
}

.clipping-slider {
	width: 100%;
	accent-color: var(--tdv-color-primary);
	cursor: pointer;
}

.clipping-mode-switch {
	margin-bottom: 4px;
}

.clipping-box-grid {
	display: flex;
	flex-direction: column;
	gap: 6px;
	margin-top: 2px;
}

.clipping-box-row {
	display: grid;
	grid-template-columns: 16px 1fr 1fr;
	align-items: center;
	gap: 6px;
}

.clipping-box-label {
	font-size: 11px;
	font-weight: 600;
	text-align: center;
	color: var(--tdv-color-text-secondary);
}

.clipping-box-pair {
	display: flex;
	align-items: center;
	gap: 4px;
	min-width: 0;
}

.clipping-box-sublabel {
	font-size: 10px;
	color: var(--tdv-color-text-secondary);
	width: 10px;
	text-align: center;
	font-weight: 700;
}

.clipping-slider-box {
	flex: 1;
	min-width: 0;
}

.clipping-box-reset {
	margin-top: 4px;
	font-size: 11px !important;
}
</style>
