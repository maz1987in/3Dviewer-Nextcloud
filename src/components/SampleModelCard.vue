<template>
	<!--
		What someone sees with no model open: where their models are, and a sample to try
		the viewer on when they have none yet. The sample is saved into their files
		(utils/sampleModel.js), so the card says where before they press it.
	-->
	<aside class="tdv-nudge sample-card" :aria-label="t('threedviewer', 'Get started')">
		<button type="button"
			class="tdv-btn tdv-btn--icon tdv-nudge-close"
			:aria-label="t('threedviewer', 'Close')"
			:title="t('threedviewer', 'Close')"
			@click="$emit('close')">
			<ViewerIcon name="close" :size="18" />
		</button>
		<p class="tdv-nudge-title">
			{{ t('threedviewer', 'No model open') }}
		</p>
		<p class="tdv-nudge-text">
			{{ t('threedviewer', 'Open a 3D file from your folders, or try the viewer on a sample model. The sample is saved to "{folder}" in your files.', { folder }) }}
		</p>
		<div class="tdv-nudge-actions">
			<button type="button"
				class="tdv-btn tdv-btn--primary"
				:disabled="busy"
				@click="$emit('open-sample')">
				{{ busy ? t('threedviewer', 'Saving the sample…') : t('threedviewer', 'Open a sample model') }}
			</button>
			<button type="button" class="tdv-btn tdv-btn--tertiary" @click="$emit('browse')">
				{{ t('threedviewer', 'Browse my models') }}
			</button>
		</div>
	</aside>
</template>

<script>
import ViewerIcon from './ViewerIcon.vue'
import { SAMPLE_FOLDER } from '../utils/sampleModel.js'

export default {
	name: 'SampleModelCard',
	components: { ViewerIcon },
	props: {
		busy: { type: Boolean, default: false },
	},
	emits: ['open-sample', 'browse', 'close'],
	data() {
		return { folder: SAMPLE_FOLDER }
	},
}
</script>

<style scoped src="../css/components/nudge.css"></style>
