/**
 * Recording a turntable: one frame per step of the turn, handed to MediaRecorder, and the
 * viewer put back exactly as it was afterwards, however the recording ended.
 */
import * as THREE from 'three'
import { ref } from 'vue'
import { useTurntable } from '../../../src/composables/useTurntable.js'

class FakeRecorder {
	static isTypeSupported = jest.fn(() => true)
	constructor(stream, options) {
		this.stream = stream
		this.options = options
		this.state = 'inactive'
		FakeRecorder.last = this
	}

	start() { this.state = 'recording' }
	stop() {
		// As in the spec: stopping a recorder that has already stopped does nothing
		if (this.state === 'inactive') return
		this.state = 'inactive'
		this.ondataavailable?.({ data: new Blob(['frames'], { type: this.options.mimeType }) })
		setTimeout(() => this.onstop?.(), 0)
	}
}

function setup({ camera: givenCamera = null, beforeRender = undefined, prepareFrame = undefined } = {}) {
	const track = { requestFrame: jest.fn(), stop: jest.fn() }
	const canvas = { width: 801, height: 601, style: { width: '800px' }, captureStream: jest.fn(() => ({ getVideoTracks: () => [track], getTracks: () => [track] })) }
	const size = { x: 800, y: 600 }
	const renderer = {
		domElement: canvas,
		pixelRatio: 2,
		getSize: (target) => target.set(size.x, size.y),
		getPixelRatio: () => renderer.pixelRatio,
		setPixelRatio: jest.fn((r) => { renderer.pixelRatio = r }),
		setSize: jest.fn((w, h) => { size.x = w; size.y = h }),
		render: jest.fn(),
	}
	const camera = givenCamera ?? new THREE.PerspectiveCamera(50, 800 / 600)
	camera.position.set(0, 2, 10)
	const controls = { enabled: true, target: new THREE.Vector3(0, 2, 0) }
	const renderPaused = ref(false)
	let time = 0
	const turntable = useTurntable({
		renderer: () => renderer,
		scene: () => new THREE.Scene(),
		camera: () => camera,
		controls: () => controls,
		renderPaused,
		raf: (callback) => setTimeout(() => callback((time += 34)), 0),
		now: () => time,
		beforeRender,
		prepareFrame,
	})
	return { turntable, renderer, camera, controls, renderPaused, track, canvas, size }
}

beforeEach(() => {
	global.MediaRecorder = FakeRecorder
	FakeRecorder.isTypeSupported.mockImplementation(() => true)
})
afterEach(() => { delete global.MediaRecorder })

test('records frameCount frames and resolves complete', async () => {
	const { turntable, renderer, track } = setup()
	const result = await turntable.record({ seconds: 4, size: '720p', direction: 'cw' })
	expect(renderer.render).toHaveBeenCalledTimes(120)
	expect(track.requestFrame).toHaveBeenCalledTimes(120)
	expect(result.complete).toBe(true)
	expect(result.extension).toBe('mp4')
	expect(result.blob.size).toBeGreaterThan(0)
	expect(turntable.progress.value).toBe(1)
	expect(FakeRecorder.last.options.mimeType).toBe('video/mp4;codecs=avc1')
})

test('records a window too large for H.264 as WebM, and says so in the result', async () => {
	const { turntable, canvas } = setup()
	canvas.width = 5120
	canvas.height = 2880
	const result = await turntable.record({ seconds: 4, size: 'window' })
	expect(result.extension).toBe('webm')
	expect(FakeRecorder.last.options.mimeType).toBe('video/webm;codecs=vp9')
})

test('the camera makes one full turn and ends where it began', async () => {
	const { turntable, camera, renderer } = setup()
	const positions = []
	renderer.render.mockImplementation(() => positions.push(camera.position.clone()))
	await turntable.record({ seconds: 4, size: '720p', direction: 'cw' })
	expect(positions[0].distanceTo(new THREE.Vector3(0, 2, 10))).toBeLessThan(1e-9)
	expect(positions[30].distanceTo(new THREE.Vector3(10, 2, 0))).toBeLessThan(1e-6)
	expect(camera.position.distanceTo(new THREE.Vector3(0, 2, 10))).toBeLessThan(1e-9)
})

test('stop keeps a partial recording', async () => {
	const { turntable, renderer } = setup()
	renderer.render.mockImplementation(() => { if (renderer.render.mock.calls.length === 10) turntable.stop() })
	const result = await turntable.record({ seconds: 8, size: '720p', direction: 'cw' })
	expect(result.complete).toBe(false)
	expect(renderer.render.mock.calls.length).toBeLessThan(240)
	expect(turntable.stoppedReason.value).toBe('stopped')
})

