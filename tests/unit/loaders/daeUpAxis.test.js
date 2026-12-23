/**
 * Which way up a COLLADA model stands: the file says so in its <up_axis>, and one that does
 * not is Y-up, as the format has it. Every file used to be turned as if it were Z-up, so a
 * Y-up one lay on its back.
 */
import * as THREE from 'three'
import DaeLoader from '../../../src/loaders/types/dae.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

/**
 * @param {string} asset - What the file's <asset> holds
 * @param {number[]} size - Of the one tetrahedron in the file, along its own x, y and z
 * @return {ArrayBuffer} A COLLADA document
 */
function dae(asset, [x, y, z]) {
	return new TextEncoder().encode(`<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset>${asset}</asset>
<library_geometries><geometry id="g"><mesh>
<source id="pos"><float_array id="pos-a" count="12">0 0 0 ${x} 0 0 0 ${y} 0 0 0 ${z}</float_array>
<technique_common><accessor source="#pos-a" count="4" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
<vertices id="v"><input semantic="POSITION" source="#pos"/></vertices>
<triangles count="4"><input semantic="VERTEX" source="#v" offset="0"/><p>0 2 1 0 1 3 0 3 2 1 2 3</p></triangles>
</mesh></geometry></library_geometries>
<library_visual_scenes><visual_scene id="s"><node id="n"><instance_geometry url="#g"/></node></visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#s"/></scene>
</COLLADA>`).buffer
}

const sizeOf = async (buffer) => {
	const { object3D } = await new DaeLoader().loadModel(buffer, { THREE })
	object3D.updateMatrixWorld(true)
	return new THREE.Box3().setFromObject(object3D).getSize(new THREE.Vector3()).toArray().map((value) => Math.round(value * 1e6) / 1e6)
}

describe('a COLLADA model stands as its file says', () => {
	it.each([
		['Y_UP', '<up_axis>Y_UP</up_axis>', [1, 4, 2]],
		['no up_axis', '', [1, 4, 2]],
		['Z_UP', '<up_axis>Z_UP</up_axis>', [1, 2, 4]],
		['Z_UP with space around it', '<up_axis> Z_UP\n</up_axis>', [1, 2, 4]],
		['X_UP', '<up_axis>X_UP</up_axis>', [4, 1, 2]],
	])('%s', async (_, asset, size) => {
		expect(await sizeOf(dae(asset, size))).toEqual([1, 4, 2])
	})
})
