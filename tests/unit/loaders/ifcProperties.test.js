/**
 * An IFC element's properties, as the Parts panel shows them: how web-ifc's wrapped values
 * are written out, which of a property's fields is its value, and that an element's
 * property sets (and those of its type) are read from the lines that belong to it, and that
 * the whole file's are read in one pass for the filter to search.
 */
import { formatValue, measureUnitType, openIfcProperties, propertyRow, unitSymbol, withUnit } from '../../../src/loaders/ifcProperties.js'
import { createIfcApi, ifcTypeLabel } from '../../../src/loaders/ifcRuntime.js'

// The WASM build is not loaded here
jest.mock('web-ifc', () => ({ IfcAPI: class {}, IFCRELCONTAINEDINSPATIALSTRUCTURE: 1, IFCRELDEFINESBYPROPERTIES: 2, IFCRELDEFINESBYTYPE: 3, IFCRELASSOCIATESMATERIAL: 4, IFCUNITASSIGNMENT: 5, IFCPROJECT: 6, IFCRELASSOCIATESCLASSIFICATION: 7, IFCRELASSIGNSTOGROUP: 8, IFCRELASSIGNSTOGROUPBYFACTOR: 9, IFCRELAGGREGATES: 10, IFCRELNESTS: 11 }))
jest.mock('../../../src/loaders/ifcRuntime.js', () => ({
	...jest.requireActual('../../../src/loaders/ifcRuntime.js'),
	createIfcApi: jest.fn(),
}))

const wrap = (value, name = 'IFCLABEL') => ({ value, type: 1, name })

describe('ifcTypeLabel', () => {
	it('writes a class name in words', () => {
		expect(ifcTypeLabel('IfcWall')).toBe('Wall')
		expect(ifcTypeLabel('IfcBuildingElementProxy')).toBe('Building Element Proxy')
		expect(ifcTypeLabel('IFCWALLSTANDARDCASE')).toBe('Wallstandardcase')
		expect(ifcTypeLabel('')).toBe('')
		expect(ifcTypeLabel(undefined)).toBe('')
	})
})

describe('values', () => {
	it('unwraps what web-ifc wraps a value in', () => {
		expect(formatValue(wrap('2HR'))).toBe('2HR')
		expect(formatValue({ type: 3, name: 'IFCBOOLEAN', value: true })).toBe('Yes')
		expect(formatValue({ type: 3, name: 'IFCBOOLEAN', value: false })).toBe('No')
		expect(formatValue(wrap(0.30000000000000004, 'IFCREAL'))).toBe('0.3')
		expect(formatValue(null)).toBe('')
		expect(formatValue(undefined)).toBe('')
		expect(formatValue([wrap('a'), wrap('b')])).toBe('a, b')
	})

	it('reads the value of a single value, a quantity and an enumeration', () => {
		expect(propertyRow({ Name: wrap('FireRating'), NominalValue: wrap('2HR') })).toEqual({ name: 'FireRating', value: '2HR' })
		expect(propertyRow({ Name: wrap('Length'), LengthValue: wrap(4, 'IFCLENGTHMEASURE') })).toEqual({ name: 'Length', value: '4' })
		expect(propertyRow({ Name: wrap('Finish'), EnumerationValues: [wrap('Matte'), wrap('Smooth')] })).toEqual({ name: 'Finish', value: 'Matte, Smooth' })
		expect(propertyRow({ Name: wrap('Range'), LowerBoundValue: wrap(1, 'IFCREAL'), UpperBoundValue: wrap(5, 'IFCREAL') })).toEqual({ name: 'Range', value: '1 – 5' })
	})

	it('leaves out a property with no name or no value', () => {
		expect(propertyRow({ Name: wrap('Empty'), NominalValue: null })).toBeNull()
		expect(propertyRow({ NominalValue: wrap('x') })).toBeNull()
		expect(propertyRow(null)).toBeNull()
	})
})

describe('describing the elements', () => {
	const fakeModel = () => {
		const lines = {
			26: { Name: wrap('North wall'), GlobalId: wrap('g26') },
			30: { Name: null, GlobalId: wrap('g30') },
			17: { Name: wrap('Level 1') },
			60: { Name: wrap('Rel') , RelatingStructure: { value: 17 }, RelatedElements: [{ value: 26 }, { value: 30 }] },
		}
		const types = { 26: 'IfcWall', 30: 'IfcBuildingElementProxy', 17: 'IfcBuildingStorey' }
		return {
			OpenModel: jest.fn().mockReturnValue(7),
			CloseModel: jest.fn(),
			GetLine: jest.fn((model, id) => lines[id]),
			GetLineType: jest.fn((model, id) => id),
			GetNameFromTypeCode: jest.fn((id) => types[id]),
			GetLineIDsWithType: jest.fn(() => ({ size: () => 1, get: () => 60 })),
			properties: { getPropertySets: jest.fn(async () => []) },
		}
	}

	it('names each element and its type, and says which storey holds it', async () => {
		createIfcApi.mockResolvedValue(fakeModel())
		const reader = await openIfcProperties({ arrayBuffer: async () => new ArrayBuffer(8) })

		const { elements, containerOf, containers } = reader.describe([26, 30])

		expect(elements.get(26)).toEqual({ expressID: 26, typeLabel: 'Wall', name: 'North wall', globalId: 'g26' })
		expect(elements.get(30)).toEqual({ expressID: 30, typeLabel: 'Building Element Proxy', name: '', globalId: 'g30' })
		expect(containerOf.get(26)).toBe(17)
		expect(containers.get(17)).toEqual({ expressID: 17, typeLabel: 'Building Storey', name: 'Level 1' })
	})

	it('reads only the elements it is asked about, and the relations, not every line', async () => {
		const api = fakeModel()
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties({ arrayBuffer: async () => new ArrayBuffer(8) })
		reader.describe([26])
		// The element, the one relation and its storey
		expect(api.GetLine).toHaveBeenCalledTimes(3)
	})

	it('lists the elements flat when the file\'s spatial structure cannot be read', async () => {
		const api = fakeModel()
		api.GetLineIDsWithType.mockImplementation(() => { throw new Error('unsupported') })
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties({ arrayBuffer: async () => new ArrayBuffer(8) })
		const { elements, containerOf } = reader.describe([26])
		expect(elements.get(26).name).toBe('North wall')
		expect(containerOf.size).toBe(0)
	})
})

describe('reading an element', () => {
	/** A web-ifc stand-in with the lines of the test fixture's wall */
	const fakeApi = () => {
		const lines = {
			26: { Name: wrap('North wall'), Description: wrap('Exterior wall'), ObjectType: null, Tag: null },
			32: { Name: wrap('FireRating'), NominalValue: wrap('2HR') },
			33: { Name: wrap('IsExternal'), NominalValue: { type: 3, value: true } },
			40: { Name: wrap('Width'), LengthValue: wrap(0.2, 'IFCLENGTHMEASURE') },
		}
		const psets = [{ Name: wrap('Pset_WallCommon'), HasProperties: [{ value: 32 }, { value: 33 }] }]
		const typePsets = [{ Name: wrap('Pset_TypeCommon'), HasProperties: [{ value: 40 }] }, { Name: wrap('Empty'), HasProperties: [] }]
		return {
			OpenModel: jest.fn().mockReturnValue(7),
			CloseModel: jest.fn(),
			GetLine: jest.fn((model, id) => lines[id]),
			properties: {
				getPropertySets: jest.fn(async (model, id, recursive, includeTypes) => (includeTypes ? typePsets : psets)),
			},
		}
	}

	const file = () => ({ arrayBuffer: async () => new ArrayBuffer(8) })

	it('lists its attributes and its property sets, and those of its type', async () => {
		const api = fakeApi()
		createIfcApi.mockResolvedValue(api)

		const reader = await openIfcProperties(file())
		const result = await reader.read(26)

		expect(api.OpenModel).toHaveBeenCalledTimes(1)
		expect(result.sets).toEqual([
			{ name: 'Attributes', fromType: false, properties: [{ name: 'Description', value: 'Exterior wall' }] },
			{ name: 'Pset_WallCommon', fromType: false, properties: [{ name: 'FireRating', value: '2HR' }, { name: 'IsExternal', value: 'Yes' }] },
			// A set with nothing in it is not listed
			{ name: 'Pset_TypeCommon', fromType: true, properties: [{ name: 'Width', value: '0.2' }] },
		])
	})

	it('opens the file once however many elements are read, and frees it once', async () => {
		const api = fakeApi()
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())

		await reader.read(26)
		await reader.read(26)
		expect(api.OpenModel).toHaveBeenCalledTimes(1)

		reader.dispose()
		reader.dispose()
		expect(api.CloseModel).toHaveBeenCalledTimes(1)
		expect(await reader.read(26)).toEqual({ sets: [] })
	})

	it('still lists the instance\'s sets when web-ifc throws for its type', async () => {
		const api = fakeApi()
		api.properties.getPropertySets.mockImplementation(async (model, id, recursive, includeTypes) => {
			if (includeTypes) throw new TypeError('t.HasPropertySets is not iterable')
			return [{ Name: wrap('Pset_WallCommon'), HasProperties: [{ value: 32 }] }]
		})
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		const { sets } = await reader.read(26)
		expect(sets.map((set) => set.name)).toEqual(['Attributes', 'Pset_WallCommon'])
	})
})