test('hiding the page stops and keeps the recording', async () => {
	const { turntable, renderer } = setup()
	renderer.render.mockImplementation(() => {
		if (renderer.render.mock.calls.length === 5) {
			Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
			document.dispatchEvent(new Event('visibilitychange'))
		}
	})
	const result = await turntable.record({ seconds: 8, size: '720p', direction: 'cw' })
	Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
	expect(result.complete).toBe(false)
	expect(turntable.stoppedReason.value).toBe('hidden')
})

test('a render error restores everything', async () => {
	const { turntable, renderer, camera, controls, renderPaused, size } = setup()
	renderer.render.mockImplementation(() => { if (renderer.render.mock.calls.length === 3) throw new Error('context lost') })
	await expect(turntable.record({ seconds: 4, size: '1080p', direction: 'cw' })).rejects.toThrow('context lost')
	expect([size.x, size.y]).toEqual([800, 600])
	expect(renderer.pixelRatio).toBe(2)
	expect(camera.aspect).toBeCloseTo(800 / 600, 9)
	expect(camera.position.distanceTo(new THREE.Vector3(0, 2, 10))).toBeLessThan(1e-9)
	expect(controls.enabled).toBe(true)
	expect(controls.target.distanceTo(new THREE.Vector3(0, 2, 0))).toBeLessThan(1e-9)
	expect(renderPaused.value).toBe(false)
	expect(turntable.isRecording.value).toBe(false)
	expect(turntable.stoppedReason.value).toBe('error')
})

test('settings are restored after a normal finish', async () => {
	const { turntable, renderer, camera, controls, renderPaused, size, track } = setup()
	await turntable.record({ seconds: 4, size: '1080p', direction: 'ccw' })
	expect([size.x, size.y]).toEqual([800, 600])
	expect(renderer.pixelRatio).toBe(2)
	expect(camera.aspect).toBeCloseTo(800 / 600, 9)
	expect(controls.enabled).toBe(true)
	expect(renderPaused.value).toBe(false)
	expect(track.stop).toHaveBeenCalled()
})

test('size and pixel ratio are set for 1080p without touching the canvas style', async () => {
	const { turntable, renderer, canvas, camera } = setup()
	let during = null
	renderer.render.mockImplementation(() => { during ??= { aspect: camera.aspect } })
	await turntable.record({ seconds: 4, size: '1080p', direction: 'cw' })
	expect(renderer.setPixelRatio).toHaveBeenCalledWith(1)
	expect(renderer.setSize).toHaveBeenCalledWith(1920, 1080, false)
	expect(during.aspect).toBeCloseTo(1920 / 1080, 9)
	expect(canvas.style.width).toBe('800px')
})

test('the window size is the canvas size, rounded to even', async () => {
	const { turntable, renderer } = setup()
	await turntable.record({ seconds: 4, size: 'window', direction: 'cw' })
	expect(renderer.setSize).toHaveBeenCalledWith(800, 600, false)
})

test('a second record while recording rejects', async () => {
	const { turntable } = setup()
	const first = turntable.record({ seconds: 4, size: '720p', direction: 'cw' })
	await expect(turntable.record({ seconds: 4, size: '720p', direction: 'cw' })).rejects.toThrow()
	await first
})

test('isSupported is false without MediaRecorder', () => {
	delete global.MediaRecorder
	const { turntable } = setup()
	expect(turntable.isSupported.value).toBe(false)
	global.MediaRecorder = FakeRecorder
	FakeRecorder.isTypeSupported.mockImplementation(() => false)
	expect(setup().turntable.isSupported.value).toBe(false)
})

test('beforeRender runs once per frame, after the camera has moved, so labels can face it', async () => {
	const seen = []
	const { turntable, renderer, camera } = setup({ beforeRender: () => seen.push(camera.position.clone()) })
	const drawn = []
	renderer.render.mockImplementation(() => drawn.push(camera.position.clone()))
	await turntable.record({ seconds: 4, size: '720p', direction: 'cw' })
	expect(seen).toHaveLength(120)
	seen.forEach((position, i) => expect(position.distanceTo(drawn[i])).toBeLessThan(1e-9))
})

