/**
 * How far a model's animation moves on with each frame drawn: the time since the last one,
 * so a clip plays at its own speed whatever the monitor's rate.
 */
import { readFileSync } from 'fs'
import path from 'path'
import { createFrameStep } from '../../../src/utils/frameStep.js'

/**
 * Run the viewer's own frame limiter over a monitor's clock, as animate() in ThreeViewer.vue
 * does, and add up what each drawn frame hands the animation.
 */
function played({ hz, seconds = 20, targetFps = 60 }) {
	const step = createFrameStep()
	const interval = 1000 / targetFps
	let limiter = 0
	let total = 0
	let first = null
	let last = 0
	for (let i = 1; i <= hz * seconds; i++) {
		const time = 5000 + (i * 1000) / hz
		const delta = time - limiter
		if (delta < interval) continue
		limiter = delta > 2000 ? time : time - (delta % interval)
		total += step(time)
		first ??= time
		last = time
	}
	return { total, elapsed: (last - first) / 1000 }
}

it.each([[59.94, 60], [60, 60], [60.02, 60], [75, 60], [120, 60], [144, 60], [60, 30], [120, 120]])('at %s Hz, limited to %s, a clip plays at its own speed', (hz, targetFps) => {
	const { total, elapsed } = played({ hz, targetFps })
	expect(elapsed).toBeGreaterThan(19)
	expect(Math.abs(total - elapsed)).toBeLessThan(0.02)
})

it('does not jump after the page was hidden, and never goes back', () => {
	const step = createFrameStep()
	expect(step(1000)).toBe(0)
	expect(step(1016)).toBeCloseTo(0.016)
	expect(step(61016)).toBe(0.25)
	// After a VR session the first frame's stamp can be a little older than the one before
	expect(step(61010)).toBe(0)
	expect(step(61026)).toBeCloseTo(0.016)
})

it('is what both of the full viewer\'s animations are moved by', () => {
	const viewer = readFileSync(path.join(__dirname, '../../../src/components/ThreeViewer.vue'), 'utf8')
	const loop = viewer.slice(viewer.indexOf('const animate = (time) => {'), viewer.indexOf('const setupEventListeners'))
	expect(loop).toContain('animation.update(step)')
	expect(loop).toContain('comparison.updateComparisonAnimations(step)')
	// Taken before a paused frame returns, so a pause is not one jump
	expect(loop.indexOf('const step = frameStep(time)')).toBeGreaterThan(-1)
	expect(loop.indexOf('const step = frameStep(time)')).toBeLessThan(loop.indexOf('if (renderPaused.value)'))
})
