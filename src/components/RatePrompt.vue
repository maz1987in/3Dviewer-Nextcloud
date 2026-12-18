<template>
	<!--
		Asks an admin, once they have opened a few models, to rate the app. It sits over the
		bottom of the scene rather than in a dialog: the model they just opened stays theirs
		to look at, and the prompt can be left alone. When to show it is utils/ratePrompt.js.
	-->
	<aside class="tdv-nudge rate-prompt" :aria-label="t('threedviewer', 'Rate 3D Viewer')">
		<button type="button"
			class="tdv-btn tdv-btn--icon tdv-nudge-close"
			:aria-label="t('threedviewer', 'Close')"
			:title="t('threedviewer', 'Close')"
			@click="$emit('choose', 'later')">
			<ViewerIcon name="close" :size="18" />
		</button>
		<p class="tdv-nudge-title">
			{{ t('threedviewer', 'Enjoying 3D Viewer?') }}
		</p>
		<p class="tdv-nudge-text">
			{{ t('threedviewer', 'A rating on the Nextcloud App Store helps others find it, and takes a minute.') }}
		</p>
		<div class="tdv-nudge-actions">
			<a class="tdv-btn tdv-btn--primary"
				:href="appStoreUrl"
				target="_blank"
				rel="noopener noreferrer"
				@click="$emit('choose', 'rated')">
				{{ t('threedviewer', 'Rate it') }}
			</a>
			<button type="button" class="tdv-btn tdv-btn--tertiary" @click="$emit('choose', 'later')">
				{{ t('threedviewer', 'Later') }}
			</button>
			<button type="button" class="tdv-btn tdv-btn--tertiary" @click="$emit('choose', 'never')">
				{{ t('threedviewer', 'Don’t ask again') }}
			</button>
		</div>
	</aside>
</template>

<script>
import ViewerIcon from './ViewerIcon.vue'
import { APP_STORE_URL } from '../utils/appLinks.js'

export default {
	name: 'RatePrompt',
	components: { ViewerIcon },
	emits: ['choose'],
	data() {
		return { appStoreUrl: APP_STORE_URL }
	},
}
</script>

<style scoped src="../css/components/nudge.css"></style>
