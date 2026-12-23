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

describe('colours', () => {
	test('a surface with no render material has the colour of its layer, or its own', () => {
		const walls = addLayer(rhino, doc, 'Walls', [200, 0, 0])
		doc.objects().add(cube(rhino), attributes(rhino, { name: 'wall', layerIndex: walls }))
		doc.objects().add(cube(rhino), attributes(rhino, { name: 'other wall', layerIndex: walls }))
		doc.objects().add(cube(rhino), attributes(rhino, { name: 'green', layerIndex: walls, colorSource: rhino.ObjectColorSource.ColorFromObject, objectColor: { r: 0, g: 180, b: 0, a: 255 } }))

		const root = build()

		const [wall] = named(root, 'wall')
		expect(colour(wall)).toBe('c80000')
		expect(wall.material.metalness).toBeLessThan(0.2)
		expect(named(root, 'other wall')[0].material).toBe(wall.material)
		expect(colour(named(root, 'green')[0])).toBe('00b400')
	})

	test('what is on a pure black layer, as Rhino\'s Default is, is light grey and not black', () => {
		addLayer(rhino, doc, 'Default', [0, 0, 0])
		doc.objects().add(cube(rhino), attributes(rhino, { name: 'part', layerIndex: 0 }))

		expect(colour(named(build(), 'part')[0])).toBe('cccccc')
	})

	test('a render material keeps its colours, read as the screen colours they are', () => {
		const material = new rhino.Material()
		material.name = 'Paint'
		material.diffuseColor = { r: 128, g: 128, b: 128, a: 255 }
		material.emissionColor = { r: 0, g: 128, b: 0, a: 255 }
		const walls = addLayer(rhino, doc, 'Walls', [200, 0, 0])
		const painted = { layerIndex: walls, materialSource: rhino.ObjectMaterialSource.MaterialFromObject, materialIndex: doc.materials().add(material) }
		doc.objects().add(cube(rhino), attributes(rhino, { name: 'painted', ...painted }))
		doc.objects().add(cube(rhino), attributes(rhino, { name: 'painted too', ...painted }))

		const root = build()

		const [mesh] = named(root, 'painted')
		expect(mesh.material.name).toBe('Paint')
		expect(colour(mesh)).toBe('808080')
		expect(mesh.material.emissive.getHexString(SRGBColorSpace)).toBe('008000')
		// Shared, and so converted once
		expect(named(root, 'painted too')[0].material).toBe(mesh.material)
	})

	test('a mesh coloured at its points keeps those colours', () => {
		const walls = addLayer(rhino, doc, 'Walls', [200, 0, 0])
		doc.objects().add(cube(rhino, 0, [128, 0, 255]), attributes(rhino, { name: 'scan', layerIndex: walls }))

		const [mesh] = named(build(), 'scan')

		expect(mesh.material.vertexColors).toBe(true)
		expect(colour(mesh)).toBe('ffffff')
		const [r, g, b] = mesh.geometry.attributes.color.array
		expect([r, g, b].map((value) => Math.round(value * 1000) / 1000)).toEqual([0.216, 0, 1])
	})

	test('curves and points have the colour of the surfaces beside them', () => {
		const grey = addLayer(rhino, doc, 'Lines', [128, 128, 128])
		const at = { layerIndex: grey }
		doc.objects().add(cube(rhino), attributes(rhino, { name: 'part', ...at }))
		doc.objects().add(new rhino.LineCurve([0, 0, 0], [1, 0, 0]), attributes(rhino, { name: 'line', ...at }))
		doc.objects().add(new rhino.LineCurve([0, 0, 0], [0, 1, 0]), attributes(rhino, { name: 'other line', ...at }))
		doc.objects().add(new rhino.Point([0, 0, 0]), attributes(rhino, { name: 'point', ...at }))

		const root = build()

		expect(colour(named(root, 'part')[0])).toBe('808080')
		expect(colour(named(root, 'line')[0])).toBe('808080')
		expect(named(root, 'other line')[0].material).toBe(named(root, 'line')[0].material)
		expect(named(root, 'point')[0].geometry.attributes.color.array[0]).toBeCloseTo(0.216, 3)
	})

	test('what a block colours by its parent has the colour of each instance', () => {
		const red = addLayer(rhino, doc, 'Red', [200, 0, 0])
		const blue = addLayer(rhino, doc, 'Blue', [0, 0, 200])
		const chair = addBlock('Chair', [
			[cube(rhino), attributes(rhino, { name: 'seat', layerIndex: red, colorSource: rhino.ObjectColorSource.ColorFromParent })],
			[cube(rhino), attributes(rhino, { name: 'leg', layerIndex: red })],
		])
		doc.objects().addInstanceObject(reference(chair, 0), attributes(rhino, { layerIndex: red }))
		doc.objects().addInstanceObject(reference(chair, 5), attributes(rhino, { layerIndex: blue }))

		const root = build()

		expect(named(root, 'seat').map(colour)).toEqual(['c80000', '0000c8'])
		expect(named(root, 'leg').map(colour)).toEqual(['c80000', 'c80000'])
	})

	test('the walls, window and chair of a file on disk have their layers\' colours', () => {
		const root = build(fixture('layers.3dm'))

		const seen = {}
		root.traverse((node) => node.isMesh && (seen[node.name] = colour(node)))
		expect(new Set(Object.values(seen)).size).toBeGreaterThan(2)
		root.traverse((node) => node.isMesh && expect(node.material.name).toBe(Loader.DEFAULT_MATERIAL_NAME))
	})
})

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

test('the worker says whether what has no display mesh is shown in Rhino', () => {
	const off = addLayer(rhino, doc, 'Off', [0, 0, 0])
	const sphere = () => rhino.Brep.createFromSphere(new rhino.Sphere([0, 0, 0], 1))
	doc.objects().add(sphere(), attributes(rhino, { layerIndex: off }))
	doc.objects().add(sphere(), attributes(rhino, { layerIndex: off, mode: rhino.ObjectMode.Hidden }))

	const { warnings } = decode(rhino, doc.toByteArray())

	expect(warnings).toMatchObject([{ type: 'missing mesh', visible: true, layerIndex: off }, { type: 'missing mesh', visible: false, layerIndex: off }])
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
