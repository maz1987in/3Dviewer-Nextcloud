/**
 * @jest-environment node
 */
/**
 * A Rhino model opens as Rhino shows it, from files rhino3dm writes and the loader's own
 * worker reads: in the colours of its layers and objects, without what its author hid, and
 * with the blocks inside its blocks.
 */
import fs from 'node:fs'
import path from 'node:path'
import { Box3, Loader, SRGBColorSpace } from 'three'
import { RhinoLoader } from '../../../src/loaders/rhinoLoader.js'
import { rhinoLayersOf } from '../../../src/utils/partsTree.js'
import { addLayer, attributes, cube, decode, getRhino } from '../helpers/rhinoFile.js'

const fixture = (name) => fs.readFileSync(path.resolve(process.cwd(), 'tests/fixtures', name))

let rhino
let doc

beforeAll(async () => {
	rhino = await getRhino()
})

beforeEach(() => {
	doc = new rhino.File3dm()
})

/**
 * @param {Uint8Array} [bytes] - A .3dm; the test's own document unless given
 * @param {function(object): void} [change] - Changes what the worker sends
 * @return {object} The model the loader builds of it
 */
function build(bytes = doc.toByteArray(), change = () => {}) {
	const { data } = decode(rhino, bytes)
	change(data)
	const root = new RhinoLoader()._createGeometry(data)
	root.updateMatrixWorld(true)
	return root
}

const colour = (node) => node.material.color.getHexString(SRGBColorSpace)
const named = (root, name) => {
	const found = []
	root.traverse((node) => node.name === name && found.push(node))
	return found
}
/** The lowest X of each node of a name */
const startsAt = (root, name) => named(root, name).map((node) => Math.round(new Box3().setFromObject(node).min.x * 1000) / 1000)

/**
 * @param {string} name - The block's name
 * @param {Array<[object, object]>} contents - Each object in it, and its attributes
 * @return {object} Its definition
 */
function addBlock(name, contents) {
	const at = doc.instanceDefinitions().add(name, '', '', '', [0, 0, 0], contents.map(([geometry]) => geometry), contents.map(([, given]) => given))
	return doc.instanceDefinitions().get(at)
}

const reference = (definition, x) => new rhino.InstanceReference(definition.id, rhino.Transform.translationXYZ(x, 0, 0))

describe('what the author hid', () => {
	const hidden = () => ({ mode: rhino.ObjectMode.Hidden })

	test('a hidden object is hidden, a locked one is not', () => {
		doc.objects().add(cube(rhino), attributes(rhino, { name: 'shown' }))
		doc.objects().add(cube(rhino), attributes(rhino, { name: 'hidden', ...hidden() }))
		doc.objects().add(cube(rhino), attributes(rhino, { name: 'locked', mode: rhino.ObjectMode.Locked }))

		const root = build()

		expect(['shown', 'hidden', 'locked'].map((name) => named(root, name)[0].visible)).toEqual([true, false, true])
	})

	test('a hidden block instance is hidden, with what is in it', () => {
		const chair = addBlock('Chair', [[cube(rhino), attributes(rhino, { name: 'seat' })]])
		doc.objects().addInstanceObject(reference(chair, 0), attributes(rhino, { name: 'here' }))
		doc.objects().addInstanceObject(reference(chair, 5), attributes(rhino, { name: 'away', ...hidden() }))

		const root = build()

		expect(named(root, 'here')[0].visible).toBe(true)
		expect(named(root, 'away')[0].visible).toBe(false)
		expect(named(root, 'seat').every((seat) => seat.visible)).toBe(true)
	})

	test('a file with nothing but hidden objects shows them rather than nothing', () => {
		doc.objects().add(cube(rhino), attributes(rhino, { name: 'hidden', ...hidden() }))

		expect(named(build(), 'hidden')[0].visible).toBe(true)
	})
})

describe('blocks inside blocks', () => {
	test('each car has its wheel, and none is left on its own', () => {
		const wheel = addBlock('Wheel', [[cube(rhino), attributes(rhino, { name: 'tyre' })]])
		const car = addBlock('Car', [
			[cube(rhino), attributes(rhino, { name: 'body' })],
			[reference(wheel, 5), attributes(rhino, { name: 'wheel' })],
		])
		doc.objects().addInstanceObject(reference(car, 100), attributes(rhino, { name: 'first car' }))
		doc.objects().addInstanceObject(reference(car, 200), attributes(rhino, { name: 'second car' }))

		const root = build()

		expect(root.children.map((node) => node.name)).toEqual(['first car', 'second car'])
		expect(startsAt(root, 'tyre')).toEqual([105, 205])
		expect(startsAt(root, 'body')).toEqual([100, 200])
		const wheels = named(root, 'wheel')
		expect(wheels.map((node) => node.userData.objectType)).toEqual(['InstanceReference', 'InstanceReference'])
		expect(new Set(named(root, 'tyre').map((node) => node.geometry)).size).toBe(1)
		// Counted once a car, as Rhino counts what a layer holds
		expect(rhinoLayersOf(root).flatMap(({ nodes }) => nodes)).not.toContain(wheels[0])
	})

	test('three deep, each placed by all it is in', () => {
		const bolt = addBlock('Bolt', [[cube(rhino), attributes(rhino, { name: 'head' })]])
		const wheel = addBlock('Wheel', [[reference(bolt, 1), attributes(rhino)], [reference(bolt, 2), attributes(rhino)]])
		const car = addBlock('Car', [[reference(wheel, 10), attributes(rhino)]])
		doc.objects().addInstanceObject(reference(car, 100), attributes(rhino))

		expect(startsAt(build(), 'head')).toEqual([111, 112])
	})

	test('a block that holds itself does not hang the loader', () => {
		const wheel = addBlock('Wheel', [[cube(rhino), attributes(rhino, { name: 'tyre' })]])
		const car = addBlock('Car', [[cube(rhino), attributes(rhino, { name: 'body' })], [reference(wheel, 5), attributes(rhino)]])
		doc.objects().addInstanceObject(reference(car, 100), attributes(rhino))

		// rhino3dm writes no such file: the wheel in the car becomes another car
		const root = build(undefined, (data) => {
			const inner = data.objects.find((object) => object.objectType === 'InstanceReference' && object.attributes.isInstanceDefinitionObject)
			inner.geometry.parentIdefId = car.id
		})

		expect(startsAt(root, 'body')).toEqual([100])
	})
})
