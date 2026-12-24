/**
 * The diameter of a round hole or shaft, from one click on its wall or its rim, and its
 * centre as a point to measure from.
 */
const THREE = require('three')
const { useMeasurement, measurementNumbers } = require('../../../src/composables/useMeasurement.js')
const { clearRaycastCache } = require('../../../src/utils/modelScaleUtils.js')
const { plateWith, wallAlong } = require('../helpers/roundParts.js')

beforeAll(() => {
	window.HTMLCanvasElement.prototype.getContext = function getContext() {
		return {
			canvas: this,
			measureText: (text) => ({ width: String(text).length * 20 }),
			fillRect: () => {},
			clearRect: () => {},
			fillText: () => {},
			beginPath: () => {},
			rect: () => {},
			fill: () => {},
		}
	}
})
beforeEach(() => clearRaycastCache())

const SIZE = 800
const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: SIZE, height: SIZE }) }

function camera(from = [10, -25, 60], at = [0, 0, 0]) {
	const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 5000)
	cam.position.set(...from)
	cam.up.set(0, 1, 0.01)
	cam.lookAt(...at)
	cam.updateMatrixWorld(true)
	return cam
}
function clickAt(point, cam, right = 0, down = 0) {
	const at = new THREE.Vector3(...point).project(cam)
	return { clientX: (at.x + 1) / 2 * SIZE + right, clientY: (1 - at.y) / 2 * SIZE + down, target: canvas }
}
function setup(...objects) {
	const scene = new THREE.Scene()
	scene.add(...objects)
	scene.updateMatrixWorld(true)
	const measurement = useMeasurement()
	measurement.init(scene)
	measurement.toggleMeasurement()
	measurement.setMode('diameter')
	/** What one click reads; null for nothing round */
	const read = (point, cam, right, down) => {
		const before = measurement.measurements.value.length
		measurement.handleClick(clickAt(point, cam, right, down), cam)
		return measurement.measurements.value[before] ?? null
	}
	return { scene, measurement, read, group: scene.getObjectByName('measurementGroup') }
}
const centreOf = ({ midpoint }) => [midpoint.x, midpoint.y, midpoint.z]
const close = (point, expected, digits = 4) => point.forEach((value, i) => expect(value).toBeCloseTo(expected[i], digits))

/** Up the far wall of the first hole of a plate, seen through its mouth */
const ON_WALL = [0.2, 4.98, 3]

