/**
 * What a STEP file says about its products, read from its text and kept on the parts OCCT
 * names after them.
 */
import * as THREE from 'three'
import { attachStepProducts, readStepProducts } from '../../../src/loaders/stepProducts.js'
import { fileProperties } from '../../../src/utils/fileProperties.js'

/** A STEP file with these lines in its DATA section */
const step = (...lines) => [
	'ISO-10303-21;',
	'HEADER;',
	"FILE_DESCRIPTION(('PRODUCT(''Header'',''Header'','''',());'),'2;1');",
	'ENDSEC;',
	'DATA;',
	"#1=APPLICATION_CONTEXT('core data for automotive mechanical design processes');",
	"#3=PRODUCT_CONTEXT('',#1,'mechanical');",
	"#6=PRODUCT_DEFINITION_CONTEXT('part definition',#1,'design');",
	...lines,
	'ENDSEC;',
	'END-ISO-10303-21;',
].join('\n')

/** A product, its version, its definition and the definition's shape, from #n on */
const product = (n, id, name, description = '', revision = '') => [
	`#${n}=PRODUCT('${id}','${name}','${description}',(#3));`,
	`#${n + 1}=PRODUCT_DEFINITION_FORMATION('${revision}','',#${n});`,
	`#${n + 2}=PRODUCT_DEFINITION('design','',#${n + 1},#6);`,
	`#${n + 3}=PRODUCT_DEFINITION_SHAPE('','',#${n + 2});`,
]

/** A property definition of `definition`, its representation with `items`, and the link */
const property = (n, name, definition, ...items) => [
	`#${n}=PROPERTY_DEFINITION('${name}','',#${definition});`,
	`#${n + 1}=REPRESENTATION('${name}',(${items.map((item, i) => `#${n + 3 + i}`).join(',')}),#1);`,
	`#${n + 2}=PROPERTY_DEFINITION_REPRESENTATION(#${n},#${n + 1});`,
	...items.map((item, i) => `#${n + 3 + i}=${item};`),
]

