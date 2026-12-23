const { createCanvasPress } = require('../../../src/utils/canvasPress.js')

const at = (clientX, clientY, more = {}) => ({ clientX, clientY, pointerType: 'mouse', ...more })

describe('a click on the canvas', () => {
	test('that ends where it was pressed is a click', () => {
		const press = createCanvasPress()
		press.down(at(100, 100))
		press.move(at(102, 101))
		expect(press.endedDrag(at(102, 101))).toBe(false)
	})

	test('released away from its press ends a drag', () => {
		const press = createCanvasPress()
		press.down(at(100, 100))
		expect(press.endedDrag(at(160, 100))).toBe(true)
	})

	test('that comes back to where it was pressed still ended a drag', () => {
		const press = createCanvasPress()
		press.down(at(100, 100))
		press.move(at(180, 100))
		press.move(at(101, 100))
		expect(press.endedDrag(at(100, 100))).toBe(true)
	})

	test('of a finger may wander further than one of a mouse', () => {
		const press = createCanvasPress()
		press.down(at(100, 100, { pointerType: 'touch' }))
		expect(press.endedDrag(at(109, 100, { pointerType: 'touch' }))).toBe(false)
		press.down(at(100, 100))
		expect(press.endedDrag(at(109, 100))).toBe(true)
	})

	test('is a finger\'s if its press was: not every browser says so of the click', () => {
		const press = createCanvasPress()
		expect(press.byTouch()).toBe(false)
		press.down(at(100, 100, { pointerType: 'touch' }))
		press.endedDrag(at(100, 100, { pointerType: undefined }))
		expect(press.byTouch()).toBe(true)
		press.down(at(100, 100))
		expect(press.byTouch()).toBe(false)
	})

	test('with no press known, and the one after a drag, are clicks', () => {
		const press = createCanvasPress()
		expect(press.endedDrag(at(5, 5))).toBe(false)
		press.down(at(100, 100))
		expect(press.endedDrag(at(200, 100))).toBe(true)
		expect(press.endedDrag(at(200, 100))).toBe(false)
	})
})
