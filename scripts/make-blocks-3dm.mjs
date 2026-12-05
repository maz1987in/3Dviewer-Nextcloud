#!/usr/bin/env node
/**
 * Writes tests/fixtures/blocks.3dm, a Rhino model with a chair placed as a block on
 * layers other than its definition's, with rhino3dm itself, so it can be checked in and
 * remade. See tests/fixtures/blocks.3dm.info.txt.
 *
 * Usage: node scripts/make-blocks-3dm.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const rhino3dm = require('rhino3dm')

const OUT = path.resolve('tests/fixtures/blocks.3dm')

const rhino = await rhino3dm()
const doc = new rhino.File3dm()

/**
 * @param {string} name - The layer's name
 * @param {number[]} rgb - Its colour
 * @param {object} [options] - Whether it is shown
 * @return {object} The layer, as the file has it
 */
function layer(name, [r, g, b], { visible = true } = {}) {
	const added = new rhino.Layer()
	added.name = name
	added.color = { r, g, b, a: 255 }
	added.visible = visible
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
 * @param {object} on - The object's layer
 * @param {string} [name] - Its name
 * @return {object} Attributes that put an object on it
 */
function attributes(on, name = '') {
	const made = new rhino.ObjectAttributes()
	made.layerIndex = on.index
	made.name = name
	return made
}

const inside = layer('Default', [0, 0, 0])
const walls = layer('Walls', [200, 0, 0])
const furniture = layer('Furniture', [0, 200, 0])
const stored = layer('Stored', [200, 200, 0], { visible: false })

doc.objects().add(cube(-3, 0), attributes(walls, 'Wall'))

const chair = doc.instanceDefinitions().get(
	doc.instanceDefinitions().add('Chair', '', '', '', [0, 0, 0], [cube(0, 0)], [attributes(inside, 'Seat')]),
)

/**
 * @param {number} x - Where it goes
 * @param {object} on - Its layer
 * @param {string} [name] - Its name
 */
function place(x, on, name) {
	doc.objects().addInstanceObject(new rhino.InstanceReference(chair.id, rhino.Transform.translationXYZ(x, 0, 0)), attributes(on, name))
}

place(0, furniture, 'Corner chair')
place(2, furniture)
place(4, furniture)
place(6, stored)

fs.writeFileSync(OUT, Buffer.from(doc.toByteArray()))
console.log(`Wrote ${path.relative(process.cwd(), OUT)}`)
