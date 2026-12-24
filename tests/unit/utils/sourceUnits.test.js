/**
 * How many millimetres one scene unit is, by the format the model came from: what 3MF
 * (millimetres) and USDZ (metres) export need to write a model at its real size.
 */
import * as THREE from 'three'
import { millimetresPerUnit, millimetresPerFileUnit, defaultDisplayUnit, isUnitChangeable, fileUnitKey, unitSuffix, rhinoUnit, threeMFUnit, SOURCE_UNITS, changeDigits } from '../../../src/utils/sourceUnits.js'
import { MODEL_EXTENSIONS } from '../../../src/config/viewer-config.js'

describe('millimetresPerUnit', () => {
	it.each([
		['model.glb', 1000],
		['scene.GLTF', 1000],
		['avatar.vrm', 1000],
		['building.ifc', 1000],
		['part.dae', 1000],
		['world.wrl', 1000],
		['capture.usdz', 1000],
		['part.stl', 1],
		['part.3mf', 1],
		['bracket.step', 1],
		['print.gcode', 1],
		['mesh.obj', 1],
		['no-extension', 1],
		[null, 1],
	])('%s → %d', (filename, expected) => {
		expect(millimetresPerUnit(filename)).toBe(expected)
	})

	it('reads the extension of a path, not of a folder', () => {
		expect(millimetresPerUnit('/Models/v1.2/robot.glb')).toBe(1000)
	})

	it('takes a Rhino model\'s own unit, which its loader records', () => {
		const root = new THREE.Group()
		const loaded = new THREE.Object3D()
		loaded.userData.settings = { modelUnitSystem: { name: 'UnitSystem_Meters', value: 4 } }
		root.add(loaded)
		expect(millimetresPerUnit('tower.3dm', root)).toBe(1000)
		loaded.userData.settings.modelUnitSystem = { name: 'UnitSystem_Inches', value: 8 }
		expect(millimetresPerUnit('tower.3dm', root)).toBeCloseTo(25.4, 9)
	})

	it('takes a Rhino model with no recorded or no length unit as millimetres', () => {
		expect(millimetresPerUnit('a.3dm', new THREE.Group())).toBe(1)
		const root = new THREE.Group()
		root.userData.settings = { modelUnitSystem: { value: 0 } } // "None"
		expect(rhinoUnit(root)).toBeNull()
		expect(millimetresPerUnit('a.3dm', root)).toBe(1)
	})
})

describe('3MF', () => {
	it('takes the unit the 3MF loader recorded, also on a model the viewer wrapped', () => {
		const wrapper = new THREE.Group()
		const loaded = new THREE.Group()
		loaded.userData.threeMFUnit = 'meter'
		wrapper.add(loaded)
		expect(millimetresPerUnit('part.3mf', wrapper)).toBe(1000)
		loaded.userData.threeMFUnit = 'inch'
		expect(millimetresPerUnit('part.3mf', wrapper)).toBeCloseTo(25.4, 9)
	})

	it('takes a 3MF with no recorded or an unknown unit as millimetres', () => {
		expect(millimetresPerUnit('part.3mf', new THREE.Group())).toBe(1)
		const root = new THREE.Group()
		root.userData.threeMFUnit = 'furlong'
		expect(threeMFUnit(root)).toBeNull()
		expect(millimetresPerUnit('part.3mf', root)).toBe(1)
	})

	it('reads the unit only for a 3MF', () => {
		const root = new THREE.Group()
		root.userData.threeMFUnit = 'meter'
		expect(millimetresPerUnit('part.stl', root)).toBe(1)
	})
})

describe('SOURCE_UNITS', () => {
	it('decides every format the viewer opens, or leaves it to the millimetre default on purpose', () => {
		const listed = new Set([...Object.keys(SOURCE_UNITS), '3dm'])
		// Toolpath extensions other than .gcode are printer coordinates, millimetres
		const toolpaths = ['bgcode', 'gco', 'nc', 'acode', 'gx', 'g', 'g3drem', 'makerbot', 'thing']
		const undecided = MODEL_EXTENSIONS.filter((ext) => !listed.has(ext) && !toolpaths.includes(ext))
		expect(undecided).toEqual([])
	})
})


