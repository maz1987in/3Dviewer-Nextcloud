<template>
	<section class="tdv-panel tdv-panel--floating tdv-panel--hud print-check-card" aria-labelledby="print-check-title">
		<div class="tdv-panel-header print-check-header">
			<h3 id="print-check-title">
				{{ t('threedviewer', 'Print check') }}
			</h3>
			<button type="button"
				class="tdv-btn tdv-btn--icon print-check-close"
				:aria-label="t('threedviewer', 'Close')"
				:title="t('threedviewer', 'Close')"
				@click="$emit('close')">
				<ViewerIcon name="close" :size="16" />
			</button>
		</div>

		<!-- Only the results are live regions: the hover readout, the slider and the progress
			bar change continuously and would be read out on every change -->
		<div class="print-check-body">
			<FileUnitControl v-if="state.fileUnit && state.kind !== 'gcode'"
				class="print-check-unit"
				:unit="state.fileUnit"
				controlId="print-check-unit"
				selectClass="print-check-select"
				@set="$emit('set-unit', $event)" />

			<!-- A toolpath: the slicer has already worked out what matters -->
			<div v-if="state.kind === 'gcode'" aria-live="polite">
				<ul v-if="hasSlicerNumbers" class="print-check-lines">
					<li v-if="summary.printSeconds !== null">
						{{ t('threedviewer', 'Print time: {time}', { time: formatDuration(summary.printSeconds) }) }}
					</li>
					<li v-if="summary.filamentMm !== null">
						{{ t('threedviewer', 'Filament: {metres} m', { metres: round(summary.filamentMm / 1000, 2) }) }}
					</li>
					<li v-if="summary.filamentGrams !== null">
						{{ t('threedviewer', 'Filament: {grams} g', { grams: round(summary.filamentGrams, 2) }) }}
					</li>
					<li v-if="summary.slicer" class="tdv-secondary">
						{{ t('threedviewer', 'Sliced with {slicer}', { slicer: summary.slicer }) }}
					</li>
				</ul>
				<p v-else class="tdv-secondary">
					{{ t('threedviewer', 'This file doesn\'t include the slicer\'s estimates') }}
				</p>
			</div>

			<template v-else>
				<div class="print-check-section">
					<label for="print-check-printer" class="tdv-section-label">{{ t('threedviewer', 'Printer') }}</label>
					<select id="print-check-printer"
						class="tdv-select print-check-select"
						:value="state.settings.printerId"
						@change="$emit('set-printer', $event.target.value)">
						<option v-for="printer in PRINTERS" :key="printer.id" :value="printer.id">
							{{ printer.name }} ({{ printer.width }} × {{ printer.depth }} × {{ printer.height }} mm)
						</option>
						<option value="custom">
							{{ t('threedviewer', 'Custom') }}
						</option>
					</select>
					<div v-if="state.settings.printerId === 'custom'" class="print-check-custom">
						<div v-for="side in SIDES" :key="side.key" class="print-check-field">
							<label :for="`print-check-${side.key}`">{{ side.label }}</label>
							<input :id="`print-check-${side.key}`"
								type="number"
								class="print-check-number"
								min="10"
								max="2000"
								step="1"
								:value="drafts[side.key] ?? state.settings.custom[side.key]"
								@input="drafts[side.key] = $event.target.value"
								@blur="leave(side.key, $event)"
								@change="commit(side.key, 'set-custom', { [side.key]: Number($event.target.value) })">
						</div>
					</div>
				</div>

				<div class="print-check-section">
					<div class="print-check-up" role="group" :aria-label="t('threedviewer', 'Which way is up')">
						<button v-for="axis in ['y', 'z']"
							:key="axis"
							type="button"
							class="print-check-toggle"
							:class="{ active: state.up === axis }"
							:aria-pressed="state.up === axis ? 'true' : 'false'"
							@click="$emit('set-up', axis)">
							{{ axis === 'y' ? t('threedviewer', 'Y up') : t('threedviewer', 'Z up') }}
						</button>
					</div>
					<div aria-live="polite">
						<p v-if="!state.fit" class="tdv-secondary">
							{{ measuringText }}
						</p>
						<p v-else class="print-check-fit" :class="{ 'print-check-warn': !state.fit.fits }">
							<template v-if="state.fit.fits">
								{{ t('threedviewer', 'Fits the build volume') }}
							</template>
							<template v-else>
								<span v-for="line in overLines" :key="line" class="print-check-over">{{ line }}</span>
								<span v-if="state.fit.fitsTurned" class="tdv-secondary">{{ t('threedviewer', 'Fits if turned 90°') }}</span>
							</template>
						</p>
					</div>
				</div>

				<template v-if="state.kind === 'mesh'">
					<div class="print-check-section">
						<label for="print-check-angle" class="tdv-section-label">{{ t('threedviewer', 'Overhang angle') }}</label>
						<div class="print-check-range">
							<input id="print-check-angle"
								type="range"
								:min="OVERHANG_ANGLE_RANGE.min"
								:max="OVERHANG_ANGLE_RANGE.max"
								step="1"
								:value="state.settings.overhangAngle"
								@input="$emit('set-overhang-angle', Number($event.target.value))">
							<output for="print-check-angle">{{ state.settings.overhangAngle }}°</output>
						</div>
						<div aria-live="polite">
							<p v-if="state.overhang">
								{{ t('threedviewer', '{percent} % of the surface overhangs', { percent: Math.round(state.overhang.share * 100) }) }}
							</p>
							<p v-else class="tdv-secondary">
								{{ measuringText }}
							</p>
						</div>
						<div class="print-check-lay">
							<button type="button"
								class="print-check-toggle"
								:class="{ active: state.laying }"
								:aria-pressed="state.laying ? 'true' : 'false'"
								@click="$emit('layFace', !state.laying)">
								{{ t('threedviewer', 'Lay on a face') }}
							</button>
							<button type="button"
								class="tdv-btn tdv-btn--secondary"
								:disabled="state.findingBestSide"
								@click="$emit('layBestSide')">
								{{ state.findingBestSide ? t('threedviewer', 'Finding the best side…') : t('threedviewer', 'Lay on the best side') }}
							</button>
							<button v-if="state.canUndoLay"
								type="button"
								class="tdv-btn tdv-btn--secondary"
								@click="$emit('undoLay')">
								{{ t('threedviewer', 'Undo lay') }}
							</button>
						</div>
						<div aria-live="polite">
							<p v-if="state.laying" class="tdv-secondary">
								{{ t('threedviewer', 'Click a face of the model to lay it on the bed') }}
							</p>
							<p v-if="state.alreadyBest" class="tdv-secondary">
								{{ t('threedviewer', 'This side already has the least overhang') }}
							</p>
							<p v-if="state.bestSideFailed" class="tdv-secondary">
								{{ t('threedviewer', 'Couldn\'t find the best side') }}
							</p>
						</div>
					</div>

					<div class="print-check-section">
						<span class="tdv-section-label">{{ t('threedviewer', 'Filament') }}</span>
						<div class="print-check-pair">
							<div class="print-check-field">
								<label for="print-check-infill">{{ t('threedviewer', 'Infill (%)') }}</label>
								<input id="print-check-infill"
									type="number"
									class="print-check-number"
									min="0"
									max="100"
									step="1"
									:value="drafts.infill ?? state.settings.infill"
									@input="drafts.infill = $event.target.value"
									@blur="leave('infill', $event)"
									@change="commit('infill', 'set-infill', Number($event.target.value))">
							</div>
							<div class="print-check-field">
								<label for="print-check-material">{{ t('threedviewer', 'Material') }}</label>
								<select id="print-check-material"
									class="tdv-select"
									:value="state.settings.material"
									@change="$emit('set-material', $event.target.value)">
									<option v-for="material in MATERIALS" :key="material.id" :value="material.id">
										{{ material.name }}
									</option>
								</select>
							</div>
						</div>
						<div aria-live="polite">
							<p v-if="state.closed === 'checking'" class="tdv-secondary">
								{{ t('threedviewer', 'Checking…') }}
							</p>
							<p v-else-if="state.closed === 'open'" class="print-check-warn">
								{{ n('threedviewer', 'Needs a closed model: %n part has holes', 'Needs a closed model: %n parts have holes', state.openParts) }}
							</p>
							<p v-else-if="state.estimate">
								{{ t('threedviewer', 'About {grams} g · {metres} m of filament (estimate)', { grams: fixed(state.estimate.grams, 1), metres: fixed(state.estimate.metres, 2) }) }}
							</p>
						</div>
					</div>

					<div class="print-check-section">
						<span class="tdv-section-label">{{ t('threedviewer', 'Mesh problems') }}</span>
						<div aria-live="polite">
							<p v-if="state.problems?.state === 'checking' || state.problems?.state === 'waiting'" class="tdv-secondary">
								{{ t('threedviewer', 'Checking…') }}
							</p>
							<p v-else-if="state.problems?.state === 'error'" class="print-check-warn">
								{{ t('threedviewer', 'Could not check the mesh for problems') }}
							</p>
							<template v-else-if="state.problems?.state === 'done'">
								<template v-if="repairDone">
									<p>{{ t('threedviewer', 'Repaired') }}</p>
									<ul v-if="doneLines.length" class="print-check-lines">
										<li v-for="line in doneLines" :key="line">
											{{ line }}
										</li>
									</ul>
									<p v-if="state.repair.after.closed && !leftLines.length">
										{{ t('threedviewer', 'The repaired model is closed.') }}
									</p>
									<template v-if="leftLines.length">
										<p class="tdv-secondary">
											{{ t('threedviewer', 'Left as it is:') }}
										</p>
										<ul class="print-check-lines print-check-warn">
											<li v-for="line in leftLines" :key="line">
												{{ line }}
											</li>
										</ul>
									</template>
								</template>
								<template v-else>
									<ul v-if="problemLines.length" class="print-check-lines print-check-warn">
										<li v-for="line in problemLines" :key="line">
											{{ line }}
										</li>
									</ul>
									<p v-else-if="state.problems.report.closed">
										{{ t('threedviewer', 'No problems found') }}
									</p>
									<p v-if="repeatedNote" class="tdv-secondary">
										{{ repeatedNote }}
									</p>
								</template>
							</template>
						</div>

						<!-- Repair: offered only when something can be mended, never for a model that is fine -->
						<div v-if="state.repair?.state === 'running'" class="print-check-progress">
							<progress :value="state.repair.progress"
								max="1"
								:aria-label="t('threedviewer', 'Repairing the mesh')" />
							<button type="button" class="tdv-btn tdv-btn--secondary" @click="$emit('repair', 'cancel')">
								{{ t('threedviewer', 'Cancel') }}
							</button>
						</div>
						<button v-else-if="state.problems?.state === 'error'"
							type="button"
							class="tdv-btn tdv-btn--secondary print-check-run"
							@click="$emit('repair', 'check')">
							{{ t('threedviewer', 'Check the mesh for problems') }}
						</button>
						<button v-else-if="canRepair"
							type="button"
							class="tdv-btn tdv-btn--secondary print-check-run"
							@click="$emit('repair', 'run')">
							{{ t('threedviewer', 'Repair') }}
						</button>
						<div aria-live="polite">
							<p v-if="state.repair?.state === 'error'" class="print-check-warn">
								{{ t('threedviewer', 'Could not repair the model') }}
							</p>
							<p v-else-if="state.repair?.state === 'cancelled'" class="tdv-secondary">
								{{ t('threedviewer', 'Repair cancelled') }}
							</p>
						</div>

						<template v-if="repairDone">
							<div v-if="state.repair.summary.addedFaces > 0" class="print-check-check">
								<input id="print-check-repair-highlight"
									type="checkbox"
									:checked="state.repair.highlight"
									@change="$emit('repair', 'highlight', $event.target.checked)">
								<label for="print-check-repair-highlight">{{ t('threedviewer', 'Show what was filled in green') }}</label>
							</div>
							<div v-if="!state.repair.downloadOff" class="print-check-field">
								<label for="print-check-repair-format">{{ t('threedviewer', 'Repaired file format') }}</label>
								<select id="print-check-repair-format"
									v-model="repairFormat"
									class="tdv-select"
									:disabled="state.repair.busy">
									<option value="stl">
										STL
									</option>
									<option value="3mf">
										3MF
									</option>
								</select>
							</div>
							<!--
								aria-disabled rather than disabled while a file is made, as Export's
								buttons are, so focus stays where it is
							-->
							<button v-if="state.repair.canSave"
								type="button"
								class="tdv-btn tdv-btn--secondary print-check-run"
								:aria-disabled="state.repair.busy ? 'true' : null"
								:aria-busy="state.repair.busy ? 'true' : 'false'"
								@click="saveRepaired">
								{{ t('threedviewer', 'Save repaired {format} next to the model', { format: repairFormat.toUpperCase() }) }}
							</button>
							<button v-if="!state.repair.downloadOff"
								type="button"
								class="tdv-btn tdv-btn--secondary print-check-run"
								:aria-disabled="state.repair.busy ? 'true' : null"
								:aria-busy="state.repair.busy ? 'true' : 'false'"
								@click="downloadRepaired">
								{{ t('threedviewer', 'Download repaired {format}', { format: repairFormat.toUpperCase() }) }}
							</button>
							<p v-else class="tdv-secondary">
								{{ t('threedviewer', 'Whoever shared this model with you turned downloading off, so it can\'t be exported, saved or sent to a slicer.') }}
							</p>
							<p class="tdv-secondary">
								{{ t('threedviewer', 'The model on screen and its file are not changed.') }}
							</p>
							<button type="button" class="tdv-btn tdv-btn--secondary print-check-run" @click="$emit('repair', 'undo')">
								{{ t('threedviewer', 'Undo repair') }}
							</button>
						</template>
					</div>

					<div class="print-check-section">
						<span class="tdv-section-label">{{ t('threedviewer', 'Wall thickness') }}</span>
						<div class="print-check-field">
							<label for="print-check-min">{{ t('threedviewer', 'Minimum (mm)') }}</label>
							<input id="print-check-min"
								type="number"
								class="print-check-number"
								min="0.1"
								max="10"
								step="0.1"
								:value="drafts.minThickness ?? state.settings.minThickness"
								@input="drafts.minThickness = $event.target.value"
								@blur="leave('minThickness', $event)"
								@change="commit('minThickness', 'set-min-thickness', Number($event.target.value))">
						</div>
						<div v-if="state.thickness.state === 'running'" class="print-check-progress">
							<progress :value="state.thickness.progress"
								max="1"
								:aria-label="t('threedviewer', 'Checking wall thickness')" />
							<button type="button" class="tdv-btn tdv-btn--secondary" @click="$emit('cancel-thickness')">
								{{ t('threedviewer', 'Cancel') }}
							</button>
						</div>
						<button v-else
							type="button"
							class="tdv-btn tdv-btn--secondary print-check-run"
							@click="$emit('run-thickness')">
							{{ t('threedviewer', 'Check wall thickness') }}
						</button>
						<div aria-live="polite">
							<template v-if="state.thickness.state === 'done'">
								<ul class="print-check-legend">
									<li><span class="print-check-swatch print-check-swatch--thin" aria-hidden="true" />{{ t('threedviewer', 'Thinner than {min} mm', { min: displayNumber(state.settings.minThickness) }) }}</li>
									<li><span class="print-check-swatch print-check-swatch--near" aria-hidden="true" />{{ t('threedviewer', 'Under {near} mm', { near: round(state.settings.minThickness * NEAR_THIN_FACTOR, 2) }) }}</li>
								</ul>
								<p>{{ t('threedviewer', '{percent} % of the surface is thinner than {min} mm', { percent: Math.round(state.thickness.share * 100), min: displayNumber(state.settings.minThickness) }) }}</p>
								<p v-if="state.thickness.sampled" class="tdv-secondary">
									{{ t('threedviewer', 'Checked a sample of points on this large model') }}
								</p>
								<p v-if="state.thickness.warnOpen" class="print-check-warn">
									{{ t('threedviewer', 'This model has holes, so the thickness may be wrong') }}
								</p>
							</template>
							<p v-else-if="state.thickness.state === 'error'" class="print-check-warn">
								{{ t('threedviewer', 'Could not check the wall thickness') }}
							</p>
						</div>
						<p v-if="state.thickness.state === 'done' && state.hoverMm !== null" class="tdv-secondary">
							<!-- On a sampled model most values are a measured neighbour's -->
							{{ state.thickness.sampled
								? t('threedviewer', 'About {mm} mm thick', { mm: round(state.hoverMm, 2) })
								: t('threedviewer', '{mm} mm thick', { mm: round(state.hoverMm, 2) }) }}
						</p>
					</div>
				</template>
			</template>
		</div>
	</section>