describe('indexing every element, for the filter', () => {
	/** Two walls sharing a set, a type with a set, and a slab with a set of its own */
	const fakeApi = () => {
		const lines = {
			26: { Name: wrap('North wall'), Description: wrap('Exterior wall'), Tag: wrap('W-1') },
			27: { Name: wrap('South wall') },
			28: { Name: wrap('Slab') },
			32: { Name: wrap('FireRating'), NominalValue: wrap('2HR') },
			33: { Name: wrap('IsExternal'), NominalValue: { type: 3, value: true } },
			40: { Name: wrap('Width'), LengthValue: wrap(0.2, 'IFCLENGTHMEASURE') },
			41: { Name: wrap('Load'), NominalValue: wrap(5) },
			50: { Name: wrap('Pset_WallCommon'), HasProperties: [{ value: 32 }, { value: 33 }] },
			51: { Name: wrap('Pset_TypeCommon'), HasProperties: [{ value: 40 }] },
			52: { Name: wrap('Pset_SlabCommon'), HasProperties: [{ value: 41 }] },
			// Exporters write a set per element and share its property lines
			53: { Name: wrap('Pset_WallCommon'), HasProperties: [{ value: 32 }] },
			54: { Name: wrap('Pset_Opening'), HasProperties: [{ value: 41 }] },
			60: { HasPropertySets: [{ value: 51 }] },
			// Relations: a set given to both walls, a type of both walls, and IFC4's list of
			// sets in one relation
			70: { RelatingPropertyDefinition: { value: 50 }, RelatedObjects: [{ value: 26 }, { value: 27 }] },
			71: { RelatingType: { value: 60 }, RelatedObjects: [{ value: 26 }, { value: 27 }] },
			72: { RelatingPropertyDefinition: [{ value: 52 }], RelatedObjects: [{ value: 28 }, { value: 99 }] },
			73: { RelatingPropertyDefinition: { value: 53 }, RelatedObjects: [{ value: 28 }] },
			// Of an element the model did not draw
			74: { RelatingPropertyDefinition: { value: 54 }, RelatedObjects: [{ value: 99 }] },
		}
		const ids = (list) => ({ size: () => list.length, get: (i) => list[i] })
		return {
			OpenModel: jest.fn().mockReturnValue(7),
			CloseModel: jest.fn(),
			GetLine: jest.fn((model, id) => lines[id]),
			GetLineIDsWithType: jest.fn((model, type) => ids(type === 2 ? [70, 72, 73, 74] : type === 3 ? [71] : [])),
		}
	}
	const file = () => ({ arrayBuffer: async () => new ArrayBuffer(8) })
	const flat = (lists) => lists.flat().map((p) => `${p.name}: ${p.value}`)

	it('gives each element its attributes, its sets and its type\'s sets', async () => {
		createIfcApi.mockResolvedValue(fakeApi())
		const reader = await openIfcProperties(file())
		const index = await reader.index([26, 27, 28])

		expect(flat(index.get(26))).toEqual(['Description: Exterior wall', 'Tag: W-1', 'FireRating: 2HR', 'IsExternal: Yes', 'Width: 0.2'])
		expect(flat(index.get(27))).toEqual(['FireRating: 2HR', 'IsExternal: Yes', 'Width: 0.2'])
		expect(flat(index.get(28))).toEqual(['Load: 5', 'FireRating: 2HR'])
		expect(index.get(26)[1][0]).toEqual({ name: 'FireRating', value: '2HR', text: 'firerating: 2hr' })
		// An element the model did not draw is left out
		expect(index.has(99)).toBe(false)
	})

	it('reads a set once however many elements share it', async () => {
		const api = fakeApi()
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		const index = await reader.index([26, 27])

		const shared = index.get(27)[0]
		expect(index.get(26)).toContain(shared)
		expect(api.GetLine.mock.calls.filter(([, id]) => id === 50)).toHaveLength(1)
	})

	it('reads a property line once however many sets list it', async () => {
		const api = fakeApi()
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		const index = await reader.index([26, 28])

		expect(index.get(28)[1][0]).toBe(index.get(26)[1][0])
		expect(api.GetLine.mock.calls.filter(([, id]) => id === 32)).toHaveLength(1)
	})

	it('reads no set of an element the model did not draw', async () => {
		const api = fakeApi()
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		await reader.index([26, 27, 28])

		expect(api.GetLine.mock.calls.filter(([, id]) => id === 54)).toHaveLength(0)
	})

	it('yields to the browser every few milliseconds, and stops once the model is closed', async () => {
		const api = fakeApi()
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		// Each element read takes a millisecond
		let now = 0
		const clock = jest.spyOn(performance, 'now').mockImplementation(() => now++)
		const many = Array.from({ length: 50 }, (_, i) => 1000 + i)
		const pending = reader.index([26, ...many])
		reader.dispose()
		expect(await pending).toEqual(new Map())
		clock.mockRestore()
	})

	it('reads a small model without waiting for the browser', async () => {
		createIfcApi.mockResolvedValue(fakeApi())
		const reader = await openIfcProperties(file())
		const clock = jest.spyOn(performance, 'now').mockReturnValue(0)
		const pending = reader.index([26, 27, 28])
		// Closed before the browser had a turn: the index was already made
		reader.dispose()
		expect((await pending).size).toBe(3)
		clock.mockRestore()
	})

	it('is empty once the model is closed', async () => {
		createIfcApi.mockResolvedValue(fakeApi())
		const reader = await openIfcProperties(file())
		reader.dispose()
		expect(await reader.index([26])).toEqual(new Map())
	})

	/**
	 * The North wall with `count` sets of its own, each with one property ("P3: v3"), but for
	 * those in `empty`, which have none; its type has one set
	 */
	const withOwnSets = (count, empty = []) => {
		const api = fakeApi()
		const own = Array.from({ length: count }, (_, i) => i)
		const lines = Object.fromEntries(own.flatMap((i) => [
			[2000 + i, { Name: wrap(`P${i}`), NominalValue: wrap(`v${i}`) }],
			[1000 + i, { Name: wrap(`Set ${i}`), HasProperties: empty.includes(i) ? [] : [{ value: 2000 + i }] }],
			[3000 + i, { RelatingPropertyDefinition: { value: 1000 + i }, RelatedObjects: [{ value: 26 }] }],
		]))
		const base = api.GetLine.getMockImplementation()
		api.GetLine.mockImplementation((model, id) => lines[id] ?? base(model, id))
		api.GetLineIDsWithType.mockImplementation((model, type) => {
			const list = type === 2 ? own.map((i) => 3000 + i) : type === 3 ? [71] : []
			return { size: () => list.length, get: (i) => list[i] }
		})
		return api
	}

	it('keeps the sets the panel shows: 40 of the element\'s own and 40 of its type\'s', async () => {
		createIfcApi.mockResolvedValue(withOwnSets(85))
		const reader = await openIfcProperties(file())
		const found = flat((await reader.index([26])).get(26))

		expect(found).toContain('Description: Exterior wall')
		expect(found).toContain('P39: v39')
		expect(found).not.toContain('P40: v40')
		expect(found).toContain('Width: 0.2')
	})

	it('counts a set with nothing to show among the 40, as the panel does', async () => {
		createIfcApi.mockResolvedValue(withOwnSets(45, [2]))
		const reader = await openIfcProperties(file())
		const found = flat((await reader.index([26])).get(26))

		expect(found).toContain('P39: v39')
		expect(found).not.toContain('P40: v40')
	})
})

