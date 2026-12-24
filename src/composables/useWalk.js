/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Walk in the full viewer: whether it is offered for the open model, on and off, and what ends
 * it. What moves the camera (walk/walker.js) loads when someone first starts it.
 */

import { computed, markRaw, shallowRef, watch } from 'vue'
import { Box3 } from 'three'
import { offersWalk } from '../utils/walkOffer.js'
import { logger } from '../utils/logger.js'

/**
 * @param {object} viewer - What it works on
 * @param {object} viewer.camera - useCamera's API
 * @param {import('vue').Ref<?THREE.Object3D>} viewer.modelRoot - The open model
 * @param {import('vue').Ref<number>} viewer.millimetresPerUnit - Millimetres per scene unit
 * @param {function(): boolean} viewer.isComparing - Whether two models are compared
 * @param {function(): boolean} viewer.isBusy - Whether something else has the camera, such as VR
 * @param {function(object): void} viewer.notify - Shows a toast
 * @param {function(string, string): string} viewer.t - The page's translate
 * @return {object} `offered`, `active` and `walker` (null while off) as refs; `toggle` and
 *   `stop`; `frame`, told the seconds since the last one before each is drawn; and `moving`
 */
export function useWalk({ camera, modelRoot, millimetresPerUnit, isComparing, isBusy, notify, t }) {
	const walker = shallowRef(null)
	const active = computed(() => walker.value !== null)
	const offered = computed(() => !isComparing() && offersWalk(modelRoot.value, millimetresPerUnit.value))
	// Asked for and not yet loaded: a press meanwhile takes it back
	let starting = false

	/** Give the orbit controls back, turning round the point ahead from here on. */
	const stop = () => {
		starting = false
		if (!walker.value) {
			return
		}
		walker.value.leave()
		walker.value = null
		const target = camera.controls.value?.target
		if (target) {
			camera.getModelCenter().copy(target)
		}
	}

	const start = async () => {
		const root = modelRoot.value
		if (!offered.value || isBusy()) {
			return
		}
		starting = true
		try {
			const { createWalker, lettersHere } = await import('../walk/walker.js')
			const letters = await lettersHere()
			if (!starting || modelRoot.value !== root || !offered.value || isBusy()) {
				return
			}
			walker.value = markRaw(createWalker({
				camera: camera.camera.value,
				controls: camera.controls.value,
				element: camera.controls.value.domElement,
				box: new Box3().setFromObject(root),
				millimetresPerUnit: millimetresPerUnit.value,
				letters,
				// Whatever else moved the camera has said itself what is turned round now
				onEnd: ({ moved }) => (moved ? (walker.value = null) : stop()),
			}))
		} catch (error) {
			logger.error('useWalk', 'Could not start walking', error)
			notify({ type: 'error', message: t('threedviewer', 'Network error. Please check your connection and try again.') })
		} finally {
			starting = false
		}
	}

	watch([modelRoot, offered, isBusy], ([root, stillOffered, busy], [before]) => {
		if (root !== before || !stillOffered || busy) {
			stop()
		}
	})

	return {
		offered,
		active,
		walker,
		toggle: async () => (starting || active.value ? stop() : start()),
		stop,
		frame: (seconds) => walker.value?.frame(seconds),
		moving: () => walker.value?.moving ?? false,
	}
}
