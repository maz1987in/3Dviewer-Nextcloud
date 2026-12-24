<template>
	<div class="viewer-notes-panel" role="region" :aria-label="t('threedviewer', 'Notes')">
		<NoteReviewBar v-model="filter"
			:counts="counts"
			:showResolved="sharedNotes.showResolved.value"
			@update:showResolved="sharedNotes.setShowResolved" />
		<div v-for="row in rows"
			v-show="matchesFilter(row.item, filter)"
			:key="row.item.id"
			class="viewer-note"
			:data-note-id="row.item.meta.noteId">
			<span class="viewer-note-title">{{ row.title }}</span>
			<p class="viewer-note-text">
				{{ row.item.text ?? row.item.formatted }}
			</p>
			<NoteThread v-if="isResolved(row.item) || row.item.meta.replies.length > 0"
				:item="row.item"
				:kind="row.kind"
				:review="sharedNotes" />
		</div>
	</div>
</template>

<script>
import { computed, onBeforeUnmount, ref, toRaw, watch } from 'vue'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import NoteReviewBar from './NoteReviewBar.vue'
import NoteThread from './NoteThread.vue'
import { useAnnotation } from '../composables/useAnnotation.js'
import { measurementNumbers, useMeasurement } from '../composables/useMeasurement.js'
import { useSharedNotes } from '../composables/useSharedNotes.js'
import { readyMarkers } from '../utils/markerScale.js'
import { countByState, isResolved, matchesFilter } from '../utils/noteReview.js'
import { defaultDisplayUnit, millimetresPerFileUnit, millimetresPerUnit } from '../utils/sourceUnits.js'

/**
 * A model's shared notes in the light viewer, for whoever opened its public link: on the
 * model and in a list, for reading only. It draws them with the full viewer's own tools, so a
 * note is in the same place and a measurement reads the same in both.
 *
 * The markers are in the scene while this is mounted. The viewer calls `onFrame` before each
 * frame it draws.
 */
export default {
	name: 'LightViewerNotes',
	components: { NoteReviewBar, NoteThread },
	props: {
		/** The notes, as the public notes route answers them */
		notes: { type: Array, required: true },
		/** The viewer's THREE.Scene */
		scene: { type: Object, required: true },
		/** The model's root: a design drawn again has a new one */
		model: { type: Object, required: true },
		filename: { type: String, required: true },
		/** The unit chosen for the file, or null */
		unit: { type: String, default: null },
	},

	setup(props, { expose }) {
		const annotation = useAnnotation()
		const measurement = useMeasurement()
		const sharedNotes = useSharedNotes({ annotation, measurement, getModelRoot: () => toRaw(props.model), t })

		const scene = toRaw(props.scene)
		const before = new Set(scene.children)
		annotation.init(scene)
		measurement.init(scene)
		const groups = scene.children.filter((child) => !before.has(child))
		annotation.followModel(() => toRaw(props.model))
		measurement.followModel(() => toRaw(props.model))

		watch(() => [props.model, props.unit], () => {
			const from = [props.filename, toRaw(props.model), props.unit]
			measurement.setModelScale(millimetresPerUnit(...from), millimetresPerFileUnit(...from))
			measurement.suggestUnit(defaultDisplayUnit(...from))
		}, { immediate: true })

		sharedNotes.load({ list: async () => ({ canEdit: false, notes: props.notes, private: [] }) })

		const filter = ref('all')
		const rows = computed(() => {
			const numbers = measurementNumbers(measurement.measurements.value)
			return [
				...annotation.annotations.value.map((item, index) => ({ item, kind: 'annotation', title: `${t('threedviewer', 'Annotation')} ${index + 1}` })),
				...measurement.measurements.value.map((item) => ({
					item,
					kind: 'measurement',
					title: item.type === 'angle'
						? t('threedviewer', 'Angle {number}', { number: numbers.get(item.id) })
						: item.type === 'diameter'
							? t('threedviewer', 'Diameter {number}', { number: numbers.get(item.id) })
							: `${t('threedviewer', 'Measurement')} ${numbers.get(item.id)}`,
				})),
			]
		})
		const counts = computed(() => countByState(rows.value.map(({ item }) => item)))

		/** @param {object} viewer - What the frame is drawn with, as markerScale.readyMarkers takes it */
		const onFrame = (viewer) => {
			annotation.follow()
			measurement.follow()
			groups.forEach((group) => readyMarkers(group, viewer))
		}
		expose({ onFrame })

		onBeforeUnmount(() => {
			for (const group of groups) {
				group.traverse(({ geometry, material }) => {
					geometry?.dispose()
					material?.map?.dispose()
					material?.dispose()
				})
				scene.remove(group)
			}
		})

		return { t, sharedNotes, filter, rows, counts, isResolved, matchesFilter }
	},
}
</script>

<style scoped>
/* In the place of the other panels of the light viewer, over the model and dark as its buttons are */
.viewer-notes-panel {
	position: absolute;
	bottom: calc(var(--threedviewer-overlay-bottom, 56px) + 52px);
	inset-inline-end: 16px;
	z-index: 999;
	display: flex;
	flex-direction: column;
	gap: 10px;
	box-sizing: border-box;
	width: 320px;
	max-width: calc(100% - 32px);
	max-height: calc(100% - 220px);
	padding: 12px 14px;
	overflow-y: auto;
	border-radius: var(--tdv-radius-panel);
	background: var(--tdv-hud-bg);
	color: var(--tdv-hud-text);
	box-shadow: var(--tdv-shadow-floating);
}

.viewer-note {
	display: flex;
	flex-direction: column;
	gap: 4px;
	padding: 10px;
	border: 1px solid var(--tdv-hud-border);
	border-radius: var(--border-radius-large, 8px);
}

.viewer-note-title {
	color: var(--tdv-hud-text-secondary);
	font-size: var(--tdv-font-size-secondary);
}

.viewer-note-text {
	margin: 0;
	overflow-wrap: anywhere;
	white-space: pre-line;
}

/* The line saying when a note was resolved, which the full viewer's panels style */
/* stylelint-disable-next-line selector-pseudo-class-no-unknown -- Vue's own, for a child component */
.viewer-note :deep(.canvas-panel-hint) {
	margin: 0;
	color: var(--tdv-hud-text-secondary);
	font-size: var(--tdv-font-size-secondary);
}
</style>
