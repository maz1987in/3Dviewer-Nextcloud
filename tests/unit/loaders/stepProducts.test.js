/**
 * What a STEP file says about its products, read from its text and kept on the parts OCCT
 * names after them.
 */
import * as THREE from 'three'
import { attachStepProducts, readProducts, readStepProducts } from '../../../src/loaders/stepProducts.js'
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

describe('measures', () => {
	const KG = '(MASS_UNIT() NAMED_UNIT(*) SI_UNIT(.KILO.,.GRAM.))'
	const MM = '( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.) )'
	const M = '(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT($,.METRE.))'
	const S = '(NAMED_UNIT(*) SI_UNIT($,.SECOND.) TIME_UNIT())'
	/** The Bolt's attributes, of a file with these items and these other lines */
	const attributes = (items, ...lines) => {
		const products = readStepProducts(step(
			...product(10, 'B-12', 'Bolt'),
			...property(20, 'user defined attributes', 12, ...items),
			...lines,
		))
		return products.get('Bolt').groups[0]?.properties ?? []
	}
	const item = (name, value, unit) => `MEASURE_REPRESENTATION_ITEM('${name}',${value},#${unit})`

	it('shows a measure with its SI unit and prefix', () => {
		expect(attributes([
			item('Mass', 'MASS_MEASURE(2.5)', 50),
			item('Length', 'LENGTH_MEASURE(120.)', 51),
			item('Temperature', 'THERMODYNAMIC_TEMPERATURE_MEASURE(20.)', 52),
			item('Pressure', 'PRESSURE_MEASURE(3.)', 53),
		], `#50=${KG};`, `#51=${MM};`,
		'#52=(NAMED_UNIT(*) SI_UNIT($,.DEGREE_CELSIUS.) THERMODYNAMIC_TEMPERATURE_UNIT());',
		'#53=(NAMED_UNIT(*) PRESSURE_UNIT() SI_UNIT(.KILO.,.PASCAL.));')).toEqual([
			{ name: 'Mass', value: { number: 2.5, unit: 'kg' } },
			{ name: 'Length', value: { number: 120, unit: 'mm' } },
			{ name: 'Temperature', value: { number: 20, unit: '°C' } },
			{ name: 'Pressure', value: { number: 3, unit: 'kPa' } },
		])
	})

	it('shows a unit converted from another by its symbol, or by its name as written', () => {
		expect(attributes([
			item('Width', 'LENGTH_MEASURE(2.)', 50),
			item('Angle', 'PLANE_ANGLE_MEASURE(30.)', 51),
			item('Weight', 'MASS_MEASURE(4.)', 52),
			item('Capacity', 'VOLUME_MEASURE(5.)', 53),
		], "#50=(CONVERSION_BASED_UNIT('INCH',#60) LENGTH_UNIT() NAMED_UNIT(#61));",
		"#51=(CONVERSION_BASED_UNIT('degree',#60) NAMED_UNIT(#61) PLANE_ANGLE_UNIT());",
		"#52=(CONVERSION_BASED_UNIT('Pound',#60) MASS_UNIT() NAMED_UNIT(#61));",
		"#53=(CONVERSION_BASED_UNIT(' US gallon ',#60) NAMED_UNIT(#61) VOLUME_UNIT());")).toEqual([
			{ name: 'Width', value: { number: 2, unit: 'in' } },
			{ name: 'Angle', value: { number: 30, unit: '°' } },
			{ name: 'Weight', value: { number: 4, unit: 'lb' } },
			{ name: 'Capacity', value: { number: 5, unit: 'US gallon' } },
		])
	})

	it('shows a derived unit as its units with their powers', () => {
		expect(attributes([
			item('Density', 'MASS_DENSITY_MEASURE(7850.)', 50),
			item('Area', 'AREA_MEASURE(12.)', 53),
			item('Rate', 'FREQUENCY_MEASURE(3.)', 55),
			item('Root', 'LENGTH_MEASURE(1.)', 57),
			item('Acceleration', 'ACCELERATION_MEASURE(9.81)', 59),
		], '#50=DERIVED_UNIT((#51,#52));', '#51=DERIVED_UNIT_ELEMENT(#70,1.);', '#52=DERIVED_UNIT_ELEMENT(#71,-3.);',
		'#53=(AREA_UNIT() DERIVED_UNIT((#54)));', '#54=DERIVED_UNIT_ELEMENT(#71,2.);',
		'#55=DERIVED_UNIT((#56));', '#56=DERIVED_UNIT_ELEMENT(#72,-1.);',
		'#57=DERIVED_UNIT((#58));', '#58=DERIVED_UNIT_ELEMENT(#71,0.5);',
		'#59=DERIVED_UNIT((#60,#61));', '#60=DERIVED_UNIT_ELEMENT(#71,1.);', '#61=DERIVED_UNIT_ELEMENT(#72,-2.);',
		`#70=${KG};`, `#71=${M};`, `#72=${S};`)).toEqual([
			{ name: 'Density', value: { number: 7850, unit: 'kg/m³' } },
			{ name: 'Area', value: { number: 12, unit: 'm²' } },
			{ name: 'Rate', value: { number: 3, unit: 's⁻¹' } },
			{ name: 'Root', value: { number: 1, unit: 'm^0.5' } },
			{ name: 'Acceleration', value: { number: 9.81, unit: 'm/s²' } },
		])
	})

	it('puts a unit that has a power or a space of its own in brackets before giving it another', () => {
		expect(attributes([
			item('Squared area', 'AREA_MEASURE(1.)', 50),
			item('Per square inch', 'LENGTH_MEASURE(1.)', 52),
			item('Gallons a second', 'VOLUME_MEASURE(1.)', 54),
			item('Huge power', 'LENGTH_MEASURE(1.)', 57),
			item('Gallon', 'VOLUME_MEASURE(1.)', 59),
		], '#50=DERIVED_UNIT((#51));', '#51=DERIVED_UNIT_ELEMENT(#60,2.);',
		'#52=DERIVED_UNIT((#53));', '#53=DERIVED_UNIT_ELEMENT(#61,-1.);',
		'#54=DERIVED_UNIT((#55,#56));', '#55=DERIVED_UNIT_ELEMENT(#62,1.);', '#56=DERIVED_UNIT_ELEMENT(#72,-1.);',
		'#57=DERIVED_UNIT((#58));', '#58=DERIVED_UNIT_ELEMENT(#71,1.E21);',
		'#59=DERIVED_UNIT((#64));', '#64=DERIVED_UNIT_ELEMENT(#62,1.);',
		'#60=(AREA_UNIT() DERIVED_UNIT((#63)));', '#63=DERIVED_UNIT_ELEMENT(#71,2.);',
		"#61=(CONVERSION_BASED_UNIT('in\\X\\B2',#80) NAMED_UNIT(#81));",
		"#62=(CONVERSION_BASED_UNIT('US gallon',#80) NAMED_UNIT(#81) VOLUME_UNIT());",
		`#71=${M};`, `#72=${S};`)).toEqual([
			{ name: 'Squared area', value: { number: 1, unit: '(m²)²' } },
			{ name: 'Per square inch', value: { number: 1, unit: '(in²)⁻¹' } },
			{ name: 'Gallons a second', value: { number: 1, unit: '(US gallon)/s' } },
			{ name: 'Huge power', value: { number: 1, unit: 'm^1e+21' } },
			{ name: 'Gallon', value: { number: 1, unit: 'US gallon' } },
		])
	})

	it('reads units written as simple instances', () => {
		expect(attributes([
			item('Length', 'LENGTH_MEASURE(1.)', 50),
			item('Height', 'LENGTH_MEASURE(2.)', 51),
			item('Count', 'COUNT_MEASURE(3.)', 52),
		], '#50=SI_UNIT(*,.MILLI.,.METRE.);', "#51=CONVERSION_BASED_UNIT(#61,'FOOT',#60);",
		"#52=(CONTEXT_DEPENDENT_UNIT('parts') NAMED_UNIT(#61));")).toEqual([
			{ name: 'Length', value: { number: 1, unit: 'mm' } },
			{ name: 'Height', value: { number: 2, unit: 'ft' } },
			{ name: 'Count', value: { number: 3, unit: 'parts' } },
		])
	})

	it('reads a measure item written as a complex instance', () => {
		expect(attributes([
			"(MEASURE_REPRESENTATION_ITEM() MEASURE_WITH_UNIT(MASS_MEASURE(1.5),#50) REPRESENTATION_ITEM('Weight'))",
		], `#50=${KG};`)).toEqual([{ name: 'Weight', value: { number: 1.5, unit: 'kg' } }])
	})

	it('leaves out a measure whose unit or number it cannot read', () => {
		expect(attributes([
			"DESCRIPTIVE_REPRESENTATION_ITEM('Material','Steel')",
			item('No unit', 'MASS_MEASURE(1.)', 99),
			item('Not a unit', 'MASS_MEASURE(1.)', 1),
			item('Unknown SI', 'LENGTH_MEASURE(1.)', 50),
			item('Unknown prefix', 'LENGTH_MEASURE(1.)', 51),
			item('No name', 'LENGTH_MEASURE(1.)', 52),
			item('Text', "DESCRIPTIVE_MEASURE('large')", 53),
			item('A curve', 'MASS_MEASURE(1.)', 54),
			item('Unread element', 'MASS_DENSITY_MEASURE(1.)', 55),
		], '#50=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT($,.FURLONG.));',
		'#51=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.CONSTRUCTOR.,.METRE.));',
		"#52=(CONVERSION_BASED_UNIT('  ',#60) LENGTH_UNIT() NAMED_UNIT(#61));",
		`#53=${MM};`,
		// Kept from a complex instance that is no unit, it would read as kilograms
		'#54=(BOUNDED_CURVE() B_SPLINE_CURVE(1,(),.UNSPECIFIED.,.F.,.F.) SI_UNIT(.KILO.,.GRAM.));',
		'#55=DERIVED_UNIT((#56,#57));', `#56=DERIVED_UNIT_ELEMENT(#53,1.);`, '#57=DERIVED_UNIT_ELEMENT(#99,-3.);',
		)).toEqual([{ name: 'Material', value: 'Steel' }])
	})

	it('ends a loop of derived units, and leaves its measure out', () => {
		expect(attributes([
			item('Loop', 'LENGTH_MEASURE(1.)', 50),
			item('Deep', 'LENGTH_MEASURE(1.)', 60),
		], '#50=DERIVED_UNIT((#51));', '#51=DERIVED_UNIT_ELEMENT(#50,1.);',
		...[60, 62, 64, 66, 68].map((n) => `#${n}=DERIVED_UNIT((#${n + 1}));\n#${n + 1}=DERIVED_UNIT_ELEMENT(#${n + 2},1.);`),
		`#70=${M};`)).toEqual([])
		// One level less deep is read
		expect(attributes([item('Deep', 'LENGTH_MEASURE(1.)', 62)],
			...[62, 64, 66, 68].map((n) => `#${n}=DERIVED_UNIT((#${n + 1}));\n#${n + 1}=DERIVED_UNIT_ELEMENT(#${n + 2},1.);`),
			`#70=${M};`)).toEqual([{ name: 'Deep', value: { number: 1, unit: 'm' } }])
	})

	it('leaves out a derived unit of more than 16 elements, or whose symbol is longer than 64 characters', () => {
		const elements = (n, count) => Array.from({ length: count }, (_, i) => `#${n + 1 + i}=DERIVED_UNIT_ELEMENT(#70,1.);`)
		const refs = (n, count) => Array.from({ length: count }, (_, i) => `#${n + 1 + i}`).join(',')
		expect(attributes([
			item('Sixteen', 'LENGTH_MEASURE(1.)', 100),
			item('Seventeen', 'LENGTH_MEASURE(1.)', 200),
		], `#100=DERIVED_UNIT((${refs(100, 16)}));`, ...elements(100, 16),
		`#200=DERIVED_UNIT((${refs(200, 17)}));`, ...elements(200, 17),
		`#70=${M};`).map((property) => property.name)).toEqual(['Sixteen'])

		// Units of 16 elements, each of the unit below, four deep: a symbol of 140,000
		// characters, worked out for each of 2,000 measures
		const levels = [10400, 10300, 10200, 10100].flatMap((n, level) => [
			`#${n}=DERIVED_UNIT((${refs(n, 16)}));`,
			...Array.from({ length: 16 }, (_, i) => `#${n + 1 + i}=DERIVED_UNIT_ELEMENT(#${level === 3 ? 10070 : n - 100},1.);`),
		])
		const many = Array.from({ length: 2000 }, (_, i) => item(`M${i}`, 'LENGTH_MEASURE(1.)', 10400))
		let started = Date.now()
		expect(attributes(many, ...levels, `#10070=${M};`)).toEqual([])
		expect(Date.now() - started).toBeLessThan(1000)

		// Units of 15 elements of the unit below, to the power 0, and a metre, five deep:
		// each reads as "m", from 15⁴ units below it, for each of 2,000 measures
		const square = [10400, 10300, 10200, 10100].flatMap((n, level) => [
			`#${n}=DERIVED_UNIT((${refs(n, 16)}));`,
			...Array.from({ length: 15 }, (_, i) => `#${n + 1 + i}=DERIVED_UNIT_ELEMENT(#${level === 3 ? 10070 : n - 100},0.);`),
			`#${n + 16}=DERIVED_UNIT_ELEMENT(#10070,1.);`,
		])
		started = Date.now()
		expect(attributes(many, ...square, `#10070=${M};`)).toHaveLength(2000)
		expect(Date.now() - started).toBeLessThan(1000)
	})

	it('reads a measure and its unit handed over in pieces as it reads them whole', () => {
		const text = step(
			...product(10, 'B-12', 'Bolt'),
			...property(20, 'user defined attributes', 12, item('Mass', 'MASS_MEASURE(2.5)', 50)),
			`#50=${KG};`,
		)
		const whole = readStepProducts(text)
		expect(whole.get('Bolt').groups[0].properties).toEqual([{ name: 'Mass', value: { number: 2.5, unit: 'kg' } }])
		for (const size of [1, 2, 3, 7, 64]) {
			const pieces = []
			for (let i = 0; i < text.length; i += size) {
				pieces.push(text.slice(i, i + size))
			}
			expect(readStepProducts(pieces)).toEqual(whole)
		}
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

		expect(attachStepProducts(root, readProducts(new TextEncoder().encode(text)))).toBe(3)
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

		expect(attachStepProducts(root, readProducts(new TextEncoder().encode(text)))).toBe(3)
		expect(fileProperties(cubes[0])).toMatchObject({ id: 'CB-100', revision: 'B' })
		expect(fileProperties(kit)).toMatchObject({ id: 'K-1', revision: 'A' })
	})
})
