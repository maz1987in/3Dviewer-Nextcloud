/**
 * Many programs leave an STL's normals at 0 0 0, which drew the model black.
 */
import * as THREE from 'three'
import StlLoader from '../../../src/loaders/types/stl.js'

const stl = (normal) => {
	const view = new DataView(new ArrayBuffer(134))
	view.setUint32(80, 1, true);
	[...normal, 0, 0, 0, 10, 0, 0, 0, 10, 0].forEach((value, i) => view.setFloat32(84 + i * 4, value, true))
	return view.buffer
}

it.each([['missing', [0, 0, 0]], ['given', [0, 0, 1]], ['against the winding', [0, 0, -1]]])('lights a face by its winding when its normal is %s', async (name, normal) => {
	const { object3D } = await new StlLoader().loadModel(stl(normal), { THREE })
	let mesh
	object3D.traverse((child) => { mesh ??= child.isMesh ? child : undefined })
	expect(Array.from(mesh.geometry.attributes.normal.array)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1])
})
