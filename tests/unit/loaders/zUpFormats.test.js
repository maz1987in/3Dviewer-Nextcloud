/**
 * AMF and dotbim are drawn with Z up, as the programs that write them draw: a part printed
 * from an AMF stands as it does from an STL or 3MF, and a building's floors lie flat.
 */
import * as THREE from 'three'
import AmfLoader from '../../../src/loaders/types/amf.js'
import DotBimLoader from '../../../src/loaders/types/dotbim.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

// A tetrahedron 1 wide, 2 deep and 4 tall in Z
const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 2, 0], [0, 0, 4]]
const FACES = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]]

const AMF = `<?xml version="1.0" encoding="UTF-8"?>
<amf unit="millimeter"><object id="0"><mesh>
<vertices>${CORNERS.map(([x, y, z]) => `<vertex><coordinates><x>${x}</x><y>${y}</y><z>${z}</z></coordinates></vertex>`).join('')}</vertices>
<volume>${FACES.map(([a, b, c]) => `<triangle><v1>${a}</v1><v2>${b}</v2><v3>${c}</v3></triangle>`).join('')}</volume>
</mesh></object></amf>`

const DOTBIM = JSON.stringify({
	schema_version: '1.0.0',
	meshes: [{ mesh_id: 0, coordinates: CORNERS.flat(), indices: FACES.flat() }],
	elements: [{ mesh_id: 0, vector: { x: 0, y: 0, z: 0 }, rotation: { qx: 0, qy: 0, qz: 0, qw: 1 }, guid: 'a', type: 'Column', color: { r: 1, g: 2, b: 3, a: 255 }, info: {} }],
	info: {},
})

it.each([
	['AMF', AmfLoader, AMF],
	['dotbim', DotBimLoader, DOTBIM],
])('an %s model stands on its base, its Z up', async (_, Loader, text) => {
	const { object3D } = await new Loader().loadModel(new TextEncoder().encode(text).buffer, { THREE })

	object3D.updateMatrixWorld(true)
	const size = new THREE.Box3().setFromObject(object3D).getSize(new THREE.Vector3())
	expect(size.toArray().map((value) => Math.round(value * 1e6) / 1e6)).toEqual([1, 4, 2])
	// Up, not down: the tip, the file's largest Z, is on top
	const tip = new THREE.Vector3(0, 0, 4).applyQuaternion(object3D.quaternion)
	expect(tip.y).toBeCloseTo(4, 6)
})
