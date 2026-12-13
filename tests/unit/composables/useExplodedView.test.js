/**
 * Exploded view keeps its state from one model to the next, as the panel shows it: a
 * view left exploded explodes the next model by the same amount, and a model with
 * nothing to take apart turns the tool off.
 */
import * as THREE from 'three'
import { useExplodedView } from '../../../src/composables/useExplodedView.js'
import { useModelStats } from '../../../src/composables/useModelStats.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

function parts(count) {
	const root = new THREE.Group()
	for (let i = 0; i < count; i++) {
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
		mesh.position.x = i * 2
		root.add(mesh)
	}
	root.updateMatrixWorld(true)
	return root
}

const xs = (root) => root.children.map((child) => child.position.x)

describe('useExplodedView', () => {
	/*
	 * A USDZ stage in centimetres and Z-up, as its loader hands it over: the root scaled by
	 * 0.01 and turned upright, the parts in the stage's own numbers. Exploded view moved each
	 * part by a direction found in the world but added to its position in the stage's frame,
	 * so the parts moved a hundredth as far, and along the wrong axis. An FBX or Collada
	 * root, scaled or turned, did the same.
	 */
	it('moves the parts of a scaled, turned model away from its middle, as far as any other model\'s', () => {
		const root = new THREE.Group()
		root.scale.setScalar(0.01)
		root.rotation.x = -Math.PI / 2
		// One part on top of the other along the stage's z, which is up once turned
		for (const z of [0, 20]) {
			const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial())
			mesh.position.z = z
			root.add(mesh)
		}
		root.updateMatrixWorld(true)
		const centre = (mesh) => new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3())
		const [lower, upper] = root.children
		const before = [centre(lower), centre(upper)]

		const exploded = useExplodedView()
		exploded.init(root)
		exploded.toggle()
		exploded.setFactor(1)
		root.updateMatrixWorld(true)

		// The model is 0.3 m tall, so each part moves 0.8 × 0.3 m, straight down or up
		const lowerMove = centre(lower).sub(before[0])
		const upperMove = centre(upper).sub(before[1])
		expect(lowerMove.y).toBeCloseTo(-0.24, 6)
		expect(upperMove.y).toBeCloseTo(0.24, 6)
		expect(Math.hypot(lowerMove.x, lowerMove.z)).toBeCloseTo(0, 6)
		expect(Math.hypot(upperMove.x, upperMove.z)).toBeCloseTo(0, 6)
	})

	it('explodes the next model by the amount the view was left at', () => {
		const exploded = useExplodedView()
		exploded.init(parts(3))
		exploded.toggle()
		exploded.setFactor(0.7)

		const next = parts(2)
		exploded.init(next)

		expect(exploded.isActive.value).toBe(true)
		expect(exploded.factor.value).toBe(0.7)
		expect(xs(next)).not.toEqual([0, 2])
		exploded.toggle()
		expect(xs(next)).toEqual([0, 2])
	})

	it('leaves the next model together when the view was not exploded', () => {
		const exploded = useExplodedView()
		exploded.init(parts(3))
		const next = parts(2)
		exploded.init(next)
		expect(exploded.isActive.value).toBe(false)
		expect(xs(next)).toEqual([0, 2])
	})

	it('turns off for a model with nothing to take apart', () => {
		const exploded = useExplodedView()
		exploded.init(parts(3))
		exploded.toggle()
		exploded.init(parts(1))
		expect(exploded.isActive.value).toBe(false)
		expect(exploded.factor.value).toBe(0)
		expect(exploded.hasMeshes.value).toBe(false)
	})
})

describe('the model statistics of a model opened in Exploded view', () => {
	it('measure the parts together, as for a model opened without it', () => {
		const plain = useModelStats().analyzeModel(parts(3), 'parts.obj', 0)

		const exploded = useExplodedView()
		exploded.init(parts(3))
		exploded.toggle()
		const next = parts(3)
		exploded.init(next) // opens exploded
		expect(xs(next)).not.toEqual([0, 2, 4])
		const apart = xs(next)

		const stats = useModelStats().analyzeModel(next, 'parts.obj', 0)

		expect(stats.boundingBox).toEqual(plain.boundingBox)
		expect(stats.center).toEqual(plain.center)
		// and the view stays exploded
		expect(xs(next)).toEqual(apart)
	})
})

describe('what Exploded view tells the notes', () => {
	it('says before it moves the parts, with each part as it is and as it is together', () => {
		const view = useExplodedView()
		const root = parts(2)
		view.init(root)
		const seen = []
		view.onBeforeMove(() => {
			seen.push(view.parts().map(({ mesh, placement, assembled }) => ({
				x: mesh.position.x,
				now: new THREE.Vector3().setFromMatrixPosition(placement).x,
				together: new THREE.Vector3().setFromMatrixPosition(assembled).x,
			})))
		})

		view.toggle()
		view.setFactor(1)

		// Told twice, each time before the move: the first with the parts together
		expect(seen).toHaveLength(2)
		expect(seen[0].map(p => p.x)).toEqual([0, 2])
		expect(seen[1][1].together).toBeCloseTo(2)
		expect(seen[1][1].now).toBeCloseTo(seen[1][1].x)
		expect(seen[1][1].x).toBeGreaterThan(2)
	})
})
