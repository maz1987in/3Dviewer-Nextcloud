/**
 * A touch hold on a Parts row starts choosing several: a finger kept down and still for
 * half a second. A mouse or pen is not held (they have Ctrl and Shift), a finger that moves
 * is scrolling, and the click the browser sends after a hold must not undo it.
 */
import { useLongPress } from '../../../src/composables/useLongPress.js'

const touch = (x = 0, y = 0) => ({ pointerType: 'touch', clientX: x, clientY: y })

let onPress
let press

beforeEach(() => {
	jest.useFakeTimers()
	onPress = jest.fn()
	press = useLongPress({ onPress })
})

afterEach(() => {
	jest.useRealTimers()
})

test('a finger held still for half a second presses, with what it was held on', () => {
	press.down(touch(), 'row-3')
	jest.advanceTimersByTime(499)
	expect(onPress).not.toHaveBeenCalled()
	jest.advanceTimersByTime(1)
	expect(onPress).toHaveBeenCalledWith('row-3')
})

test('a mouse or a pen held down does not', () => {
	press.down({ pointerType: 'mouse', clientX: 0, clientY: 0 }, 'row-3')
	press.down({ pointerType: 'pen', clientX: 0, clientY: 0 }, 'row-3')
	jest.advanceTimersByTime(1000)
	expect(onPress).not.toHaveBeenCalled()
})

test('a finger that moves is scrolling, but one that trembles is still held', () => {
	press.down(touch(10, 10), 'row-3')
	press.move(touch(16, 17))
	jest.advanceTimersByTime(500)
	expect(onPress).toHaveBeenCalledTimes(1)

	press.down(touch(10, 10), 'row-4')
	press.move(touch(10, 21))
	jest.advanceTimersByTime(1000)
	expect(onPress).toHaveBeenCalledTimes(1)
})

test('a finger lifted, or a press the browser takes over, does not', () => {
	press.down(touch(), 'row-3')
	jest.advanceTimersByTime(300)
	press.cancel()
	jest.advanceTimersByTime(1000)
	expect(onPress).not.toHaveBeenCalled()
})

// The page can be busy drawing while the finger is down, and hears of it lifting before its
// own timer has had a turn: how long the finger was down is in the events' times
test('a finger held long enough on a busy page presses as it lifts, and one held less does not', () => {
	press.down({ ...touch(), timeStamp: 1000 }, 'row-3')
	press.up({ ...touch(), timeStamp: 1650 })
	expect(onPress).toHaveBeenCalledWith('row-3')
	expect(press.held()).toBe(false)
	expect(press.takeClick()).toBe(true)

	press.down({ ...touch(), timeStamp: 3000 }, 'row-4')
	press.up({ ...touch(), timeStamp: 3300 })
	jest.advanceTimersByTime(1000)
	expect(press.takeClick()).toBe(false)

	// One that scrolled, however long it was down
	press.down({ ...touch(), timeStamp: 5000 }, 'row-5')
	press.move(touch(0, 40))
	press.up({ ...touch(0, 40), timeStamp: 6000 })
	expect(onPress).toHaveBeenCalledTimes(1)
})

test('a hold already heard is not heard again as the finger lifts', () => {
	press.down({ ...touch(), timeStamp: 1000 }, 'row-3')
	jest.advanceTimersByTime(500)
	press.up({ ...touch(), timeStamp: 1650 })
	expect(onPress).toHaveBeenCalledTimes(1)
	expect(press.takeClick()).toBe(true)
})

test('the click a hold leaves behind is taken once, and only after a hold', () => {
	press.down(touch(), 'row-3')
	press.cancel()
	expect(press.takeClick()).toBe(false)

	press.down(touch(), 'row-3')
	jest.advanceTimersByTime(500)
	press.cancel()
	expect(press.held()).toBe(false)
	expect(press.takeClick()).toBe(true)
	expect(press.takeClick()).toBe(false)
})

test('a new touch forgets a click the last hold left, when none came', () => {
	press.down(touch(), 'row-3')
	jest.advanceTimersByTime(500)
	press.down(touch(), 'row-4')
	expect(press.takeClick()).toBe(false)
})

test('a hold the browser calls first, with its own menu, presses at once, and once', () => {
	// Android Chrome sends contextmenu at about 400 ms and then no click
	press.down(touch(), 'row-3')
	jest.advanceTimersByTime(400)
	press.now()
	expect(onPress).toHaveBeenCalledWith('row-3')
	jest.advanceTimersByTime(1000)
	press.now()
	expect(onPress).toHaveBeenCalledTimes(1)

	// Nothing pending: nothing happens
	press.cancel()
	press.now()
	expect(onPress).toHaveBeenCalledTimes(1)
})

test('says while a hold is under way, so its menu can be stopped', () => {
	expect(press.held()).toBe(false)
	press.down(touch(), 'row-3')
	expect(press.held()).toBe(true)
	jest.advanceTimersByTime(500)
	expect(press.held()).toBe(true)
	press.cancel()
	expect(press.held()).toBe(false)
})
