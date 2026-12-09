/**
 * @jest-environment jsdom
 *
 * Entering and leaving VR, with the headset, the page's frames and three.js's renderer
 * replaced by stand-ins that do what three.js 0.187 does: what the person is told when VR
 * does not start, and that the page is left with one drawing loop however a session ends.
 */
import * as THREE from 'three'
import { useWebXR } from '../../../src/composables/useWebXR.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const REFUSED = 'VR could not start. Check that this site may use the headset, then try again.'
const FAILED = 'VR could not start. Check that the headset is connected, then try again.'

/** The page's frames: callbacks waiting for the next one. */
const page = {
	waiting: new Map(),
	next: 1,
	request(fn) {
		const id = page.next++
		page.waiting.set(id, fn)
		return id
	},
	cancel(id) {
		page.waiting.delete(id)
	},
	/** Run one frame of the page. */
	tick() {
		const due = [...page.waiting.values()]
		page.waiting.clear()
		for (const fn of due) fn(16)
	},
}

/**
 * A renderer as three.js's WebGLRenderer and WebXRManager are for WebXR. Its own loop runs
 * on the page's frames (WebGLAnimation), is stopped when a session starts and started again
 * when it ends, by listeners added when the renderer is made, so before any of the viewer's.
 *
 * @param {object} [options] - How it behaves
 * @param {Function} [options.takeSession] - Run inside `xr.setSession`, before it is presenting
 * @return {object} The renderer
 */
function fakeRenderer({ takeSession = async () => {} } = {}) {
	const listeners = new Map()
	let callback = null
	let pageFrame = null
	const onPageFrame = (time) => {
		pageFrame = page.request(onPageFrame)
		callback?.(time)
	}
	const pageLoop = {
		start() {
			if (pageFrame === null) pageFrame = page.request(onPageFrame)
		},
		stop() {
			page.cancel(pageFrame)
			pageFrame = null
		},
	}
	const dispatch = (type) => {
		for (const fn of [...(listeners.get(type) || [])]) fn({ type })
	}
	const xr = {
		isPresenting: false,
		session: null,
		referenceSpaceType: 'local-floor',
		addEventListener: (type, fn) => listeners.set(type, [...(listeners.get(type) || []), fn]),
		removeEventListener: (type, fn) => listeners.set(type, (listeners.get(type) || []).filter((f) => f !== fn)),
		setReferenceSpaceType: jest.fn((type) => {
			xr.referenceSpaceType = type
		}),
		getSession: () => xr.session,
		setSession: jest.fn(async (session) => {
			xr.session = session
			// WebXRManager's onSessionEnd
			session.addEventListener('end', () => {
				xr.session = null
				xr.isPresenting = false
				dispatch('sessionend')
			})
			await takeSession(session)
			xr.referenceSpaceTaken = xr.referenceSpaceType
			// As three.js does, even when the session ended meanwhile
			xr.isPresenting = true
			dispatch('sessionstart')
		}),
		/** One frame of the headset: three.js calls the loop with the headset's frames. */
		headsetTick() {
			if (xr.isPresenting && xr.session) callback?.(11)
		},
	}
	const renderer = {
		xr,
		setAnimationLoop: jest.fn((fn) => {
			callback = fn
			if (fn === null) pageLoop.stop()
			else pageLoop.start()
		}),
	}
	// WebGLRenderer's onXRSessionStart and onXRSessionEnd
	xr.addEventListener('sessionstart', () => pageLoop.stop())
	xr.addEventListener('sessionend', () => pageLoop.start())
	return renderer
}

/** An XR session; ending it sends `end` to whoever listens. */
function fakeSession() {
	const listeners = []
	const session = {
		ended: false,
		addEventListener: (type, fn) => type === 'end' && listeners.push(fn),
		removeEventListener: (type, fn) => {
			const at = listeners.indexOf(fn)
			if (at >= 0) listeners.splice(at, 1)
		},
		end: jest.fn(async () => {
			if (session.ended) throw new Error('InvalidStateError: already ended')
			session.ended = true
			for (const fn of [...listeners]) fn({ type: 'end' })
		}),
	}
	return session
}

