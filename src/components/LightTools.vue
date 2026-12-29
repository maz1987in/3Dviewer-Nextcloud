<template>
	<!-- Keys pressed in here are its own: the viewers around it would take the arrows -->
	<div class="light-tools"
		role="region"
		:aria-label="t('threedviewer', 'Tools')"
		@keydown="onKey">
		<div class="light-tools-head">
			<div class="tdv-segmented light-tools-tabs" role="group" :aria-label="t('threedviewer', 'Tools')">
				<button v-for="name in tabs"
					:key="name"
					type="button"
					:aria-pressed="tab === name ? 'true' : 'false'"
					@click="tab = name">
					{{ TAB_NAMES[name]() }}
				</button>
			</div>
			<button type="button"
				class="tdv-btn tdv-btn--icon light-tools-close"
				:aria-label="t('threedviewer', 'Close panel')"
				:title="t('threedviewer', 'Close')"
				@click="$emit('close')">
				<ViewerIcon name="close" :size="18" />
			</button>
		</div>

		<div v-if="tab === 'measure'" class="light-tools-body">
			<div class="tdv-segmented light-tools-kinds" role="group" :aria-label="t('threedviewer', 'Measurement type')">
				<button v-for="kind in kinds"
					:key="kind.name"
					type="button"
					:aria-pressed="mode === kind.name ? 'true' : 'false'"
					@click="measurement.setMode(kind.name)">
					{{ kind.label }}
				</button>
			</div>
			<p class="light-tools-hint" role="status">
				{{ hint }}
			</p>
			<!-- Only where there is a touch screen: a mouse has Shift, and what is marked under it -->
			<label v-if="snaps && !scan && mode !== 'diameter'" class="light-tools-snap">
				<input type="checkbox"
					:checked="measurement.snapping.value"
					@change="measurement.setSnapping($event.target.checked)">
				{{ t('threedviewer', 'Snap to corners and edges') }}
			</label>
			<ul v-if="measurements.length > 0" class="light-tools-list">
				<li v-for="m in measurements" :key="m.id" class="light-tools-reading">
					<span class="light-tools-name">{{ titleOf(m) }}</span>
					<strong><bdi dir="ltr">{{ m.formatted }}</bdi></strong>
					<button type="button"
						class="tdv-btn tdv-btn--icon"
						:aria-label="deleteLabel(m)"
						:title="t('threedviewer', 'Delete')"
						@click="measurement.deleteMeasurement(m.id)">
						<ViewerIcon name="delete" :size="16" />
					</button>
				</li>
			</ul>
			<div class="light-tools-row">
				<select :value="measurement.currentUnit.value"
					class="light-tools-unit"
					:aria-label="t('threedviewer', 'Display unit')"
					@change="measurement.setUnit($event.target.value)">
					<option v-for="unit in units" :key="unit.value" :value="unit.value">
						{{ unit.label }}
					</option>
				</select>
				<button type="button"
					class="tdv-btn"
					:disabled="measurements.length === 0"
					@click="measurement.clearAllMeasurements()">
					{{ t('threedviewer', 'Clear all') }}
				</button>
			</div>
			<p class="light-tools-hint">
				{{ t('threedviewer', 'Measurements you take here aren’t saved.') }}
			</p>
		</div>

		<div v-else-if="tab === 'crossSection'" class="light-tools-body">
			<ToggleSwitchRow class="light-tools-switch"
				:checked="clipping.isActive.value"
				:label="t('threedviewer', 'Cross-Section')"
				@toggle="clipping.toggle()" />
			<ClippingControls v-if="clipping.isActive.value"
				:mode="clipping.mode.value"
				:axis="clipping.axis.value"
				:position="clipping.position.value"
				:flipped="clipping.flipped.value"
				:box-offsets="clipping.boxOffsets.value"
				@set-mode="clipping.setMode"
				@set-axis="clipping.setAxis"
				@set-position="clipping.setPosition"
				@flip="clipping.toggleFlip"
				@set-box-offset="({ face, value }) => clipping.setBoxOffset(face, value)"
				@reset-box="clipping.resetBoxOffsets" />
		</div>

		<div v-else-if="tab === 'parts'" class="light-tools-body">
			<PartsTree :parts="tools.parts" :is-mobile="small" />
		</div>
	</div>
</template>

<script>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { measurementNumbers } from '../composables/useMeasurement.js'
import ClippingControls from './ClippingControls.vue'
import PartsTree from './PartsTree.vue'
import ToggleSwitchRow from './ToggleSwitchRow.vue'
import ViewerIcon from './ViewerIcon.vue'

const TAB_NAMES = {
	measure: () => t('threedviewer', 'Measurement'),
	crossSection: () => t('threedviewer', 'Cross-Section'),
	parts: () => t('threedviewer', 'Parts'),
}

/**
 * The light viewer's tools (light/lightTools.js): measuring, the cross-section and the parts,
 * a tab for each. While it is open, a click on the model does what its tab is for; closed, what
 * was made stays on the model.
 */
