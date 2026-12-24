/**
 * The frame rate shown is how fast the viewer draws, not how seldom it draws a picture that
 * stands still (utils/idleDrawing.js).
 */
import { usePerformance } from '../../../src/composables/usePerformance.js'

const renderer = { info: { render: { calls: 1, triangles: 12 } } }

it('a rest does not count as slow drawing', () => {
	let now = 1000
	jest.spyOn(performance, 'now').mockImplementation(() => now)
	const monitor = usePerformance()
	// As every performance mode has it
	monitor.autoOptimize.value = false
	monitor.startPerformanceMonitoring()
	const draw = (frames) => {
		for (let i = 0; i < frames; i++) {
			now += 1000 / 60
			monitor.updatePerformanceMetrics(renderer, {})
		}
	}
	draw(61)
	expect(monitor.currentFPS.value).toBe(60)

	// Resting: a frame in every fifteen, and the count started afresh on the others
	for (let i = 0; i < 40; i++) {
		draw(1)
		for (let skipped = 0; skipped < 14; skipped++) {
			now += 1000 / 60
			monitor.restartFrameCount()
		}
	}
	expect(monitor.currentFPS.value).toBe(60)
	draw(61)
	expect(monitor.currentFPS.value).toBe(60)
	performance.now.mockRestore()
})

describe('the first count after a load', () => {
	let now
	let monitor
	const draw = (frames, interval = 1000 / 60) => {
		for (let i = 0; i < frames; i++) {
			now += interval
			monitor.updatePerformanceMetrics(renderer, {})
		}
	}

	beforeEach(() => {
		now = 1000
		jest.spyOn(performance, 'now').mockImplementation(() => now)
		monitor = usePerformance()
		monitor.autoOptimize.value = false
		monitor.startPerformanceMonitoring()
		// While a model loads, its page draws a frame now and then
		draw(4, 500)
		expect(monitor.currentFPS.value).toBe(2)
	})
	afterEach(() => performance.now.mockRestore())

	it('is waited for, and leaves out the long frame that first shows the model', () => {
		expect(monitor.counting()).toBe(false)
		monitor.countAfresh()
		expect(monitor.counting()).toBe(true)
		draw(1, 3000)
		expect(monitor.counting()).toBe(true)
		draw(61)
		expect(monitor.currentFPS.value).toBe(60)
		expect(monitor.counting()).toBe(false)
	})

	it('tells a device that draws every frame slowly so', () => {
		monitor.countAfresh()
		draw(4, 700)
		expect(monitor.currentFPS.value).toBe(1)
		expect(monitor.counting()).toBe(false)
	})

	it('comes in on a device that stalls again and again', () => {
		monitor.countAfresh()
		for (let i = 0; i < 8; i++) {
			draw(1, 600)
			draw(20, 20)
		}
		expect(monitor.counting()).toBe(false)
		expect(monitor.currentFPS.value).toBeGreaterThan(15)
		expect(monitor.currentFPS.value).toBeLessThan(30)
	})

	it('stays when a single long frame comes later, as when edges are worked out', () => {
		monitor.countAfresh()
		draw(62)
		draw(1, 2000)
		expect(monitor.currentFPS.value).toBe(60)
		// Nothing is drawn faster for it: a busy computer needs its time for what keeps it busy
		expect(monitor.counting()).toBe(false)
		draw(61)
		expect(monitor.currentFPS.value).toBe(60)
		expect(monitor.counting()).toBe(false)
	})

	it('is not held up by a picture at rest, which is drawn four times a second', () => {
		monitor.countAfresh()
		draw(62)
		for (let i = 0; i < 40; i++) {
			draw(1)
			now += 230
			monitor.restartFrameCount()
		}
		expect(monitor.counting()).toBe(false)
		expect(monitor.currentFPS.value).toBe(60)

		// Nor by a computer that is busy with something else meanwhile
		for (let i = 0; i < 10; i++) {
			draw(1, 1500)
			monitor.restartFrameCount()
			expect(monitor.counting()).toBe(false)
			expect(monitor.currentFPS.value).toBe(60)
		}
	})
})