/**
 * The viewer's own loop, as ThreeViewer's `animate`: outside VR it asks for the page's
 * next frame itself.
 *
 * @param {object} renderer - The renderer
 * @return {object} The loop, counting what it drew
 */
function viewerLoop(renderer) {
	const loop = {
		drawn: { page: 0, headset: 0 },
		id: null,
		animate: (time) => {
			if (!renderer.xr.isPresenting) loop.id = page.request(loop.animate)
			loop.drawn[time === 11 ? 'headset' : 'page']++
		},
		onEnd: jest.fn(() => {
			page.cancel(loop.id)
			loop.animate()
		}),
	}
	return loop
}

/**
 * A browser with WebXR whose `requestSession` gives the sessions or errors listed, in turn,
 * each when `answer` is called, or at once with `{ now: true }`.
 *
 * @param {...(object|Error)} answers - A session, or the error the browser throws
 * @return {jest.Mock} The browser's `requestSession`
 */
function browserGives(...answers) {
	const requestSession = jest.fn(async () => {
		const answer = answers.shift()
		if (answer instanceof Error) throw answer
		return answer
	})
	Object.defineProperty(navigator, 'xr', { value: { requestSession }, configurable: true })
	return requestSession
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

/** Drawing loops waiting for the page's next frame. */
const loopsRunning = () => page.waiting.size

afterEach(() => {
	delete navigator.xr
	page.waiting.clear()
})

describe('useWebXR: a VR start that fails', () => {
	it.each(['NotAllowedError', 'SecurityError'])('asks to check the site may use the headset when the browser refuses (%s)', async (name) => {
		browserGives(named(name))
		const notify = jest.fn()
		const xr = useWebXR({ notify })
		const renderer = fakeRenderer()

		await expect(xr.enterVR(renderer, { frame: jest.fn(), onEnd: jest.fn() })).resolves.toBe(false)

		expect(notify).toHaveBeenCalledTimes(1)
		expect(notify).toHaveBeenCalledWith({ type: 'error', title: 'Enter VR', message: REFUSED })
		expect(xr.isSessionActive.value).toBe(false)
	})

	it('asks to check the headset is connected when there is no headset to start (NotSupportedError)', async () => {
		browserGives(named('NotSupportedError'))
		const notify = jest.fn()

		await useWebXR({ notify }).enterVR(fakeRenderer(), { frame: jest.fn(), onEnd: jest.fn() })

		expect(notify).toHaveBeenCalledWith({ type: 'error', title: 'Enter VR', message: FAILED })
	})

	it('ends a session the renderer could not take, says VR could not start, and leaves no loop of its own', async () => {
		const session = fakeSession()
		browserGives(session)
		const notify = jest.fn()
		// A device without the floor-level space three.js asks for
		const renderer = fakeRenderer({ takeSession: async () => { throw named('NotSupportedError') } })
		const xr = useWebXR({ notify })

		await expect(xr.enterVR(renderer, { frame: jest.fn(), onEnd: jest.fn() })).resolves.toBe(false)

		expect(session.end).toHaveBeenCalledTimes(1)
		expect(notify).toHaveBeenCalledWith({ type: 'error', title: 'Enter VR', message: FAILED })
		expect(xr.isSessionActive.value).toBe(false)
		expect(loopsRunning()).toBe(0)
	})

	it('says so when the browser has no WebXR', async () => {
		const notify = jest.fn()

		await expect(useWebXR({ notify }).enterVR(fakeRenderer(), { frame: jest.fn(), onEnd: jest.fn() })).resolves.toBe(false)

		expect(notify).toHaveBeenCalledWith({ type: 'error', title: 'Enter VR', message: 'This browser can\'t show VR.' })
	})

	it('treats a second click while the headset starts as the same start, with no message', async () => {
		let give
		const requestSession = jest.fn(() => new Promise((resolve) => { give = resolve }))
		Object.defineProperty(navigator, 'xr', { value: { requestSession }, configurable: true })
		const notify = jest.fn()
		const xr = useWebXR({ notify })
		const renderer = fakeRenderer()
		const loop = { frame: jest.fn(), onEnd: jest.fn() }

		const first = xr.enterVR(renderer, loop)
		// The browser has been asked, and the headset is starting
		for (let i = 0; i < 50 && !give; i++) await new Promise((resolve) => setTimeout(resolve))
		const second = xr.enterVR(renderer, loop)
		give(fakeSession())

		await expect(first).resolves.toBe(true)
		await expect(second).resolves.toBe(true)
		expect(requestSession).toHaveBeenCalledTimes(1)
		expect(notify).not.toHaveBeenCalled()
	})

	it('leaves the page drawing, from where it was, when the session ends while the renderer takes it', async () => {
		browserGives(fakeSession())
		const camera = new THREE.PerspectiveCamera(45, 1.5, 0.1, 10000)
		camera.position.set(400, 300, 600)
		// The headset is taken off while three.js waits for its reference space, after a frame
		const renderer = fakeRenderer({
			takeSession: async (session) => {
				camera.position.set(0.1, 1.6, 0.3)
				await session.end()
			},
		})
		const loop = viewerLoop(renderer)
		loop.animate()
		const notify = jest.fn()
		const xr = useWebXR({ notify })

		await expect(xr.enterVR(renderer, { frame: loop.animate, onEnd: loop.onEnd, camera })).resolves.toBe(false)
		expect(camera.position.toArray()).toEqual([400, 300, 600])
		for (let i = 0; i < 5; i++) page.tick()

		expect(xr.isSessionActive.value).toBe(false)
		expect(renderer.xr.isPresenting).toBe(false)
		expect(notify).toHaveBeenCalledWith({ type: 'error', title: 'Enter VR', message: FAILED })
		expect(loopsRunning()).toBe(1)
		expect(loop.drawn.page).toBeGreaterThanOrEqual(5)
	})
})

describe('useWebXR: the frames while in VR and after', () => {
	/**
	 * Start VR with the viewer's loop running, as the viewer does.
	 *
	 * @param {object} renderer - The renderer
	 * @param {object} xr - useWebXR
	 * @return {Promise<object>} The viewer's loop
	 */
	async function enter(renderer, xr) {
		const loop = viewerLoop(renderer)
		loop.animate()
		await expect(xr.enterVR(renderer, { frame: loop.animate, onEnd: loop.onEnd })).resolves.toBe(true)
		// The viewer cancels its own frame once the headset has the loop
		page.cancel(loop.id)
		return loop
	}

	it('asks three.js for the floor-level space before it takes the session', async () => {
		browserGives(fakeSession())
		const renderer = fakeRenderer()
		renderer.xr.referenceSpaceType = 'local'

		await useWebXR().enterVR(renderer, { frame: jest.fn(), onEnd: jest.fn() })

		expect(renderer.xr.referenceSpaceTaken).toBe('local-floor')
	})

	it('draws only the headset\'s frames while in VR', async () => {
		browserGives(fakeSession())
		const renderer = fakeRenderer()
		const loop = await enter(renderer, useWebXR())
		loop.drawn.page = 0

		for (let i = 0; i < 5; i++) {
			page.tick()
			renderer.xr.headsetTick()
		}

		expect(loop.drawn).toEqual({ page: 0, headset: 5 })
	})

	it('leaves one loop after the headset\'s own menu ends the session', async () => {
		const session = fakeSession()
		browserGives(session)
		const renderer = fakeRenderer()
		const xr = useWebXR()
		const loop = await enter(renderer, xr)
		expect(xr.isSessionActive.value).toBe(true)

		await session.end()
		for (let i = 0; i < 60; i++) page.tick()

		expect(loopsRunning()).toBe(1)
		expect(loop.onEnd).toHaveBeenCalledTimes(1)
		expect(xr.isSessionActive.value).toBe(false)
		expect(xr.session.value).toBe(null)
	})

	it('leaves one loop after two visits ended with the button', async () => {
		browserGives(fakeSession(), fakeSession())
		const renderer = fakeRenderer()
		const xr = useWebXR()

		const first = await enter(renderer, xr)
		await xr.exitVR()
		page.cancel(first.id)
		const second = await enter(renderer, xr)
		await xr.exitVR()
		for (let i = 0; i < 60; i++) page.tick()

		expect(first.onEnd).toHaveBeenCalledTimes(1)
		expect(second.onEnd).toHaveBeenCalledTimes(1)
		expect(loopsRunning()).toBe(1)
	})
})

describe('useWebXR: starting VR within the click', () => {
	it('shows the button only once starting VR has loaded, then asks the browser in the click itself', async () => {
		const requestSession = jest.fn(() => new Promise(() => {}))
		const isSessionSupported = jest.fn(async () => true)
		Object.defineProperty(navigator, 'xr', { value: { requestSession, isSessionSupported }, configurable: true })
		const xr = useWebXR()
		const shown = []
		const checking = xr.checkSupport()
		await Promise.resolve()
		shown.push(xr.isSupported.value)

		await expect(checking).resolves.toBe(true)
		expect(xr.isSupported.value).toBe(true)
		// Not shown while the chunk was still loading
		expect(shown).toEqual([false])

		// A click's permission to start VR is not spent waiting on the network or a promise
		xr.enterVR(fakeRenderer(), { frame: jest.fn(), onEnd: jest.fn() })
		expect(requestSession).toHaveBeenCalledTimes(1)
	})
})

describe('useWebXR: the view after VR', () => {
	/**
	 * Move the camera to the headset, as three.js's updateUserCamera does on every frame in
	 * VR: the headset's pose in metres, and its projection.
	 *
	 * @param {THREE.Camera} camera - The viewer's camera
	 */
	function headsetMoves(camera) {
		camera.position.set(0.1, 1.6, 0.3)
		camera.quaternion.setFromEuler(new THREE.Euler(0, 1.2, 0))
		camera.scale.set(1, 1, 1)
		camera.projectionMatrix.makePerspective(-0.1, 0.1, 0.1, -0.1, 0.1, 1000)
		if (camera.isPerspectiveCamera) {
			camera.fov = 104
		}
		camera.zoom = 1
		camera.updateMatrixWorld(true)
	}

	it.each([
		['perspective', () => new THREE.PerspectiveCamera(45, 1.5, 0.1, 10000)],
		['orthographic', () => new THREE.OrthographicCamera(-300, 300, 200, -200, 0.1, 10000)],
	])('puts the %s camera back where the viewer had it, however the session ends', async (kind, make) => {
		for (const endBy of ['headset', 'button']) {
			const session = fakeSession()
			browserGives(session)
			const renderer = fakeRenderer()
			const camera = make()
			// A model in millimetres, seen from 800 mm away
			camera.position.set(400, 300, 600)
			camera.lookAt(0, 0, 0)
			camera.zoom = 2.5
			camera.updateProjectionMatrix()
			const position = camera.position.clone()
			const quaternion = camera.quaternion.clone()
			const projection = camera.projectionMatrix.clone()
			const xr = useWebXR()

			await xr.enterVR(renderer, { frame: jest.fn(), onEnd: jest.fn(), camera })
			headsetMoves(camera)
			if (endBy === 'headset') await session.end()
			else await xr.exitVR()

			expect(camera.position.distanceTo(position)).toBeLessThan(1e-9)
			expect(camera.quaternion.angleTo(quaternion)).toBeLessThan(1e-6)
			expect(camera.scale.toArray()).toEqual([1, 1, 1])
			expect(camera.projectionMatrix.equals(projection)).toBe(true)
			expect(camera.matrixWorld.equals(new THREE.Matrix4().compose(position, quaternion, new THREE.Vector3(1, 1, 1)))).toBe(true)
		}
	})

	it('has the camera back before the viewer draws its first frame after VR', async () => {
		const session = fakeSession()
		browserGives(session)
		const camera = new THREE.PerspectiveCamera()
		camera.position.set(400, 300, 600)
		let seen = null
		const xr = useWebXR()

		await xr.enterVR(fakeRenderer(), { frame: jest.fn(), onEnd: () => { seen = camera.position.clone() }, camera })
		headsetMoves(camera)
		await session.end()

		expect(seen.toArray()).toEqual([400, 300, 600])
	})
})