export default {
	name: 'LightTools',

	components: { ClippingControls, PartsTree, ToggleSwitchRow, ViewerIcon },

	props: {
		tools: { type: Object, required: true },
		// Which there are for what is open (light/toolTabs.js)
		tabs: { type: Array, required: true },
		// A scan has no walls to follow for a diameter, nor corners to snap to
		scan: { type: Boolean, default: false },
		// Whether snapping can be turned off: a drawing picks what was drawn
		snaps: { type: Boolean, default: true },
	},

	emits: ['close'],

	setup(props, { emit }) {
		const { measurement, clipping } = props.tools
		const tab = ref(props.tabs.includes(props.tools.lastTab.value) ? props.tools.lastTab.value : props.tabs[0])
		watch(tab, (name) => props.tools.setTab(name), { immediate: true })
		// A design drawn with other settings may have other tools
		watch(() => props.tabs, (names) => {
			if (!names.includes(tab.value)) {
				tab.value = names[0]
			}
		})
		onBeforeUnmount(() => props.tools.setTab(null))

		const mode = measurement.mode
		const kinds = computed(() => [
			{ name: 'distance', label: t('threedviewer', 'Distance') },
			{ name: 'angle', label: t('threedviewer', 'Angle') },
			...(props.scan ? [] : [{ name: 'diameter', label: t('threedviewer', 'Diameter') }]),
		])
		const hint = computed(() => {
			if (mode.value === 'diameter') {
				return measurement.roundMissed.value
					? t('threedviewer', 'No round hole or shaft found there. Click its wall or its rim.')
					: t('threedviewer', 'Click the wall or the rim of a round hole or shaft.')
			}
			return mode.value === 'angle'
				? t('threedviewer', 'Click three points on the model; the second is the corner.')
				: t('threedviewer', 'Click two points on the model to measure.')
		})

		const measurements = measurement.measurements
		const numbers = computed(() => measurementNumbers(measurements.value))
		const titleOf = (m) => {
			const number = numbers.value.get(m.id)
			switch (m.type) {
			case 'angle': return t('threedviewer', 'Angle {number}', { number })
			case 'diameter': return t('threedviewer', 'Diameter {number}', { number })
			default: return `${t('threedviewer', 'Measurement')} ${number}`
			}
		}
		const deleteLabel = (m) => {
			const number = numbers.value.get(m.id)
			switch (m.type) {
			case 'angle': return t('threedviewer', 'Delete angle {number}', { number })
			case 'diameter': return t('threedviewer', 'Delete diameter {number}', { number })
			default: return t('threedviewer', 'Delete measurement {number}', { number })
			}
		}

		const onKey = (event) => {
			if (event.key === 'Escape') {
				event.stopPropagation()
				emit('close')
			} else if (event.key !== 'Tab') {
				event.stopPropagation()
			}
		}

		return {
			TAB_NAMES,
			t,
			measurement,
			clipping,
			tab,
			mode,
			kinds,
			hint,
			measurements,
			units: measurement.getAvailableUnits(),
			titleOf,
			deleteLabel,
			small: window.matchMedia?.('(max-width: 768px)').matches ?? false,
			onKey,
		}
	},
}
</script>

<style scoped>
.light-tools {
	display: flex;
	flex-direction: column;
	overflow: hidden;
	border-radius: var(--tdv-radius-panel);
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
	box-shadow: var(--tdv-shadow-floating);
}

.light-tools-head {
	display: flex;
	flex-shrink: 0;
	align-items: center;
	gap: 8px;
	padding: 12px 12px 8px 16px;
}

.light-tools-tabs,
.light-tools-kinds {
	flex: 1;
	width: 100%;
	min-width: 0;
}

/* It clips its corners, so a list longer than the panel would press it flat rather than scroll */
.light-tools-kinds {
	flex: none;
}

.light-tools .light-tools-tabs button,
.light-tools .light-tools-kinds button {
	flex: 1 1 auto;
	min-width: 0;
	min-height: 34px;
	height: auto;
	margin: 0;
	padding: 4px 8px;
	border-radius: 0;
	font-size: var(--tdv-font-size-secondary);
	line-height: 1.25;
	white-space: normal;
}

.light-tools-close {
	flex-shrink: 0;
}

.light-tools-body {
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 4px 16px 16px;
	overflow-y: auto;
}

.light-tools-hint {
	margin: 0;
	color: var(--tdv-color-text-secondary);
	font-size: var(--tdv-font-size-secondary);
	line-height: 1.4;
}

.light-tools-snap {
	display: none;
	align-items: center;
	gap: 8px;
	font-size: var(--tdv-font-size-secondary);
	cursor: pointer;
}

@media (any-pointer: coarse) {
	.light-tools-snap {
		display: flex;
		min-height: 34px;
	}
}

.light-tools-list {
	display: flex;
	flex-direction: column;
	gap: 4px;
	margin: 0;
	padding: 0;
	list-style: none;
}

.light-tools-reading {
	display: flex;
	align-items: center;
	gap: 8px;
}

.light-tools-name {
	flex: 1;
	min-width: 0;
	color: var(--tdv-color-text-secondary);
	font-size: var(--tdv-font-size-secondary);
}

.light-tools-row {
	display: flex;
	align-items: center;
	gap: 8px;
}

.light-tools-unit.light-tools-unit {
	flex: 1;
	min-width: 0;
	min-height: 34px;
	margin: 0;

	/* The arrow's place, which Nextcloud doesn't give it */
	background-repeat: no-repeat;
	background-position: right 10px center;
}

[dir='rtl'] .light-tools-unit.light-tools-unit {
	background-position-x: 10px;
}

/* Lined up with the rest of the panel: its own padding is for a full-width row */
.light-tools .light-tools-switch.light-tools-switch {
	padding-inline: 0;
}
</style>