</template>

<script>
import ViewerIcon from './ViewerIcon.vue'
import FileUnitControl from './FileUnitControl.vue'
import { PRINTERS, MATERIALS, OVERHANG_ANGLE_RANGE, NEAR_THIN_FACTOR } from '../printCheck/printers.js'
import { formatDuration } from '../printCheck/formatDuration.js'
import { displayNumber } from '../utils/displayNumber.js'
import { problemLines, repeatedVerticesNote, doneLines, leftLines } from '../printCheck/repairText.js'

export default {
	name: 'PrintCheckCard',
	components: {
		FileUnitControl,
		ViewerIcon,
	},

	props: {
		// What usePrintCheck holds, unwrapped, plus `hoverMm` under the pointer
		state: { type: Object, required: true },
	},

	emits: ['close', 'set-unit', 'set-printer', 'set-custom', 'set-up', 'set-overhang-angle', 'set-infill', 'set-material', 'set-min-thickness', 'run-thickness', 'cancel-thickness',
		// One event for the repair's controls: its action ('run', 'cancel', 'undo', 'highlight',
		// 'save', 'download', 'check') and the value that goes with it, a format or whether to show
		'repair',
		// Lay on a face: whether to ask for a face, and putting back the last lay; and laying
		// on the side with the least overhang
		'layFace', 'undoLay', 'layBestSide'],

	data() {
		return {
			PRINTERS,
			MATERIALS,
			OVERHANG_ANGLE_RANGE,
			NEAR_THIN_FACTOR,
			// The file a repair is written as, kept while the card is open
			repairFormat: 'stl',
			// What is typed in a number field until it is passed on or left. The card is drawn
			// again whenever a result arrives, and each time Vue would put the field back to the
			// stored setting, losing what is being typed
			drafts: {},
		}
	},

	computed: {
		SIDES() {
			return [
				{ key: 'width', label: this.t('threedviewer', 'Width (mm)') },
				{ key: 'depth', label: this.t('threedviewer', 'Depth (mm)') },
				{ key: 'height', label: this.t('threedviewer', 'Height (mm)') },
			]
		},

		summary() {
			return this.state.slicerSummary || { slicer: null, printSeconds: null, filamentMm: null, filamentGrams: null }
		},

		hasSlicerNumbers() {
			const { printSeconds, filamentMm, filamentGrams } = this.summary
			return printSeconds !== null || filamentMm !== null || filamentGrams !== null
		},

		repairDone() {
			return this.state.repair?.state === 'done'
		},

		// A repair is offered when it can change something, and not while one is made or held
		canRepair() {
			return this.state.problems?.state === 'done' && this.state.problems.report.fixable && !this.repairDone
		},

		problemLines() {
			return problemLines(this.state.problems.report, { n: this.n })
		},

		repeatedNote() {
			return repeatedVerticesNote(this.state.problems.report, { n: this.n })
		},

		doneLines() {
			return doneLines(this.state.repair.summary, { n: this.n })
		},

		leftLines() {
			return leftLines(this.state.repair.summary, this.state.repair.after, { n: this.n }, this.state.repair.holeLimit)
		},

		// The fit and the overhangs are measured in a worker, and fill in when it answers
		measuringText() {
			return this.state.measureFailed
				? this.t('threedviewer', 'Could not measure the model')
				: this.t('threedviewer', 'Measuring…')
		},

		overLines() {
			const over = this.state.fit?.over || {}
			return [
				over.width > 0 && this.t('threedviewer', '{amount} mm too wide', { amount: this.round(over.width, 1) }),
				over.depth > 0 && this.t('threedviewer', '{amount} mm too deep', { amount: this.round(over.depth, 1) }),
				over.height > 0 && this.t('threedviewer', '{amount} mm too tall', { amount: this.round(over.height, 1) }),
			].filter(Boolean)
		},
	},

	// The tools panel's button opened the card: closing it gives focus back there rather
	// than to the page
	mounted() {
		this.opener = document.activeElement
	},

	beforeUnmount() {
		const focusInside = this.$el.contains(document.activeElement) || document.activeElement === document.body
		if (focusInside && this.opener?.isConnected && typeof this.opener.focus === 'function') {
			this.opener.focus()
		}
	},

	methods: {
		/**
		 * Pass a typed number on, and show what is kept from now on: the viewer holds it to
		 * the field's range.
		 *
		 * @param {string} field - The draft's key
		 * @param {string} event - What to tell the viewer
		 * @param {number|object} value - What goes with it: a number, or the custom sides changed
		 */
		commit(field, event, value) {
			delete this.drafts[field]
			this.$emit(event, value)
		},

		/**
		 * A field left without a change shows the setting again. Switching to another window
		 * blurs the field too, but it stays the page's focused one and what is typed stays.
		 *
		 * @param {string} field - The draft's key
		 * @param {FocusEvent} event - The blur
		 */
		leave(field, event) {
			if (document.activeElement !== event.target) {
				delete this.drafts[field]
			}
		},

		formatDuration,
		displayNumber,
		saveRepaired() {
			if (!this.state.repair.busy) {
				this.$emit('repair', 'save', this.repairFormat)
			}
		},

		downloadRepaired() {
			if (!this.state.repair.busy) {
				this.$emit('repair', 'download', this.repairFormat)
			}
		},

		/**
		 * @param {number} value - A number
		 * @param {number} decimals - At most this many decimals
		 * @return {string} It rounded, without trailing zeros: 80, 12.4
		 */
		round(value, decimals) {
			return displayNumber(Number(value.toFixed(decimals)))
		},

		/**
		 * @param {number} value - A number
		 * @param {number} decimals - Exactly this many decimals
		 * @return {string} It rounded, trailing zeros kept: 1.0
		 */
		fixed(value, decimals) {
			return displayNumber(value.toFixed(decimals))
		},
	},
}
</script>

