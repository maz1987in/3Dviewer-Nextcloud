/**
 * What an IFC file makes of pieces (a curtain wall of panels, a stair of flights, a steel
 * assembly) is listed as the file has it: the whole under its storey, its pieces in it.
 * The files are read by web-ifc itself, from two-walls.ifc with more in it.
 */
import fs from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import IfcLoader from '../../../src/loaders/types/ifc.js'
import { createIfcApi } from '../../../src/loaders/ifcRuntime.js'
import { openIfcProperties } from '../../../src/loaders/ifcProperties.js'
import { usePartsTree } from '../../../src/composables/usePartsTree.js'

jest.mock('../../../src/loaders/ifcRuntime.js', () => ({
	...jest.requireActual('../../../src/loaders/ifcRuntime.js'),
	createIfcApi: jest.fn(),
}))

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const FILE = fs.readFileSync(path.resolve(process.cwd(), 'tests/fixtures/two-walls.ifc'), 'utf8')

/** The shape and place the file's first wall has; a piece drawn with them */
const element = (id, type, name, shape = '#25') => `#${id}=${type}('G${id}',#5,'${name}',$,$,#16,${shape},$,$);`
const madeOf = (id, whole, pieces, relation = 'IFCRELAGGREGATES') => `#${id}=${relation}('G${id}',#5,$,$,#${whole},(${pieces.map((piece) => `#${piece}`).join()}));`
const heldBy = (id, storey, elements) => `#${id}=IFCRELCONTAINEDINSPATIALSTRUCTURE('G${id}',#5,$,$,(${elements.map((item) => `#${item}`).join()}),#${storey});`

const CURTAIN_WALL = [
	element(100, 'IFCCURTAINWALL', 'CW Lobby', '$'),
	element(101, 'IFCPLATE', 'Panel 1'),
	element(102, 'IFCMEMBER', 'Mullion 1'),
	madeOf(103, 100, [101, 102]),
	heldBy(104, 17, [100]),
]

let api

beforeAll(async () => {
	const { IfcAPI } = jest.requireActual('web-ifc')
	api = new IfcAPI()
	api.SetWasmPath(`${path.resolve(process.cwd(), 'node_modules/web-ifc')}/`, true)
	await api.Init()
})

beforeEach(() => {
	createIfcApi.mockResolvedValue(api)
})

/**
 * @param {() => boolean} done - What to wait for, half a second at most
 */
async function until(done) {
	for (let i = 0; i < 100 && !done(); i++) {
		await new Promise((resolve) => setTimeout(resolve, 5))
	}
}

/**
 * @param {string[]} lines - What the file has beside its walls
 * @param {string} [file] - The file they go in
 * @return {Promise<{parts: object, root: THREE.Object3D}>} The list, once its elements are named
 */
async function open(lines, file = FILE) {
	const bytes = new Uint8Array(Buffer.from(file.replace('ENDSEC;\nEND-ISO', `${lines.join('\n')}\nENDSEC;\nEND-ISO`))).buffer
	const { object3D: root } = await new IfcLoader().loadModel(bytes, {})
	const world = new THREE.Scene()
	world.add(root)
	const parts = usePartsTree({ sourceFile: () => ({ arrayBuffer: async () => bytes }) })
	parts.init(root, world)
	await until(() => !parts.summary.preparing)
	return { parts, root }
}

/**
 * @param {THREE.Object3D} root - The model
 * @return {object} Its nodes as names within names; null for one with nothing in it
 */
const tree = (root) => Object.fromEntries(root.children.map((node) => [node.name, node.children.length > 0 ? tree(node) : null]))

it('puts a whole under its storey, and its pieces in it', async () => {
	const { root, parts } = await open(CURTAIN_WALL)

	expect(tree(root)).toEqual({
		'Level 1': { 'North wall': null, 'South wall': null, 'CW Lobby': { 'Panel 1': null, 'Mullion 1': null } },
		'Level 2': { 'Upper wall': null },
	})
	expect(root.getObjectByName('Panel 1').userData.ifc).toMatchObject({ typeLabel: 'Plate', storey: 'Level 1' })
	expect(parts.types).toEqual([
		{ label: 'Curtain Wall', count: 1, shown: 1 },
		{ label: 'Member', count: 1, shown: 1 },
		{ label: 'Plate', count: 1, shown: 1 },
		{ label: 'Wall', count: 3, shown: 3 },
	])
})

it('finds the whole by name, and says what the file says of it', async () => {
	const { parts } = await open([...CURTAIN_WALL, "#110=IFCPROPERTYSINGLEVALUE('Glazing',$,IFCLABEL('Triple'),$);", "#111=IFCPROPERTYSET('G111',#5,'Pset_CurtainWall',$,(#110));", "#112=IFCRELDEFINESBYPROPERTIES('G112',#5,$,$,(#100),#111);"])

	parts.setFilter('CW Lobby')
	const found = parts.rows.filter((row) => row.label === 'CW Lobby')
	expect(found).toHaveLength(1)

	parts.select(found[0].id)
	await until(() => parts.selection.ifc.state === 'ready')
	expect(parts.selection.ifc).toMatchObject({ type: 'Curtain Wall', storey: 'Level 1', globalId: 'G100' })
	expect(parts.selection.ifc.sets.flatMap((set) => set.properties)).toContainEqual({ name: 'Glazing', value: 'Triple' })
})

