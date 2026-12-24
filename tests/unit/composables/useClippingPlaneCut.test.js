/**
 * The cross-section tells picking where its cut is: the renderer's planes while it is on,
 * none while it is off or once it is gone.
 */
import { Box3, Scene, Vector3 } from 'three'
import { useClippingPlane } from '../../../src/composables/useClippingPlane.js'
import { cutPlanes, setCutPlanes } from '../../../src/utils/cutPlanes.js'

afterEach(() => setCutPlanes(null))

test('picking reads the cut the renderer draws, and none once the cross-section is gone', () => {
	const renderer = { clippingPlanes: [], localClippingEnabled: false }
	const clip = useClippingPlane()
	clip.init(renderer, new Scene())
	expect(cutPlanes()).toEqual([])

	clip.toggle()
	expect(cutPlanes()).toHaveLength(1)
	expect(cutPlanes()[0]).toBe(renderer.clippingPlanes[0])

	clip.toggle()
	expect(cutPlanes()).toEqual([])

	clip.toggle()
	clip.dispose()
	expect(cutPlanes()).toEqual([])
})

test('a cross-section gone after another was made leaves the other\'s cut', () => {
	const old = useClippingPlane()
	old.init({ clippingPlanes: [] }, new Scene())
	const renderer = { clippingPlanes: [] }
	const now = useClippingPlane()
	now.init(renderer, new Scene())
	now.toggle()
	old.dispose()
	expect(cutPlanes()).toHaveLength(1)
})

test.each(['plane', 'box'])('a cut that is on follows new bounds, its slider where it was (%s)', (mode) => {
	const renderer = { clippingPlanes: [] }
	const clip = useClippingPlane()
	clip.init(renderer, new Scene())
	const cube = (size) => new Box3(new Vector3(0, 0, 0), new Vector3(size, size, size))
	clip.updateBounds(cube(10))
	clip.setMode(mode)
	clip.toggle()
	clip.setPosition(0)
	clip.setBoxOffset('yMin', 0.5)
	const heightOfCut = () => -renderer.clippingPlanes.find((plane) => plane.normal.y > 0).constant
	expect(heightOfCut()).toBeCloseTo(5, 0)

	clip.updateBounds(cube(100))
	expect(heightOfCut()).toBeGreaterThan(45)
})
