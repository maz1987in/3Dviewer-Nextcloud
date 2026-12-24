<template>
	<div class="tdv-panel tdv-panel--floating tdv-panel--hud walk-card"
		:class="{ 'is-offset': isOffset }"
		role="group"
		aria-labelledby="walk-card-title"
		@keydown.esc.stop="$emit('close')">
		<!-- Laid out as the keys are, which are the same way round in every script -->
		<div class="walk-pad" dir="ltr">
			<button v-for="way in ways"
				:key="way.direction"
				type="button"
				class="tdv-btn tdv-btn--icon tdv-btn--on-canvas walk-way"
				:aria-label="way.label"
				:title="way.label"
				@pointerdown="hold(way.direction, $event)"
				@pointerup="release(way.direction)"
				@pointercancel="release(way.direction)"
				@lostpointercapture="release(way.direction)"
				@contextmenu.prevent
				@click="onClick(way.direction, $event)">
				<ViewerIcon :name="way.icon" :size="20" :style="{ transform: `rotate(${way.turn}deg)` }" />
				<kbd class="walk-key" aria-hidden="true">{{ way.key }}</kbd>
			</button>
		</div>
		<div class="walk-side">
			<div class="walk-head">
				<h3 id="walk-card-title">
					{{ t('threedviewer', 'Walk') }}
				</h3>
				<button type="button"
					class="tdv-btn tdv-btn--icon tdv-btn--on-canvas walk-close"
					:aria-label="t('threedviewer', 'Stop walking')"
					:title="t('threedviewer', 'Stop walking')"
					@click="$emit('close')">
					<ViewerIcon name="close" :size="16" />
				</button>
			</div>
			<p class="tdv-secondary walk-hint">
				{{ hint }}
			</p>
			<label class="walk-speed">
				<!-- TRANSLATORS: How fast one moves through the model -->
				<span>{{ t('threedviewer', 'Speed') }}</span>
				<!-- Let go, it gives the keyboard back: the keys walk only outside a field -->
				<input v-model.number="notch"
					type="range"
					min="-4"
					max="4"
					step="1"
					:aria-valuetext="rateText"
					@pointerup="$event.target.blur()">
				<span class="tdv-value">{{ rateText }}</span>
			</label>
		</div>
	</div>
</template>

<script>
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import ViewerIcon from './ViewerIcon.vue'
import { displayNumber } from '../utils/displayNumber.js'

/**
 * The card on the view while walking (walk/walker.js): a button for each way to move, the
 * keys and gestures in words, the speed, and the way out. Its own chunk, with the first walk.
 */
export default {
	name: 'WalkCard',

	components: { ViewerIcon },

	props: {
		/** What moves the camera: createWalker's result */
		walker: { type: Object, required: true },
		/** Beside the tools panel, which is open */
		isOffset: { type: Boolean, default: false },
	},

	emits: ['close'],

	data() {
		return {
			// Each doubles the speed in two
			notch: 0,
			byTouch: window.matchMedia?.('(pointer: coarse)').matches ?? false,
		}
	},

	computed: {
		/** What is on the key for each way */
		keys() {
			return Object.fromEntries(Object.entries(this.walker.letters).map(([letter, direction]) => [direction, letter.toUpperCase()]))
		},

		hint() {
			if (this.byTouch) {
				return t('threedviewer', 'Drag with one finger to look around, and with two to move.')
			}
			const { forward, left, back, right, down, up } = this.keys
			// TRANSLATORS: {keys} is four keys, W A S D on most keyboards; {down} and {up} are one each, Q and E
			return t('threedviewer', 'Drag to look around. Move with {keys} or the arrow keys, {down} and {up} go down and up, and Shift is faster. Esc stops.', { keys: `${forward} ${left} ${back} ${right}`, down, up }, undefined, { escape: false, sanitize: false })
		},

		ways() {
			return [
				{ direction: 'down', key: this.keys.down, icon: 'ascend', turn: 180, label: t('threedviewer', 'Move down') },
				{ direction: 'forward', key: this.keys.forward, icon: 'arrow', turn: 0, label: t('threedviewer', 'Move forward') },
				{ direction: 'up', key: this.keys.up, icon: 'ascend', turn: 0, label: t('threedviewer', 'Move up') },
				{ direction: 'left', key: this.keys.left, icon: 'arrow', turn: -90, label: t('threedviewer', 'Move left') },
				{ direction: 'back', key: this.keys.back, icon: 'arrow', turn: 180, label: t('threedviewer', 'Move back') },
				{ direction: 'right', key: this.keys.right, icon: 'arrow', turn: 90, label: t('threedviewer', 'Move right') },
			]
		},

		rate() {
			return 2 ** (this.notch / 2)
		},

		rateText() {
			return `${displayNumber(this.rate.toFixed(2).replace(/\.?0+$/, ''))}×`
		},
	},

	watch: {
		rate(rate) {
			this.walker.setRate(rate)
		},
	},

	mounted() {
		// What started it, to have the focus back when the card goes with it
		this.opener = document.activeElement
	},

	beforeUnmount() {
		if (this.$el.contains(document.activeElement) && this.opener?.isConnected) {
			this.opener.focus()
		}
	},

	methods: {
		t,

		/**
		 * @param {string} direction - The button's way
		 * @param {PointerEvent} event - The press
		 */
		hold(direction, event) {
			if (event.button > 0) {
				return
			}
			// Held until it is let go, wherever the finger has slipped to
			event.currentTarget.setPointerCapture?.(event.pointerId)
			this.walker.press(direction)
		},

		release(direction) {
			this.walker.release(direction)
		},

		/**
		 * A press by the keyboard or a screen reader, which holds nothing, is a step.
		 *
		 * @param {string} direction - The button's way
		 * @param {MouseEvent} event - The click
		 */
		onClick(direction, event) {
			if (event.detail === 0) {
				this.walker.step(direction)
			}
		},
	},
}
</script>