it.each([['Level 1', 17], ['Roof level', 120]])('gives a whole with one piece a row of its own, in %s', async (level, storey) => {
	const { parts } = await open([
		"#120=IFCBUILDINGSTOREY('G120',#5,'Roof level',$,$,#16,$,$,.ELEMENT.,6.);",
		element(100, 'IFCROOF', 'Main roof', '$'),
		element(101, 'IFCSLAB', 'Slab A'),
		madeOf(103, 100, [101]),
		heldBy(104, storey, [100]),
		"#110=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('REI90'),$);",
		"#111=IFCPROPERTYSET('G111',#5,'Pset_RoofCommon',$,(#110));",
		"#112=IFCRELDEFINESBYPROPERTIES('G112',#5,$,$,(#100),#111);",
	])

	// The storey's own row, or one with the only element it holds
	if (level === 'Level 1') {
		parts.toggleExpanded(parts.rows.find((row) => row.label === level).id)
	}
	const roof = parts.rows.find((row) => row.label.endsWith('Main roof'))
	expect(roof).toMatchObject({ secondary: 'Roof', expandable: true })
	parts.toggleExpanded(roof.id)
	const inside = parts.rows[parts.rows.findIndex((row) => row.id === roof.id) + 1]
	expect(inside).toMatchObject({ label: 'Slab A', secondary: 'Slab', level: roof.level + 1 })

	parts.select(inside.id)
	expect(parts.selection.ifc).toMatchObject({ type: 'Slab', globalId: 'G101' })
	parts.select(roof.id)
	await until(() => parts.selection.ifc.state === 'ready')
	expect(parts.selection.ifc).toMatchObject({ type: 'Roof', name: 'Main roof', globalId: 'G100', storey: level })
	expect(parts.selection.ifc.sets.flatMap((set) => set.properties)).toContainEqual({ name: 'FireRating', value: 'REI90' })

	for (const query of ['REI90', 'G100']) {
		parts.setFilter(query)
		await until(() => parts.summary.propertySearch === 'ready')
		expect(parts.rows.map((row) => row.id)).toEqual([roof.id])
	}
})

it('follows wholes within wholes, by either relation, up to the storey', async () => {
	const { root } = await open([
		element(100, 'IFCELEMENTASSEMBLY', 'Frame', '$').replace(');', ',$,$);'),
		element(101, 'IFCELEMENTASSEMBLY', 'Truss', '$').replace(');', ',$,$);'),
		element(102, 'IFCMEMBER', 'Chord'),
		madeOf(103, 100, [101]),
		madeOf(104, 101, [102], 'IFCRELNESTS'),
		heldBy(105, 39, [100]),
	])

	expect(tree(root)['Level 2']).toEqual({ 'Upper wall': null, Frame: { Truss: { Chord: null } } })
	expect(root.getObjectByName('Chord').userData.ifc.storey).toBe('Level 2')
})

it('lists a whole with a shape of its own once, that shape in it', async () => {
	const { root, parts } = await open([
		element(100, 'IFCROOF', 'Roof'),
		element(101, 'IFCSLAB', 'Slab A'),
		madeOf(103, 100, [101]),
		heldBy(104, 39, [100]),
	])

	expect(tree(root)['Level 2'].Roof).toEqual({ Roof: null, 'Slab A': null })
	expect(parts.types.find((type) => type.label === 'Roof').count).toBe(1)
})

it('groups the pieces of a whole no storey holds', async () => {
	const { root } = await open(CURTAIN_WALL.slice(0, -1))

	expect(tree(root)['CW Lobby']).toEqual({ 'Panel 1': null, 'Mullion 1': null })
	expect(root.getObjectByName('Panel 1').userData.ifc.storey).toBeUndefined()
})

it('leaves a piece its storey lists itself where the file puts it', async () => {
	const { root } = await open([...CURTAIN_WALL, heldBy(105, 39, [102])])

	expect(tree(root)['Level 2']).toEqual({ 'Upper wall': null, 'Mullion 1': null })
})

it('does not go round for wholes that hold each other', async () => {
	const { root } = await open([
		element(100, 'IFCMEMBER', 'A'),
		element(101, 'IFCMEMBER', 'B'),
		madeOf(103, 100, [101]),
		madeOf(104, 101, [100]),
	])

	const names = []
	root.traverse((node) => names.push(node.name))
	expect(names).toEqual(expect.arrayContaining(['A', 'B', 'North wall']))
})

it('opens the properties of a file that says nothing of wholes as before', async () => {
	const reader = await openIfcProperties({ arrayBuffer: async () => new Uint8Array(Buffer.from(FILE)).buffer })
	const { containerOf, wholeOf } = reader.describe([26, 30, 41])
	reader.dispose()

	expect([...containerOf]).toEqual([[26, 17], [30, 17], [41, 39]])
	expect(wholeOf.size).toBe(0)
})
