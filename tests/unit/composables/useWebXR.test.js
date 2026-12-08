/**
 * @jest-environment jsdom
 *
 * Entering and leaving VR, with the headset and three.js's renderer replaced by stand-ins:
 * what the person is told when VR does not start, and that the frames go back to the page
 * once, however the session ends.
 */
import { useWebXR } from '../../../src/composables/useWebXR.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const REFUSED = 'VR could not start. Check that this site may use the headset, then try again.'
const FAILED = 'VR could not start. Check that the headset is connected, then try again.'

/**
 * A renderer as three.js's WebGLRenderer behaves for WebXR: its `xr` sends `sessionend`
 * once the session has ended and it is no longer presenting.
 *
 * @param {object} [options] - How it behaves
 * @param {Function} [options.setSession] - What `xr.setSession` does
 * @return {object} The renderer
 */
function fakeRenderer({ setSession = async () => {} } = {}) {
	const listeners = new Map()
	const xr = {
		isPresenting: false,
		setSession: jest.fn(async (session) => {
			await setSession(session)
			xr.isPresenting = true
			session.renderer = renderer
		}),
		setReferenceSpaceType: jest.fn(),
		addEventListener: jest.fn((type, fn) => listeners.set(type, [...(listeners.get(type) || []), fn])),
		removeEventListener: jest.fn((type, fn) => listeners.set(type, (listeners.get(type) || []).filter((f) => f !== fn))),
		// The session ended, from the button or from the headset's own menu
		endSession() {
			xr.isPresenting = false
			for (const fn of listeners.get('sessionend') || []) fn({ type: 'sessionend' })
		},
	}
	const renderer = { xr, setAnimationLoop: jest.fn() }
	return renderer
}

/** An XR session that, once a renderer has it, ends through that renderer. */
function fakeSession() {
	const session = {
		renderer: null,
		addEventListener: jest.fn(),
		end: jest.fn(async () => session.renderer?.xr.endSession()),
	}
	return session
}

/**
 * A browser with WebXR whose `requestSession` gives the sessions or errors listed, in turn.
 *
 * @param {...(object|Error)} answers - A session, or the error the browser throws
 */
function browserGives(...answers) {
	const requestSession = jest.fn(async () => {
		const answer = answers.shift()
		if (answer instanceof Error) throw answer
		return answer
	})
	Object.defineProperty(navigator, 'xr', { value: { requestSession }, configurable: true })
}

/**
 * An error such as the browser throws, with its DOMException name.
 *
 * @param {string} name - The name
 * @return {Error}
 */
function named(name) {
	const error = new Error(`${name} from the browser`)
	error.name = name
	return error
}

afterEach(() => {
	delete navigator.xr
})

describe('useWebXR: a VR start that fails', () => {
	it.each(['NotAllowedError', 'SecurityError', 'NotSupportedError'])('says what to check when the browser refuses the session (%s)', async (name) => {
		browserGives(named(name))
		const notify = jest.fn()
		const xr = useWebXR({ notify })

		await expect(xr.enterVR(fakeRenderer(), { frame: jest.fn(), onEnd: jest.fn() })).resolves.toBe(false)

		expect(notify).toHaveBeenCalledTimes(1)
		expect(notify).toHaveBeenCalledWith({ type: 'error', title: 'Enter VR', message: REFUSED })
		expect(xr.isSessionActive.value).toBe(false)
	})

	it('ends a session the renderer could not take, and says VR could not start', async () => {
		const session = fakeSession()
		browserGives(session)
		const notify = jest.fn()
		const renderer = fakeRenderer({ setSession: async () => { throw new Error('no layer') } })
		const xr = useWebXR({ notify })

		await expect(xr.enterVR(renderer, { frame: jest.fn(), onEnd: jest.fn() })).resolves.toBe(false)

		expect(session.end).toHaveBeenCalledTimes(1)
		expect(notify).toHaveBeenCalledWith({ type: 'error', title: 'Enter VR', message: FAILED })
		expect(renderer.setAnimationLoop).not.toHaveBeenCalledWith(expect.any(Function))
		expect(xr.isSessionActive.value).toBe(false)
	})

	it('says so when the browser has no WebXR', async () => {
		const notify = jest.fn()
		const xr = useWebXR({ notify })

		await expect(xr.enterVR(fakeRenderer(), { frame: jest.fn(), onEnd: jest.fn() })).resolves.toBe(false)

		expect(notify).toHaveBeenCalledWith({ type: 'error', title: 'Enter VR', message: 'This browser can\'t show VR.' })
	})
})

describe('useWebXR: the frames while in VR and after', () => {
	it('gives the headset the frames, then takes them back once when the headset ends the session', async () => {
		browserGives(fakeSession())
		const renderer = fakeRenderer()
		const frame = jest.fn()
		const onEnd = jest.fn()
		const xr = useWebXR({ notify: jest.fn() })

		await expect(xr.enterVR(renderer, { frame, onEnd })).resolves.toBe(true)
		expect(renderer.setAnimationLoop).toHaveBeenLastCalledWith(frame)
		expect(xr.isSessionActive.value).toBe(true)

		// Ended from the headset's own menu, not the button
		renderer.xr.endSession()

		// three.js would otherwise keep calling `frame` on the page's frames
		expect(renderer.setAnimationLoop).toHaveBeenLastCalledWith(null)
		expect(onEnd).toHaveBeenCalledTimes(1)
		expect(xr.isSessionActive.value).toBe(false)
		expect(xr.session.value).toBe(null)

		// A later end of some other session is not this one's
		renderer.xr.endSession()
		expect(onEnd).toHaveBeenCalledTimes(1)
	})

	it('takes the frames back once per session over two visits ended with the button', async () => {
		browserGives(fakeSession(), fakeSession())
		const renderer = fakeRenderer()
		const onEnd = jest.fn()
		const xr = useWebXR({ notify: jest.fn() })

		await xr.enterVR(renderer, { frame: jest.fn(), onEnd })
		await xr.exitVR()
		await xr.enterVR(renderer, { frame: jest.fn(), onEnd })
		await xr.exitVR()

		expect(onEnd).toHaveBeenCalledTimes(2)
		expect(renderer.setAnimationLoop).toHaveBeenLastCalledWith(null)
		expect(xr.isSessionActive.value).toBe(false)
	})
})
