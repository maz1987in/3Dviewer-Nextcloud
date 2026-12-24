/**
 * The viewer's side of VR: useWebXR is given the viewer's toasts, and the page's own loop is
 * started again only from the session's end. `useWebXR.test.js` covers what the composable
 * does with them; the 6,000-line viewer is read here rather than mounted.
 */

const { readFileSync } = require('fs')
const { join } = require('path')

const viewer = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'ThreeViewer.vue'), 'utf8')
const toggleVR = viewer.slice(viewer.indexOf('const toggleVR = async'), viewer.indexOf('const holdModelAsExported'))
const app = readFileSync(join(__dirname, '..', '..', 'src', 'App.vue'), 'utf8')

describe('the viewer and VR', () => {
	it('gives useWebXR its toasts, so a VR start that fails is told', () => {
		expect(viewer).toMatch(/useWebXR\(\{ notify \}\)/)
	})

	it('starts its own loop again from the session\'s end, one loop only, and not once the viewer is gone', () => {
		const onEnd = toggleVR.slice(toggleVR.indexOf('onEnd:'))
		expect(onEnd).toMatch(/^onEnd: \(\) => \{\s*if \(unmounted\) return/)
		expect(onEnd).toMatch(/cancelAnimationFrame\(animationFrameId\.value\)[\s\S]*animate\(\)/)
	})

	it('gives useWebXR the camera it draws with, so the view after VR is the one before it', () => {
		expect(toggleVR).toMatch(/webxr\.enterVR\(renderer\.value, \{[^}]*camera: camera\.camera\.value,/)
	})

	it('gives VR the scene, the open model once it has loaded, its unit, and the grid and axes, to put it in front of the person', () => {
		const view = toggleVR.slice(toggleVR.indexOf('view: {'), toggleVR.indexOf('onEnd:'))
		expect(view).toMatch(/scene: scene\.value,/)
		expect(view).toMatch(/model: \(\) => isLoading\.value \? null : modelRoot\.value,/)
		expect(view).toMatch(/millimetresPerUnit: \(\) => modelMillimetresPerUnit\.value,/)
		expect(view).toMatch(/guides: \(\) => \[grid\.value, axes\.value\],/)
	})

	it('fits the canvas to its container again after VR, as View in AR does', () => {
		const onEnd = toggleVR.slice(toggleVR.indexOf('onEnd:'), toggleVR.indexOf('if (ok && unmounted)'))
		expect(onEnd).toMatch(/onWindowResize\(\)/)
	})

	it('tells the page when VR turns out to be supported, however late, so the button shows', () => {
		// The check ends only once starting VR has loaded, after the page last read the flag
		expect(viewer).toMatch(/watch\(webxr\.isSupported, \(supported\) => emit\('vrSupportChanged', supported\)\)/)
		expect(app).toMatch(/@vrSupportChanged="webxrSupported = \$event"/)
	})

	it('ends a session that started after the viewer was closed', () => {
		expect(toggleVR).toMatch(/if \(ok && unmounted\) \{[^}]*webxr\.exitVR\(\)/)
	})

	it('tells the page when a session ends, so the button reads Enter VR after the headset\'s own menu ends it', () => {
		expect(viewer).toMatch(/watch\(webxr\.isSessionActive, \(active\) => emit\('vrStateChanged', active\)\)/)
		expect(app).toMatch(/@vrStateChanged="webxrActive = \$event"/)
	})

	it('does not start a second loop itself when the button ends the session', () => {
		const exit = toggleVR.slice(toggleVR.indexOf('if (webxr.isSessionActive.value)'), toggleVR.indexOf('webxr.enterVR('))
		expect(exit).not.toMatch(/animate\(/)
	})
})
