<template>
	<!-- Keys pressed on a setting are its own: the viewers around it would take the arrows -->
	<div class="scad-controls" @keydown="keepKey">
		<p class="scad-note">
			{{ t('threedviewer', 'Changes show here only. The file keeps its own values.') }}
		</p>
		<!-- The design's parameter sets, from the JSON file beside it, as OpenSCAD keeps them -->
		<div v-if="design.sets.length > 0" class="scad-row">
			<label for="tdv-scad-set" class="scad-label">
				{{ t('threedviewer', 'Parameter set') }}
			</label>
			<select id="tdv-scad-set"
				class="scad-field"
				:value="setChoice"
				@change="$emit('use-set', $event.target.value)">
				<option v-if="setChoice === CHANGED" :value="CHANGED" disabled>
					{{ t('threedviewer', 'Changed here') }}
				</option>
				<option value="">
					{{ t('threedviewer', 'Values in the file') }}
				</option>
				<option v-for="set in design.sets" :key="set.name" :value="set.name">
					{{ set.name }}
				</option>
			</select>
		</div>
		<fieldset v-for="group in groups" :key="group.name" class="scad-group">
			<legend class="scad-legend">
				{{ group.title }}
			</legend>
			<div v-for="{ parameter, value, id } in group.rows" :key="parameter.name" class="scad-row">
				<label v-if="parameter.type === 'boolean'" class="scad-check">
					<input :id="id"
						type="checkbox"
						:checked="value"
						:aria-describedby="parameter.caption ? `${id}-caption` : null"
						@change="$emit('set', parameter.name, $event.target.checked)">
					<span>{{ parameter.label }}</span>
				</label>
				<template v-else>
					<!-- A vector has a field for each number, so its name is not one field's label -->
					<component :is="parameter.type === 'vector' ? 'span' : 'label'"
						:id="`${id}-label`"
						class="scad-label"
						:for="parameter.type === 'vector' ? null : id">
						{{ parameter.label }}
					</component>
					<select v-if="parameter.options"
						:id="id"
						class="scad-field"
						:value="optionIndex(parameter, value)"
						:aria-describedby="parameter.caption ? `${id}-caption` : null"
						@change="$emit('set', parameter.name, parameter.options[$event.target.value].value)">
						<!-- The file may hold a value that its own list leaves out -->
						<option v-if="optionIndex(parameter, value) === -1" :value="-1" disabled>
							{{ value }}
						</option>
						<option v-for="(option, i) in parameter.options" :key="i" :value="i">
							{{ option.name }}
						</option>
					</select>
					<input v-else-if="parameter.type === 'string'"
						:id="id"
						class="scad-field"
						type="text"
						:maxlength="parameter.maxLength"
						:value="value"
						:aria-describedby="parameter.caption ? `${id}-caption` : null"
						@change="$emit('set', parameter.name, $event.target.value)">
					<div v-else
						class="scad-numbers"
						:role="parameter.type === 'vector' ? 'group' : null"
						:aria-labelledby="parameter.type === 'vector' ? `${id}-label` : null">
						<input v-if="parameter.type === 'number' && hasRange(parameter)"
							class="scad-range"
							type="range"
							:min="parameter.min"
							:max="parameter.max"
							:step="parameter.step ?? 'any'"
							:value="value"
							:aria-labelledby="`${id}-label`"
							:aria-describedby="parameter.caption ? `${id}-caption` : null"
							@input="setNumber(parameter, 0, $event)">
						<input v-for="(number, i) in numbersOf(value)"
							:id="parameter.type === 'vector' ? null : id"
							:key="i"
							class="scad-field scad-number"
							type="number"
							:min="parameter.min"
							:max="parameter.max"
							step="any"
							:value="number"
							:aria-label="parameter.type === 'vector' ? `${parameter.label} ${i + 1}` : null"
							:aria-describedby="parameter.caption ? `${id}-caption` : null"
							@change="setNumber(parameter, i, $event)">
					</div>
				</template>
				<p v-if="parameter.caption" :id="`${id}-caption`" class="scad-caption">
					{{ parameter.caption }}
				</p>
			</div>
		</fieldset>
		<!-- Always there, so a screen reader hears each change -->
		<p role="status" class="scad-status">
			{{ status }}
		</p>
		<p role="alert" class="scad-error">
			{{ design.error }}
		</p>
		<!-- What OpenSCAD drew without, above the button that takes the model away -->
		<div role="status">
			<template v-if="design.problems.length > 0 && !design.error">
				<p class="scad-status">
					{{ t('threedviewer', 'Parts of the model may be missing or wrong. OpenSCAD reported:') }}
				</p>
				<ul class="scad-problems">
					<li v-for="problem in design.problems.slice(0, FIRST_PROBLEMS)" :key="problem">
						{{ problem }}
					</li>
				</ul>
				<details v-if="design.problems.length > FIRST_PROBLEMS" class="scad-more">
					<summary>{{ n('threedviewer', 'and %n more', 'and %n more', design.problems.length - FIRST_PROBLEMS) }}</summary>
					<ul class="scad-problems">
						<li v-for="problem in design.problems.slice(FIRST_PROBLEMS)" :key="problem">
							{{ problem }}
						</li>
					</ul>
				</details>
			</template>
		</div>
		<form v-if="naming"
			class="scad-naming"
			@submit.prevent="save"
			@keydown.escape.stop="naming = false">
			<label for="tdv-scad-set-name" class="scad-label">
				{{ t('threedviewer', 'Name of the set') }}
			</label>
			<input id="tdv-scad-set-name"
				ref="setName"
				v-model="setName"
				class="scad-field"
				type="text"
				:maxlength="MAX_SET_NAME"
				:aria-describedby="replacing ? 'tdv-scad-set-replaces' : null">
			<p v-if="replacing" id="tdv-scad-set-replaces" class="scad-caption">
				{{ t('threedviewer', 'This replaces the set of the same name.') }}
			</p>
			<!-- Its own, in the form: the panel's alert is the design's -->
			<p role="alert" class="scad-error">
				{{ design.saveError }}
			</p>
			<div class="scad-actions">
				<button type="button" class="scad-btn" @click="naming = false">
					{{ t('threedviewer', 'Cancel') }}
				</button>
				<button type="submit"
					class="scad-btn scad-btn--primary"
					:disabled="!setName.trim() || design.saving">
					{{ t('threedviewer', 'Save') }}
				</button>
			</div>
		</form>
		<div class="scad-actions">
			<button type="button"
				class="scad-btn"
				:disabled="!design.changed"
				@click="$emit('reset')">
				{{ t('threedviewer', 'Reset') }}
			</button>
			<button v-if="canDownload"
				type="button"
				class="scad-btn scad-btn--primary"
				:disabled="design.busy || Boolean(design.error)"
				@click="$emit('download')">
				{{ t('threedviewer', 'Download STL') }}
			</button>
			<button v-if="design.canSave && !naming"
				type="button"
				class="scad-btn scad-btn--row"
				:disabled="design.saving"
				@click="startNaming">
				{{ t('threedviewer', 'Save as a set') }}
			</button>
		</div>
	</div>