<style scoped>
.walk-card {
	position: absolute;
	bottom: 24px;
	inset-inline-end: 24px;
	z-index: 300;
	display: flex;
	align-items: center;
	gap: 16px;
	max-width: 440px;
	padding: 12px;
}

/* Beside the tools panel, and clear of the performance panel in the other corner */
.walk-card.is-offset {
	inset-inline-end: 352px;
	max-width: clamp(330px, calc(100% - 352px - 262px), 440px);
}

/* Across a phone's width, where both thumbs are */
@media (max-width: 768px) {
	.walk-card {
		bottom: calc(10px + env(safe-area-inset-bottom, 0px));
		inset-inline: 10px;
		max-width: none;
	}

	.walk-side {
		flex: 1;
	}
}

.walk-pad {
	display: grid;
	flex-shrink: 0;
	grid-template-columns: repeat(3, var(--tdv-hit-target));
	gap: 4px;
}

/* Doubled, as .tdv-btn is, over Nextcloud's rules for every button */
.walk-way.walk-way {
	position: relative;
	border: 1px solid var(--tdv-hud-border);
	border-radius: var(--tdv-radius-row);

	/* Held down on a phone, it selects no text and opens no menu */
	touch-action: none;
	user-select: none;
	-webkit-touch-callout: none;
}

.walk-key {
	position: absolute;
	inset-block-end: 2px;
	inset-inline-end: 4px;
	padding: 0;
	border: none;
	background: none;
	box-shadow: none;
	color: var(--tdv-hud-text-secondary);
	font-family: inherit;
	font-size: 10px;
	line-height: 1;
}

/* No keys to press on a phone, and buttons for thumbs */
@media (pointer: coarse) {
	.walk-pad {
		grid-template-columns: repeat(3, 44px);
	}

	.walk-way.walk-way {
		width: 44px;
		height: 44px;
	}

	.walk-key {
		display: none;
	}
}

.walk-side {
	min-width: 0;
}

.walk-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
}

.walk-head h3 {
	margin: 0;
	color: var(--tdv-hud-text);
	font-size: var(--tdv-font-size-section);
	font-weight: var(--tdv-font-weight-bold);
}

.walk-close.walk-close {
	margin-block: -8px;
	margin-inline-end: -8px;
}

.walk-hint {
	margin: 4px 0;
	color: var(--tdv-hud-text-secondary);
	font-size: var(--tdv-font-size-label);
	line-height: 1.4;
}

.walk-speed {
	display: flex;
	align-items: center;
	gap: 8px;
	font-size: var(--tdv-font-size-secondary);
}

.walk-speed input {
	flex: 1;
	width: 0;
	min-width: 40px;
	margin: 0;
	accent-color: var(--tdv-hud-accent-text);
}

/* As wide as its widest, so the slider does not move under the pointer */
.walk-speed .tdv-value {
	min-width: 5ch;
	text-align: end;
}
</style>