describe('a round hole or shaft', () => {
	it.each([10, 48, 200])('gives a hole\'s diameter and centre, clicked on its wall, cut into %i sides', (sides) => {
		const m = setup(plateWith({ radius: 5, sides })).read(ON_WALL, camera())
		expect(m.type).toBe('diameter')
		expect(m.distance).toBeCloseTo(10, 4)
		expect(m.formatted).toBe('Ø 10.000 mm')
		// At the hole's mouth, so that two holes' centres are in one plane
		close(centreOf(m), [0, 0, 5])
	})

	it('gives the same clicked on its rim, or on the plate beside it', () => {
		const cam = camera()
		const { read } = setup(plateWith({ radius: 5, sides: 48 }))
		for (const down of [0, -4]) {
			const m = read([0, 5, 5], cam, 0, down)
			expect(m.distance).toBeCloseTo(10, 4)
			close(centreOf(m), [0, 0, 5])
		}
	})

	it('gives a shaft\'s, from outside', () => {
		const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 30, 32, 6), new THREE.MeshBasicMaterial())
		const m = setup(shaft).read([0, 2, 4], camera([0, 20, 60]))
		expect(m.distance).toBeCloseTo(8, 4)
		close(centreOf(m), [0, 15, 0])
	})

	it('gives the hole\'s where its mouth is rounded off, not the rounding\'s', () => {
		const profile = [new THREE.Vector2(5, 0)]
		for (let i = 0; i <= 9; i++) {
			const angle = i * Math.PI / 18
			profile.push(new THREE.Vector2(7 - 2 * Math.cos(angle), 8 + 2 * Math.sin(angle)))
		}
		profile.push(new THREE.Vector2(20, 10))
		const part = new THREE.Mesh(new THREE.LatheGeometry(profile, 60), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
		const m = setup(part).read([0, 6, -5], camera([0, 40, 25]))
		expect(m.distance).toBeCloseTo(10, 3)
	})

	it('gives the rim\'s where the wall leans in, and nothing on the wall', () => {
		const cam = camera([0, 60, 30])
		const cone = new THREE.Mesh(new THREE.CylinderGeometry(6, 10, 10, 48), new THREE.MeshBasicMaterial())
		const { read } = setup(cone)
		expect(read([0, 5, 6], cam).distance).toBeCloseTo(12, 4)
		expect(read([0, 0, 8], cam)).toBeNull()
	})

	it('gives a rounded corner\'s, a quarter of a circle', () => {
		const arc = Array.from({ length: 10 }, (_, i) => [10 + 5 * Math.cos(i * Math.PI / 18), 10 + 5 * Math.sin(i * Math.PI / 18)])
		const m = setup(wallAlong([[-15, -15], [15, -15], ...arc, [-15, 15]])).read([13.5, 13.5, 5], camera([50, 50, 30]))
		expect(m.distance).toBeCloseTo(10, 4)
	})

	it('gives a ball\'s, and not that of the band of it clicked', () => {
		const ball = new THREE.Mesh(new THREE.SphereGeometry(8, 24, 12), new THREE.MeshBasicMaterial())
		const m = setup(ball).read([1, 2, 7.6], camera([0, 20, 60]))
		expect(m.distance).toBeCloseTo(16, 4)
		close(centreOf(m), [0, 0, 0])
	})

	it('reads it where the part is drawn, moved, turned and scaled', () => {
		const part = plateWith({ radius: 5, sides: 48 })
		part.scale.setScalar(2)
		part.position.set(3, 1, 0)
		part.updateMatrixWorld(true)
		const m = setup(part).read([3.2, 10.96, 6], camera([13, -40, 90], [3, 1, 0]))
		expect(m.distance).toBeCloseTo(20, 4)
		close(centreOf(m), [3, 1, 10])
	})

	it('finds a large round face cut into very many triangles', () => {
		const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 30, 400, 400).toNonIndexed(), new THREE.MeshBasicMaterial())
		const m = setup(shaft).read([0, 2, 4], camera([0, 20, 60]))
		expect(m.distance).toBeCloseTo(8, 3)
		close(centreOf(m), [0, 15, 0], 3)
	})

	it('gives the end of a wall too finely cut to follow, wherever on it the click is', () => {
		// Two of one size in line, a gap between them: the end is that of the one clicked
		const shaft = (y) => {
			const mesh = new THREE.CylinderGeometry(10, 10, 40, 300, 300)
			return mesh.translate(0, y, 0)
		}
		const both = [shaft(0), shaft(41)].map((geometry) => geometry.toNonIndexed().getAttribute('position').array)
		const geometry = new THREE.BufferGeometry()
		geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from([...both[0], ...both[1]]), 3))
		const part = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
		part.rotation.set(0.3, 0, 0.2)
		part.updateMatrixWorld(true)
		const end = part.localToWorld(new THREE.Vector3(0, 20, 0)).toArray()
		for (const y of [16, 0, -16]) {
			const at = part.localToWorld(new THREE.Vector3(0, y, 10)).toArray()
			const m = setup(part).read(at, camera([0, 60, 90]))
			expect(m.distance).toBeCloseTo(20, 3)
			close(centreOf(m), end, 3)
		}
	})

	it.each([4, 6, 12])('gives a rounded corner\'s by each edge of its rim, its %i sides running into straight ones', (sides) => {
		const outline = [[15, 7], [-15, 7], [-15, -7], [15, -7]].flatMap(([x, y], corner) => Array.from({ length: sides + 1 }, (_, i) => {
			const angle = (corner + i / sides) * Math.PI / 2
			return [x + 5 * Math.cos(angle), y + 5 * Math.sin(angle)]
		}))
		// From above, where only the rim of the wall is seen
		const cam = camera([0, 0, 70])
		const { read } = setup(wallAlong(outline))
		const found = Array.from({ length: sides }, (_, i) => {
			const [[ax, ay], [bx, by]] = [outline[i], outline[i + 1]]
			return read([(ax + bx) / 2, (ay + by) / 2, 10], cam)?.distance.toFixed(3)
		})
		expect(found).toEqual(Array(sides).fill('10.000'))
		expect(read([0, 12, 10], cam)).toBeNull()
	})

	it.each([[30, 60], [45, 32], [60, 48], [30, 12]])('gives the rims\' of a chamfer that leans %i degrees, cut into %i sides', (lean, sides) => {
		const top = 10 + 2 / Math.tan(lean * Math.PI / 180)
		const profile = [[0, -10], [10, -10], [10, 10], [8, top], [0, top]].map(([x, y]) => new THREE.Vector2(x, y))
		const part = new THREE.Mesh(new THREE.LatheGeometry(profile, sides), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
		const cam = camera([0, 60, 40])
		const { read } = setup(part)
		// From beside each rim, on the flat, on the lean, and on the wall
		for (const [down, y, diameter] of [[-4, top, 16], [2, top, 16], [-2, 10, 20], [4, 10, 20]]) {
			const m = read([0, y, diameter / 2], cam, 0, down)
			expect(m?.distance).toBeCloseTo(diameter, 3)
			close(centreOf(m), [0, y, 0], 3)
		}
	})

	it('gives none for a line between two bands of a rounded edge, which is only where it was cut', () => {
		const profile = [[0, 0], [6, 0], [8, -0.7], [9.3, -1.9], [10, -4], [10, -20]].map(([x, y]) => new THREE.Vector2(x, y))
		const part = new THREE.Mesh(new THREE.LatheGeometry(profile, 48), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
		const { read } = setup(part)
		for (const { x, y } of profile.slice(2, 4)) {
			expect(read([0, y, x], camera([0, 50, 50]))).toBeNull()
		}
	})

	it.each([[11, 5], [12, 5], [12, 2], [14, 5], [14, 2]])('gives a hole\'s in a file that keeps %i bits of each number, of a radius of %i', (bits, radius) => {
		const part = plateWith({ radius, sides: 48 })
		const position = part.geometry.getAttribute('position')
		// As Draco does: whole steps from the least number, as many as the bits count over 100
		const step = 100 / (2 ** bits - 1)
		for (let i = 0; i < position.array.length; i++) {
			position.array[i] = -50 + Math.round((position.array[i] + 50) / step) * step
		}
		const { read } = setup(part)
		for (const at of [[0, radius, 5], [0.05 * radius, radius * 0.99, 5 - radius / 3]]) {
			const m = read(at, camera())
			expect(Math.abs(m?.distance - 2 * radius)).toBeLessThan(step)
			close(centreOf(m), [0, 0, 5], 1)
		}
	})
})