</template>

<script>
import { MAX_SET_NAME } from '../openscad/parameterSets.js'

// The list's place for settings changed by hand, which no name of a set can be
const CHANGED = '\u0000changed'

// The first mistake often makes the rest, and the buttons are below them
const FIRST_PROBLEMS = 5

/**
 * The settings an OpenSCAD design offers (composables/useScadDesign.js), in the groups and
 * with the limits it gives them, and the parameter sets saved for it. Its own chunk, loaded
 * with the first design that has any.
 */
export default {
	name: 'ScadControls',

	props: {
		// useScadDesign's state
		design: { type: Object, required: true },
		// Whether the model may be downloaded as an STL: not a flat one, nor where downloads are off
		canDownload: { type: Boolean, default: false },
	},

	emits: ['set', 'reset', 'download', 'use-set', 'save-set'],

	data() {
		return {
			CHANGED,
			FIRST_PROBLEMS,
			MAX_SET_NAME,
			// Whether a name is being typed for a new set
			naming: false,
			setName: '',
		}
	},

	computed: {
		setChoice() {
			return this.design.set ?? (this.design.changed ? CHANGED : '')
		},

		replacing() {
			const name = this.setName.trim()
			return this.design.sets.some((set) => set.name === name)
		},

		status() {
			if (this.design.busy) {
				return this.t('threedviewer', 'Drawing the design…')
			}
			if (this.design.saving) {
				return this.t('threedviewer', 'Saving the set…')
			}
			return this.design.saved ? this.t('threedviewer', 'Saved as the set “{name}”.', { name: this.design.saved }, undefined, { escape: false, sanitize: false }) : ''
		},

		groups() {
			const groups = new Map()
			for (const [i, parameter] of this.design.parameters.entries()) {
				if (!groups.has(parameter.group)) {
					// OpenSCAD's own word for the settings in no group
					const title = ['', 'Parameters'].includes(parameter.group) ? this.t('threedviewer', 'Parameters') : parameter.group
					groups.set(parameter.group, { name: parameter.group, title, rows: [] })
				}
				groups.get(parameter.group).rows.push({
					parameter,
					value: this.valueOf(parameter),
					id: `tdv-scad-${i}`,
				})
			}
			return [...groups.values()]
		},
	},

	watch: {
		'design.saved'(saved) {
			if (saved) {
				this.naming = false
			}
		},
	},

	methods: {
		startNaming() {
			this.setName = this.design.set || ''
			this.naming = true
			this.$nextTick(() => this.$refs.setName?.focus())
		},

		save() {
			const name = this.setName.trim()
			if (name && !this.design.saving) {
				this.$emit('save-set', name)
			}
		},

		valueOf({ name, initial }) {
			return name in this.design.values ? this.design.values[name] : initial
		},

		numbersOf(value) {
			return Array.isArray(value) ? value : [value]
		},

		hasRange({ min, max }) {
			return min !== null && max !== null && max > min
		},

		optionIndex({ options }, value) {
			return options.findIndex((option) => option.value === value)
		},

		/**
		 * Set a number, or one of a vector's, held to the limits the design gives it.
		 *
		 * @param {import('../openscad/parameters.js').ScadParameter} parameter - The setting
		 * @param {number} index - Which of its numbers
		 * @param {Event} event - From its field
		 */
		setNumber(parameter, index, event) {
			const current = this.valueOf(parameter)
			const typed = event.target.value.trim() === '' ? NaN : Number(event.target.value)
			if (!Number.isFinite(typed)) {
				// Not a number: the field goes back to the one drawn
				event.target.value = this.numbersOf(current)[index]
				return
			}
			const number = Math.min(Math.max(typed, parameter.min ?? -Infinity), parameter.max ?? Infinity)
			event.target.value = number
			this.$emit('set', parameter.name, Array.isArray(current) ? current.map((old, i) => (i === index ? number : old)) : number)
		},

		keepKey(event) {
			if (!['Escape', 'Tab'].includes(event.key)) {
				event.stopPropagation()
			}
		},
	},
}
</script>