test('an orthographic camera is widened to the video\'s shape, then put back', async () => {
	const camera = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 100)
	const { turntable, renderer } = setup({ camera })
	const shapes = []
	renderer.render.mockImplementation(() => shapes.push([(camera.right - camera.left) / (camera.top - camera.bottom), (camera.right + camera.left) / 2]))
	await turntable.record({ seconds: 4, size: '720p', direction: 'cw' })
	expect(shapes[0][0]).toBeCloseTo(1280 / 720, 9)
	expect(shapes[0][1]).toBeCloseTo(0, 9)
	expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-4, 4, 3, -3])
})

/** A browser that records nothing but MP4, so there is nothing else to try. */
const onlyMp4 = () => FakeRecorder.isTypeSupported.mockImplementation((type) => type.startsWith('video/mp4'))

test('a recorder that stops on its own ends the recording with an error and puts everything back', async () => {
	onlyMp4()
	const { turntable, renderer, size, renderPaused } = setup()
	renderer.render.mockImplementation(() => {
		if (renderer.render.mock.calls.length === 5) {
			const recorder = FakeRecorder.last
			recorder.state = 'inactive'
			recorder.onerror?.({ error: new Error('encoder failed') })
			recorder.onstop?.()
		}
	})
	await expect(turntable.record({ seconds: 4, size: '720p', direction: 'cw' })).rejects.toThrow('encoder failed')
	expect(turntable.isRecording.value).toBe(false)
	expect(size).toEqual({ x: 800, y: 600 })
	expect(renderPaused.value).toBe(false)
})

test('a recorder that stops on its own without an error still ends the recording', async () => {
	onlyMp4()
	const { turntable, renderer } = setup()
	renderer.render.mockImplementation(() => {
		if (renderer.render.mock.calls.length === 5) {
			FakeRecorder.last.state = 'inactive'
			FakeRecorder.last.onstop?.()
		}
	})
	await expect(turntable.record({ seconds: 4, size: '720p', direction: 'cw' })).rejects.toThrow()
	expect(turntable.isRecording.value).toBe(false)
})

describe('a browser that says it records MP4 and cannot', () => {
	/** Every recorder made, by the type it was asked for. */
	let asked
	beforeEach(() => { asked = [] })

	/**
	 * A FakeRecorder whose MP4 recordings fail in one way.
	 * @param {object} ways - Methods for an MP4 recorder, in place of its own
	 * @param {function(string): void} [ways.make] - Runs as it is made
	 */
	const failing = ({ make = () => {}, ...ways }) => {
		global.MediaRecorder = class extends FakeRecorder {
			constructor(stream, options) {
				super(stream, options)
				asked.push(options.mimeType)
				if (options.mimeType.startsWith('video/mp4')) {
					make()
					Object.assign(this, ways)
				}
			}
		}
	}

	test.each([
		['refuses to be made', { make() { throw new DOMException('no encoder', 'NotSupportedError') } }],
		['refuses to start', { start() { throw new DOMException('no encoder', 'NotSupportedError') } }],
		['fails as it starts', {
			start() {
				this.state = 'recording'
				setTimeout(() => {
					this.state = 'inactive'
					this.onerror?.({ error: new Error('encoder failed') })
					this.onstop?.()
				}, 0)
			},
		}],
		['stops on its own', { start() { setTimeout(() => this.onstop?.(), 0) } }],
		['gives an empty file', {
			stop() {
				this.state = 'inactive'
				this.ondataavailable?.({ data: new Blob([]) })
				setTimeout(() => this.onstop?.(), 0)
			},
		}],
	])('records the turn again as WebM when it %s', async (how, ways) => {
		failing(ways)
		const { turntable, camera, size, renderPaused } = setup()

		const result = await turntable.record({ seconds: 4, size: '720p' })

		expect(asked).toEqual(['video/mp4;codecs=avc1', 'video/webm;codecs=vp9'])
		expect(result).toMatchObject({ extension: 'webm', complete: true })
		expect(result.blob.type).toBe('video/webm')
		expect(result.blob.size).toBeGreaterThan(0)
		expect(turntable.stoppedReason.value).toBeNull()
		expect(size).toEqual({ x: 800, y: 600 })
		expect(camera.position.distanceTo(new THREE.Vector3(0, 2, 10))).toBeLessThan(1e-9)
		expect(renderPaused.value).toBe(false)
	})

	test('the video holds one whole turn, not the part recorded before it failed', async () => {
		failing({})
		const { turntable, renderer, camera } = setup()
		const angles = []
		renderer.render.mockImplementation(() => {
			angles.push(Math.atan2(camera.position.x, camera.position.z))
			if (angles.length === 50) {
				FakeRecorder.last.state = 'inactive'
				FakeRecorder.last.onerror?.({ error: new Error('encoder failed') })
			}
		})
		await turntable.record({ seconds: 4, size: '720p' })
		expect(angles).toHaveLength(50 + 120)
		expect(angles[50]).toBeCloseTo(0, 9)
		expect(turntable.progress.value).toBe(1)
	})

	test('the next video as large starts as WebM; a smaller one tries MP4 again', async () => {
		failing({ start() { throw new Error('no encoder') } })
		const { turntable } = setup()
		await turntable.record({ seconds: 4, size: '1080p' })
		asked = []
		await turntable.record({ seconds: 4, size: '1080p' })
		expect(asked).toEqual(['video/webm;codecs=vp9'])
		asked = []
		await turntable.record({ seconds: 4, size: '720p' })
		expect(asked[0]).toBe('video/mp4;codecs=avc1')
	})

	test('one stopped by the reader is not recorded again', async () => {
		failing({
			stop() {
				this.state = 'inactive'
				setTimeout(() => this.onstop?.(), 0)
			},
		})
		const { turntable, renderer } = setup()
		renderer.render.mockImplementation(() => { if (renderer.render.mock.calls.length === 5) turntable.stop() })
		const result = await turntable.record({ seconds: 4, size: '720p' })
		expect(result.complete).toBe(false)
		expect(asked).toHaveLength(1)
	})

	test('a frame that cannot be drawn is no fault of the format', async () => {
		failing({})
		const { turntable, renderer } = setup()
		renderer.render.mockImplementation(() => { throw new Error('context lost') })
		await expect(turntable.record({ seconds: 4, size: '720p' })).rejects.toThrow('context lost')
		expect(asked).toHaveLength(1)
	})

	test('WebM failing too is an error', async () => {
		global.MediaRecorder = class extends FakeRecorder {
			start() { throw new Error(`no encoder for ${this.options.mimeType}`) }
		}
		const { turntable } = setup()
		await expect(turntable.record({ seconds: 4, size: '720p' })).rejects.toThrow('no encoder for video/webm;codecs=vp9')
		expect(turntable.isRecording.value).toBe(false)
	})
})

