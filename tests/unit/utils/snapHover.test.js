/**
 * When the marker under the pointer is looked for: once a frame at most, once the pointer
 * rests where a look takes long, and never for a finger or while the model is turned.
 */
import { createSnapHover } from '../../../src/utils/snapHover.js'

let canvas, clock, cost, hover, preview, clear, blocked
const move = (more = {}) => canvas.dispatchEvent(Object.assign(new MouseEvent('pointermove', { clientX: 5, clientY: 6, ...more }), { pointerType: more.pointerType ?? 'mouse' }))
const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { key: 'Shift' }))

beforeEach(() => {
	jest.useFakeTimers()
	canvas = document.createElement('canvas')
	clock = 0
	cost = 1
	blocked = false
	preview = jest.fn(() => { clock += cost })
	clear = jest.fn()
	hover = createSnapHover({ canvas, preview, clear, blocked: () => blocked, now: () => clock })
})
afterEach(() => {
	hover.dispose()
	jest.useRealTimers()
})

test('looks once a frame, where the pointer is then', () => {
	move()
	move({ clientX: 50 })
	expect(preview).not.toHaveBeenCalled()
	jest.advanceTimersByTime(20)
	expect(preview).toHaveBeenCalledTimes(1)
	expect(preview.mock.calls[0][0]).toMatchObject({ clientX: 50, clientY: 6, target: canvas, shiftKey: false })
})

test('waits for the pointer to rest where a look takes long, and shows no old place meanwhile', () => {
	cost = 20
	move()
	jest.advanceTimersByTime(20)
	clear.mockClear()
	for (let i = 0; i < 10; i++) {
		move({ clientX: i })
		jest.advanceTimersByTime(50)
	}
	expect(preview).toHaveBeenCalledTimes(1)
	expect(clear).toHaveBeenCalled()
	jest.advanceTimersByTime(200)
	expect(preview).toHaveBeenCalledTimes(2)
	expect(preview.mock.calls[1][0].clientX).toBe(9)
})

test('nothing for a finger, for a drag, or while a click is for something else', () => {
	move({ pointerType: 'touch' })
	move({ buttons: 1 })
	blocked = true
	move()
	jest.advanceTimersByTime(500)
	expect(preview).not.toHaveBeenCalled()
})

test('is cleared as the pointer leaves, and not looked for after', () => {
	move()
	canvas.dispatchEvent(new MouseEvent('pointerleave'))
	jest.advanceTimersByTime(500)
	expect(clear).toHaveBeenCalled()
	expect(preview).not.toHaveBeenCalled()
	key('keydown')
	jest.advanceTimersByTime(500)
	expect(preview).not.toHaveBeenCalled()
})

test('pressing and letting go of Shift counts though the pointer rests', () => {
	move()
	jest.advanceTimersByTime(20)
	key('keydown')
	jest.advanceTimersByTime(20)
	expect(preview.mock.calls[1][0]).toMatchObject({ clientX: 5, shiftKey: true })
	key('keyup')
	jest.advanceTimersByTime(20)
	expect(preview.mock.calls[2][0]).toMatchObject({ clientX: 5, shiftKey: false })
})

test('hears nothing more once disposed', () => {
	hover.dispose()
	move()
	key('keydown')
	jest.advanceTimersByTime(500)
	expect(preview).not.toHaveBeenCalled()
})