describe('readStepProducts', () => {
	it('reads a product\'s number, description, revision and attributes', () => {
		const products = readStepProducts(step(
			...product(10, 'B-12', 'Bolt', 'M6 bolt', 'C'),
			...property(20, 'user defined attributes', 12,
				"DESCRIPTIVE_REPRESENTATION_ITEM('Material','Steel 8.8')",
				"VALUE_REPRESENTATION_ITEM('Quantity',COUNT_MEASURE(4.))",
				"VALUE_REPRESENTATION_ITEM('Coated',BOOLEAN(.T.))",
				"MEASURE_REPRESENTATION_ITEM('Mass',MASS_MEASURE(0.01),#1)",
			),
		))

		expect(products.get('Bolt')).toEqual({
			id: 'B-12',
			name: 'Bolt',
			description: 'M6 bolt',
			revision: 'C',
			groups: [{
				name: 'user defined attributes',
				properties: [
					{ name: 'Material', value: 'Steel 8.8' },
					{ name: 'Quantity', value: 4 },
					{ name: 'Coated', value: true },
				],
			}],
		})
		// Nothing from the header
		expect(products.has('Header')).toBe(false)
	})

	it('takes the revision and the attributes of the version with a shape', () => {
		const products = readStepProducts(step(
			"#10=PRODUCT('B-12','Bolt','',(#3));",
			// Version A has no shape; version B is the one drawn
			"#11=PRODUCT_DEFINITION_FORMATION('A','',#10);",
			"#12=PRODUCT_DEFINITION('design','',#11,#6);",
			"#13=PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE('B','',#10,.MADE.);",
			"#14=PRODUCT_DEFINITION('design','',#13,#6);",
			"#15=PRODUCT_DEFINITION_SHAPE('','',#14);",
			"#16=SHAPE_DEFINITION_REPRESENTATION(#15,#17);",
			"#17=ADVANCED_BREP_SHAPE_REPRESENTATION('',(),#1);",
			...property(20, 'user defined attributes', 12, "DESCRIPTIVE_REPRESENTATION_ITEM('Finish','Old')"),
			...property(30, 'user defined attributes', 14, "DESCRIPTIVE_REPRESENTATION_ITEM('Finish','Zinc')"),
		))
		expect(products.get('Bolt')).toMatchObject({
			revision: 'B',
			groups: [{ name: 'user defined attributes', properties: [{ name: 'Finish', value: 'Zinc' }] }],
		})
	})

	it('takes the revision of a version made elsewhere, with no definition', () => {
		const products = readStepProducts(step(
			"#10=PRODUCT('B-12','Bolt','',(#3));",
			"#11=PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE('R2','',#10,.BOUGHT.);",
		))
		expect(products.get('Bolt').revision).toBe('R2')
	})

	it('takes the revision and the attributes of the first version when none has a shape', () => {
		const products = readStepProducts(step(
			"#20=PRODUCT('N-1','Nut','',(#3));",
			"#21=PRODUCT_DEFINITION_FORMATION('1','',#20);",
			"#22=PRODUCT_DEFINITION('design','',#21,#6);",
			"#23=PRODUCT_DEFINITION_FORMATION('2','',#20);",
			"#24=PRODUCT_DEFINITION('design','',#23,#6);",
			...property(30, 'user defined attributes', 24, "DESCRIPTIVE_REPRESENTATION_ITEM('Finish','Later')"),
		))
		expect(products.get('Nut')).toMatchObject({ revision: '1', groups: [] })
	})

	it('reads attributes given to the drawn version itself', () => {
		const products = readStepProducts(step(
			...product(10, 'B-12', 'Bolt', '', 'C'),
			...property(20, 'user defined attributes', 11, "DESCRIPTIVE_REPRESENTATION_ITEM('Finish','Zinc')"),
		))
		expect(products.get('Bolt').groups).toEqual([
			{ name: 'user defined attributes', properties: [{ name: 'Finish', value: 'Zinc' }] },
		])
	})

	it('reads a definition written with its documents as a definition', () => {
		const products = readStepProducts(step(
			"#10=PRODUCT('K-1','Kit','',(#3));",
			"#11=PRODUCT_DEFINITION_FORMATION('A','',#10);",
			"#12=PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS('design','',#11,#6,());",
			"#13=PRODUCT_DEFINITION_SHAPE('','',#12);",
			"#14=SHAPE_DEFINITION_REPRESENTATION(#13,#15);",
			...property(20, 'user defined attributes', 12, "DESCRIPTIVE_REPRESENTATION_ITEM('Owner','Stores')"),
		))
		expect(products.get('Kit')).toMatchObject({
			revision: 'A',
			groups: [{ name: 'user defined attributes', properties: [{ name: 'Owner', value: 'Stores' }] }],
		})
	})

	it('names a product by its id when its name is empty, as OCCT does', () => {
		const products = readStepProducts(step(...product(10, 'l-bracket', '', 'None')))
		expect(products.get('l-bracket')).toMatchObject({ id: 'l-bracket', description: 'None' })
	})

	it('matches neither of two products of the same name', () => {
		const products = readStepProducts(step(
			...product(10, 'N-1', 'Nut'),
			...product(20, 'N-2', 'Nut'),
			...product(30, 'W-1', 'Washer'),
		))
		expect(products.get('Nut')).toBeNull()
		expect(products.get('Washer')).toMatchObject({ id: 'W-1' })
	})

	it('reads properties of the product\'s shape as well, one group a name, without validation properties', () => {
		const products = readStepProducts(step(
			...product(10, 'P-1', 'Plate'),
			...property(20, 'user defined attributes', 12, "DESCRIPTIVE_REPRESENTATION_ITEM('Supplier','ACME')"),
			...property(30, 'user defined attributes', 13, "DESCRIPTIVE_REPRESENTATION_ITEM('Drawing','D-7')"),
			...property(40, 'geometric validation property', 13, "DESCRIPTIVE_REPRESENTATION_ITEM('volume','1000')"),
			...property(50, 'geometric_validation_property', 12, "DESCRIPTIVE_REPRESENTATION_ITEM('area','600')"),
			...property(60, '', 12, "DESCRIPTIVE_REPRESENTATION_ITEM('Finish','Anodised')"),
		))
		expect(products.get('Plate').groups).toEqual([
			{ name: 'user defined attributes', properties: [{ name: 'Supplier', value: 'ACME' }, { name: 'Drawing', value: 'D-7' }] },
			{ name: '', properties: [{ name: 'Finish', value: 'Anodised' }] },
		])
	})

	it('decodes text as Part 21 writes it', () => {
		const products = readStepProducts(step(
			...product(10, 'A-1', "Gr\\X2\\00FC\\X0\\n''s \\X\\E9t\\S\\D \\X4\\0001F600\\X0\\ a\\\\b\\PA\\", "It''s"),
		))
		const [[name, data]] = [...products]
		expect(name).toBe("Grün's étÄ 😀 a\\b")
		expect(data.description).toBe("It's")
	})

	it('reads an instance written over several lines', () => {
		const products = readStepProducts(step(
			"#10 = PRODUCT (\n  'B-12' ,\n  'Bolt' , 'M6' ,\n  ( #3 ) ) ;",
		))
		expect(products.get('Bolt')).toMatchObject({ id: 'B-12', description: 'M6' })
	})

	it('takes no text in a string for an instance', () => {
		const products = readStepProducts(step(
			...product(10, 'B-12', 'Bolt', "see;#60=PRODUCT(''Fake'',''Fake'','''',(#3));"),
		))
		expect([...products.keys()]).toEqual(['Bolt'])
	})

	it('skips an instance it cannot read and reads the rest', () => {
		const products = readStepProducts(step(
			"#10=PRODUCT('X-1','Broken',@@,(#3));",
			...product(20, 'B-12', 'Bolt'),
		))
		expect([...products.keys()]).toEqual(['Bolt'])
	})

	it('passes over comments, an apostrophe in one included', () => {
		const products = readStepProducts(step(
			"/* Bob's notes */",
			"#10=PRODUCT('A-1','Alpha',/* it's */'First',(#3));",
			...product(20, 'B-12', 'Bolt'),
		))
		expect([...products.keys()]).toEqual(['Alpha', 'Bolt'])
		expect(products.get('Alpha').description).toBe('First')
	})

	it('reads a DATA section however its header is written', () => {
		const text = step(...product(10, 'B-12', 'Bolt'))
		expect(readStepProducts(text.replace('DATA;', 'DATA ;')).has('Bolt')).toBe(true)
		expect(readStepProducts(text.replace('DATA;', "DATA('main',(#1));")).has('Bolt')).toBe(true)
	})

	it('reads a file handed over in pieces as it reads it whole', () => {
		const text = step(
			...product(10, 'B-12', "Gr\\X2\\00FC\\X0\\n bolt", 'a;b;c', 'C'),
			...property(20, 'user defined attributes', 12, "DESCRIPTIVE_REPRESENTATION_ITEM('Note','x;#9=PRODUCT(''F'',''F'','''',());y')"),
			"/* a comment; with a ' */",
			...product(40, 'N-1', 'Nut'),
		)
		const whole = readStepProducts(text)
		expect(whole.size).toBe(2)
		for (const size of [1, 2, 3, 7, 64]) {
			const pieces = []
			for (let i = 0; i < text.length; i += size) {
				pieces.push(text.slice(i, i + size))
			}
			expect(readStepProducts(pieces)).toEqual(whole)
		}
	})

	it('reads a crafted file in time linear in its length', () => {
		// A run of quotes, each pair either an empty string or an escaped quote, with no end
		const quotes = `DATA;\n#1=PRODUCT(${"'".repeat(4001)}`
		// Many instances, none of them ended
		const unended = `DATA;\n${'#1=PRODUCT(#2,'.repeat(200000)}`
		for (const source of [quotes, unended]) {
			const started = Date.now()
			expect(readStepProducts(source).size).toBe(0)
			expect(Date.now() - started).toBeLessThan(1000)
		}
	})

	it('reads a string or comment that never ends, over many pieces, in time linear in its length', () => {
		const comment = ['DATA;\n/*', ...Array.from({ length: 1000 }, () => 'x'.repeat(65536))]
		const string = ["DATA;\n#1=PRODUCT('", ...Array.from({ length: 1000 }, () => "''".repeat(4096))]
		for (const pieces of [comment, string]) {
			const started = Date.now()
			expect(readStepProducts(pieces).size).toBe(0)
			expect(Date.now() - started).toBeLessThan(2000)
		}
	})

	it('reads the products after an instance longer than any piece', () => {
		const long = `#5=COORDINATES_LIST('',3,(${'(1.,2.,3.),'.repeat(100000)}(0.,0.,0.)));`
		const text = step(long, ...product(10, 'B-12', 'Bolt'))
		const pieces = []
		for (let i = 0; i < text.length; i += 4096) {
			pieces.push(text.slice(i, i + 4096))
		}
		expect(readStepProducts(pieces).has('Bolt')).toBe(true)
	})

	it('reads a representation of more items than a call can take', () => {
		const count = 150000
		const items = Array.from({ length: count }, (_, i) => `#${1000 + i}=DESCRIPTIVE_REPRESENTATION_ITEM('k${i}','v${i}');`).join('\n')
		const refs = Array.from({ length: count }, (_, i) => `#${1000 + i}`).join(',')
		const products = readStepProducts(step(
			...product(10, 'B-12', 'Bolt'),
			"#20=PROPERTY_DEFINITION('attributes','',#12);",
			`#21=REPRESENTATION('attributes',(${refs}),#1);`,
			'#22=PROPERTY_DEFINITION_REPRESENTATION(#20,#21);',
			items,
		))
		expect(products.get('Bolt').groups[0].properties).toHaveLength(150000)
	})

	it('reads nothing from text that is not STEP', () => {
		expect(readStepProducts('solid cube\nendsolid').size).toBe(0)
	})
})

