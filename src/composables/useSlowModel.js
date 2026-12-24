/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A large model that draws slowly on this device. The number of its faces only says it is
 * worth measuring: the frames then drawn say whether it is slow, as a fast computer draws
 * millions of faces smoothly. In Auto it is drawn less sharply, a step at a time; a mode
 * someone chose is left alone, and a lower one suggested.
 */

import { VIEWER_CONFIG } from '../config/viewer-config.js'
import { logger } from '../utils/logger.js'

/**
 * @param {object} options - What it works on
 * @param {object} options.performance - usePerformance()
 * @param {function(): ?object} options.getRenderer - The viewer's renderer
 * @param {function(): string} options.getMode - The performance mode chosen
 * @param {function(): boolean} options.isBusy - Whether something else is slowing the frames
 *   down or setting their pace: a load, textures arriving, an export, VR
 * @param {function(object): void} options.notify - Shows a toast
 * @param {function(string, string): string} options.t - Translates
 * @return {{watch: function(number): void, onFrame: function(number): void, measuring: function(): boolean, modeChosen: function(): void, reset: function(): void}} See each
 */
export function useSlowModel({ performance, getRenderer, getMode, isBusy, notify, t }) {
	const { watchFromFaces, minFrameRate, settleMs, measureMs, minFrames, suggestionCooldownMs } = VIEWER_CONFIG.performanceScaling

	let heavy = false
	let watching = false
	let told = false
	let suggestedAt = -Infinity
	// The frames being measured: when the first of them was, the last, and the time between each
	let startedAt = null
	let lastAt = null
	let intervals = []

	const measureAgain = () => {
		startedAt = null
		lastAt = null
		intervals = []
	}

	const tell = (toast) => {
		if (!told) {
			told = true
			notify(toast)
		}
	}

	const onSlow = () => {
		if (getMode() === 'auto') {
			if (!performance.reduceAutoQuality(getRenderer())) {
				watching = false
				return
			}
			// Measured again as it is now: one step may be enough
			measureAgain()
			tell({
				type: 'info',
				title: t('threedviewer', 'Auto-reduced quality'),
				message: t('threedviewer', 'This model draws slowly on this device, so it is shown less sharply. You can choose another Performance mode in Tools.'),
				timeout: 8000,
			})
			return
		}
		watching = false
		if (getMode() !== 'low' && Date.now() - suggestedAt > suggestionCooldownMs) {
			suggestedAt = Date.now()
			tell({
				type: 'info',
				title: t('threedviewer', 'Heavy model detected'),
				message: t('threedviewer', 'This model draws slowly on this device. Choose a lower Performance mode in Tools to move it more smoothly.'),
				timeout: 8000,
			})
		}
	}

	/**
	 * A model is in.
	 *
	 * @param {number} faces - How many it has
	 */
	const watch = (faces) => {
		heavy = faces >= watchFromFaces
		watching = heavy
		measureAgain()
	}

	/**
	 * A frame was drawn.
	 *
	 * @param {number} now - When, in milliseconds (requestAnimationFrame's time)
	 */
	const onFrame = (now) => {
		if (!watching) {
			return
		}
		if (isBusy()) {
			measureAgain()
			return
		}
		if (startedAt === null) {
			// The first frames of a model also compile its materials and send it to the GPU
			startedAt = now + settleMs
		}
		if (now < startedAt) {
			lastAt = now
			return
		}
		if (lastAt !== null) {
			intervals.push(now - lastAt)
		}
		lastAt = now
		if (now - startedAt < measureMs || intervals.length < minFrames) {
			return
		}
		// The middle one: a pause, as while the page was hidden, is one long frame among many
		const interval = intervals.sort((a, b) => a - b)[Math.floor(intervals.length / 2)]
		// A frame rate limited to less than that is as slow as it was asked to be
		const slowest = Math.min(minFrameRate, performance.targetFPS.value * 0.8)
		if (1000 / interval >= slowest) {
			watching = false
			return
		}
		logger.info('useSlowModel', 'A large model draws slowly', { frameRate: Math.round(1000 / interval), mode: getMode() })
		onSlow()
	}

	/**
	 * Whether the model shown is being measured. A viewer that draws less often while nothing
	 * moves (utils/idleDrawing.js) must not then: that would look like a slow device.
	 *
	 * @return {boolean} True until it has been found fast, or as fast as it is going to be
	 */
	const measuring = () => watching

	/** Another performance mode was chosen for the model shown */
	const modeChosen = () => {
		watching = heavy
		measureAgain()
	}

	/** Another model is about to load: it starts as sharp as the mode chosen has it */
	const reset = () => {
		heavy = false
		watching = false
		told = false
		measureAgain()
		if (performance.autoQualityReduced.value) {
			performance.setPerformanceMode(getMode(), getRenderer())
		}
	}

	return { watch, onFrame, measuring, modeChosen, reset }
}
