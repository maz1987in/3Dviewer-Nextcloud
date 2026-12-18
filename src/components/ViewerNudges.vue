<template>
	<!--
		The cards that ask something of a signed-in user over the scene: with no model open,
		where models are and a sample to try; after a few models, an admin is asked to rate
		the app. All of it loads on first use, so the viewer's own bundle carries none of it.
	-->
	<SampleModelCard v-if="noModelOpen && !closed"
		:busy="saving"
		@open-sample="openSample"
		@browse="$emit('browse')"
		@close="close" />
	<RatePrompt v-else-if="askToRate" @choose="choose" />
</template>

<script>
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { getCurrentUser } from '@nextcloud/auth'
import RatePrompt from './RatePrompt.vue'
import SampleModelCard from './SampleModelCard.vue'
import { countOpen, choose } from '../utils/ratePrompt.js'
import { ensureSampleModel, sampleErrorToast } from '../utils/sampleModel.js'

/*
 * Kept for the page rather than the component: the viewer, and these cards with it, is
 * taken down while the file browser shows and put back after, and none of this should
 * start again when it is.
 */
const page = { opensCounted: 0, samplesAsked: 0, closed: false }

/**
 * The browser's localStorage, or null where reading it throws (some privacy settings).
 *
 * @return {Storage|null} The store
 */
function storage() {
	try {
		return window.localStorage
	} catch (error) {
		return null
	}
}

export default {
	name: 'ViewerNudges',
	components: { RatePrompt, SampleModelCard },
	props: {
		/** Whether the viewer shows no model, its first load settled */
		noModelOpen: { type: Boolean, default: false },
		/** How many models the user has opened on this page; each new one is counted */
		modelOpens: { type: Number, default: 0 },
		/** How many times the sample was asked for from elsewhere (the file navigation) */
		sampleRequests: { type: Number, default: 0 },
	},
	emits: ['open-file', 'browse', 'toast'],
	data() {
		return { saving: false, askToRate: false, closed: page.closed }
	},
	watch: {
		modelOpens: {
			immediate: true,
			handler(opens) {
				if (opens <= page.opensCounted) {
					return
				}
				page.opensCounted = opens
				const isAdmin = getCurrentUser()?.isAdmin === true
				if (isAdmin) {
					this.askToRate = countOpen(storage(), { isAdmin })
				}
			},
		},
		sampleRequests: {
			immediate: true,
			handler(requests) {
				if (requests > page.samplesAsked) {
					page.samplesAsked = requests
					this.openSample()
				}
			},
		},
	},
	methods: {
		/**
		 * Save the sample into the user's files, unless it is there already, and open it.
		 */
		async openSample() {
			if (this.saving) {
				return
			}
			this.saving = true
			try {
				this.$emit('open-file', await ensureSampleModel(getCurrentUser().uid))
			} catch (error) {
				console.error('Failed to save the sample model:', error)
				this.$emit('toast', { type: 'error', ...sampleErrorToast() })
			} finally {
				this.saving = false
			}
		},
		close() {
			this.closed = page.closed = true
		},
		choose(choice) {
			this.askToRate = false
			choose(storage(), choice)
		},
	},
}
</script>
