/**
 * The Files sidebar's 3D tab, the light viewer's Model info and the copied report give one
 * model's size in one order.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import * as THREE from 'three'
import { useModelStats } from '../../../src/composables/useModelStats.js'
import { dimensionsOf } from '../../../src/stats/describeStats.js'
import { displayShortLength } from '../../../src/utils/displayNumber.js'
import { sidesOf, withoutNoise } from '../../../src/utils/sizeOrder.js'

const VASE = { x: 40, y: 120, z: 60 }

it('is the order the sidebar uses', () => {
	const { width, depth, height } = dimensionsOf({ kind: 'mesh', size: [VASE.x, VASE.y, VASE.z] }, null, 'stl')
	expect(sidesOf(VASE)).toEqual([width, depth, height])
	expect(sidesOf(VASE)).toEqual([40, 60, 120])
})

it('has no depth for a drawing', () => {
	expect(sidesOf({ x: 40, y: 120, z: 0 }, true)).toEqual([40, 120])
})

it('is the order of the copied report, which names the sides', () => {
	const stats = useModelStats()
	stats.analyzeModel(new THREE.Mesh(new THREE.BoxGeometry(VASE.x, VASE.y, VASE.z)), 'vase.stl', 0)
	expect(stats.buildMeasurementReport()).toContain('Bounding box:  40.000 × 60.000 × 120.000 mm (width × depth × height)')
})

describe('a model that is flat', () => {
	// A plane laid flat by a rotation: its corners end up a rounding error apart
	const NOISE = 2.220446049250313e-16

	it('has no thickness where the sums leave a rounding error', () => {
		expect(withoutNoise({ x: 40, y: NOISE, z: 60 })).toEqual({ x: 40, y: 0, z: 60 })
		// As far apart as 32-bit coordinates of 40 can be told from each other
		expect(withoutNoise({ x: 40, y: 3.8e-6, z: 40 })).toEqual({ x: 40, y: 0, z: 40 })
	})

	it('keeps a side that is thin but real', () => {
		// A 0.05 mm foil of a metre, and a micrometre on 100 mm
		expect(withoutNoise({ x: 1000, y: 0.05, z: 1000 })).toEqual({ x: 1000, y: 0.05, z: 1000 })
		expect(withoutNoise({ x: 100, y: 0.001, z: 100 })).toEqual({ x: 100, y: 0.001, z: 100 })
	})

	it('keeps a model that is small in every direction', () => {
		expect(withoutNoise({ x: 2e-9, y: 1e-9, z: 2e-9 })).toEqual({ x: 2e-9, y: 1e-9, z: 2e-9 })
		expect(withoutNoise({ x: 0, y: 0, z: 0 })).toEqual({ x: 0, y: 0, z: 0 })
	})

	it('is 0 high in the viewer\'s panel and in the copied report, and its box holds nothing', () => {
		const plane = new THREE.Mesh(new THREE.PlaneGeometry(40, 60))
		plane.rotation.x = -Math.PI / 2
		plane.updateMatrixWorld(true)
		const measured = new THREE.Box3().setFromObject(plane).getSize(new THREE.Vector3())
		// The case itself: without it this test says nothing
		expect(measured.y).not.toBe(0)

		const stats = useModelStats()
		const { boundingBox, volume } = stats.analyzeModel(plane, 'sheet.stl', 0)
		expect(boundingBox.y).toBe(0)
		expect(volume).toBe(0)
		expect(stats.buildMeasurementReport()).toContain('Bounding box:  40.000 × 60.000 × 0 mm')
	})

	it('is 0 high in the Files sidebar, also when it was measured before', () => {
		expect(dimensionsOf({ kind: 'mesh', size: [40, NOISE, 60] }, null, 'stl')).toEqual({ width: 40, depth: 60, height: 0 })
	})

	it('is 0 high in the preview\'s Model info', () => {
		expect(displayShortLength(0)).toBe('0.00')
		expect(displayShortLength(0.004)).toBe('4.0e-3')
		expect(displayShortLength(40)).toBe('40.00')

		const preview = readFileSync(join(__dirname, '../../../src/views/ViewerComponent.vue'), 'utf8')
		expect(preview).toContain('this.modelSize = withoutNoise(size)')
		expect(preview).toContain('.map((side) => displayShortLength(side * factor))')
	})
})
