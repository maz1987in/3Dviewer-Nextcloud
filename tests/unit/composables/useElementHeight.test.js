/**
 * The height an element is drawn at, for what is placed beside it: the comparison's table
 * under a row of buttons that wraps, and Print check above the performance panel.
 */
import { effectScope, nextTick, ref } from 'vue'
import { useElementHeight } from '../../../src/composables/useElementHeight.js'

const element = (offsetHeight) => ({ offsetHeight })
let observers

beforeEach(() => {
	observers = []
	global.ResizeObserver = class {
		constructor(callback) {
			this.resized = callback
			this.observe = jest.fn()
			this.disconnect = jest.fn()
			observers.push(this)
		}
	}
})
afterEach(() => { delete global.ResizeObserver })

test('follows the element from its arrival, through its changes, to its going', async () => {
	const target = ref(null)
	const height = effectScope().run(() => useElementHeight(target))
	expect(height.value).toBe(0)

	const bar = element(46)
	target.value = bar
	await nextTick()
	expect(height.value).toBe(46)

	// Its buttons wrap
	bar.offsetHeight = 82
	observers[0].resized()
	expect(height.value).toBe(82)

	target.value = null
	await nextTick()
	expect(height.value).toBe(0)
	expect(observers[0].disconnect).toHaveBeenCalled()
})

test('stops watching with the component', async () => {
	const scope = effectScope()
	const target = ref(element(10))
	scope.run(() => useElementHeight(target))
	await nextTick()
	scope.stop()
	expect(observers).toHaveLength(1)
	expect(observers[0].disconnect).toHaveBeenCalled()
})

test('still measures once where the browser cannot watch sizes', async () => {
	delete global.ResizeObserver
	const target = ref(null)
	const height = effectScope().run(() => useElementHeight(target))
	target.value = element(30)
	await nextTick()
	expect(height.value).toBe(30)
})