<style scoped>
/*
 * The card is HUD chrome, like the statistics, measurement and annotation panels: its
 * surface comes from .tdv-panel--hud, which is the inverse of the theme so it stands out
 * from the scene. Everything drawn on it takes the HUD's tokens too. The page's palette is
 * chosen for the page's surface, and on this one it put light grey text and a pale red
 * warning on the light card the dark theme gives the HUD.
 */
.print-check-card {
	position: absolute;
	top: calc(var(--tdv-topbar-height) + 24px);
	inset-inline-start: 20px;
	z-index: 300;
	display: flex;
	flex-direction: column;
	width: min(320px, calc(100% - 40px));
	max-height: calc(100% - var(--tdv-topbar-height) - 44px);
	min-height: 160px;
}

/* Ends above the performance HUD in the bottom corner, which is drawn over it: the card
   scrolls instead of putting its last controls under the HUD. 60px is its own distance from
   the bar, the HUD's from the bottom, and a gap. */
.print-check-card.above-performance {
	max-height: calc(100% - var(--tdv-topbar-height) - 60px - var(--performance-panel-height));
}

.print-check-card.beside-stats {
	inset-inline-start: 360px;
	max-height: calc(100% - var(--tdv-topbar-height) - 44px);
}

/* Across a phone's width, with part of the model in sight below: it is what is coloured */
.print-check-card.mobile {
	top: calc(var(--tdv-topbar-height) + 10px);
	inset-inline: 10px;
	width: auto;
	max-height: 60%;
}

