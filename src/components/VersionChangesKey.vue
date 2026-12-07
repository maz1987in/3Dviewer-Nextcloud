<template>
	<div class="diff-changes">
		<div aria-live="polite">
			<p v-if="state.state === 'running'" class="diff-changes-note">
				{{ t('threedviewer', 'Measuring what changed… {percent}%', { percent: Math.round(state.progress * 100) }) }}
			</p>
			<p v-else-if="state.state === 'error'" class="diff-changes-note">
				{{ t('threedviewer', 'Couldn\'t measure what changed') }}
			</p>
			<p v-else-if="state.state === 'cancelled'" class="diff-changes-note">
				{{ t('threedviewer', 'Stopped measuring what changed') }}
			</p>
			<p v-else-if="state.unchanged" class="diff-changes-note">
				{{ t('threedviewer', 'Nothing changed by more than {size}', { size: format(state.tolerance) }) }}
			</p>
			<template v-else>
				<ul class="diff-changes-key">
					<li>
						<span class="diff-swatch diff-swatch-added" aria-hidden="true" />
						{{ state.largestAdded > state.tolerance
							? t('threedviewer', 'Added, up to {size}', { size: format(state.largestAdded) })
							: t('threedviewer', 'Nothing added') }}
					</li>
					<li>
						<span class="diff-swatch diff-swatch-removed" aria-hidden="true" />
						{{ state.largestRemoved > state.tolerance
							? t('threedviewer', 'Removed, up to {size}', { size: format(state.largestRemoved) })
							: t('threedviewer', 'Nothing removed') }}
					</li>
				</ul>
				<p class="diff-changes-note">
					{{ hoverMm == null
						? t('threedviewer', 'Changes under {size} are not coloured. Point at the model to read one.', { size: format(state.tolerance) })
						: t('threedviewer', 'Here: {change}', { change: format(hoverMm, true) }) }}
				</p>
			</template>
		</div>
		<!--
			The smallest change coloured, in the key's unit: typed and confirmed (Enter, or
			leaving the field), Changes measures again with it. Outside the live region, and
			there while it measures, so the keyboard keeps its place.
		-->
		<div class="diff-changes-size">
			<span aria-hidden="true">{{ t('threedviewer', 'Colour changes over') }}</span>
			<input ref="sizeField"
				class="diff-changes-size-input"
				type="number"
				min="0"
				step="any"
				:value="draft"
				:aria-label="t('threedviewer', 'Smallest change coloured, in {unit}', { unit: unitSuffix })"
				@input="onSizeInput"
				@change="onSizeChange"
				@blur="onSizeBlur">
			<span aria-hidden="true">{{ unitSuffix }}</span>
			<button v-if="chosenMm !== null"
				type="button"
				class="diff-changes-automatic"
				@click="automatic">
				{{ t('threedviewer', 'Automatic') }}
			</button>
		</div>
	</div>
</template>

<script>
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { computed, ref, watch } from 'vue'
import { changeDigits } from '../utils/sourceUnits.js'

/**
 * The key to Compare's "Changes": which colour is added and which removed material, the
 * largest of each, the smallest change coloured, and the change under the pointer. Shown
 * in the comparison's diff panel, below its table. The smallest change coloured is a field,
 * which asks for Changes to be measured again with the size typed.
 */
export default {
	name: 'VersionChangesKey',
	props: {
		/** useVersionChanges' state: `state`, `progress`, `tolerance`, `largestAdded`, `largestRemoved` (millimetres) and `unchanged` */
		state: { type: Object, required: true },
		/** The change under the pointer, in millimetres, or null */
		hoverMm: { type: Number, default: null },
		/** Writes a length in millimetres in the panel's unit: `(millimetres, signed)` */
		format: { type: Function, required: true },
		/** The panel's unit in one millimetre, for the size field */
		perMillimetre: { type: Number, default: 1 },
		/** The panel's unit, as written after a length */
		unitSuffix: { type: String, default: 'mm' },
		/** The smallest change coloured as chosen, in millimetres, or null for the automatic size */
		chosenMm: { type: Number, default: null },
	},

	emits: ['setTolerance'],

	setup(props, { emit }) {
		// The size last measured with, kept while it measures again (the state's is 0 then)
		const lastMm = ref(props.state.tolerance)
		watch(() => props.state.tolerance, (mm) => {
			if (mm > 0) {
				lastMm.value = mm
			}
		})
		// As the key writes a length of that size
		const shownSize = computed(() => changeDigits((props.chosenMm ?? lastMm.value) * props.perMillimetre))
		// The field's text: what is typed stays while the key is drawn again for progress
		const draft = ref(shownSize.value)
		let typing = false
		watch(shownSize, (size) => {
			if (!typing) {
				draft.value = size
			}
		})
		/**
		 * Keeps the field's text as typed
		 *
		 * @param {Event} event - The field's input
		 */
		const onSizeInput = (event) => {
			typing = true
			draft.value = event.target.value
		}
		/**
		 * A size confirmed in the field: asked for in millimetres; nothing that is a size
		 * (empty, 0 or less) asks for the automatic one. Text the browser cannot read as a
		 * number, such as "0,2" where it writes "0.2", asks for nothing: the size in use comes
		 * back.
		 *
		 * @param {Event} event - The field's change
		 */
		const onSizeChange = (event) => {
			typing = false
			if (event.target.validity?.badInput) {
				draft.value = shownSize.value
				event.target.value = shownSize.value
				return
			}
			const value = Number(String(event.target.value).trim() || NaN)
			emit('setTolerance', Number.isFinite(value) && value > 0 ? value / props.perMillimetre : null)
		}
		/** Left without a change: the size in use */
		const onSizeBlur = () => {
			typing = false
			draft.value = shownSize.value
		}
		const sizeField = ref(null)
		/** The automatic size back; the button goes with it, so the keyboard goes to the field */
		const automatic = () => {
			emit('setTolerance', null)
			sizeField.value?.focus()
		}
		return { t, draft, onSizeInput, onSizeChange, onSizeBlur, sizeField, automatic }
	},
}
</script>

<style scoped>
.diff-changes {
	margin-top: 8px;
	padding-top: 6px;
	border-top: 1px solid rgb(255 255 255 / 12%);
}

.diff-changes-key {
	list-style: none;
	margin: 0 0 4px;
	padding: 0;
}

.diff-changes-key li {
	display: flex;
	align-items: center;
	gap: 6px;
	padding: 2px 0;
	font-variant-numeric: tabular-nums;
}

.diff-swatch {
	flex: 0 0 auto;
	width: 12px;
	height: 12px;
	border-radius: 3px;
	border: 1px solid rgb(255 255 255 / 40%);
}

/* useVersionChanges ADDED_COLOR and REMOVED_COLOR */
.diff-swatch-added {
	background: #e66100;
}

.diff-swatch-removed {
	background: #9a6fd8;
}

.diff-changes-size {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	margin-top: 6px;
}

.diff-changes-size-input {
	width: 7em;
	margin: 0;
	font-variant-numeric: tabular-nums;
}

.diff-changes-note {
	margin: 0;
	opacity: 0.85;
	font-variant-numeric: tabular-nums;
}
</style>
