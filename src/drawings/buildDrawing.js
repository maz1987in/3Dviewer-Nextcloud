/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A DXF file's lines and triangles (readDxf.js) as a three.js model: a group per layer,
 * which is what the Parts panel lists, holding one object per colour, and for lines per
 * colour and line type (dashedLines.js).
 *
 * A drawing stands upright, as it would on a screen. Everything in it is in one plane, so
 * depth says nothing about what covers what: it is drawn in the file's order, areas first
 * and lines over them, and writes no depth. A model in space is turned from the Z up of CAD
 * to the Y up of the viewer and is lit like any other, but for the text and dimensions in it.
 */

import {
	BufferAttribute,
	BufferGeometry,
	Color,
	DoubleSide,
	Group,
	LineBasicMaterial,
	LineSegments,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	Points,
	PointsMaterial,
} from 'three'
import { drawingCurves, recordCurves } from './curveCentres.js'
import { canDash, dashedMaterial, lineDistances } from './dashedLines.js'
import { legibleColor, luminanceOf } from './legibleColor.js'

const WHITE = 0xffffff

/** Drawn after the grid, which is at 0, and in this order among themselves. */
const ORDER = Object.freeze({ TRIANGLE: 1, POLYLINE: 2, POINT: 3 })

/** What a surface of a model is drawn in when its colour is "white". */
const SURFACE_GREY = 0xc8c8c8

/**
 * Keep an object's colour legible on the background it is drawn on, whenever it is drawn:
 * the theme can change under it, and a thumbnail has no background at all.
 *
 * @param {THREE.Object3D} object - A line, point or filled area
 * @param {number} rgb - Its colour in the file
 */
function followBackground(object, rgb) {
	const own = object.material
	object.onBeforeRender = (renderer, scene, camera, geometry, material) => {
		// A render mode (Clay, X-ray) draws with a material of its own
		if (material === own) {
			legibleColor(rgb, scene.background?.isColor ? luminanceOf(scene.background) : null, own.color)
		}
	}
}

/**
 * @param {string} type - POINT, POLYLINE or TRIANGLE
 * @param {number} rgb - The colour in the file
 * @param {boolean} flat - Whether it is in a drawing
 * @param {boolean} surface - Whether it is a face of a model, to be lit
 * @param {?number[]} [pattern] - A line's line type pattern, when it is not continuous
 * @return {THREE.Material} Its material
 */
function materialFor(type, rgb, flat, surface, pattern = null) {
	if (surface) {
		return new MeshStandardMaterial({
			color: rgb === WHITE ? SURFACE_GREY : rgb,
			side: DoubleSide,
			metalness: 0,
			roughness: 0.8,
			// Edges drawn on a face win over it
			polygonOffset: true,
			polygonOffsetFactor: 1,
			polygonOffsetUnits: 1,
		})
	}
	const options = {
		color: legibleColor(rgb, null, new Color()),
		toneMapped: false,
		// Three draws what is transparent in `renderOrder`, after the rest
		...(flat ? { transparent: true, depthWrite: false } : {}),
	}
	if (type === 'TRIANGLE') {
		// In a model it lies on a face, or on the ground with the grid, and wins over both
		const above = flat ? {} : { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }
		return new MeshBasicMaterial({ ...options, ...above, side: DoubleSide })
	}
	if (type === 'POINT') {
		return new PointsMaterial({ ...options, size: 4, sizeAttenuation: false })
	}
	return dashedMaterial(options, pattern) ?? new LineBasicMaterial(options)
}

/**
 * @param {number[][][]} runs - Vertices of each line, triangle or point
 * @param {string} type - Which of them they are
 * @param {number[]} origin - The point the model is centred on, taken off here, in double
 *   precision: survey coordinates run to millions, where a float is off by centimetres
 * @return {Float32Array} Coordinates, two vertices for each segment of a line
 */
function coordinates(runs, type, origin) {
	const total = type === 'POLYLINE'
		? runs.reduce((sum, run) => sum + 2 * (run.length - 1), 0)
		: runs.reduce((sum, run) => sum + run.length, 0)
	const out = new Float32Array(total * 3)
	let at = 0
	const put = (vertex) => {
		out[at++] = vertex[0] - origin[0]
		out[at++] = vertex[1] - origin[1]
		out[at++] = (vertex[2] ?? 0) - origin[2]
	}
	for (const run of runs) {
		if (type === 'POLYLINE') {
			for (let i = 1; i < run.length; i++) {
				put(run[i - 1])
				put(run[i])
			}
		} else {
			run.forEach(put)
		}
	}
	return out
}