.print-check-header {
	display: flex;
	flex-shrink: 0;
	align-items: center;
	justify-content: space-between;
	padding: 12px 10px 12px 18px;
	border-bottom-color: var(--tdv-hud-border);
}

.print-check-header h3 {
	margin: 0;
	font-size: var(--tdv-font-size-heading);
	font-weight: var(--tdv-font-weight-bold);
	color: var(--tdv-hud-text);
}

/* Doubled, like every button on this surface: Nextcloud's own button rule sets a
   background and a text colour through a selector a single class does not beat. */
.print-check-close.print-check-close {
	color: var(--tdv-hud-text-secondary);
}

.print-check-close.print-check-close:hover,
.print-check-close.print-check-close:focus,
.print-check-close.print-check-close:focus-visible {
	background: var(--tdv-hud-hover-bg);
	color: var(--tdv-hud-text);
}

.print-check-close.print-check-close:active {
	background: var(--tdv-hud-hover-bg) !important;
	color: var(--tdv-hud-text) !important;
}

.print-check-body {
	overflow: auto;
	padding: 0 18px 16px;
	color: var(--tdv-hud-text);
}

.print-check-body .tdv-section-label {
	color: var(--tdv-hud-text-secondary);
}

.print-check-body p {
	margin: 6px 0;
}

