#!/usr/bin/env node
/**
 * Writes tests/fixtures/layers.3dm, a Rhino model whose objects sit on several layers, with
 * rhino3dm itself, so it can be checked in and remade. See tests/fixtures/layers.3dm.info.txt.
 *
 * Usage: node scripts/make-layers-3dm.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const rhino3dm = require('rhino3dm')

const OUT = path.resolve('tests/fixtures/layers.3dm')

const rhino = await rhino3dm()
const doc = new rhino.File3dm()

/**
 * @param {string} name - The layer's name
 * @param {number[]} rgb - Its colour
 * @param {object} [options] - Whether it is shown, and the layer it is under
 * @return {object} The layer, as the file has it
 */
function layer(name, [r, g, b], { visible = true, parent = null } = {}) {
	const added = new rhino.Layer()
	added.name = name
	added.color = { r, g, b, a: 255 }
	added.visible = visible
	if (parent) {
		added.parentLayerId = parent.id
	}
	return doc.layers().get(doc.layers().add(added))
}

/**
 * @param {number} x - Where its corner is
 * @param {number} y - Where its corner is
 * @return {object} A unit cube, as a mesh of six quads
 */
function cube(x, y) {
	const mesh = new rhino.Mesh()
	for (const [a, b, c] of [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]) {
		mesh.vertices().add(a + x, b + y, c)
	}
	for (const face of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) {
		mesh.faces().addQuadFace(...face)
	}
	mesh.normals().computeNormals()
	return mesh
}

/**
 * @param {object} mesh - The object's geometry
 * @param {object} on - Its layer
 * @param {string} name - Its name
 */
function add(mesh, on, name) {
	const attributes = new rhino.ObjectAttributes()
	attributes.layerIndex = on.index
	attributes.name = name
	doc.objects().add(mesh, attributes)
}

const walls = layer('Walls', [200, 0, 0])
const glass = layer('Glass', [0, 0, 200])
const furniture = layer('Furniture', [0, 200, 0])
const chairs = layer('Chairs', [0, 150, 0], { parent: furniture })
const construction = layer('Construction', [200, 200, 0], { visible: false })

add(cube(-3, 0), walls, 'North wall')
add(cube(-3, 2), walls, 'South wall')
add(cube(0, 0), glass, 'Window')
add(cube(3, 0), chairs, 'Chair')
add(cube(3, 2), construction, 'Guide')

fs.writeFileSync(OUT, Buffer.from(doc.toByteArray()))
console.log(`Wrote ${path.relative(process.cwd(), OUT)}`)
