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