.print-check-section {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 10px 0;
	border-top: 1px solid var(--tdv-hud-border);
}

.print-check-unit {
	padding-bottom: 10px;
}

.print-check-select,
.print-check-field input,
.print-check-field select {
	width: 100%;
}

/* Doubled to beat .tdv-select and Nextcloud's own input rule, which both paint the page's
   surface and text. */
.print-check-body select.tdv-select,
.print-check-body input[type='number'].print-check-number {
	border: 1px solid var(--tdv-hud-border);
	background: var(--tdv-hud-sunken-bg);
	color: var(--tdv-hud-text);
}

/* The list is drawn by the platform, on the platform's surface, so its options have to be
   legible there rather than on this card. */
.print-check-body select.tdv-select option {
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
}

.print-check-custom,
.print-check-pair {
	display: grid;
	grid-template-columns: repeat(3, 1fr);
	gap: 8px;
}

.print-check-pair {
	grid-template-columns: 1fr 1fr;
}

.print-check-field {
	display: flex;
	flex-direction: column;
	gap: 2px;
	font-size: var(--tdv-font-size-small);
}

.print-check-up {
	display: flex;
	gap: 6px;
}

.print-check-lay {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	align-items: center;
	margin-top: 8px;
}

.print-check-toggle.print-check-toggle {
	flex: 1;
	margin: 0;
	padding: 4px 8px;
	border: 1px solid var(--tdv-hud-border);
	border-radius: var(--tdv-radius-control);
	background: transparent;
	color: var(--tdv-hud-text);
	cursor: pointer;
}

