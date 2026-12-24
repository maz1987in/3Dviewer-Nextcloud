/**
 * A large model is drawn less sharply only where it was seen to draw slowly, and only in
 * Auto: a fast computer keeps it sharp, and a mode someone chose is theirs. It used to go
 * by the number of faces alone, over any choice, and stay for the models opened after it.
 */
import { useSlowModel } from '../../../src/composables/useSlowModel.js'
import { usePerformance } from '../../../src/composables/usePerformance.js'
import { createIdleDrawing } from '../../../src/utils/idleDrawing.js'

jest.mock('../../../src/utils/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }))

const HEAVY = 1_200_000

/** As much of a WebGLRenderer as the modes touch; Auto takes it for a fast computer's */
function fakeRenderer() {
	let ratio = 1
	return {
		getContext: () => ({ getParameter: () => 16384, getContextAttributes: () => ({ antialias: true }) }),
		capabilities: { isWebGL2: true },
		getSize: (v) => v.set(800, 600),
		getPixelRatio: () => ratio,
		setPixelRatio: (value) => { ratio = value },
		setSize: jest.fn(),
		shadowMap: {},
	}
}

function setup(mode = 'auto') {
	const renderer = fakeRenderer()
	const performance = usePerformance()
	const chosen = { mode, busy: false }
	const notify = jest.fn()
	performance.setPerformanceMode(mode, renderer)
	const slow = useSlowModel({
		performance,
		getRenderer: () => renderer,
		getMode: () => chosen.mode,
		isBusy: () => chosen.busy,
		notify,
		t: (app, text) => text,
	})
	let now = 1000
	/** Draw for so many seconds at so many frames a second */
	const draw = (seconds, fps) => {
		for (const end = now + seconds * 1000; now < end;) {
			now += 1000 / fps
			slow.onFrame(now)
		}
	}
	return { renderer, performance, chosen, notify, slow, draw }
}

test('a large model that draws smoothly stays sharp, and nothing is said', () => {
	const { renderer, notify, slow, draw } = setup()
	expect(renderer.getPixelRatio()).toBe(1.5)

	slow.watch(HEAVY)
	draw(20, 60)

	expect(renderer.getPixelRatio()).toBe(1.5)
	expect(notify).not.toHaveBeenCalled()
})

test('a slow one goes to a pixel ratio of 1 first, and lower only if that is still slow', () => {
	const { renderer, performance, notify, slow, draw } = setup()

	slow.watch(HEAVY)
	draw(2, 10)
	expect(renderer.getPixelRatio()).toBe(1.5)
	draw(3, 10)
	expect(renderer.getPixelRatio()).toBe(1)
	expect(performance.targetFPS.value).toBe(60)
	draw(5, 10)
	expect(renderer.getPixelRatio()).toBe(0.5)
	expect(performance.targetFPS.value).toBe(30)
	draw(20, 10)

	// Told once, and still the Auto that was chosen, as the tools panel says
	expect(notify).toHaveBeenCalledTimes(1)
	expect(notify.mock.calls[0][0].title).toBe('Auto-reduced quality')
	expect(performance.currentPerformanceMode.value).toBe('auto')
})

test('one that a pixel ratio of 1 made smooth stays at it', () => {
	const { renderer, slow, draw } = setup()

	slow.watch(HEAVY)
	draw(5, 10)
	draw(20, 50)

	expect(renderer.getPixelRatio()).toBe(1)
})

test('the next model starts sharp again', () => {
	const { renderer, performance, slow, draw } = setup()
	slow.watch(HEAVY)
	draw(20, 10)
	expect(renderer.getPixelRatio()).toBe(0.5)

	slow.reset()
	expect(renderer.getPixelRatio()).toBe(1.5)
	expect(performance.targetFPS.value).toBe(60)

	slow.watch(12)
	draw(20, 10)
	expect(renderer.getPixelRatio()).toBe(1.5)
})

test('a mode someone chose is kept, and a slow model says what would help', () => {
	const { renderer, performance, notify, slow, draw } = setup('high')

	slow.watch(HEAVY)
	draw(20, 10)
	slow.reset()
	slow.watch(HEAVY)
	draw(20, 10)

	expect(renderer.getPixelRatio()).toBe(1.5)
	expect(performance.currentPerformanceMode.value).toBe('high')
	// Once, not for each model
	expect(notify).toHaveBeenCalledTimes(1)
	expect(notify.mock.calls[0][0].title).toBe('Heavy model detected')
})

test('Low has nothing lower to suggest', () => {
	const { notify, slow, draw } = setup('low')
	slow.watch(HEAVY)
	draw(20, 10)
	expect(notify).not.toHaveBeenCalled()
})

test('frames drawn while textures decode, or in VR, are not counted', () => {
	const { renderer, chosen, slow, draw } = setup()
	slow.watch(HEAVY)
	chosen.busy = true
	draw(20, 5)
	chosen.busy = false
	draw(20, 60)

	expect(renderer.getPixelRatio()).toBe(1.5)
})

test('a page that stood still for a while, hidden or at work, is not a slow one', () => {
	const { renderer, slow, draw } = setup()
	slow.watch(HEAVY)
	draw(1.5, 60)
	draw(9, 1 / 3)
	draw(20, 60)

	expect(renderer.getPixelRatio()).toBe(1.5)
})

test('a low frame rate the admin set is what was asked for, not a slow model', () => {
	const { renderer, performance, slow, draw } = setup()
	performance.targetFPS.value = 15
	slow.watch(HEAVY)
	draw(20, 15)

	expect(renderer.getPixelRatio()).toBe(1.5)
})

test('Auto chosen again measures the model again', () => {
	const { renderer, performance, chosen, slow, draw } = setup('high')
	slow.watch(HEAVY)
	draw(20, 10)

	chosen.mode = 'auto'
	performance.setPerformanceMode('auto', renderer)
	slow.modeChosen()
	draw(5, 10)

	expect(renderer.getPixelRatio()).toBe(1)
})

test('one nobody touches is measured at the full rate, and only then drawn a few times a second', () => {
	const { renderer, notify, slow } = setup()
	let now = 0
	const idle = createIdleDrawing({ target: new EventTarget(), now: () => now })
	const camera = { matrixWorld: { elements: Array(16).fill(1) }, projectionMatrix: { elements: Array(16).fill(1) } }
	/** The viewer's loop, for so many seconds of a screen's 60 frames */
	const show = (seconds) => {
		let drawn = 0
		for (const end = now + seconds * 1000; now < end;) {
			now += 1000 / 60
			if (!idle.skips(now, slow.measuring())) {
				idle.drew(now, camera)
				slow.onFrame(now)
				drawn++
			}
		}
		return drawn / seconds
	}
	// It rests already when a mode is chosen, or the model turns out large
	expect(show(10)).toBeLessThan(20)
	slow.watch(HEAVY)
	expect(slow.measuring()).toBe(true)
	show(10)

	expect(slow.measuring()).toBe(false)
	expect(renderer.getPixelRatio()).toBe(1.5)
	expect(notify).not.toHaveBeenCalled()
	expect(show(10)).toBeLessThan(5)
})