describe('what an element is made of', () => {
	const enumValue = (value) => ({ type: 3, value })
	const length = (value) => wrap(value, 'IFCPOSITIVELENGTHMEASURE')
	/**
	 * A cavity wall of layers (26), a wall whose type is brick (27), a concrete slab (28), a
	 * steel column of a profile (29), a window of constituents (30), a door of a list (31),
	 * and a beam of nothing (32); lengths in millimetres
	 */
	const fakeApi = ({ units = [301, 302], extra = {}, assignments = [300], project = 300 } = {}) => {
		const lines = {
			26: { Name: wrap('North wall') },
			27: { Name: wrap('South wall') },
			28: { Name: wrap('Slab') },
			29: { Name: wrap('Column') },
			30: { Name: wrap('Window') },
			31: { Name: wrap('Door') },
			32: { Name: wrap('Beam') },
			60: { Name: wrap('Brick wall type') },
			100: { Name: wrap('Plaster') },
			101: { Name: wrap('Brick') },
			102: { Name: wrap('Concrete C30/37') },
			103: { Name: wrap('Steel S355') },
			104: { Name: wrap('Glass') },
			105: { Name: wrap('Aluminium') },
			106: { Name: wrap('Oak') },
			110: { Material: { value: 100 }, LayerThickness: length(12.5), Name: null },
			111: { Material: { value: 101 }, LayerThickness: length(215), Name: wrap('Core') },
			// An air gap: a layer of no material
			112: { Material: null, LayerThickness: length(50), Name: null },
			120: { MaterialLayers: [{ value: 110 }, { value: 111 }, { value: 112 }], LayerSetName: wrap('Cavity wall') },
			121: { ForLayerSet: { value: 120 }, LayerSetDirection: enumValue('AXIS2'), OffsetFromReferenceLine: length(0) },
			130: { Material: { value: 103 }, Profile: { value: 131 }, Name: null },
			131: { ProfileName: wrap('HEA200') },
			132: { MaterialProfiles: [{ value: 130 }] },
			133: { ForProfileSet: { value: 132 } },
			140: { Name: wrap('Framing'), Material: { value: 105 }, Category: null },
			141: { Name: null, Category: wrap('Glazing'), Material: { value: 104 } },
			142: { MaterialConstituents: [{ value: 140 }, { value: 141 }] },
			150: { Materials: [{ value: 106 }, { value: 101 }] },
			200: { RelatingMaterial: { value: 121 }, RelatedObjects: [{ value: 26 }] },
			201: { RelatingMaterial: { value: 102 }, RelatedObjects: [{ value: 28 }] },
			// The type's material, for the walls of that type with none of their own
			202: { RelatingMaterial: { value: 101 }, RelatedObjects: [{ value: 60 }] },
			203: { RelatingMaterial: { value: 133 }, RelatedObjects: [{ value: 29 }] },
			204: { RelatingMaterial: { value: 142 }, RelatedObjects: [{ value: 30 }] },
			205: { RelatingMaterial: { value: 150 }, RelatedObjects: [{ value: 31 }] },
			210: { RelatingType: { value: 60 }, RelatedObjects: [{ value: 26 }, { value: 27 }] },
			300: { Units: units.map((value) => ({ value })) },
			301: { UnitType: enumValue('AREAUNIT'), Prefix: null, Name: enumValue('SQUARE_METRE') },
			302: { UnitType: enumValue('LENGTHUNIT'), Prefix: enumValue('MILLI'), Name: enumValue('METRE') },
			303: { UnitType: enumValue('LENGTHUNIT'), Prefix: null, Name: enumValue('METRE') },
			304: { UnitType: enumValue('LENGTHUNIT'), Name: wrap('FOOT'), ConversionFactor: { value: 999 } },
			...extra,
		}
		lines[310] = { UnitsInContext: project === null ? null : { value: project } }
		const relations = { 3: [210], 4: [200, 201, 202, 203, 204, 205, ...Object.keys(extra).filter((id) => lines[id].RelatingMaterial).map(Number).sort((a, b) => a - b)], 5: assignments, 6: [310] }
		// What web-ifc gives as an element's inverse attributes: the relations naming it
		const inverse = { HasAssociations: {}, IsTypedBy: {} }
		for (const [key, type] of [['HasAssociations', 4], ['IsTypedBy', 3]]) {
			for (const relation of relations[type]) {
				for (const { value } of lines[relation].RelatedObjects) {
					(inverse[key][value] ??= []).push({ type: 5, value: relation })
				}
			}
		}
		const ids = (list) => ({ size: () => list.length, get: (i) => list[i] })
		return {
			OpenModel: jest.fn().mockReturnValue(7),
			CloseModel: jest.fn(),
			GetLine: jest.fn((model, id, flatten, withInverse, key) => (withInverse && lines[id] ? { ...lines[id], [key]: inverse[key]?.[id] ?? [] } : lines[id])),
			GetLineIDsWithType: jest.fn((model, type) => ids(relations[type] ?? [])),
			properties: {
				getPropertySets: jest.fn(async (model, id, recursive, includeTypes) => (id === 28 && !includeTypes ? [{ Name: wrap('Pset_SlabCommon'), HasProperties: [{ value: 400 }] }] : [])),
			},
		}
	}
	const file = () => ({ arrayBuffer: async () => new ArrayBuffer(8) })
	const material = async (api, expressID) => {
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		return (await reader.read(expressID)).sets.find((set) => set.name === 'Material')
	}

	it('lists a wall\'s layers, each with its material and thickness in the file\'s unit', async () => {
		expect(await material(fakeApi(), 26)).toEqual({
			name: 'Material',
			fromType: false,
			properties: [
				{ name: 'Layer 1', value: 'Plaster, 12.5 mm' },
				{ name: 'Core', value: 'Brick, 215 mm' },
				{ name: 'Layer 3', value: '50 mm' },
			],
		})
	})

	it('gives a single material, a list, a profile with its section, and constituents', async () => {
		expect((await material(fakeApi(), 28)).properties).toEqual([{ name: 'Material', value: 'Concrete C30/37' }])
		expect((await material(fakeApi(), 31)).properties).toEqual([{ name: 'Material', value: 'Oak, Brick' }])
		expect((await material(fakeApi(), 29)).properties).toEqual([{ name: 'Profile 1', value: 'Steel S355, HEA200' }])
		expect((await material(fakeApi(), 30)).properties).toEqual([{ name: 'Framing', value: 'Aluminium' }, { name: 'Glazing', value: 'Glass' }])
	})

	it('takes the type\'s material for an element with none of its own, and says so', async () => {
		expect(await material(fakeApi(), 27)).toEqual({ name: 'Material', fromType: true, properties: [{ name: 'Material', value: 'Brick' }] })
		// Its own, where it has one, over its type's
		expect((await material(fakeApi(), 26)).fromType).toBe(false)
	})

	it('lists nothing for an element of no material', async () => {
		expect(await material(fakeApi(), 32)).toBeUndefined()
	})

	it('comes after the attributes, before the property sets', async () => {
		createIfcApi.mockResolvedValue(fakeApi({ extra: { 28: { Name: wrap('Slab'), Description: wrap('Ground floor') }, 400: { Name: wrap('LoadBearing'), NominalValue: { type: 3, value: true } } } }))
		const reader = await openIfcProperties(file())
		expect((await reader.read(28)).sets.map((set) => set.name)).toEqual(['Attributes', 'Material', 'Pset_SlabCommon'])
	})

	it.each([
		[[303], 'Plaster, 12.5 m'],
		[[304], 'Plaster, 12.5 ft'],
		[[], 'Plaster, 12.5'],
	])('writes a thickness in the file\'s length unit (units %j): %s', async (units, value) => {
		expect((await material(fakeApi({ units }), 26)).properties[0].value).toBe(value)
	})

	it('gives a tapered member\'s profiles at its start and its end', async () => {
		const api = fakeApi({ extra: {
			33: { Name: wrap('Tapered column') },
			34: { Name: wrap('Column of one section') },
			160: { Material: { value: 103 }, Profile: { value: 161 }, Name: null },
			161: { ProfileName: wrap('HEA300') },
			162: { MaterialProfiles: [{ value: 160 }] },
			163: { ForProfileSet: { value: 132 }, CardinalPoint: null, ReferenceExtent: null, ForProfileEndSet: { value: 162 }, CardinalEndPoint: null },
			164: { ForProfileSet: { value: 132 }, CardinalPoint: null, ReferenceExtent: null, ForProfileEndSet: { value: 132 }, CardinalEndPoint: null },
			206: { RelatingMaterial: { value: 163 }, RelatedObjects: [{ value: 33 }] },
			207: { RelatingMaterial: { value: 164 }, RelatedObjects: [{ value: 34 }] },
		} })
		expect((await material(api, 33)).properties).toEqual([
			{ name: 'Profile 1 at the start', value: 'Steel S355, HEA200' },
			{ name: 'Profile 1 at the end', value: 'Steel S355, HEA300' },
		])
		// The same set at both ends: one section
		expect((await material(api, 34)).properties).toEqual([{ name: 'Profile 1', value: 'Steel S355, HEA200' }])
	})

	it('gives a tapered member one section where both ends have the same, or an end is missing', async () => {
		const api = fakeApi({ extra: {
			33: { Name: wrap('Column') },
			34: { Name: wrap('Column') },
			// Another set of the same profile
			165: { MaterialProfiles: [{ value: 130 }] },
			166: { ForProfileSet: { value: 132 }, CardinalPoint: null, ReferenceExtent: null, ForProfileEndSet: { value: 165 }, CardinalEndPoint: null },
			167: { ForProfileSet: { value: 132 }, CardinalPoint: null, ReferenceExtent: null, ForProfileEndSet: null, CardinalEndPoint: null },
			206: { RelatingMaterial: { value: 166 }, RelatedObjects: [{ value: 33 }] },
			207: { RelatingMaterial: { value: 167 }, RelatedObjects: [{ value: 34 }] },
		} })
		expect((await material(api, 33)).properties).toEqual([{ name: 'Profile 1', value: 'Steel S355, HEA200' }])
		expect((await material(api, 34)).properties).toEqual([{ name: 'Profile 1', value: 'Steel S355, HEA200' }])
	})

	it('names a tapered member\'s profile as the file does, without escaping it', async () => {
		const api = fakeApi({ extra: {
			33: { Name: wrap('Column') },
			160: { Material: { value: 103 }, Profile: { value: 161 }, Name: wrap('Flange & web <A>') },
			161: { ProfileName: wrap('HEA300') },
			162: { MaterialProfiles: [{ value: 160 }] },
			168: { Material: { value: 103 }, Profile: { value: 131 }, Name: wrap('Flange & web <A>') },
			169: { MaterialProfiles: [{ value: 168 }] },
			163: { ForProfileSet: { value: 169 }, CardinalPoint: null, ReferenceExtent: null, ForProfileEndSet: { value: 162 }, CardinalEndPoint: null },
			206: { RelatingMaterial: { value: 163 }, RelatedObjects: [{ value: 33 }] },
		} })
		expect((await material(api, 33)).properties.map((row) => row.name)).toEqual(['Flange & web <A> at the start', 'Flange & web <A> at the end'])
	})

	it('takes the first of two materials an element is given, in the panel and the filter alike', async () => {
		const api = fakeApi({ extra: { 206: { RelatingMaterial: { value: 102 }, RelatedObjects: [{ value: 26 }, { value: 28 }] } } })
		expect((await material(api, 26)).properties[0]).toEqual({ name: 'Layer 1', value: 'Plaster, 12.5 mm' })
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		const index = await reader.index([26, 28])
		expect(index.get(26).flat().map((p) => p.value)).toContain('Plaster, 12.5 mm')
		expect(index.get(26).flat().map((p) => p.value)).not.toContain('Concrete C30/37')
	})

	it('lists nothing for a material it cannot read, and never follows a set into itself', async () => {
		const api = fakeApi({ extra: {
			32: { Name: wrap('Beam'), Description: wrap('Spare') },
			33: { Name: wrap('Plate') },
			500: { ForLayerSet: { value: 500 } },
			501: { RelatingMaterial: { value: 500 }, RelatedObjects: [{ value: 32 }] },
			502: { RelatingMaterial: { value: 999 }, RelatedObjects: [{ value: 33 }] },
		} })
		expect(await material(api, 32)).toBeUndefined()
		expect(await material(api, 33)).toBeUndefined()
		expect(api.GetLine).toHaveBeenCalledWith(7, 999, false)
	})

	it('reads only the chosen element\'s own relations, not the whole file\'s, so a large model answers at once', async () => {
		const api = fakeApi()
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		await reader.read(26)
		await reader.read(27)
		expect(api.GetLineIDsWithType.mock.calls.filter(([, type]) => type === 4 || type === 3)).toEqual([])
		expect(api.GetLine).toHaveBeenCalledWith(7, 27, false, true, 'HasAssociations')
	})

	it('reads a layer, a profile or a constituent given on its own as a set of one would be', async () => {
		const api = fakeApi({ extra: {
			33: { Name: wrap('Plate') },
			34: { Name: wrap('Strut') },
			35: { Name: wrap('Panel') },
			// IFC2X3's layer has no name
			510: { Material: { value: 100 }, LayerThickness: length(12.5) },
			511: { Name: wrap('Start'), Material: { value: 103 }, Profile: { value: 131 }, Priority: null, Category: null },
			512: { Name: wrap('Frame'), Material: { value: 101 }, Fraction: null, Category: null },
			520: { RelatingMaterial: { value: 510 }, RelatedObjects: [{ value: 33 }] },
			521: { RelatingMaterial: { value: 511 }, RelatedObjects: [{ value: 34 }] },
			522: { RelatingMaterial: { value: 512 }, RelatedObjects: [{ value: 35 }] },
		} })
		expect((await material(api, 33)).properties).toEqual([{ name: 'Layer 1', value: 'Plaster, 12.5 mm' }])
		expect((await material(api, 34)).properties).toEqual([{ name: 'Start', value: 'Steel S355, HEA200' }])
		expect((await material(api, 35)).properties).toEqual([{ name: 'Frame', value: 'Brick' }])
	})

	it('takes the type\'s material when the element\'s own lists nothing', async () => {
		const api = fakeApi({ extra: {
			530: { Materials: [] },
			531: { RelatingMaterial: { value: 530 }, RelatedObjects: [{ value: 27 }] },
			// A set of constituents with none is not named as a material
			540: { Name: wrap('Window set'), MaterialConstituents: null },
			541: { RelatingMaterial: { value: 540 }, RelatedObjects: [{ value: 32 }] },
		} })
		expect(await material(api, 27)).toEqual({ name: 'Material', fromType: true, properties: [{ name: 'Material', value: 'Brick' }] })
		expect(await material(api, 32)).toBeUndefined()
	})

	it('asks for no line of a reference that is not there', async () => {
		const api = fakeApi({ extra: { 130: { Material: { value: 103 }, Profile: null, Name: null }, 121: { ForLayerSet: null } } })
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		for (const id of [26, 27, 28, 29, 30, 31, 32]) {
			await reader.read(id)
		}
		await reader.index([26, 27, 28, 29, 30, 31, 32])
		expect(api.GetLine.mock.calls.filter(([, id]) => !Number.isFinite(id))).toEqual([])
		expect((await reader.read(29)).sets.find((set) => set.name === 'Material').properties).toEqual([{ name: 'Profile 1', value: 'Steel S355' }])
	})

	it('takes the project\'s length unit over one assigned elsewhere earlier in the file', async () => {
		// An IFC4 project library in inches, written before the project's own millimetres
		const extra = { 320: { Units: [{ value: 304 }] } }
		expect((await material(fakeApi({ extra, assignments: [320, 300], project: 300 }), 26)).properties[0].value).toBe('Plaster, 12.5 mm')
		// Without a project naming its units, the first length unit in the file
		expect((await material(fakeApi({ extra, assignments: [320, 300], project: null }), 26)).properties[0].value).toBe('Plaster, 12.5 ft')
	})

	it('writes a micrometre with its symbol', async () => {
		const extra = { 305: { UnitType: enumValue('LENGTHUNIT'), Prefix: enumValue('MICRO'), Name: enumValue('METRE') } }
		expect((await material(fakeApi({ units: [305], extra }), 26)).properties[0].value).toBe('Plaster, 12.5 µm')
	})

	it('lets the filter find an element by what it is made of', async () => {
		const api = fakeApi()
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		const index = await reader.index([26, 27, 28, 29, 30, 31, 32])
		const found = (id) => (index.get(id) ?? []).flat().map((p) => `${p.name}: ${p.value}`)

		expect(found(26)).toEqual(expect.arrayContaining(['Layer 1: Plaster, 12.5 mm', 'Core: Brick, 215 mm']))
		expect(found(27)).toContain('Material: Brick')
		expect(found(28)).toContain('Material: Concrete C30/37')
		expect(found(29)).toContain('Profile 1: Steel S355, HEA200')
		expect(found(32)).toEqual([])
		// A material's lines are read once, however many elements it is given to
		expect(api.GetLine.mock.calls.filter(([, id]) => id === 101)).toHaveLength(1)
	})
})