describe('a unit chosen for the file', () => {
	it('applies to the formats that record no unit', () => {
		for (const name of ['a.stl', 'a.obj', 'a.ply', 'a.off', 'a.3ds']) {
			expect(millimetresPerFileUnit(name, null, 'in')).toBe(25.4)
			expect(isUnitChangeable(name)).toBe(true)
		}
		expect(millimetresPerFileUnit('a.stl', null, 'us-ft')).toBeCloseTo(304.8006096, 7)
	})

	it('applies to an FBX without a unit scale, and not to one with', () => {
		const bare = new THREE.Group()
		const scaled = new THREE.Group()
		scaled.userData.unitScaleFactor = 1
		expect(millimetresPerFileUnit('a.fbx', bare, 'm')).toBe(1000)
		expect(isUnitChangeable('a.fbx', scaled)).toBe(false)
		expect(millimetresPerFileUnit('a.fbx', scaled, 'm')).toBe(10)
	})

	it('applies to a DXF whose header names no unit, and not to one with', () => {
		const bare = new THREE.Group()
		const inches = new THREE.Group()
		bare.userData.tdvDrawing = { unit: null }
		inches.userData.tdvDrawing = { unit: 25.4 }
		expect(millimetresPerFileUnit('a.dxf', bare)).toBe(1)
		expect(millimetresPerFileUnit('a.dxf', bare, 'in')).toBe(25.4)
		expect(isUnitChangeable('a.dxf', bare)).toBe(true)
		expect(millimetresPerFileUnit('a.dxf', inches, 'm')).toBe(25.4)
		expect(isUnitChangeable('a.dxf', inches)).toBe(false)
	})

	it('treats a DWG as the DXF it is drawn from', () => {
		const bare = new THREE.Group()
		const inches = new THREE.Group()
		bare.userData.tdvDrawing = { unit: null }
		inches.userData.tdvDrawing = { unit: 25.4 }
		expect(millimetresPerFileUnit('a.dwg', bare)).toBe(1)
		expect(millimetresPerFileUnit('a.dwg', bare, 'in')).toBe(25.4)
		expect(isUnitChangeable('a.dwg', bare)).toBe(true)
		expect(millimetresPerFileUnit('a.dwg', inches, 'm')).toBe(25.4)
		expect(isUnitChangeable('a.dwg', inches)).toBe(false)
	})

	it('ignores a chosen unit for a format that records its own', () => {
		expect(millimetresPerFileUnit('a.glb', null, 'in')).toBe(1000)
		expect(millimetresPerFileUnit('a.3mf', null, 'in')).toBe(1)
		expect(isUnitChangeable('a.glb')).toBe(false)
		expect(isUnitChangeable('a.gcode')).toBe(false)
		expect(isUnitChangeable(null)).toBe(false)
	})

	it('ignores an unknown unit', () => {
		expect(millimetresPerFileUnit('a.stl', null, 'furlong')).toBe(1)
		expect(millimetresPerFileUnit('a.stl', null, 'constructor')).toBe(1)
	})

	it('still divides out the viewer\'s rescale', () => {
		const root = new THREE.Group()
		root.userData.viewerScale = 0.1
		expect(millimetresPerUnit('a.obj', root, 'cm')).toBe(100)
	})

	it('starts the panels in the chosen unit', () => {
		expect(defaultDisplayUnit('a.stl', null, 'in')).toBe('inches')
		expect(defaultDisplayUnit('a.stl', null, 'us-ft')).toBe('feet')
		expect(defaultDisplayUnit('a.stl', null, null)).toBe('millimeters')
	})

	it('names units', () => {
		expect(fileUnitKey(25.4)).toBe('in')
		expect(fileUnitKey(914.4)).toBeNull()
		expect(unitSuffix(1200000 / 3937)).toBe('ft (US)')
		expect(unitSuffix(0.001)).toBe('µm')
		expect(unitSuffix(914.4)).toBe('yd')
		expect(unitSuffix(2)).toBe('2.000 mm')
	})
})

