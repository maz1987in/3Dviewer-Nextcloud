import { freePlace } from '../../../src/utils/freePlace.js'

const box = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height })
const room = box(0, 114, 1440, 686)
const message = box(1108, 114, 320, 60)
const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const at = ({ x, y }) => box(message.left + x, message.top + y, 320, 60)

it('stays where it is when nothing is there', () => {
	expect(freePlace(message, [box(20, 120, 320, 400)], room)).toEqual({ x: 0, y: 0, covers: 0 })
})

it('goes beside a panel that takes the whole height', () => {
	const panel = box(1104, 122, 320, 678)
	expect(freePlace(message, [panel], room)).toEqual({ x: 1104 - 12 - 320 - 1108, y: 0, covers: 0 })
})

it('goes under a bar rather than far along beside it', () => {
	const panel = box(1104, 122, 320, 678)
	const bar = box(590, 110, 498, 46)
	const place = freePlace(message, [panel, bar], room)
	expect(place).toEqual({ x: 1104 - 12 - 320 - 1108, y: 156 + 12 - 114, covers: 0 })
	expect([panel, bar].some((taken) => overlap(at(place), taken))).toBe(false)
})

it('finds the gap between cards at both sides', () => {
	const taken = [box(1104, 122, 320, 678), box(768, 122, 320, 678), box(320, 124, 320, 676)]
	// 640 to 768 is too narrow for it, and so is the rest of the window: it covers the least it can
	const place = freePlace(message, taken, room)
	expect(place.covers).toBeGreaterThan(0)
	expect(at(place).left).toBeGreaterThanOrEqual(0)
	expect(at(place).right).toBeLessThanOrEqual(1440)

	const lower = [taken[0], box(768, 122, 320, 300), taken[2]]
	expect(lower.some((card) => overlap(at(freePlace(message, lower, room)), card))).toBe(false)
})

it('goes the other way right to left, where the panel is at the left', () => {
	const mirrored = box(12, 114, 320, 60)
	const panel = box(16, 122, 320, 678)
	expect(freePlace(mirrored, [panel], room)).toEqual({ x: 336 + 12 - 12, y: 0, covers: 0 })
})

it('stays put when the window has no room for it at all', () => {
	expect(freePlace(box(12, 114, 320, 60), [box(0, 114, 340, 400)], box(0, 114, 340, 400))).toEqual({ x: 0, y: 0, covers: 320 * 60 })
})