test('a viewer loop that was already paused stays paused afterwards', async () => {
	const { turntable, renderPaused } = setup()
	renderPaused.value = true
	await turntable.record({ seconds: 4, size: '720p', direction: 'cw' })
	expect(renderPaused.value).toBe(true)
})

// A splat is drawn in the order of a sort that runs in a worker (splats/sparkHost.js):
// each frame waits for the sort of its own view, so none shows the last frame's order
test('awaits prepareFrame before each frame is drawn', async () => {
	const order = []
	let finish = null
	const prepareFrame = jest.fn(() => new Promise((resolve) => {
		order.push('prepare')
		finish = resolve
	}))
	const { turntable, renderer, camera } = setup({ prepareFrame })
	const angles = []
	renderer.render.mockImplementation(() => {
		order.push('render')
		angles.push(camera.position.clone())
	})

	const recording = turntable.record({ seconds: 4, size: '720p', direction: 'cw' })
	await new Promise((resolve) => setTimeout(resolve, 5))
	expect(prepareFrame).toHaveBeenCalledTimes(1)
	expect(renderer.render).not.toHaveBeenCalled()
	// The camera is already in place for the frame being prepared
	const placed = camera.position.clone()

	// The rest of the turn prepares at once
	prepareFrame.mockImplementation(() => { order.push('prepare') })
	finish()
	await recording
	expect(angles[0].equals(placed)).toBe(true)
	expect(renderer.render).toHaveBeenCalledTimes(120)
	expect(prepareFrame).toHaveBeenCalledTimes(120)
	expect(order.slice(0, 6)).toEqual(['prepare', 'render', 'prepare', 'render', 'prepare', 'render'])
})

test('a frame that cannot be prepared ends the recording, and puts the viewer back', async () => {
	const { turntable, renderer, renderPaused } = setup({ prepareFrame: () => Promise.reject(new Error('sort failed')) })

	await expect(turntable.record({ seconds: 4 })).rejects.toThrow('sort failed')
	expect(renderer.render).not.toHaveBeenCalled()
	expect(renderPaused.value).toBe(false)
	expect(turntable.isRecording.value).toBe(false)
})
