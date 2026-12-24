/**
 * Starting a VR session and leaving it, for useWebXR. A chunk of its own: useWebXR loads it
 * once the browser says it can show VR, so the viewer's chunk carries none of it for the many
 * browsers that cannot.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { logger } from '../utils/logger.js'
import { createVrView } from './vrView.js'

/**
 * Request an immersive VR session and give it the renderer's frames. Once the session ends,
 * from the button or from the headset's own menu, the renderer's loop is cleared (three.js
 * would otherwise go on calling `frame` on the page's frames), the camera is put back, and
 * `onEnd` is called, once.
 *
 * @param {object} options - What to start it with
 * @param {THREE.WebGLRenderer} options.renderer - Three.js renderer with xr enabled
 * @param {XRSystem} options.xr - `navigator.xr`
 * @param {(time: number) => void} options.frame - Draws one frame; the headset calls it while in VR
 * @param {() => void} options.onEnd - Called once the session has ended
 * @param {THREE.Camera} [options.camera] - The viewer's camera, put back where it was once the session ends
 * @param {object} [options.view] - What the person sees and walks round: the viewer's `scene`,
 *   and `model()`, `millimetresPerUnit()` and `guides()` (vrView.js)
 * @return {Promise<{session: XRSession}|{failed: string}>} The running session, or what to tell the person
 */
export async function startVrSession({ renderer, xr, frame, onEnd, camera = null, view = null }) {
	const notStarted = t('threedviewer', 'VR could not start. Check that the headset is connected, then try again.')

	let xrSession
	try {
		xrSession = await xr.requestSession('immersive-vr', {
			optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
		})
	} catch (err) {
		logger.error('useWebXR', 'Failed to start VR session', err)
		// NotSupportedError is no headset to start, not a refusal
		return {
			failed: ['NotAllowedError', 'SecurityError'].includes(err?.name)
				? t('threedviewer', 'VR could not start. Check that this site may use the headset, then try again.')
				: notStarted,
		}
	}

	// three.js moves the camera to the headset on every frame in VR and, once it ends,
	// puts back only a perspective camera's fov and zoom: the view would start from where
	// the headset was, in metres, which on a model in millimetres is inside it
	const kept = camera && {
		position: camera.position.clone(),
		quaternion: camera.quaternion.clone(),
		scale: camera.scale.clone(),
		fov: camera.fov,
		zoom: camera.zoom,
	}
	const putCameraBack = () => {
		if (!kept) {
			return
		}
		camera.position.copy(kept.position)
		camera.quaternion.copy(kept.quaternion)
		camera.scale.copy(kept.scale)
		if (kept.fov !== undefined) {
			camera.fov = kept.fov
		}
		camera.zoom = kept.zoom
		camera.updateProjectionMatrix()
		camera.updateMatrixWorld(true)
	}

	// The headset can end the session while three.js is still taking it
	let endedEarly = false
	const onEarlyEnd = () => {
		endedEarly = true
	}
	xrSession.addEventListener('end', onEarlyEnd)

	const vrView = view && createVrView({
		renderer,
		camera,
		...view,
		leave: () => xrSession.end().catch((err) => logger.warn('useWebXR', 'Failed to end VR session cleanly', err)),
	})

	// Set before the session, so three.js's own `sessionstart` handler stops the loop it
	// runs on the page's frames: only the headset's frames are drawn while in VR
	renderer.setAnimationLoop((time, xrFrame) => {
		if (!renderer.xr.isPresenting) {
			return
		}
		if (vrView) {
			vrView.frame(time, xrFrame, frame)
		} else {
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
		return { failed: notStarted }
	}
	xrSession.removeEventListener('end', onEarlyEnd)

	if (endedEarly) {
		logger.warn('useWebXR', 'VR session ended')
		// three.js sets isPresenting after its wait even when the session ended meanwhile;
		// the page's frames would never be drawn again
		renderer.xr.isPresenting = false
		renderer.setAnimationLoop(null)
		vrView?.end()
		putCameraBack()
		onEnd()
		return { failed: notStarted }
	}

	// three.js sends this once it is no longer presenting, after its own handler has
	// restarted its loop on the page's frames: clearing the loop here stops that for good
	const ended = () => {
		renderer.xr.removeEventListener('sessionend', ended)
		renderer.setAnimationLoop(null)
		vrView?.end()
		putCameraBack()
		onEnd()
	}
	renderer.xr.addEventListener('sessionend', ended)

	return { session: xrSession }
}