describe('nothing round', () => {
	it.each([
		['a flat face', () => setup(plateWith({ radius: 5, sides: 48 })).read([10, 8, 5], camera())],
		['a straight edge', () => setup(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial())).read([10, 0, 10], camera([20, 0, 60]))],
		['a hexagon socket', () => setup(plateWith({ radius: 5, sides: 6 })).read([0.2, 4.3, 3], camera())],
		['its rim', () => setup(plateWith({ radius: 5, sides: 6 })).read([0, 4.33, 5], camera())],
		['the flat side of a slot', () => {
			const end = (x, from) => Array.from({ length: 19 }, (_, i) => [x + 4 * Math.cos(from + i * Math.PI / 18), 4 * Math.sin(from + i * Math.PI / 18)])
			return setup(wallAlong([...end(20, -Math.PI / 2), ...end(-20, Math.PI / 2)])).read([0, -4, 5], camera([0, -60, 20]))
		}],
	])('records nothing for %s, and says so', (_name, read) => {
		expect(read()).toBeNull()
	})

	it('says so until the next click finds something, or the mode changes', () => {
		const cam = camera()
		const { measurement, read } = setup(plateWith({ radius: 5, sides: 48 }))
		expect(measurement.roundMissed.value).toBe(false)
		read([10, 8, 5], cam)
		expect(measurement.roundMissed.value).toBe(true)
		read(ON_WALL, cam)
		expect(measurement.roundMissed.value).toBe(false)
		read([10, 8, 5], cam)
		measurement.setMode('distance')
		expect(measurement.roundMissed.value).toBe(false)
	})
})

