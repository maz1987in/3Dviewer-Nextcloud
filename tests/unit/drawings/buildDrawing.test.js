/**
 * A drawing as a three.js model: its layers, its colours on any background, and how the
 * viewer tells it from a model in space.
 */
import * as THREE from 'three'
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { curvesOf } from '../../../src/drawings/curveCentres.js'
import { drawingOf, isFlatDrawing } from '../../../src/drawings/drawing.js'
import { legibleColor, luminanceOf } from '../../../src/drawings/legibleColor.js'

const square = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
const content = (over = {}) => ({
	primitives: [
		{ type: 'POLYLINE', layer: 'CUT', color: 0xffffff, vertices: square },
		{ type: 'POLYLINE', layer: 'CUT', color: 0xff0000, vertices: [[2, 2], [8, 8]] },
		{ type: 'TRIANGLE', layer: 'FILL', color: 0xffff00, vertices: [[0, 0], [10, 0], [10, 10]] },
		{ type: 'POINT', layer: 'OFF', color: 0x00ff00, vertices: [[5, 5]] },
	],
	flat: true,
	layers: new Map([['CUT', true], ['FILL', true], ['OFF', false]]),
	unit: 1,
	...over,
})
/** What an object is drawn in on this background. */
function drawnOn(object, background) {
	object.onBeforeRender({}, { background }, null, object.geometry, object.material)
	return object.material.color.getHex()
}

test('a group per layer, an object per colour, and a layer that is off is hidden', () => {
	const root = buildDrawing(content())

	expect(root.children.map(({ name, visible, children }) => [name, visible, children.length]))
		.toEqual([['CUT', true, 2], ['FILL', true, 1], ['OFF', false, 1]])
	expect(drawingOf(root)).toEqual({ flat: true, unit: 1, layers: 3, segments: 5 })
	expect(isFlatDrawing(root)).toBe(true)
})

test('it stands upright, centred, with every side of the square', () => {
	const root = buildDrawing(content())
	const lines = root.children[0].children[0]

	expect(lines.isLineSegments).toBe(true)
	expect(lines.geometry.attributes.position.count).toBe(8)
	const box = new THREE.Box3().setFromObject(root)
	expect(box.min.toArray()).toEqual([-5, -5, 0])
	expect(box.max.toArray()).toEqual([5, 5, 0])
})

test('coordinates in the millions keep their millimetres', () => {
	const far = (x, y) => [5432100 + x, 6543200 + y]
	const root = buildDrawing(content({ primitives: [{ type: 'POLYLINE', layer: '0', color: 1, vertices: [far(0, 0), far(0.001, 0), far(1, 1)] }] }))
	const { array } = root.children[0].children[0].geometry.attributes.position

	expect(array[3] - array[0]).toBeCloseTo(0.001, 6)
})

test('a model in space is turned from Z up and lit; a drawing writes no depth', () => {
	const space = buildDrawing(content({
		flat: false,
		primitives: [{ type: 'TRIANGLE', layer: '0', color: 0xffffff, vertices: [[0, 0, 0], [1, 0, 0], [0, 0, 5]] }],
	}))
	const size = new THREE.Box3().setFromObject(space).getSize(new THREE.Vector3())

	expect(size.y).toBeCloseTo(5)
	expect(space.children[0].children[0].material.isMeshStandardMaterial).toBe(true)
	expect(isFlatDrawing(space)).toBe(false)
	expect(buildDrawing(content()).children[1].children[0].material.depthWrite).toBe(false)
})

test('plain lines are black on a light background and white on a dark one', () => {
	const lines = buildDrawing(content()).children[0].children[0]

	expect(drawnOn(lines, new THREE.Color(0xffffff))).toBe(0x000000)
	expect(drawnOn(lines, new THREE.Color(0x181818))).toBe(0xffffff)
	expect(drawnOn(lines, null)).toBe(0x808080)
})

test('a render mode\'s own material is left alone', () => {
	const lines = buildDrawing(content()).children[0].children[0]
	const clay = new THREE.LineBasicMaterial({ color: 0x123456 })
	const before = lines.material.color.getHex()

	lines.onBeforeRender({}, { background: new THREE.Color(0xffffff) }, null, lines.geometry, clay)

	expect(clay.color.getHex()).toBe(0x123456)
	expect(lines.material.color.getHex()).toBe(before)
})

describe('legibleColor', () => {
	const contrast = (color, background) => {
		const [a, b] = [luminanceOf(color), background].sort((x, y) => y - x)
		return (a + 0.05) / (b + 0.05)
	}

	test('keeps a colour that can be seen', () => {
		expect(legibleColor(0xff0000, 1).getHex()).toBe(0xff0000)
	})

	test.each([[0xffff00, 1], [0x00ffff, 1], [0x0000ff, 0.009], [0x00007f, 0.009]])('%s on %s is moved until it can be seen, in its own hue', (rgb, background) => {
		const found = legibleColor(rgb, background)

		expect(found.getHex()).not.toBe(rgb)
		expect(contrast(found, background)).toBeGreaterThanOrEqual(2.1)
		expect(found.getHSL({}).h).toBeCloseTo(new THREE.Color(rgb).getHSL({}).h, 2)
	})
})

test('no other model is a drawing', () => {
	expect(drawingOf(new THREE.Group())).toBeNull()
	expect(drawingOf(null)).toBeNull()
})

test('the centres of its circles and arcs are kept beside their lines, where the lines are', () => {
	const ring = (cx, cy, r) => Array.from({ length: 73 }, (_, i) => [cx + r * Math.cos(i * Math.PI / 36), cy + r * Math.sin(i * Math.PI / 36)])
	const root = buildDrawing(content({
		primitives: [
			{ type: 'POLYLINE', layer: 'CUT', color: 0xffffff, vertices: square },
			{ type: 'POLYLINE', layer: 'HOLES', color: 0xffffff, vertices: ring(2, 3, 1) },
			{ type: 'POLYLINE', layer: 'HOLES', color: 0xffffff, vertices: ring(8, 3, 1) },
		],
		layers: new Map(),
	}))
	const [cut, holes] = root.children.map((layer) => layer.children[0])
	expect(curvesOf(cut)).toBeNull()
	// Centred on the middle of the square, as the lines are
	const { centres, inner } = curvesOf(holes)
	expect([...centres].map((value) => Math.round(value * 1e4) / 1e4)).toEqual([-3, -2, 0, 3, -2, 0])
	// Two closed circles: every vertex of theirs is inside a curve
	expect(inner).toHaveLength(holes.geometry.attributes.position.count)
	expect(inner.every((flag) => flag === 1)).toBe(true)
	// Not in userData, which an export writes and a clone copies as JSON
	expect(JSON.stringify(holes.userData)).not.toMatch(/entres/)
})
