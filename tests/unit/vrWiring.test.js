/**
 * The viewer's side of VR: useWebXR is given the viewer's toasts, and the page's own loop is
 * started again only from the session's end. `useWebXR.test.js` covers what the composable
 * does with them; the 6,000-line viewer is read here rather than mounted.
 */

const { readFileSync } = require('fs')
const { join } = require('path')

const viewer = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'ThreeViewer.vue'), 'utf8')
const toggleVR = viewer.slice(viewer.indexOf('const toggleVR = async'), viewer.indexOf('const holdModelAsExported'))

describe('the viewer and VR', () => {
	it('gives useWebXR its toasts, so a VR start that fails is told', () => {
		expect(viewer).toMatch(/useWebXR\(\{ notify \}\)/)
	})

	it('starts its own loop again from the session\'s end, and not once the viewer is gone', () => {
		expect(toggleVR).toMatch(/onEnd: \(\) => \{\s*if \(!unmounted\) animate\(\)/)
	})

	it('does not start a second loop itself when the button ends the session', () => {
		const exit = toggleVR.slice(toggleVR.indexOf('if (webxr.isSessionActive.value)'), toggleVR.indexOf('webxr.enterVR('))
		expect(exit).not.toMatch(/animate\(/)
	})
})