describe('a diameter measured', () => {
	it('gives its centre as a point: from hole to hole', () => {
		const cam = camera([15, -40, 90], [15, 0, 0])
		const { measurement, read } = setup(plateWith({ radius: 5, sides: 48 }, { radius: 3, sides: 24 }))
		read(ON_WALL, cam)
		expect(read([30.1, 2.95, 4], cam).distance).toBeCloseTo(6, 4)
		measurement.setMode('distance')
		measurement.handleClick(clickAt([0, 0, 5], cam, 5, -4), cam)
		measurement.handleClick(clickAt([30, 0, 5], cam, -5, 4), cam)
		expect(measurement.measurements.value[2].distance).toBeCloseTo(30, 4)
	})

	it('follows the model, scaled with it, and the unit', () => {
		const { scene, measurement, read, group } = setup(plateWith({ radius: 5, sides: 48 }))
		const root = scene.children.find((child) => child.isMesh)
		measurement.followModel(() => root)
		const m = read(ON_WALL, camera())
		root.position.set(100, 0, 0)
		root.scale.setScalar(2)
		root.updateMatrixWorld(true)
		measurement.follow()
		expect(m.distance).toBeCloseTo(20, 3)
		close(centreOf(m), [100, 0, 10], 3)
		const ring = group.children.find((object) => object.name.startsWith('measurementRing'))
		ring.geometry.computeBoundingBox()
		const box = ring.geometry.boundingBox.clone().translate(ring.position)
		expect(box.min.x).toBeCloseTo(90, 2)
		expect(box.max.x).toBeCloseTo(110, 2)
		measurement.setUnit('centimeters')
		expect(m.formatted).toBe('Ø 2.000 cm')
	})

	it('is numbered among diameters, and leaves nothing in the scene when deleted', () => {
		const { measurement, read, group } = setup(plateWith({ radius: 5, sides: 48 }))
		const cam = camera()
		const added = jest.fn()
		measurement.setNoteHooks({ added })
		const [one, two] = [read(ON_WALL, cam), read(ON_WALL, cam)]
		expect(added).toHaveBeenCalledTimes(2)
		expect([...measurementNumbers([{ id: 'a' }, one, two]).values()]).toEqual([1, 1, 2])
		measurement.deleteMeasurement(one.id)
		measurement.deleteMeasurement(two.id)
		expect(group.children).toHaveLength(0)
	})

	it('is drawn from three points on the circle, as a note or a file has them', () => {
		const { measurement } = setup(plateWith({ radius: 5, sides: 48 }))
		const m = measurement.addMeasurement('diameter', [[5, 0, 5], [-5, 0, 5], [0, 5, 5]].map((p) => new THREE.Vector3(...p)), { silent: true, meta: { noteId: 4 } })
		expect(m.distance).toBe(10)
		close(centreOf(m), [0, 0, 5])
	})
})

it('reads a drawing\'s circle, clicked on its line', () => {
	const coords = []
	for (let i = 0; i < 72; i++) {
		coords.push(...[i, i + 1].flatMap((k) => [2 + 6 * Math.cos(k * Math.PI / 36), 6 * Math.sin(k * Math.PI / 36), 0]))
	}
	// A line of the drawing that ends on the circle, where an end would win
	coords.push(8, 0, 0, 20, 0, 0)
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3))
	const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial())
	lines.userData.tdvDrawn = 'POLYLINE'
	const cam = camera([0, 0, 60])
	const { read, measurement } = setup(lines)
	const m = read([2 + 6 * Math.cos(0.05), 6 * Math.sin(0.05), 0], cam)
	expect(m.distance).toBeCloseTo(12, 4)
	close(centreOf(m), [2, 0, 0])
	expect(read([15, 0, 0], cam)).toBeNull()
	expect(measurement.roundMissed.value).toBe(true)
})
