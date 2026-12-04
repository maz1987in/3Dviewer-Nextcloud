<template>
	<div class="diff-changes" aria-live="polite">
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
</template>

<script>
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'

/**
 * The key to Compare's "Changes": which colour is added and which removed material, the
 * largest of each, the smallest change coloured, and the change under the pointer. Shown
 * in the comparison's diff panel, below its table.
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
	},

	setup() {
		return { t }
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

.diff-changes-note {
	margin: 0;
	opacity: 0.85;
	font-variant-numeric: tabular-nums;
}
</style>