describe('scans', () => {
	const cloud = (unit = null) => {
		const points = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial())
		points.userData.tdvPointCloud = { format: 'xyz', unit }
		return points
	}

	it('default to metres, and a unit can be chosen', () => {
		expect(millimetresPerFileUnit('site.xyz', cloud())).toBe(1000)
		expect(isUnitChangeable('site.xyz', cloud())).toBe(true)
		expect(millimetresPerFileUnit('site.xyz', cloud(), 'ft')).toBeCloseTo(304.8)
	})

	it('a PLY with no faces is a scan, in metres', () => {
		expect(millimetresPerFileUnit('room.ply', cloud())).toBe(1000)
		expect(millimetresPerFileUnit('part.ply', new THREE.Mesh())).toBe(1)
	})

	it('take the unit the file records, which cannot be changed', () => {
		expect(millimetresPerFileUnit('site.las', cloud('us-ft'))).toBeCloseTo(304.8006096, 6)
		expect(isUnitChangeable('site.las', cloud('us-ft'))).toBe(false)
		expect(millimetresPerFileUnit('site.las', cloud('us-ft'), 'm')).toBeCloseTo(304.8006096, 6)
	})

	it('a LAS without a recorded unit can have one chosen', () => {
		expect(isUnitChangeable('site.las', cloud())).toBe(true)
		expect(isUnitChangeable('site.laz', cloud())).toBe(true)
		expect(isUnitChangeable('site.pcd', cloud())).toBe(true)
	})
})

describe('splats', () => {
	const splat = (format) => {
		const root = new THREE.Group()
		root.userData.tdvSplat = { format, unit: 'm' }
		return root
	}

	it('default to metres, and a unit can be chosen', () => {
		for (const name of ['room.splat', 'room.spz', 'room.ksplat', 'room.sog', 'room.ply']) {
			const root = splat(name.split('.').pop())
			expect(millimetresPerFileUnit(name, root)).toBe(1000)
			expect(isUnitChangeable(name, root)).toBe(true)
			expect(millimetresPerFileUnit(name, root, 'cm')).toBe(10)
		}
	})
})

describe('changeDigits', () => {
	test('as many decimals as the stats give a length, and three significant figures under one', () => {
		expect(changeDigits(12.345)).toBe('12.3')
		expect(changeDigits(2)).toBe('2.00')
		expect(changeDigits(0.5)).toBe('0.500')
		expect(changeDigits(0.087 / 25.4)).toBe('0.00343')
		expect(changeDigits(0.00015)).toBe('0.000150')
	})
})

describe('USDZ', () => {
	/** A stage as the USDZ loader hands it over: scaled by its metersPerUnit into metres, which it records */
	const stage = (metersPerUnit) => {
		const root = new THREE.Group()
		root.scale.setScalar(metersPerUnit)
		root.userData.usdMetersPerUnit = metersPerUnit
		root.userData.viewerScale = metersPerUnit
		return root
	}

	it('a stage in centimetres is a file in centimetres, whose scene is still in metres', () => {
		expect(millimetresPerFileUnit('box.usdz', stage(0.01))).toBeCloseTo(10, 9)
		expect(millimetresPerUnit('box.usdz', stage(0.01))).toBeCloseTo(1000, 9)
		expect(defaultDisplayUnit('box.usdz', stage(0.01))).toBe('centimeters')
		expect(isUnitChangeable('box.usdz', stage(0.01))).toBe(false)
	})

	it('a stage in metres is metres, as is a USDZ before it is loaded', () => {
		expect(millimetresPerFileUnit('box.usdz', stage(1))).toBe(1000)
		expect(defaultDisplayUnit('box.usdz', stage(1))).toBe('meters')
		expect(millimetresPerUnit('box.usdz')).toBe(1000)
	})
	it.each(['usd', 'usda', 'usdc'])('a loose .%s stage reads its unit as a USDZ does', (extension) => {
		expect(millimetresPerFileUnit(`box.${extension}`, stage(0.01))).toBeCloseTo(10, 9)
		expect(defaultDisplayUnit(`BOX.${extension.toUpperCase()}`, stage(0.01))).toBe('centimeters')
		expect(isUnitChangeable(`box.${extension}`, stage(0.01))).toBe(false)
		expect(millimetresPerUnit(`box.${extension}`)).toBe(1000)
	})
})
