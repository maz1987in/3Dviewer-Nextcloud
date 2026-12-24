/**
 * What the statistics say of a mesh: whether it is closed, by where its corners are and not
 * by how many times a file stores them, and its area and volume as it is drawn.
 */
import * as THREE from 'three'
import { computeMeshStats, getGeometryStats } from '../../../src/utils/modelMeasures.js'

const mesh = (geometry) => new THREE.Mesh(geometry, new THREE.MeshStandardMaterial())

describe('computeMeshStats: watertight', () => {
	it.each([
		['a box, with a corner stored for each face it is in', new THREE.BoxGeometry(1, 2, 3)],
		['a cylinder', new THREE.CylinderGeometry(1, 1, 2, 24)],
		['a sphere, with a seam', new THREE.SphereGeometry(1, 16, 12)],
	])('is closed: %s', (name, geometry) => {
		expect(computeMeshStats(mesh(geometry))).toMatchObject({ watertight: true, boundaryEdges: 0, nonManifoldEdges: 0 })
	})

	it('is open: a box without one of its sides', () => {
		const geometry = new THREE.BoxGeometry(1, 1, 1)
		geometry.setIndex([...geometry.index.array].slice(6))

		expect(computeMeshStats(mesh(geometry))).toMatchObject({ watertight: false, boundaryEdges: 4 })
	})

	it('reads corners stored as whole numbers in a shared buffer', () => {
		// From -1 to 1, as GLB files compressed by quantising hold them
		const box = new THREE.BoxGeometry(1, 1, 1)
		const buffer = new THREE.InterleavedBuffer(Int16Array.from([...box.attributes.position.array].flatMap((n, i) => (i % 3 === 2 ? [n * 65534, 0] : [n * 65534]))), 4)
		box.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0, true))

		const stats = computeMeshStats(mesh(box))

		expect(stats.watertight).toBe(true)
		expect(stats.volume).toBeCloseTo(8, 3)
	})

	it('is not known for a mesh whose corners the file never shares', () => {
		expect(computeMeshStats(mesh(new THREE.BoxGeometry(1, 1, 1).toNonIndexed())).watertight).toBeNull()
	})
})

describe('what is drawn', () => {
	it('counts and measures every copy of a part drawn many times', () => {
		const copies = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), 3)
		;[1, 2, -1].forEach((x, i) => copies.setMatrixAt(i, new THREE.Matrix4().makeScale(x, 1, 1)))

		expect(getGeometryStats(copies)).toMatchObject({ faces: 36, vertices: 72, meshes: 1 })
		const stats = computeMeshStats(copies)
		// Two cubes, and one twice as long
		expect(stats.surfaceArea).toBeCloseTo(6 + 10 + 6, 6)
		expect(stats.volume).toBeCloseTo(4, 6)
		expect(stats.watertight).toBe(true)
	})

	describe('a mesh drawn many times', () => {
		const copied = (geometry, matrices) => {
			const copies = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial(), matrices.length)
			matrices.forEach((matrix, i) => copies.setMatrixAt(i, matrix))
			return copies
		}
		const placed = (i, scale) => new THREE.Matrix4().compose(
			new THREE.Vector3(i * 3, i % 7, -i),
			new THREE.Quaternion().setFromEuler(new THREE.Euler(i, i * 2, i * 3)),
			scale,
		)
		const each = (geometry, matrices) => matrices
			.map((matrix) => computeMeshStats(mesh(geometry.clone().applyMatrix4(matrix))))
			.reduce((sum, { surfaceArea, volume }) => ({ surfaceArea: sum.surfaceArea + surfaceArea, volume: sum.volume + volume }), { surfaceArea: 0, volume: 0 })

		it('measures what its copies do one by one, however each is turned, scaled and mirrored', () => {
			const geometry = new THREE.SphereGeometry(1, 12, 8)
			const matrices = [new THREE.Vector3(1, 1, 1), new THREE.Vector3(2, 2, 2), new THREE.Vector3(-1.5, 1.5, 1.5), new THREE.Vector3(1, 2, 3)]
				.map((scale, i) => placed(i, scale))
			const stats = computeMeshStats(copied(geometry, matrices))
			const expected = each(geometry, matrices)

			expect(stats.volume / expected.volume).toBeCloseTo(1, 5)
			expect(stats.surfaceArea / expected.surfaceArea).toBeCloseTo(1, 5)
		})

		it('does not go through the triangles again for every copy', () => {
			const read = jest.spyOn(THREE.Vector3.prototype, 'fromBufferAttribute')
			try {
				const geometry = new THREE.SphereGeometry(1, 32, 16)
				const corners = geometry.index.count
				const even = copied(geometry, Array.from({ length: 2000 }, (_, i) => placed(i, new THREE.Vector3(2, 2, 2))))
				computeMeshStats(even)
				// Once to measure, and what the closed check reads
				expect(read.mock.calls.length).toBeLessThan(corners * 3)
			} finally {
				read.mockRestore()
			}
		})

		it('keeps to a limit for copies scaled unevenly, and stays close', () => {
			const read = jest.spyOn(THREE.Vector3.prototype, 'fromBufferAttribute')
			try {
				const geometry = new THREE.SphereGeometry(1, 64, 32)
				const matrices = Array.from({ length: 2000 }, (_, i) => placed(i, new THREE.Vector3(1, 1, 2)))
				const one = computeMeshStats(copied(geometry, matrices.slice(0, 1)))
				read.mockClear()
				const all = computeMeshStats(copied(geometry, matrices))

				expect(read.mock.calls.length).toBeLessThan(3.5e6)
				expect(all.volume / (one.volume * 2000)).toBeCloseTo(1, 4)
				expect(all.surfaceArea / (one.surfaceArea * 2000)).toBeCloseTo(1, 1)
			} finally {
				read.mockRestore()
			}
		})
	})

	it('measures a mesh in the shape its morph targets give it', () => {
		const geometry = new THREE.BoxGeometry(1, 1, 1)
		const long = geometry.attributes.position.clone()
		for (let i = 0; i < long.count; i++) {
			long.setX(i, long.getX(i) * 3)
		}
		geometry.morphAttributes.position = [long]
		const morphed = mesh(geometry)
		morphed.morphTargetInfluences[0] = 1

		expect(computeMeshStats(morphed).volume).toBeCloseTo(3, 6)
	})
})
