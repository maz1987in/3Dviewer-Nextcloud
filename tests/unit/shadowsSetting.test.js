/**
 * Enable Shadows in the personal settings. The quality mode decided about shadows on its own,
 * after the setting was read, so turning them off changed nothing.
 */
import { VIEWER_CONFIG } from '../../src/config/viewer-config.js'
import { usePerformance } from '../../src/composables/usePerformance.js'

const renderer = () => ({
	shadowMap: { enabled: true, type: 0 },
	getSize: (target) => target.set(800, 600),
	setSize: () => {},
	getPixelRatio: () => 1,
	setPixelRatio: () => {},
	getContext: () => ({ getContextAttributes: () => ({ antialias: true }) }),
})

afterEach(() => {
	VIEWER_CONFIG.performance.enableShadows = true
})

test.each(['balanced', 'high', 'ultra'])('turned off, they are off in the %s mode too', (mode) => {
	VIEWER_CONFIG.performance.enableShadows = false
	const drawn = renderer()
	usePerformance().setPerformanceMode(mode, drawn)
	expect(drawn.shadowMap.enabled).toBe(false)
})

test('turned on, the mode decides', () => {
	const drawn = renderer()
	usePerformance().setPerformanceMode('balanced', drawn)
	expect(drawn.shadowMap.enabled).toBe(true)
	usePerformance().setPerformanceMode('low', drawn)
	expect(drawn.shadowMap.enabled).toBe(false)
})