/**
 * @param {object[]} primitives - Points, lines and triangles
 * @return {{middle: number[], size: number}} The middle of what they cover, and its
 *   longest side
 */
function extentOf(primitives) {
	const low = [Infinity, Infinity, Infinity]
	const high = [-Infinity, -Infinity, -Infinity]
	for (const { vertices } of primitives) {
		for (const vertex of vertices) {
			for (let axis = 0; axis < 3; axis++) {
				const value = vertex[axis] ?? 0
				low[axis] = Math.min(low[axis], value)
				high[axis] = Math.max(high[axis], value)
			}
		}
	}
	return {
		middle: low.map((value, axis) => (value + high[axis]) / 2),
		size: Math.max(...high.map((value, axis) => value - low[axis])),
	}
}

/**
 * How far a vertex dxf-viewer gives may be from where the file has it: they come as 32-bit
 * numbers, good to 7 digits of the drawing's size.
 */
const VERTEX_PRECISION = 1e-6

/**
 * @param {import('./readDxf.js').DxfContent} content - What the file holds, not empty
 * @return {THREE.Group} The model, its account of itself in `userData.tdvDrawing`
 */
export function buildDrawing({ primitives, lineTypes = new Map(), flat, layers, unit, undrawn = [] }) {
	const { middle: origin, size } = extentOf(primitives)
	const byLayer = new Map()
	let segments = 0
	for (const { type, layer, color, vertices, lineType = null, drafting = false } of primitives) {
		const name = layer ?? '0'
		if (!byLayer.has(name)) {
			byLayer.set(name, new Map())
		}
		const kinds = byLayer.get(name)
		// Only a line has a line type
		const found = type === 'POLYLINE' && lineType !== null ? lineTypes.get(lineType) : null
		const pattern = canDash(found) ? found : null
		const surface = type === 'TRIANGLE' && !flat && !drafting
		const key = `${type}:${color}:${pattern ? lineType : ''}:${surface}`
		if (!kinds.has(key)) {
			kinds.set(key, { type, color, pattern, surface, runs: [] })
		}
		kinds.get(key).runs.push(vertices)
		segments += type === 'POLYLINE' ? vertices.length - 1 : 0
	}

	const root = new Group()
	root.name = 'Drawing'
	for (const [name, kinds] of byLayer) {
		const group = new Group()
		group.name = name
		// Switched off in the file; the Parts panel switches it on
		group.visible = layers.get(name) ?? true
		for (const { type, color, pattern, surface, runs } of kinds.values()) {
			const geometry = new BufferGeometry()
			geometry.setAttribute('position', new BufferAttribute(coordinates(runs, type, origin), 3))
			const material = materialFor(type, color, flat, surface, pattern)
			if (material.isLineDashedMaterial) {
				geometry.setAttribute('lineDistance', lineDistances(runs))
			}
			let object
			if (type === 'TRIANGLE') {
				geometry.computeVertexNormals()
				object = new Mesh(geometry, material)
			} else {
				object = type === 'POINT' ? new Points(geometry, material) : new LineSegments(geometry, material)
			}
			if (flat) {
				object.renderOrder = ORDER[type]
			}
			if (!surface) {
				followBackground(object, color)
			}
			if (!flat && type === 'TRIANGLE' && !surface) {
				// Text and arrowheads: not to be measured with the model (utils/modelMeasures.js)
				object.userData.tdvDrafting = true
			}
			object.userData.tdvDrawn = type
			if (type === 'POLYLINE') {
				// What a click near the middle of a hole or an arc picks, and the points along a
				// curve that it never snaps to (utils/modelScaleUtils.js)
				const { centres, inner } = drawingCurves(runs, size * VERTEX_PRECISION)
				if (centres.length > 0) {
					recordCurves(object, { centres: coordinates(centres.map((centre) => [centre]), 'POINT', origin), inner })
				}
			}
			group.add(object)
		}
		root.add(group)
	}
	if (!flat) {
		root.rotation.x = -Math.PI / 2
	}
	root.userData.tdvDrawing = { flat, unit, layers: byLayer.size, segments, ...(undrawn.length ? { undrawn } : {}) }
	return root
}