.print-check-toggle.print-check-toggle:hover,
.print-check-toggle.print-check-toggle:focus-visible {
	background: var(--tdv-hud-hover-bg);
}

/* Marked by its outline and a fill in the HUD's own foreground rather than the instance's
   primary, which is chosen for contrast against the page and can vanish on this surface. */
.print-check-toggle.print-check-toggle.active {
	border-color: var(--tdv-hud-text);
	background: var(--tdv-hud-chip-bg);
	font-weight: var(--tdv-font-weight-bold);
}

.print-check-body .tdv-btn.tdv-btn--secondary {
	border-color: var(--tdv-hud-text-secondary);
	color: var(--tdv-hud-text);
}

.print-check-body .tdv-btn.tdv-btn--secondary:hover,
.print-check-body .tdv-btn.tdv-btn--secondary:focus,
.print-check-body .tdv-btn.tdv-btn--secondary:focus-visible {
	background: var(--tdv-hud-hover-bg);
}

.print-check-body .tdv-btn.tdv-btn--secondary:active {
	background: var(--tdv-hud-hover-bg) !important;
	color: var(--tdv-hud-text) !important;
}

.print-check-fit {
	display: flex;
	flex-direction: column;
	gap: 2px;
}

.print-check-warn {
	color: var(--tdv-hud-error);
}

.print-check-range {
	display: flex;
	gap: 8px;
	align-items: center;
}

.print-check-range input {
	flex: 1;
}

.print-check-progress {
	display: flex;
	gap: 8px;
	align-items: center;
}

.print-check-progress progress {
	flex: 1;
}

.print-check-run.print-check-run {
	align-self: flex-start;
}

.print-check-check {
	display: flex;
	gap: 8px;
	align-items: center;
}

.print-check-lines,
.print-check-legend {
	display: flex;
	flex-direction: column;
	gap: 4px;
	margin: 0;
	padding: 0;
	list-style: none;
}

.print-check-legend li {
	display: flex;
	gap: 6px;
	align-items: center;
}

.print-check-swatch {
	width: 12px;
	height: 12px;
	border-radius: 2px;
}

/* The shading's own colours (createThicknessMaterial in usePrintCheck.js), so the legend matches
   what is on the model in either theme. */
.print-check-swatch--thin {
	background: rgb(229, 57, 53);
}

.print-check-swatch--near {
	background: rgb(251, 192, 45);
}
</style>
