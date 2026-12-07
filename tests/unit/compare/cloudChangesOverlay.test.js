/**
 * How Changes between two scans is drawn: the points coloured, orange for added and purple
 * for removed, stronger the further they are from the other scan.
 */
import * as THREE from 'three'
import { colourOf, createCloudChangesOverlay } from '../../../src/compare/cloudChangesOverlay.js'
import { ADDED_COLOR, REMOVED_COLOR, LEFT_OUT_COLOR, STRONGEST } from '../../../src/compare/changeColours.js'

const rgb = (hex) => new THREE.Color(hex).toArray()

test('added is orange and removed purple, from faint just past the tolerance to strong at the range', () => {
	const [r, g, b, faint] = colourOf(1.0001, 1, 3)
	expect([r, g, b].map((v) => v.toFixed(4))).toEqual(rgb(ADDED_COLOR).map((v) => v.toFixed(4)))
	expect(faint).toBeCloseTo(0.35, 3)
	expect(colourOf(-3, 1, 3).slice(0, 3).map((v) => v.toFixed(4))).toEqual(rgb(REMOVED_COLOR).map((v) => v.toFixed(4)))
	expect(colourOf(-3, 1, 3)[3]).toBeCloseTo(0.85, 6)
	expect(colourOf(2, 1, 3)[3]).toBeCloseTo(0.6, 6)
	// Past the range, and with no other scan at all, at full strength
	expect(colourOf(50, 1, 3)[3]).toBeCloseTo(0.85, 6)
	expect(colourOf(Infinity, 1, 3)[3]).toBeCloseTo(0.85, 6)
})

const result = {
	tolerance: 1,
	range: 3,
	added: { positions: new Float32Array([1, 2, 3, 4, 5, 6]), change: new Float32Array([2, 3]) },
	removed: { positions: new Float32Array([7, 8, 9]), change: new Float32Array([-1.5]) },
}

test('the added and removed points are drawn as two clouds, each point its colour and change', () => {
	const group = createCloudChangesOverlay(result, { size: 2, sizeAttenuation: false })
	expect(group.userData.viewerOverlay).toBe(true)
	const [added, removed] = group.children
	expect(Array.from(added.geometry.getAttribute('position').array)).toEqual([1, 2, 3, 4, 5, 6])
	expect(Array.from(added.geometry.getAttribute('change').array)).toEqual([2, 3])
	expect(Array.from(removed.geometry.getAttribute('change').array)).toEqual([-1.5])
	const colour = added.geometry.getAttribute('color')
	expect(colour.itemSize).toBe(4)
	expect(colour.getW(1)).toBeCloseTo(0.85, 2)
	for (const points of group.children) {
		expect(points.isPoints).toBe(true)
		expect(points.userData.viewerOverlay).toBe(true)
		expect(points.material).toMatchObject({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false })
		expect(points.renderOrder).toBeGreaterThan(0)
	}
})

test('the points left out are drawn grey at full strength, after the colours, and read as no change', () => {
	const planes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)]
	const group = createCloudChangesOverlay({ ...result, far: { positions: new Float32Array([0, 0, -9, 1, 1, -9]) } }, { size: 2, clippingPlanes: planes })

	expect(group.children.map((points) => points.name)).toEqual(['tdv-scan-changes-added', 'tdv-scan-changes-removed', 'tdv-scan-changes-left-out'])
	const grey = group.children[2]
	expect(Array.from(grey.geometry.getAttribute('position').array)).toEqual([0, 0, -9, 1, 1, -9])
	expect(Array.from(grey.geometry.getAttribute('change').array).every(Number.isNaN)).toBe(true)
	const colour = grey.geometry.getAttribute('color')
	expect([colour.getX(1), colour.getY(1), colour.getZ(1)].map((v) => v.toFixed(2))).toEqual(rgb(LEFT_OUT_COLOR).map((v) => v.toFixed(2)))
	expect(colour.getW(0)).toBeCloseTo(STRONGEST, 2)
	expect(grey.material).toMatchObject({ size: 3, vertexColors: true, transparent: true, depthWrite: false })
	expect(grey.material.clippingPlanes).toBe(planes)
	expect(grey.userData.viewerOverlay).toBe(true)
})

test('with nothing coloured, the points left out are all there is; with none left out, there is no grey', () => {
	const empty = { positions: new Float32Array(0), change: new Float32Array(0) }
	const alone = createCloudChangesOverlay({ tolerance: 1, range: 1, added: empty, removed: empty, far: { positions: new Float32Array([0, 0, -9]) } }, { size: 2 })
	expect(alone.children.map((points) => points.name)).toEqual(['tdv-scan-changes-left-out'])
	expect(createCloudChangesOverlay({ ...result, far: { positions: new Float32Array(0) } }, { size: 2 }).children).toHaveLength(2)
})

test('a cut on the scan cuts its colours too, and an empty side draws nothing', () => {
	const planes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)]
	const group = createCloudChangesOverlay({ ...result, removed: { positions: new Float32Array(0), change: new Float32Array(0) } }, { size: 2, clippingPlanes: planes })
	expect(group.children).toHaveLength(1)
	expect(group.children[0].material.clippingPlanes).toBe(planes)
})