describe('how an element is classified', () => {
	/**
	 * A wall classified three ways (10), a wall of its type's class (11), a wall written as
	 * IFC2X3 writes it (12), a beam of none (13), a column whose reference names itself as
	 * its source (14), and a slab of many (15)
	 */
	const fakeApi = (extra = {}) => {
		const lines = {
			10: { Name: wrap('North wall') },
			11: { Name: wrap('South wall') },
			12: { Name: wrap('East wall') },
			13: { Name: wrap('Beam') },
			14: { Name: wrap('Column') },
			15: { Name: wrap('Slab') },
			60: { Name: wrap('Basic wall') },
			100: { Name: wrap('Brick') },
			// IFC4: a system, and references with an Identification
			20: { Source: wrap('NBS'), Edition: wrap('2015'), EditionDate: null, Name: wrap('Uniclass 2015'), Description: null, Location: null, ReferenceTokens: null },
			21: { Location: wrap('https://uniclass.thenbs.com/taxon/ss_25_10_30', 'IFCURIREFERENCE'), Identification: wrap('Ss_25_10_30', 'IFCIDENTIFIER'), Name: wrap('Wall systems'), ReferencedSource: { type: 5, value: 20 }, Description: null, Sort: null },
			23: { Location: null, Identification: wrap('EF_25_10', 'IFCIDENTIFIER'), Name: wrap('External walls'), ReferencedSource: { type: 5, value: 20 }, Description: null, Sort: null },
			25: { Location: null, Identification: wrap('21-02 10 10', 'IFCIDENTIFIER'), Name: wrap('Exterior Walls'), ReferencedSource: null, Description: null, Sort: null },
			27: { Location: null, Identification: wrap('Ss_25', 'IFCIDENTIFIER'), Name: wrap('Wall and barrier systems'), ReferencedSource: { type: 5, value: 20 }, Description: null, Sort: null },
			28: { Location: null, Identification: wrap('Ss_25_10', 'IFCIDENTIFIER'), Name: wrap('Framed wall systems'), ReferencedSource: { type: 5, value: 27 }, Description: null, Sort: null },
			// IFC2X3: a system, references with an ItemReference, and a notation
			30: { Source: wrap('CSI'), Edition: wrap('1998'), EditionDate: null, Name: wrap('Uniformat') },
			31: { Location: null, ItemReference: wrap('B2010', 'IFCIDENTIFIER'), Name: wrap('Exterior Walls'), ReferencedSource: { type: 5, value: 30 } },
			32: { Location: wrap('http://x'), ItemReference: wrap('21-02 10 10', 'IFCIDENTIFIER'), Name: null, ReferencedSource: null },
			33: { NotationFacets: [{ type: 5, value: 34 }, { type: 5, value: 35 }] },
			34: { NotationValue: wrap('B20') },
			35: { NotationValue: wrap('10') },
			// Another system, which only the type is classified in
			50: { Source: wrap('CSI'), Edition: wrap('2012'), EditionDate: null, Name: wrap('OmniClass'), Description: null, Location: null, ReferenceTokens: null },
			51: { Location: null, Identification: wrap('21-02 10 10', 'IFCIDENTIFIER'), Name: wrap('Exterior Walls'), ReferencedSource: { type: 5, value: 50 }, Description: null, Sort: null },
			230: { RelatingClassification: { value: 51 }, RelatedObjects: [{ value: 60 }] },
			40: { Location: null, Identification: wrap('X1', 'IFCIDENTIFIER'), Name: wrap('Loop'), ReferencedSource: { type: 5, value: 40 }, Description: null, Sort: null },
			200: { RelatingClassification: { value: 21 }, RelatedObjects: [{ value: 10 }] },
			201: { RelatingClassification: { value: 25 }, RelatedObjects: [{ value: 10 }] },
			202: { RelatingClassification: { value: 28 }, RelatedObjects: [{ value: 10 }] },
			// The same reference again
			207: { RelatingClassification: { value: 21 }, RelatedObjects: [{ value: 10 }] },
			203: { RelatingClassification: { value: 23 }, RelatedObjects: [{ value: 60 }] },
			204: { RelatingClassification: { value: 31 }, RelatedObjects: [{ value: 12 }] },
			205: { RelatingClassification: { value: 32 }, RelatedObjects: [{ value: 12 }] },
			206: { RelatingClassification: { value: 33 }, RelatedObjects: [{ value: 12 }] },
			208: { RelatingClassification: { value: 40 }, RelatedObjects: [{ value: 14 }] },
			210: { RelatingType: { value: 60 }, RelatedObjects: [{ value: 10 }, { value: 11 }] },
			220: { RelatingMaterial: { value: 100 }, RelatedObjects: [{ value: 10 }] },
			...extra,
		}
		const classified = Object.keys(lines).filter((id) => lines[id].RelatingClassification).map(Number).sort((a, b) => a - b)
		const relations = { 3: [210], 4: [220], 6: [], 7: classified }
		const inverse = { HasAssociations: {}, IsTypedBy: {} }
		for (const [key, types] of [['HasAssociations', [4, 7]], ['IsTypedBy', [3]]]) {
			for (const relation of types.flatMap((type) => relations[type]).sort((a, b) => a - b)) {
				for (const { value } of lines[relation].RelatedObjects) {
					(inverse[key][value] ??= []).push({ type: 5, value: relation })
				}
			}
		}
		const ids = (list) => ({ size: () => list.length, get: (i) => list[i] })
		return {
			OpenModel: jest.fn().mockReturnValue(7),
			CloseModel: jest.fn(),
			GetLine: jest.fn((model, id, flatten, withInverse, key) => (withInverse && lines[id] ? { ...lines[id], [key]: inverse[key]?.[id] ?? [] } : lines[id])),
			GetLineIDsWithType: jest.fn((model, type) => ids(relations[type] ?? [])),
			properties: {
				getPropertySets: jest.fn(async () => []),
			},
		}
	}
	const file = () => ({ arrayBuffer: async () => new ArrayBuffer(8) })
	const classifications = async (api, expressID) => {
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		return (await reader.read(expressID)).sets.filter((set) => set.name === 'Classification')
	}
	const classification = async (api, expressID) => (await classifications(api, expressID))[0]

	it('lists each reference under its system, as its code and title, once each', async () => {
		expect(await classification(fakeApi(), 10)).toEqual({
			name: 'Classification',
			fromType: false,
			properties: [
				{ name: 'Uniclass 2015', value: 'Ss_25_10_30 – Wall systems' },
				{ name: 'Classification', value: '21-02 10 10 – Exterior Walls' },
				// Under a reference under the system: the system's name, its own code
				{ name: 'Uniclass 2015', value: 'Ss_25_10 – Framed wall systems' },
			],
		})
	})

	it('reads them as IFC2X3 writes them: an item reference, a code alone, a notation', async () => {
		expect((await classification(fakeApi(), 12)).properties).toEqual([
			{ name: 'Uniformat', value: 'B2010 – Exterior Walls' },
			{ name: 'Classification', value: '21-02 10 10' },
			{ name: 'Classification', value: 'B20 10' },
		])
	})

	it('takes the type\'s for an element with none of its own, and says so', async () => {
		expect(await classifications(fakeApi(), 11)).toEqual([{ name: 'Classification', fromType: true, properties: [{ name: 'Uniclass 2015', value: 'EF_25_10 – External walls' }, { name: 'OmniClass', value: '21-02 10 10 – Exterior Walls' }] }])
	})

	it('takes the type\'s in the systems the element has none of its own in, and says so', async () => {
		// The wall's own Uniclass code stands for its type's; its type's OmniClass code is the only one
		expect((await classifications(fakeApi(), 10)).map(({ fromType, properties }) => [fromType, properties.map((p) => `${p.name}: ${p.value}`)])).toEqual([
			[false, ['Uniclass 2015: Ss_25_10_30 – Wall systems', 'Classification: 21-02 10 10 – Exterior Walls', 'Uniclass 2015: Ss_25_10 – Framed wall systems']],
			[true, ['OmniClass: 21-02 10 10 – Exterior Walls']],
		])
	})

	it('follows a reference up as many as 8 sources to its system', async () => {
		const chain = (length, first) => {
			const lines = { [first]: { Source: wrap('X'), Edition: null, Name: wrap('Deep') } }
			for (let i = 1; i <= length; i++) {
				lines[first + i] = { Identification: wrap(`L${i}`, 'IFCIDENTIFIER'), Name: null, ReferencedSource: { type: 5, value: first + i - 1 } }
			}
			return lines
		}
		const api = fakeApi({
			...chain(8, 800), 900: { RelatingClassification: { value: 808 }, RelatedObjects: [{ value: 13 }] },
			...chain(9, 820), 901: { RelatingClassification: { value: 829 }, RelatedObjects: [{ value: 14 }] },
		})
		expect((await classification(api, 13)).properties).toEqual([{ name: 'Deep', value: 'L8' }])
		expect((await classification(api, 14)).properties).toContainEqual({ name: 'Classification', value: 'L9' })
	})

	it('shows a code its title repeats once', async () => {
		const api = fakeApi({ 41: { Identification: wrap('Wall', 'IFCIDENTIFIER'), Name: wrap('Wall'), ReferencedSource: { type: 5, value: 20 } }, 902: { RelatingClassification: { value: 41 }, RelatedObjects: [{ value: 13 }] } })
		expect((await classification(api, 13)).properties).toEqual([{ name: 'Uniclass 2015', value: 'Wall' }])
	})

	it('names a system an element is classified by as a whole', async () => {
		const api = fakeApi({ 209: { RelatingClassification: { value: 20 }, RelatedObjects: [{ value: 13 }] } })
		expect((await classification(api, 13)).properties).toEqual([{ name: 'Classification', value: 'Uniclass 2015' }])
	})

	it('gives a reference with only its location that, under its system', async () => {
		const api = fakeApi({ 42: { Location: wrap('https://uniclass.thenbs.com/taxon/ss_25', 'IFCURIREFERENCE'), Identification: null, Name: null, ReferencedSource: { type: 5, value: 20 }, Description: null, Sort: null }, 903: { RelatingClassification: { value: 42 }, RelatedObjects: [{ value: 13 }] } })
		expect((await classification(api, 13)).properties).toEqual([{ name: 'Uniclass 2015', value: 'https://uniclass.thenbs.com/taxon/ss_25' }])
	})

	it('lets a reference of only a location leave its system to the type\'s code', async () => {
		const api = fakeApi({ 42: { Location: wrap('https://uniclass.thenbs.com/', 'IFCURIREFERENCE'), Identification: null, Name: null, ReferencedSource: { type: 5, value: 20 }, Description: null, Sort: null }, 903: { RelatingClassification: { value: 42 }, RelatedObjects: [{ value: 11 }] } })
		expect((await classifications(api, 11)).map(({ fromType, properties }) => [fromType, properties.map((p) => `${p.name}: ${p.value}`)])).toEqual([
			[false, ['Uniclass 2015: https://uniclass.thenbs.com/']],
			[true, ['Uniclass 2015: EF_25_10 – External walls', 'OmniClass: 21-02 10 10 – Exterior Walls']],
		])
	})

	it('lists nothing for an element of none', async () => {
		expect(await classification(fakeApi(), 13)).toBeUndefined()
	})

	it('names no system for a reference whose sources go round', async () => {
		expect((await classification(fakeApi(), 14)).properties).toEqual([{ name: 'Classification', value: 'X1 – Loop' }])
	})

	it('lists at most 20', async () => {
		// References that give nothing do not count
		const extra = { 590: { Identification: null, Name: null, ReferencedSource: null }, 591: { RelatingClassification: { value: 590 }, RelatedObjects: [{ value: 15 }] } }
		for (let i = 0; i < 25; i++) {
			extra[600 + i] = { Identification: wrap(`C${i}`, 'IFCIDENTIFIER'), Name: null, ReferencedSource: null }
			extra[700 + i] = { RelatingClassification: { value: 600 + i }, RelatedObjects: [{ value: 15 }] }
		}
		const rows = (await classification(fakeApi(extra), 15)).properties
		expect(rows).toHaveLength(20)
		expect(rows[0]).toEqual({ name: 'Classification', value: 'C0' })
	})

	it('comes after the material, before the property sets', async () => {
		const api = fakeApi({ 10: { Name: wrap('North wall'), Description: wrap('Outer leaf') }, 400: { Name: wrap('IsExternal'), NominalValue: { type: 3, value: true } } })
		api.properties.getPropertySets.mockImplementation(async (model, id, recursive, includeTypes) => (includeTypes ? [] : [{ Name: wrap('Pset_WallCommon'), HasProperties: [{ value: 400 }] }]))
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		expect((await reader.read(10)).sets.map((set) => set.name)).toEqual(['Attributes', 'Material', 'Classification', 'Classification', 'Pset_WallCommon'])
	})

	it('reads only the chosen element\'s own relations, each once', async () => {
		const api = fakeApi()
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		await reader.read(10)
		// No other element's relations
		for (const relation of [204, 205, 206, 208]) {
			expect(api.GetLine).not.toHaveBeenCalledWith(7, relation, false)
		}
		const asked = (id, key) => api.GetLine.mock.calls.filter(([, line, , withInverse, inverseKey]) => line === id && withInverse && inverseKey === key).length
		expect(asked(10, 'HasAssociations')).toBe(1)
		expect(asked(60, 'HasAssociations')).toBe(1)
		expect(asked(10, 'IsTypedBy')).toBe(1)
		// IFC4 named the type; IFC2X3's place for it is not asked
		expect(asked(10, 'IsDefinedBy')).toBe(0)
	})

	it('asks nothing more of an element\'s type in a file of no classifications', async () => {
		const api = fakeApi()
		api.GetLineIDsWithType.mockImplementation((model, type) => {
			const list = { 3: [210], 4: [220] }[type] ?? []
			return { size: () => list.length, get: (i) => list[i] }
		})
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		const { sets } = await reader.read(10)
		expect(sets.map((set) => set.name)).toEqual(['Material'])
		// Its own material: its type is not needed
		expect(api.GetLine.mock.calls.filter(([, , , withInverse]) => withInverse).map(([, line, , , key]) => `${line} ${key}`)).toEqual(['10 HasAssociations'])
	})

	it('lets the filter find elements by them, the type\'s too, reading the relations once', async () => {
		const api = fakeApi()
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		const index = await reader.index([10, 11, 12, 13])
		const rows = (id) => (index.get(id) ?? []).flat().map((p) => `${p.name}: ${p.value}`)
		expect(rows(10).filter((row) => !row.startsWith('Material'))).toEqual(['Uniclass 2015: Ss_25_10_30 – Wall systems', 'Classification: 21-02 10 10 – Exterior Walls', 'Uniclass 2015: Ss_25_10 – Framed wall systems', 'OmniClass: 21-02 10 10 – Exterior Walls'])
		expect(rows(11)).toEqual(['Uniclass 2015: EF_25_10 – External walls', 'OmniClass: 21-02 10 10 – Exterior Walls'])
		expect(rows(12)).toContain('Classification: B20 10')
		expect(rows(13).filter((row) => row.startsWith('Classification') || row.startsWith('Uniclass'))).toEqual([])
		expect((index.get(10) ?? []).flat().find((p) => p.value === 'Ss_25_10_30 – Wall systems').text).toBe('uniclass 2015: ss_25_10_30 - wall systems')
		await reader.index([10])
		expect(api.GetLineIDsWithType.mock.calls.filter(([, type]) => type === 7)).toHaveLength(1)
	})
})

