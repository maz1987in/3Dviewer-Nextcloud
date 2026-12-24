/**
 * The Files sidebar's 3D tab, the light viewer's Model info and the copied report give one
 * model's size in one order.
 */
import * as THREE from 'three'
import { useModelStats } from '../../../src/composables/useModelStats.js'
import { dimensionsOf } from '../../../src/stats/describeStats.js'
import { sidesOf } from '../../../src/utils/sizeOrder.js'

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
