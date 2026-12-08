/**
 * WebXR composable
 *
 * Wraps the Three.js WebXR API to provide a simple, reactive interface for
 * entering / exiting immersive VR sessions. The composable handles feature
 * detection, session lifecycle, and reference space configuration so the
 * rest of the viewer can stay agnostic to XR specifics.
 *
 * Note: WebXR requires HTTPS in production, but localhost is exempt for
 * development. Without a real headset, sessions can be emulated via the
 * Chrome WebXR Device API Emulator extension.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { ref, computed } from 'vue'
import { logger } from '../utils/logger.js'

/**
 * @param {object} [options] - Options
 * @param {(toast: {type: string, title: string, message: string}) => void} [options.notify] - Shows a toast
 * @return {object} The VR state and its methods
 */
export function useWebXR({ notify = () => {} } = {}) {
	const isSupported = ref(false)
	const isSessionActive = ref(false)
	const session = ref(null)
	const error = ref(null)

	// Session-state derived flags exposed to the UI
	const canEnter = computed(() => isSupported.value && !isSessionActive.value)
	const canExit = computed(() => isSessionActive.value)

	/**
	 * Check whether the browser advertises immersive-vr support.
	 * Result is stored in `isSupported` so the UI can render an appropriate
	 * button state. Safe to call multiple times.
	 */
	const checkSupport = async () => {
		if (typeof navigator === 'undefined' || !navigator.xr) {
			isSupported.value = false
			logger.info('useWebXR', 'navigator.xr unavailable')
			return false
		}

		try {
			const supported = await navigator.xr.isSessionSupported('immersive-vr')
			isSupported.value = !!supported
			logger.info('useWebXR', 'WebXR support check complete', { supported })
			return isSupported.value
		} catch (err) {
			isSupported.value = false
			logger.warn('useWebXR', 'WebXR support check failed', err)
			return false
		}
	}

	/**
	 * Tell the person VR did not start, in words, and keep the words in `error`.
	 *
	 * @param {string} message - What to check
	 */
	const fail = (message) => {
		error.value = message
		notify({ type: 'error', title: t('threedviewer', 'Enter VR'), message })
	}

	// A start still waiting on the browser or the headset; a second click joins it
	let starting = null

	/**
	 * One start of VR; enterVR runs it, once at a time.
	 *
	 * @param {THREE.WebGLRenderer} renderer - Three.js renderer with xr enabled
	 * @param {object} loop - The frames, as enterVR takes them
	 * @param {(time: number) => void} loop.frame - Draws one frame
	 * @param {() => void} loop.onEnd - Called once the session has ended
	 * @return {Promise<boolean>} True if the session started successfully
	 */
	const start = async (renderer, { frame, onEnd }) => {
		if (!renderer || typeof navigator === 'undefined' || !navigator.xr) {
			fail(t('threedviewer', 'This browser can\'t show VR.'))
			return false
		}

		if (isSessionActive.value) {
			logger.warn('useWebXR', 'VR session already active')
			return true
		}

		const notStarted = t('threedviewer', 'VR could not start. Check that the headset is connected, then try again.')

		let xrSession
		try {
			xrSession = await navigator.xr.requestSession('immersive-vr', {
				optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
			})
		} catch (err) {
			logger.error('useWebXR', 'Failed to start VR session', err)
			// NotSupportedError is no headset to start, not a refusal
			fail(['NotAllowedError', 'SecurityError'].includes(err?.name)
				? t('threedviewer', 'VR could not start. Check that this site may use the headset, then try again.')
				: notStarted)
			return false
		}

		// The headset can end the session while three.js is still taking it
		let endedEarly = false
		const onEarlyEnd = () => {
			endedEarly = true
		}
		xrSession.addEventListener('end', onEarlyEnd)

		// Set before the session, so three.js's own `sessionstart` handler stops the loop it
		// runs on the page's frames: only the headset's frames are drawn while in VR
		renderer.setAnimationLoop((time) => {
			if (renderer.xr.isPresenting) {
				frame(time)
			}
		})
		// three.js asks for its reference space while taking the session, not after
		renderer.xr.setReferenceSpaceType('local-floor')

		try {
			await renderer.xr.setSession(xrSession)
		} catch (err) {
			logger.error('useWebXR', 'Failed to start VR session', err)
			xrSession.removeEventListener('end', onEarlyEnd)
			// Ended first, so three.js's restarting its page loop on `sessionend` is undone below
			await xrSession.end().catch(() => {})
			renderer.setAnimationLoop(null)
			fail(notStarted)
			return false
		}
		xrSession.removeEventListener('end', onEarlyEnd)

		if (endedEarly) {
			logger.warn('useWebXR', 'VR session ended')
			// three.js sets isPresenting after its wait even when the session ended meanwhile;
			// the page's frames would never be drawn again
			renderer.xr.isPresenting = false
			renderer.setAnimationLoop(null)
			fail(notStarted)
			onEnd()
			return false
		}

		// three.js sends this once it is no longer presenting, after its own handler has
		// restarted its loop on the page's frames: clearing the loop here stops that for good
		const ended = () => {
			renderer.xr.removeEventListener('sessionend', ended)
			renderer.setAnimationLoop(null)
			isSessionActive.value = false
			session.value = null
			logger.info('useWebXR', 'VR session ended')
			onEnd()
		}
		renderer.xr.addEventListener('sessionend', ended)

		session.value = xrSession
		isSessionActive.value = true
		error.value = null

		logger.info('useWebXR', 'VR session started')
		return true
	}

	/**
	 * Request an immersive VR session and give it the renderer's frames. Once the session
	 * ends, from the button or from the headset's own menu, the renderer's loop is cleared
	 * (three.js would otherwise go on calling `frame` on the page's frames) and `onEnd` is
	 * called, once. A second call while one is starting waits for that one.
	 *
	 * @param {THREE.WebGLRenderer} renderer - Three.js renderer with xr enabled
	 * @param {object} loop - The frames
	 * @param {(time: number) => void} loop.frame - Draws one frame; the headset calls it while in VR
	 * @param {() => void} loop.onEnd - Called once the session has ended, to start the page's own loop again
	 * @return {Promise<boolean>} True if the session started successfully
	 */
	const enterVR = (renderer, loop) => {
		if (!starting) {
			starting = start(renderer, loop).finally(() => {
				starting = null
			})
		}
		return starting
	}

	/**
	 * End the active VR session if any.
	 */
	const exitVR = async () => {
		if (!session.value) return
		try {
			await session.value.end()
		} catch (err) {
			logger.warn('useWebXR', 'Failed to end VR session cleanly', err)
		}
	}

	return {
		// State
		isSupported,
		isSessionActive,
		session,
		error,

		// Computed
		canEnter,
		canExit,

		// Methods
		checkSupport,
		enterVR,
		exitVR,
	}
}