describe('what groups an element is in', () => {
	const CLASSES = { 101: 'IfcDistributionSystem', 102: 'IfcZone', 103: 'IfcSystem', 104: 'IfcGroup', 105: 'IfcDistributionCircuit', 106: 'IfcBuildingSystem', 107: 'IfcAsset', 108: 'IfcStructuralLoadGroup', 109: 'IFCBUILTSYSTEM', 110: 'IfcElectricalCircuit' }
	/**
	 * A duct in two systems, a circuit and a group (10), a space in a zone and a building
	 * system (11), a beam of none (12), a column in a group of no name (13), a slab in many (14)
	 */
	const fakeApi = (extra = {}, { none = false } = {}) => {
		const lines = {
			10: { Name: wrap('Duct 1') },
			11: { Name: wrap('101') },
			12: { Name: wrap('Beam') },
			13: { Name: wrap('Column') },
			14: { Name: wrap('Slab') },
			20: { type: 101, Name: wrap('Supply Air 1'), LongName: wrap('SA'), PredefinedType: { type: 3, value: 'VENTILATION' } },
			22: { type: 102, Name: wrap('Fire zone A'), LongName: wrap('FZ-A') },
			24: { type: 103, Name: wrap('Plain system') },
			26: { type: 104, Name: wrap('Revit group') },
			27: { type: 105, Name: null, LongName: wrap('Circuit 3') },
			28: { type: 106, Name: wrap('Envelope'), LongName: wrap('Envelope') },
			29: { type: 104, Name: null },
			30: { type: 107, Name: wrap('Asset 7') },
			31: { type: 108, Name: wrap('Load group') },
			200: { RelatingGroup: { value: 20 }, RelatedObjects: [{ value: 10 }] },
			201: { RelatingGroup: { value: 22 }, RelatedObjects: [{ value: 11 }] },
			203: { RelatingGroup: { value: 26 }, RelatedObjects: [{ value: 10 }] },
			204: { RelatingGroup: { value: 27 }, RelatedObjects: [{ value: 10 }] },
			// The same system again
			205: { RelatingGroup: { value: 20 }, RelatedObjects: [{ value: 10 }] },
			206: { RelatingGroup: { value: 28 }, RelatedObjects: [{ value: 11 }] },
			207: { RelatingGroup: { value: 29 }, RelatedObjects: [{ value: 13 }] },
			// By a factor
			202: { RelatingGroup: { value: 24 }, RelatedObjects: [{ value: 10 }], Factor: { type: 4, value: 0.5 } },
			// An assignment to a process names no group
			209: { RelatingProcess: { value: 300 }, RelatedObjects: [{ value: 10 }] },
			...extra,
		}
		const byType = (type) => Object.keys(lines).map(Number).filter((id) => lines[id].RelatingGroup && (type === 9) === ('Factor' in lines[id])).sort((a, b) => a - b)
		const relations = none ? {} : { 8: byType(8), 9: byType(9), 99: [209] }
		const inverse = {}
		for (const relation of Object.values(relations).flat().sort((a, b) => a - b)) {
			for (const { value } of lines[relation].RelatedObjects) {
				(inverse[value] ??= []).push({ type: 5, value: relation })
			}
		}
		const ids = (list) => ({ size: () => list.length, get: (i) => list[i] })
		return {
			OpenModel: jest.fn().mockReturnValue(7),
			CloseModel: jest.fn(),
			GetLine: jest.fn((model, id, flatten, withInverse, key) => (withInverse && lines[id] ? { ...lines[id], [key]: key === 'HasAssignments' ? inverse[id] ?? [] : [] } : lines[id])),
			GetLineIDsWithType: jest.fn((model, type) => ids(relations[type] ?? [])),
			GetNameFromTypeCode: jest.fn((type) => CLASSES[type]),
			properties: {
				getPropertySets: jest.fn(async () => []),
			},
		}
	}
	const file = () => ({ arrayBuffer: async () => new ArrayBuffer(8) })
	const groups = async (api, expressID) => {
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		return (await reader.read(expressID)).sets.find((set) => set.name === 'Groups')
	}
	const rows = (set) => set.properties.map((p) => `${p.name}: ${p.value}`)

	it('lists each group by its kind, systems first, with its long name where it differs, once each', async () => {
		const set = await groups(fakeApi(), 10)
		expect(set.fromType).toBe(false)
		expect(rows(set)).toEqual(['System: Supply Air 1 (SA)', 'System: Plain system', 'Circuit: Circuit 3', 'Group: Revit group'])
		expect(rows(await groups(fakeApi(), 11))).toEqual(['System: Envelope', 'Zone: Fire zone A (FZ-A)'])
	})

	it('names an asset, and any other kind of group a group', async () => {
		const api = fakeApi({ 210: { RelatingGroup: { value: 30 }, RelatedObjects: [{ value: 12 }] }, 211: { RelatingGroup: { value: 31 }, RelatedObjects: [{ value: 12 }] } })
		expect(rows(await groups(api, 12))).toEqual(['Asset: Asset 7', 'Group: Load group'])
	})

	it('names an IFC4X3 built system a system, and an IFC2X3 electrical circuit a circuit', async () => {
		const api = fakeApi({
			32: { type: 110, Name: wrap('Circuit 4') },
			33: { type: 109, Name: wrap('Facade') },
			210: { RelatingGroup: { value: 32 }, RelatedObjects: [{ value: 12 }] },
			211: { RelatingGroup: { value: 33 }, RelatedObjects: [{ value: 12 }] },
		})
		expect(rows(await groups(api, 12))).toEqual(['System: Facade', 'Circuit: Circuit 4'])
	})

	it('names a group of a class web-ifc cannot name a group', async () => {
		const api = fakeApi()
		api.GetNameFromTypeCode.mockImplementation(() => {
			throw new Error('unknown type')
		})
		expect(rows(await groups(api, 11))).toEqual(['Group: Fire zone A (FZ-A)', 'Group: Envelope'])
	})

	it('lists a group named by both kinds of relation once, in the same order in the panel and the filter', async () => {
		// Zeta (40) by a plain relation after Alpha (41) by a factor
		const api = fakeApi({
			40: { type: 101, Name: wrap('Zeta') },
			41: { type: 101, Name: wrap('Alpha') },
			249: { RelatingGroup: { value: 41 }, RelatedObjects: [{ value: 12 }], Factor: { type: 4, value: 1 } },
			250: { RelatingGroup: { value: 40 }, RelatedObjects: [{ value: 12 }] },
			251: { RelatingGroup: { value: 40 }, RelatedObjects: [{ value: 12 }], Factor: { type: 4, value: 1 } },
		})
		const panel = rows(await groups(api, 12))
		expect(panel).toEqual(['System: Zeta', 'System: Alpha'])
		const reader = await openIfcProperties(file())
		const index = await reader.index([12])
		expect(index.get(12).flat().map((p) => `${p.name}: ${p.value}`).filter((row) => row.startsWith('System'))).toEqual(panel)
	})

	it('gives the filter one list of rows for every element in the same groups', async () => {
		const api = fakeApi({ 212: { RelatingGroup: { value: 22 }, RelatedObjects: [{ value: 15 }] }, 213: { RelatingGroup: { value: 28 }, RelatedObjects: [{ value: 15 }] }, 15: { Name: wrap('102') } })
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		const index = await reader.index([11, 15])
		const listOf = (id) => index.get(id).find((entry) => Array.isArray(entry) && entry.some((p) => p.name === 'Zone'))
		expect(listOf(11)).toBeDefined()
		expect(listOf(15)).toBe(listOf(11))
	})

	it('lists nothing for an element in no group, or in one of no name', async () => {
		expect(await groups(fakeApi(), 12)).toBeUndefined()
		expect(await groups(fakeApi(), 13)).toBeUndefined()
	})

	it('lists at most 20', async () => {
		const extra = {}
		for (let i = 0; i < 25; i++) {
			extra[600 + i] = { type: 104, Name: wrap(`G${i}`) }
			extra[700 + i] = { RelatingGroup: { value: 600 + i }, RelatedObjects: [{ value: 14 }] }
		}
		// A system named after the groups: it is listed, first
		extra[650] = { type: 101, Name: wrap('Late system') }
		extra[750] = { RelatingGroup: { value: 650 }, RelatedObjects: [{ value: 14 }] }
		const set = await groups(fakeApi(extra), 14)
		expect(set.properties).toHaveLength(20)
		expect(set.properties[0]).toEqual({ name: 'System', value: 'Late system' })
		expect(set.properties[1]).toEqual({ name: 'Group', value: 'G0' })
	})

	it('comes after the attributes, before the property sets', async () => {
		const api = fakeApi({ 10: { Name: wrap('Duct 1'), Description: wrap('Main run') }, 400: { Name: wrap('IsExternal'), NominalValue: { type: 3, value: true } } })
		api.properties.getPropertySets.mockImplementation(async (model, id, recursive, includeTypes) => (includeTypes ? [] : [{ Name: wrap('Pset_DuctSegmentCommon'), HasProperties: [{ value: 400 }] }]))
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		expect((await reader.read(10)).sets.map((set) => set.name)).toEqual(['Attributes', 'Groups', 'Pset_DuctSegmentCommon'])
	})

	it('asks an element for its groups only in a file that has any', async () => {
		const api = fakeApi({}, { none: true })
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		await reader.read(10)
		expect(api.GetLine.mock.calls.filter(([, , , withInverse, key]) => withInverse && key === 'HasAssignments')).toEqual([])
	})

	it('lets the filter find elements by them, reading the relations once', async () => {
		const api = fakeApi()
		createIfcApi.mockResolvedValue(api)
		const reader = await openIfcProperties(file())
		const index = await reader.index([10, 11, 12])
		const shown = (id) => (index.get(id) ?? []).flat().map((p) => `${p.name}: ${p.value}`).filter((row) => /^(System|Zone|Circuit|Group|Asset):/.test(row))
		expect(shown(10)).toEqual(['System: Supply Air 1 (SA)', 'System: Plain system', 'Circuit: Circuit 3', 'Group: Revit group'])
		expect(shown(11)).toEqual(['System: Envelope', 'Zone: Fire zone A (FZ-A)'])
		expect(shown(12)).toEqual([])
		await reader.index([10])
		expect(api.GetLine.mock.calls.filter(([, id, , withInverse]) => id === 200 && !withInverse)).toHaveLength(1)
	})
})

