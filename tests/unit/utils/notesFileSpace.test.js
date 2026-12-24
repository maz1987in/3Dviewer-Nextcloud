/**
 * The annotations JSON file keeps its points on the model, not where the viewer drew
 * them: each opening centres a model by moving its root, by an amount that depends on its
 * size, so another version of the file (or the model moved with the gizmo) puts the same
 * scene point elsewhere on the model.
 */
const THREE = require('three')
const { notesFileInModelSpace, notesFileInSceneSpace } = require('../../../src/utils/notesFileSpace.js')

const rootAt = (x, y, z) => {
	const root = new THREE.Group()
	root.position.set(x, y, z)
	new THREE.Scene().add(root)
	root.updateMatrixWorld(true)
	return root
}

const sceneDoc = () => ({
	format: 'threedviewer-annotations',
	version: 2,
	annotations: [{ id: 'a1', point: { x: 11, y: 2, z: 3 }, text: 'Hole', timestamp: 't' }],
	measurements: [{ point1: { x: 10, y: 0, z: 0 }, point2: { x: 10, y: 5, z: 0 } }],
	angles: [{ point1: { x: 11, y: 0, z: 0 }, vertex: { x: 10, y: 0, z: 0 }, point2: { x: 10, y: 1, z: 0 } }],
	diameters: [{ point1: { x: 15, y: 0, z: 0 }, point2: { x: 5, y: 0, z: 0 }, point3: { x: 10, y: 5, z: 0 } }],
})

describe('notesFileInModelSpace', () => {
	it('writes every point on the model and says so', () => {
		const doc = notesFileInModelSpace(sceneDoc(), rootAt(10, 0, 0))

		expect(doc.space).toBe('model')
		expect(doc.annotations[0]).toEqual({ id: 'a1', point: { x: 1, y: 2, z: 3 }, text: 'Hole', timestamp: 't' })
		expect(doc.measurements[0]).toEqual({ point1: { x: 0, y: 0, z: 0 }, point2: { x: 0, y: 5, z: 0 } })
		expect(doc.angles[0]).toEqual({ point1: { x: 1, y: 0, z: 0 }, vertex: { x: 0, y: 0, z: 0 }, point2: { x: 0, y: 1, z: 0 } })
		expect(doc.diameters[0]).toEqual({ point1: { x: 5, y: 0, z: 0 }, point2: { x: -5, y: 0, z: 0 }, point3: { x: 0, y: 5, z: 0 } })
	})

	it('leaves a file as it is with no model to convert through', () => {
		expect(notesFileInModelSpace(sceneDoc(), null)).toEqual(sceneDoc())
	})
})

describe('notesFileInSceneSpace', () => {
	it('places a file written on one opening where it belongs on another', () => {
		const written = notesFileInModelSpace(sceneDoc(), rootAt(10, 0, 0))

		// Another version, centred differently, and turned
		const root = rootAt(-4, 1, 0)
		root.rotation.set(0, Math.PI / 2, 0)
		root.updateMatrixWorld(true)
		const read = notesFileInSceneSpace(written, root)

		const expected = root.localToWorld(new THREE.Vector3(1, 2, 3))
		expect(read.annotations[0].point.x).toBeCloseTo(expected.x, 9)
		expect(read.annotations[0].point.y).toBeCloseTo(expected.y, 9)
		expect(read.annotations[0].point.z).toBeCloseTo(expected.z, 9)
		expect(read.annotations[0].text).toBe('Hole')
		expect(read.measurements[0].point2.y).toBeCloseTo(6, 9)
		expect(read.angles[0].vertex.x).toBeCloseTo(-4, 9)
		expect(read.space).toBeUndefined()
	})

	it('reads a file of an older version, which has no space, where it was drawn', () => {
		expect(notesFileInSceneSpace(sceneDoc(), rootAt(-4, 1, 0))).toEqual(sceneDoc())
	})

	it('leaves a bad point for the importer to skip', () => {
		const doc = { format: 'threedviewer-annotations', space: 'model', annotations: [{ point: { x: 'a' } }, null], measurements: [{ point1: null, point2: { x: 0, y: 0, z: 0 } }] }

		const read = notesFileInSceneSpace(doc, rootAt(1, 0, 0))

		expect(read.annotations).toEqual([{ point: { x: 'a' } }, null])
		expect(read.measurements[0].point1).toBeNull()
		expect(read.measurements[0].point2).toEqual({ x: 1, y: 0, z: 0 })
	})
})

describe('notesFileInModelSpace, with places already known', () => {
	it('writes a note\'s known place on the model rather than converting where it was drawn', () => {
		const known = {
			annotations: [{ space: 'model', point: { x: 7, y: 7, z: 7 } }],
			measurements: [null],
			angles: [{ space: 'model', points: [{ x: 1, y: 1, z: 1 }, { x: 2, y: 2, z: 2 }, { x: 3, y: 3, z: 3 }] }],
		}

		const doc = notesFileInModelSpace(sceneDoc(), rootAt(10, 0, 0), known)

		expect(doc.annotations[0].point).toEqual({ x: 7, y: 7, z: 7 })
		// None known: converted through the model as it is
		expect(doc.measurements[0]).toEqual({ point1: { x: 0, y: 0, z: 0 }, point2: { x: 0, y: 5, z: 0 } })
		expect(doc.angles[0]).toEqual({ point1: { x: 1, y: 1, z: 1 }, vertex: { x: 2, y: 2, z: 2 }, point2: { x: 3, y: 3, z: 3 } })
	})
})