describe('attachStepProducts', () => {
	it('keeps a product\'s data on every part OCCT named after it', () => {
		// A kit of bolts, an assembly OCCT flattens: its bolts are meshes in it
		const text = step(
			...product(10, 'B-12', 'Bolt', 'M6 bolt', 'C'),
			...product(20, 'K-1', 'Kit'),
		)
		const kit = new THREE.Group()
		kit.name = 'Kit'
		const bolts = [new THREE.Mesh(), new THREE.Mesh()]
		bolts.forEach((bolt) => { bolt.name = 'Bolt' })
		const solid = new THREE.Mesh()
		solid.name = 'SOLID'
		kit.add(...bolts, solid)
		const root = new THREE.Group()
		root.add(kit)

		expect(attachStepProducts(root, new TextEncoder().encode(text).buffer)).toBe(3)
		expect(fileProperties(bolts[1])).toEqual({ kind: 'step', id: 'B-12', description: 'M6 bolt', revision: 'C', groups: [] })
		expect(fileProperties(kit)).toMatchObject({ kind: 'step', id: 'K-1' })
		expect(fileProperties(solid)).toBeNull()
		expect(fileProperties(root)).toBeNull()
	})

	it('gives the parts of an assembly OCCT flattened their data, however the assembly is defined', () => {
		const text = step(
			...product(10, 'CB-100', 'Cube', '', 'B'),
			"#20=PRODUCT('K-1','Kit','',(#3));",
			"#21=PRODUCT_DEFINITION_FORMATION('A','',#20);",
			"#22=PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS('design','',#21,#6,());",
			"#30=NEXT_ASSEMBLY_USAGE_OCCURRENCE('1','','',#22,#12,$);",
			"#31=NEXT_ASSEMBLY_USAGE_OCCURRENCE('2','','',#22,#12,$);",
		)
		const kit = new THREE.Group()
		kit.name = 'Kit'
		const cubes = [new THREE.Mesh(), new THREE.Mesh()]
		cubes.forEach((cube) => { cube.name = 'Cube' })
		kit.add(...cubes)
		const root = new THREE.Group()
		root.add(kit)

		expect(attachStepProducts(root, new TextEncoder().encode(text).buffer)).toBe(3)
		expect(fileProperties(cubes[0])).toMatchObject({ id: 'CB-100', revision: 'B' })
		expect(fileProperties(kit)).toMatchObject({ id: 'K-1', revision: 'A' })
	})
})