describe('units', () => {
	const enumValue = (value) => ({ type: 3, value })
	const si = (type, name, prefix = null) => ({ UnitType: enumValue(type), Prefix: prefix && enumValue(prefix), Name: enumValue(name) })
	const converted = (type, name) => ({ UnitType: enumValue(type), Name: wrap(name), ConversionFactor: { type: 5, value: 1 } })
	const measure = (value, name) => wrap(value, name)

	it.each([
		[si('LENGTHUNIT', 'METRE'), 'm'],
		[si('LENGTHUNIT', 'METRE', 'MILLI'), 'mm'],
		[si('AREAUNIT', 'SQUARE_METRE'), 'm²'],
		[si('AREAUNIT', 'SQUARE_METRE', 'MILLI'), 'mm²'],
		[si('VOLUMEUNIT', 'CUBIC_METRE'), 'm³'],
		[si('MASSUNIT', 'GRAM', 'KILO'), 'kg'],
		[si('TIMEUNIT', 'SECOND'), 's'],
		[si('THERMODYNAMICTEMPERATUREUNIT', 'DEGREE_CELSIUS'), '°C'],
		[si('PRESSUREUNIT', 'PASCAL', 'KILO'), 'kPa'],
		[si('POWERUNIT', 'WATT'), 'W'],
		[si('PLANEANGLEUNIT', 'RADIAN'), 'rad'],
		[converted('LENGTHUNIT', 'FOOT'), 'ft'],
		[converted('LENGTHUNIT', 'inch'), 'in'],
		[converted('AREAUNIT', 'square foot'), 'ft²'],
		[converted('VOLUMEUNIT', 'CUBIC_FOOT'), 'ft³'],
		[converted('MASSUNIT', 'pound'), 'lb'],
		[converted('PLANEANGLEUNIT', 'DEGREE'), '°'],
		[converted('LENGTHUNIT', 'furlong'), ''],
		// An IfcContextDependentUnit has no prefix and no factor: its name is not an SI unit's
		[{ UnitType: enumValue('LENGTHUNIT'), Name: wrap('METRE') }, ''],
		[{ UnitType: enumValue('USERDEFINED'), Elements: [] }, ''],
		[null, ''],
	])('the symbol of %j is %j', (unit, symbol) => {
		expect(unitSymbol(unit)).toBe(symbol)
	})

	it('knows a measure\'s kind of unit by its type', () => {
		expect(measureUnitType(measure(200, 'IFCPOSITIVELENGTHMEASURE'))).toBe('LENGTHUNIT')
		expect(measureUnitType(measure(2, 'IFCNONNEGATIVELENGTHMEASURE'))).toBe('LENGTHUNIT')
		expect(measureUnitType(measure(12, 'IFCAREAMEASURE'))).toBe('AREAUNIT')
		expect(measureUnitType(measure(500, 'IFCMASSMEASURE'))).toBe('MASSUNIT')
		expect(measureUnitType(measure(20, 'IFCTHERMODYNAMICTEMPERATUREMEASURE'))).toBe('THERMODYNAMICTEMPERATUREUNIT')
		expect(measureUnitType(measure(15, 'IFCPOSITIVEPLANEANGLEMEASURE'))).toBe('PLANEANGLEUNIT')
		expect(measureUnitType(measure('2HR', 'IFCLABEL'))).toBeNull()
		expect(measureUnitType(measure(3, 'IFCCOUNTMEASURE'))).toBeNull()
		expect(measureUnitType(measure(0.5, 'IFCRATIOMEASURE'))).toBeNull()
		expect(measureUnitType(null)).toBeNull()
	})

	it('writes a value with its unit: a space before a symbol, none before a degree of angle', () => {
		expect(withUnit('200', 'mm')).toBe('200 mm')
		expect(withUnit('20', '°C')).toBe('20 °C')
		expect(withUnit('15', '°')).toBe('15°')
		expect(withUnit('3', '')).toBe('3')
		expect(withUnit('', 'mm')).toBe('')
	})

	it('gives a row its unit, and a range its unit once', () => {
		const unitOf = (wrapped) => (measureUnitType(wrapped) === 'LENGTHUNIT' ? 'mm' : '')
		expect(propertyRow({ Name: wrap('Width'), NominalValue: measure(200, 'IFCLENGTHMEASURE') }, unitOf)).toEqual({ name: 'Width', value: '200 mm' })
		expect(propertyRow({ Name: wrap('FireRating'), NominalValue: wrap('2HR') }, unitOf)).toEqual({ name: 'FireRating', value: '2HR' })
		expect(propertyRow({ Name: wrap('Range'), LowerBoundValue: measure(1, 'IFCLENGTHMEASURE'), UpperBoundValue: measure(10, 'IFCLENGTHMEASURE') }, unitOf)).toEqual({ name: 'Range', value: '1 – 10 mm' })
		// Without units, as before
		expect(propertyRow({ Name: wrap('Width'), NominalValue: measure(200, 'IFCLENGTHMEASURE') })).toEqual({ name: 'Width', value: '200' })
	})

	it('gives a range with one bound its unit, as at least or at most that', () => {
		const unitOf = () => 'mm'
		expect(propertyRow({ Name: wrap('Min'), LowerBoundValue: measure(1, 'IFCLENGTHMEASURE'), UpperBoundValue: null }, unitOf)).toEqual({ name: 'Min', value: '≥ 1 mm' })
		expect(propertyRow({ Name: wrap('Max'), LowerBoundValue: null, UpperBoundValue: measure(10, 'IFCLENGTHMEASURE') }, unitOf)).toEqual({ name: 'Max', value: '≤ 10 mm' })
		expect(propertyRow({ Name: wrap('Max'), UpperBoundValue: measure(10, 'IFCLENGTHMEASURE') })).toEqual({ name: 'Max', value: '≤ 10' })
	})

	it('gives a list of numbers its unit once, and a list of anything else none', () => {
		const unitOf = (wrapped) => (measureUnitType(wrapped) === 'LENGTHUNIT' ? 'mm' : '')
		expect(propertyRow({ Name: wrap('Widths'), ListValues: [measure(1, 'IFCLENGTHMEASURE'), measure(2, 'IFCLENGTHMEASURE')] }, unitOf)).toEqual({ name: 'Widths', value: '1, 2 mm' })
		expect(propertyRow({ Name: wrap('Marks'), ListValues: [measure(1, 'IFCLENGTHMEASURE'), wrap('A')] }, unitOf)).toEqual({ name: 'Marks', value: '1, A' })
		expect(propertyRow({ Name: wrap('Widths'), ListValues: [measure(1, 'IFCLENGTHMEASURE')] })).toEqual({ name: 'Widths', value: '1' })
		// Measures of different kinds: no one unit is theirs
		expect(propertyRow({ Name: wrap('Mixed'), ListValues: [measure(1, 'IFCLENGTHMEASURE'), measure(2, 'IFCAREAMEASURE')] }, unitOf)).toEqual({ name: 'Mixed', value: '1, 2' })
		// The list's own unit, given with the list
		const own = (wrapped, line) => (line.Unit ? 'kg' : 'mm')
		expect(propertyRow({ Name: wrap('Masses'), ListValues: [measure(1, 'IFCMASSMEASURE'), measure(2, 'IFCMASSMEASURE')], Unit: { value: 9 } }, own)).toEqual({ name: 'Masses', value: '1, 2 kg' })
	})

	it('gives a unit only to a number: a yes, a no or a label stays as it is', () => {
		const unitOf = () => 'mm'
		expect(propertyRow({ Name: wrap('Load bearing'), NominalValue: wrap(true, 'IFCBOOLEAN') }, unitOf)).toEqual({ name: 'Load bearing', value: 'Yes' })
		expect(propertyRow({ Name: wrap('Mark'), NominalValue: wrap('W1') }, unitOf)).toEqual({ name: 'Mark', value: 'W1' })
		expect(propertyRow({ Name: wrap('Range'), LowerBoundValue: wrap('A'), UpperBoundValue: wrap('C') }, unitOf)).toEqual({ name: 'Range', value: 'A – C' })
	})

	describe('in a file', () => {
		/** A wall with a set of properties and a set of quantities; the file in mm, kg and degrees */
		const fakeApi = (change = () => {}) => {
			const lines = {
				26: { Name: wrap('North wall') },
				11: { Name: wrap('Width'), NominalValue: measure(200, 'IFCPOSITIVELENGTHMEASURE'), Unit: null },
				12: { Name: wrap('FireRating'), NominalValue: wrap('2HR'), Unit: null },
				13: { Name: wrap('Slope'), NominalValue: measure(15, 'IFCPLANEANGLEMEASURE'), Unit: null },
				22: { Name: wrap('Temperature'), NominalValue: measure(20, 'IFCTHERMODYNAMICTEMPERATUREMEASURE'), Unit: null },
				23: { Name: wrap('Own unit'), NominalValue: measure(2, 'IFCLENGTHMEASURE'), Unit: { type: 5, value: 120 } },
				14: { Name: wrap('Length'), LengthValue: measure(4000, 'IFCLENGTHMEASURE'), Unit: null },
				15: { Name: wrap('NetArea'), AreaValue: measure(12, 'IFCAREAMEASURE'), Unit: null },
				16: { Name: wrap('NetVolume'), VolumeValue: measure(2.4, 'IFCVOLUMEMEASURE'), Unit: null },
				17: { Name: wrap('GrossWeight'), WeightValue: measure(500, 'IFCMASSMEASURE'), Unit: null },
				18: { Name: wrap('Count'), CountValue: measure(3, 'IFCCOUNTMEASURE'), Unit: null },
				19: { Name: wrap('Height'), LengthValue: measure(3, 'IFCLENGTHMEASURE'), Unit: { type: 5, value: 120 } },
				50: { Name: wrap('Pset_WallCommon'), HasProperties: [11, 12, 13, 22, 23].map((value) => ({ value })) },
				51: { Name: wrap('Qto_WallBaseQuantities'), Quantities: [14, 15, 16, 17, 18, 19].map((value) => ({ value })) },
				70: { RelatingPropertyDefinition: { value: 50 }, RelatedObjects: [{ value: 26 }] },
				71: { RelatingPropertyDefinition: { value: 51 }, RelatedObjects: [{ value: 26 }] },
				101: si('LENGTHUNIT', 'METRE', 'MILLI'),
				102: si('AREAUNIT', 'SQUARE_METRE'),
				103: si('VOLUMEUNIT', 'CUBIC_METRE'),
				104: si('MASSUNIT', 'GRAM', 'KILO'),
				105: si('THERMODYNAMICTEMPERATUREUNIT', 'DEGREE_CELSIUS'),
				106: converted('PLANEANGLEUNIT', 'DEGREE'),
				// An earlier assignment, of a library: its feet are not the project's
				109: converted('LENGTHUNIT', 'FOOT'),
				110: { Units: [{ value: 109 }] },
				111: { Units: [101, 102, 103, 104, 105, 106].map((value) => ({ value })) },
				112: { UnitsInContext: { value: 111 } },
				120: si('LENGTHUNIT', 'METRE'),
			}
			const relations = { 2: [70, 71], 5: [110, 111], 6: [112] }
			change(lines, relations)
			const ids = (list) => ({ size: () => list.length, get: (i) => list[i] })
			return {
				OpenModel: jest.fn().mockReturnValue(7),
				CloseModel: jest.fn(),
				GetLine: jest.fn((model, id) => lines[id]),
				GetLineIDsWithType: jest.fn((model, type) => ids(relations[type] ?? [])),
				properties: {
					getPropertySets: jest.fn(async (model, id, recursive, includeTypes) => (includeTypes ? [] : [lines[50], lines[51]])),
				},
			}
		}
		const file = () => ({ arrayBuffer: async () => new ArrayBuffer(8) })
		const shown = [
			'Width: 200 mm', 'FireRating: 2HR', 'Slope: 15°', 'Temperature: 20 °C', 'Own unit: 2 m',
			'Length: 4000 mm', 'NetArea: 12 m²', 'NetVolume: 2.4 m³', 'GrossWeight: 500 kg', 'Count: 3', 'Height: 3 m',
		]

		it('shows each property and quantity in the project\'s unit for its kind, or its own', async () => {
			createIfcApi.mockResolvedValue(fakeApi())
			const reader = await openIfcProperties(file())
			const { sets } = await reader.read(26)
			expect(sets.flatMap((set) => set.properties.map((p) => `${p.name}: ${p.value}`))).toEqual(shown)
		})

		it('lets the filter find them with their units', async () => {
			createIfcApi.mockResolvedValue(fakeApi())
			const reader = await openIfcProperties(file())
			const index = await reader.index([26])
			expect(index.get(26).flat().map((p) => `${p.name}: ${p.value}`)).toEqual(shown)
			expect(index.get(26).flat()[0].text).toBe('width: 200 mm')
		})

		it('reads the file\'s units once', async () => {
			const api = fakeApi()
			createIfcApi.mockResolvedValue(api)
			const reader = await openIfcProperties(file())
			await reader.read(26)
			await reader.read(26)
			await reader.index([26])
			expect(api.GetLineIDsWithType.mock.calls.filter(([, type]) => type === 6)).toHaveLength(1)
		})

		it('gives an enumerated value its enumeration\'s unit, or the file\'s', async () => {
			createIfcApi.mockResolvedValue(fakeApi((lines) => {
				lines[24] = { Name: wrap('Size'), EnumerationValues: [measure(10, 'IFCLENGTHMEASURE')], EnumerationReference: { type: 5, value: 25 } }
				lines[25] = { Name: wrap('Sizes'), EnumerationValues: [measure(10, 'IFCLENGTHMEASURE'), measure(20, 'IFCLENGTHMEASURE')], Unit: { type: 5, value: 109 } }
				lines[27] = { Name: wrap('Depth'), EnumerationValues: [measure(5, 'IFCLENGTHMEASURE')], EnumerationReference: { type: 5, value: 28 } }
				lines[28] = { Name: wrap('Depths'), EnumerationValues: [measure(5, 'IFCLENGTHMEASURE')], Unit: null }
				lines[50] = { Name: wrap('Pset_WallCommon'), HasProperties: [24, 27].map((value) => ({ value })) }
			}))
			const reader = await openIfcProperties(file())
			const { sets } = await reader.read(26)
			expect(sets[0].properties).toEqual([{ name: 'Size', value: '10 ft' }, { name: 'Depth', value: '5 mm' }])
		})

		it('gives no unit of a library to a kind the project leaves out', async () => {
			createIfcApi.mockResolvedValue(fakeApi((lines) => {
				lines[108] = converted('AREAUNIT', 'square foot')
				lines[110] = { Units: [{ value: 109 }, { value: 108 }] }
				lines[111] = { Units: [101, 103, 104, 105, 106].map((value) => ({ value })) }
			}))
			const reader = await openIfcProperties(file())
			const { sets } = await reader.read(26)
			const rows = sets.flatMap((set) => set.properties.map((p) => `${p.name}: ${p.value}`))
			expect(rows).toContain('NetArea: 12')
			expect(rows).toContain('Width: 200 mm')
		})

		it('takes the units a file assigns when it has no project to give them', async () => {
			createIfcApi.mockResolvedValue(fakeApi((lines, relations) => {
				relations[5] = [111]
				relations[6] = []
			}))
			const reader = await openIfcProperties(file())
			const { sets } = await reader.read(26)
			expect(sets.flatMap((set) => set.properties.map((p) => `${p.name}: ${p.value}`))).toEqual(shown)
		})
	})
})
