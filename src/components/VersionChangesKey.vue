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
				{{ state.leftOut > 0
					? t('threedviewer', 'Nothing changed by more than {size}, besides the points left out', { size: format(state.tolerance) })
					: t('threedviewer', 'Nothing changed by more than {size}', { size: format(state.tolerance) }) }}
			</p>
			<template v-else>
				<ul class="diff-changes-key">
					<li>
						<span class="diff-swatch diff-swatch-added" aria-hidden="true" />
						{{ state.largestAdded > state.tolerance
							? t('threedviewer', 'Added, up to {size}', { size: format(state.largestAdded) })
							: (state.leftOut > 0
								? t('threedviewer', 'Nothing added within {size}', { size: format(state.farMm) })
								: t('threedviewer', 'Nothing added')) }}
					</li>
					<li>
						<span class="diff-swatch diff-swatch-removed" aria-hidden="true" />
						{{ state.largestRemoved > state.tolerance
							? t('threedviewer', 'Removed, up to {size}', { size: format(state.largestRemoved) })
							: (state.leftOut > 0
								? t('threedviewer', 'Nothing removed within {size}', { size: format(state.farMm) })
								: t('threedviewer', 'Nothing removed')) }}
					</li>
				</ul>
				<p class="diff-changes-note">
					{{ hoverMm == null
						? t('threedviewer', 'Changes under {size} are not coloured. Point at the model to read one.', { size: format(state.tolerance) })
						: t('threedviewer', 'Here: {change}', { change: format(hoverMm, true) }) }}
				</p>
			</template>
			<p v-if="state.state === 'done' && state.leftOut > 0" class="diff-changes-note diff-changes-left-out">
				<span class="diff-swatch diff-swatch-left-out" aria-hidden="true" />
				{{ n('threedviewer', '{count} point further than {size} left out', '{count} points further than {size} left out', state.leftOut, { count: displayCount(state.leftOut), size: format(state.farMm) }) }}
			</p>
			<!-- Every point the far size keeps is within the smallest change: none can be coloured.
				The change's size has been through the model's unit and back, so equal is within a rounding -->
			<p v-if="state.state === 'done' && state.farMm != null && state.farMm <= state.tolerance * (1 + 1e-9)" class="diff-changes-note diff-changes-far-under">
				{{ t('threedviewer', 'Nothing can be coloured: points further than {far} are left out, and only changes over {size} are coloured', { far: format(state.farMm), size: format(state.tolerance) }) }}
			</p>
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
				:value="sizeDraft"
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
		<!--
			A scan against a mesh: points further than this from the mesh (the bench, a hand)
			are left out and counted. Empty leaves none out. There while it measures, as above.
		-->
		<div v-if="state.scanMesh" class="diff-changes-size">
			<span aria-hidden="true">{{ t('threedviewer', 'Leave out points further than') }}</span>
			<input class="diff-changes-size-input diff-changes-far-input"
				type="number"
				min="0"
				step="any"
				:value="farDraft"
				:aria-label="t('threedviewer', 'Leave out points further than this, in {unit}', { unit: unitSuffix })"
				@input="onFarInput"
				@change="onFarChange"
				@blur="onFarBlur">
			<span aria-hidden="true">{{ unitSuffix }}</span>
		</div>
	</div>
</template>

<script>
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t, translatePlural as n } from '@nextcloud/l10n'
import { computed, ref, watch } from 'vue'
import { displayCount } from '../utils/displayNumber.js'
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
		/** For a scan against a mesh, how far a point may be before it is left out, in millimetres; null: none left out */
		farMm: { type: Number, default: null },
	},

	emits: ['setTolerance', 'setFar'],

	setup(props, { emit }) {
		// The size last measured with, kept while it measures again (the state's is 0 then)
		const lastMm = ref(props.state.tolerance)
		watch(() => props.state.tolerance, (mm) => {
			if (mm > 0) {
				lastMm.value = mm
			}
		})
		/**
		 * A size field's text and its handlers: what is typed stays while the key is drawn
		 * again for progress; confirmed, a size in millimetres is asked for, and nothing that
		 * is a size (empty, 0 or less) asks for null. Text the browser cannot read as a
		 * number, such as "0,2" where it writes "0.2", asks for nothing: the size in use comes
		 * back.
		 *
		 * @param {import('vue').ComputedRef<string>} shown - The size in use, as written
		 * @param {string} event - What is emitted with the size asked for
		 * @return {object} `draft`, and `input`, `change` and `blur` for the field's events
		 */
		const sizeText = (shown, event) => {
			const draft = ref(shown.value)
			let typing = false
			watch(shown, (size) => {
				if (!typing) {
					draft.value = size
				}
			})
			return {
				draft,

				input: (e) => {
					typing = true
					draft.value = e.target.value
				},

				change: (e) => {
					typing = false
					if (e.target.validity?.badInput) {
						draft.value = shown.value
						e.target.value = shown.value
						return
					}
					const value = Number(String(e.target.value).trim() || NaN)
					emit(event, Number.isFinite(value) && value > 0 ? value / props.perMillimetre : null)
				},

				blur: () => {
					typing = false
					draft.value = shown.value
				},
			}
		}
		// As the key writes a length of that size
		const size = sizeText(computed(() => changeDigits((props.chosenMm ?? lastMm.value) * props.perMillimetre)), 'setTolerance')
		const far = sizeText(computed(() => (props.farMm === null ? '' : changeDigits(props.farMm * props.perMillimetre))), 'setFar')
		const sizeField = ref(null)
		/** The automatic size back; the button goes with it, so the keyboard goes to the field */
		const automatic = () => {
			emit('setTolerance', null)
			sizeField.value?.focus()
		}
		return {
			t,
			n,
			displayCount,
			sizeDraft: size.draft,
			onSizeInput: size.input,
			onSizeChange: size.change,
			onSizeBlur: size.blur,
			farDraft: far.draft,
			onFarInput: far.input,
			onFarChange: far.change,
			onFarBlur: far.blur,
			sizeField,
			automatic,
		}
	},
}
</script>

<style scoped>
.diff-changes {
	margin-top: 8px;
	padding-top: 6px;
	border-top: 1px solid var(--tdv-hud-border);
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
	border: 1px solid var(--tdv-hud-text-secondary);
}

/* changeColours ADDED_COLOR, REMOVED_COLOR and LEFT_OUT_COLOR */
.diff-swatch-added {
	background: #e66100;
}

.diff-swatch-removed {
	background: #9a6fd8;
}

.diff-swatch-left-out {
	background: #77767b;
}

.diff-changes-left-out {
	display: flex;
	align-items: center;
	gap: 6px;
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
	color: var(--tdv-hud-text-secondary);
	font-variant-numeric: tabular-nums;
}
</style>
