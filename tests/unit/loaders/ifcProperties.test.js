/**
 * An IFC element's properties, as the Parts panel shows them: how web-ifc's wrapped values
 * are written out, which of a property's fields is its value, and that an element's
 * property sets (and those of its type) are read from the lines that belong to it, and that
 * the whole file's are read in one pass for the filter to search.
 */
import { formatValue, openIfcProperties, propertyRow } from '../../../src/loaders/ifcProperties.js'
import { createIfcApi, ifcTypeLabel } from '../../../src/loaders/ifcRuntime.js'

// The WASM build is not loaded here
jest.mock('web-ifc', () => ({ IfcAPI: class {}, IFCRELCONTAINEDINSPATIALSTRUCTURE: 1, IFCRELDEFINESBYPROPERTIES: 2, IFCRELDEFINESBYTYPE: 3 }))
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