<style scoped>
.scad-note,
.scad-caption {
	margin: 0;
	color: var(--tdv-color-text-secondary);
	font-size: var(--tdv-font-size-label);
	overflow-wrap: anywhere;
}

.scad-group {
	min-width: 0;
	margin: 12px 0 0;
	padding: 0;
	border: none;
}

.scad-legend {
	margin: 0;
	padding: 0;
	color: var(--tdv-color-text);
	font-size: var(--tdv-font-size-secondary);
	font-weight: var(--tdv-font-weight-bold);
	overflow-wrap: anywhere;
}

.scad-row {
	margin-top: 8px;
}

.scad-label,
.scad-check {
	display: block;
	color: var(--tdv-color-text);
	font-size: var(--tdv-font-size-secondary);
	overflow-wrap: anywhere;
}

.scad-check {
	display: flex;
	align-items: center;
	gap: 8px;
	min-height: 32px;
	cursor: pointer;
}

/*
 * The classes are doubled: a single one loses to Nextcloud's rules for every input, select
 * and button (buttonSpecificity.test.js).
 */
.scad-check input[type='checkbox'] {
	width: 18px;
	height: 18px;
	min-height: 0;
	margin: 0;
	flex: none;
	cursor: pointer;
}

.scad-numbers {
	display: flex;
	align-items: center;
	gap: 8px;
}

.scad-range.scad-range {
	flex: 1;
	min-width: 0;
	height: 32px;
	min-height: 0;
	margin: 0;
	padding: 0;
	cursor: pointer;
}

.scad-field.scad-field {
	width: 100%;
	min-width: 0;
	height: 32px;
	min-height: 0;
	margin: 0;
	padding-block: 0;
	padding-inline: 8px;
	border: 1px solid var(--tdv-color-border-strong);
	border-radius: 4px;

	/* Not `background`, which would take a list's arrow away */
	background-color: var(--tdv-color-surface);
	color: var(--tdv-color-text);
	font-size: var(--tdv-font-size-secondary);
}

/* The arrow's place, which share pages don't give it */
select.scad-field.scad-field {
	padding-inline-end: 32px;
	background-repeat: no-repeat;
	background-position: right 10px center;
}

[dir='rtl'] select.scad-field.scad-field {
	background-position-x: 10px;
}

.scad-range + .scad-number.scad-number {
	flex: none;
	width: 84px;
}

.scad-naming {
	margin-top: 12px;
}

.scad-status:empty,
.scad-error:empty {
	margin: 0;
}

.scad-status,
.scad-error {
	margin: 10px 0 0;
	color: var(--tdv-color-text-secondary);
	font-size: var(--tdv-font-size-secondary);
	overflow-wrap: anywhere;
}

.scad-error {
	color: var(--tdv-color-error);
}

.scad-problems {
	margin: 4px 0 0;
	padding-inline-start: 18px;
	list-style: disc;
	color: var(--tdv-color-text);
	font-size: var(--tdv-font-size-label);
	overflow-wrap: anywhere;
}

.scad-more {
	margin-top: 4px;
	color: var(--tdv-color-text-secondary);
	font-size: var(--tdv-font-size-label);
}

.scad-more summary {
	cursor: pointer;
}

.scad-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	margin-top: 12px;
}

.scad-btn.scad-btn {
	flex: 1;
	min-height: 36px;
	margin: 0;
	padding: 4px 12px;
	border: 1px solid var(--tdv-color-border-strong);
	border-radius: var(--tdv-radius-row);
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
	font-size: var(--tdv-font-size-secondary);
	font-weight: var(--tdv-font-weight-medium);
	cursor: pointer;
}

/* A row of its own: beside two others its words would break in a narrow panel */
.scad-btn.scad-btn--row {
	flex-basis: 100%;
}

.scad-btn.scad-btn:hover:not(:disabled) {
	background: var(--tdv-color-hover-bg);
}

.scad-btn.scad-btn--primary {
	border-color: var(--tdv-color-primary);
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
}

.scad-btn.scad-btn--primary:hover:not(:disabled) {
	background: var(--tdv-color-primary-hover);
}

.scad-btn.scad-btn:disabled {
	opacity: 0.5;
	cursor: default;
}
</style>
