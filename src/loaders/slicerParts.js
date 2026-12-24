/**
 * Draws a slicer's 3MF project as the slicer shows it: each part in the colour of its
 * filament, or those its faces are painted with, and by its name, without the volumes that
 * are only helpers.
 *
 * three's loader has built the scene by then, from the 3MF standard alone. The scene has the
 * shape of the file, an object of the plate for each `<item>` and a group for each
 * `<component>`, so the two are walked side by side to tell which volume a mesh is.
 */

import { BufferAttribute, BufferGeometry, Color, Loader, Mesh, SRGBColorSpace } from 'three'
import { strFromU8, unzipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { paintGeometry, readTriangles } from './slicerPaint.js'
import { readSlicerProject } from './slicerProject.js'

/** The brightest channel of a colour is at least this, or a part's shape can't be seen in it */
const DARKEST = 0x5a / 255
/** From here up a colour is drawn as it is; below, colours are moved closer together */
const DARK = 0x80 / 255

/** How deep components nest; an object can't hold itself, but a damaged file may say so */
const MAX_DEPTH = 32

// A start tag of the elements that make the scene. No `<` can be in one, so a match never
// reads past the next tag. A comment is matched whole, so that no tag in it is.
const STRUCTURE_TAG = /<!--[\s\S]*?-->|<(\/?)(object|component|item|mesh)(\s(?:[^<>"']|"[^"<]*"|'[^'<]*')*)?>/g
const PAINTED = /paint_color|mmu_segmentation/

const ENTITY = /&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }

/**
 * @typedef {object} ModelPart
 * @property {string} text - Its XML
 * @property {Map<string, {components: Array<{path: string, id: string}>, mesh: ?number}>} objects -
 *   By id: what each places, or where in the text its mesh begins
 * @property {Array<{path: string, id: string}>} items - What is on its plate
 * @property {boolean} painted - Whether it may have painted triangles
 * @property {Map<number, ReturnType<typeof readTriangles>>} triangles - Those read, by where
 *   their mesh begins
 */

/**
 * @typedef {object} Leaf
 * @property {import('three').Group} node - An object's meshes, as three made them
 * @property {ModelPart} part - The model part its mesh is in
 * @property {number} mesh - Where in its text
 * @property {{name: string, extruder: number}} settings - Of the object on the plate
 * @property {import('./slicerProject.js').Volume} volume - The volume it is
 * @property {import('./slicerProject.js').Volume[]} runs - The volumes its triangles are of,
 *   when it is several
 */

/** The scene and the file don't have the same shape */
class MismatchError extends Error {}

/**
 * @param {string} tag - The attributes of a start tag
 * @param {string} name - One's name, without its prefix
 * @return {?string} Its value
 */
function attribute(tag, name) {
	const match = new RegExp(`\\s(?:[\\w.-]+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag)
	return match
		? (match[1] ?? match[2]).replace(ENTITY, (_, hex, decimal, named) => (named
			? NAMED_ENTITIES[named.toLowerCase()]
			: String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal))))
		: null
}

/**
 * @param {string} path - A model part's, as a component names it
 * @return {string} It without percent-encoding, which some writers use and others don't
 */
function decodedPath(path) {
	try {
		return decodeURIComponent(path)
	} catch {
		// Not percent-encoded after all
		return path
	}
}

/**
 * @param {string} text - A model part's XML
 * @param {string} path - Its name in the archive
 * @return {ModelPart} What it places where
 */
function readStructure(text, path) {
	const objects = new Map()
	const items = []
	let object = null
	STRUCTURE_TAG.lastIndex = 0
	for (let match = STRUCTURE_TAG.exec(text); match; match = STRUCTURE_TAG.exec(text)) {
		const [, end, name, tag = ''] = match
		if (end || !name) {
			continue
		}
		if (name === 'object') {
			object = { components: [], mesh: null }
			objects.set(attribute(tag, 'id'), object)
		} else if (name === 'mesh') {
			if (object) {
				object.mesh = match.index
			}
			// Past the vertices and triangles, which are nearly all of the text
			const close = text.indexOf('</mesh>', STRUCTURE_TAG.lastIndex)
			STRUCTURE_TAG.lastIndex = close === -1 ? text.length : close
		} else {
			const placed = { path: (attribute(tag, 'path') || path).replace(/^\//, ''), id: attribute(tag, 'objectid') }
			if (name === 'item') {
				items.push(placed)
			} else {
				object?.components.push(placed)
			}
		}
	}
	return { text, objects, items, painted: PAINTED.test(text), triangles: new Map() }
}

/**
 * Reads the archive's model parts, each when it is first asked for.
 *
 * @param {Uint8Array} bytes - The 3MF archive
 * @return {(path: string) => ModelPart}
 */
function modelParts(bytes) {
	const parts = new Map()
	return (path) => {
		if (!parts.has(path)) {
			const decoded = decodedPath(path)
			const files = unzipSync(bytes, { filter: ({ name }) => name === path || name === decoded })
			const file = files[path] ?? files[decoded]
			if (!file) {
				throw new MismatchError(`no ${path}`)
			}
			parts.set(path, readStructure(strFromU8(file), path))
		}
		return parts.get(path)
	}
}

/**
 * The volume each component of an object is, as the slicer pairs them: by id, and where
 * several have the same one, sharing a mesh, in turn.
 *
 * @param {Array<{id: string}>} components - An object's
 * @param {import('./slicerProject.js').Volume[]} volumes - The object's, by its settings
 * @return {Array<import('./slicerProject.js').Volume|undefined>} One for each component
 */
function volumesOf(components, volumes) {
	const taken = new Map()
	return components.map(({ id }) => {
		const same = volumes.filter((volume) => volume.id === id)
		const turn = taken.get(id) ?? 0
		taken.set(id, turn + 1)
		return same[Math.min(turn, same.length - 1)]
	})
}

/**
 * Every mesh of the scene with the volume it is.
 *
 * @param {import('three').Group} root - The scene three made
 * @param {(path: string) => ModelPart} modelPart - Reads a model part
 * @param {string} rootPath - The one with the plate
 * @param {import('./slicerProject.js').SlicerProject} project - What the slicer saved
 * @return {{leaves: Leaf[], names: Map<import('three').Object3D, string>}} Them, and the
 *   names the slicer has for the groups of the scene
 */
function findLeaves(root, modelPart, rootPath, project) {
	const leaves = []
	const names = new Map()

	const visit = (node, { path, id }, settings, volume, depth) => {
		const part = modelPart(path)
		const object = part.objects.get(id)
		if (!node || !object || depth > MAX_DEPTH) {
			throw new MismatchError(`object ${id}`)
		}
		// Only the root model's objects are the ones the settings are for. PrusaSlicer's are
		// found where the mesh is, below the object that places another copy of it.
		const own = volume || path !== rootPath ? undefined : project.objects.get(id)
		if (own) {
			settings = own
			names.set(node, own.name)
		}
		if (volume) {
			names.set(node, volume.name)
		}
		if (object.mesh !== null) {
			leaves.push({
				node,
				part,
				mesh: object.mesh,
				settings,
				volume: volume ?? own?.volumes.find((one) => one.id === id) ?? { name: '', extruder: 0, helper: false },
				runs: own?.volumes.filter((one) => one.first !== undefined) ?? [],
			})
			return
		}
		if (node.children.length !== object.components.length) {
			throw new MismatchError(`object ${id}`)
		}
		const volumes = volume ? [] : volumesOf(object.components, settings.volumes)
		object.components.forEach((component, i) => visit(node.children[i], component, settings, volume ?? volumes[i], depth + 1))
	}

	const { items } = modelPart(rootPath)
	if (items.length !== root.children.length) {
		throw new MismatchError('plate')
	}
	items.forEach((item, i) => visit(root.children[i], item, { name: '', extruder: 0, volumes: [] }, undefined, 0))
	return { leaves, names }
}

/**
 * The volumes a mesh is divided into, with what none of them has as one more.
 *
 * @param {import('./slicerProject.js').Volume[]} runs - The volumes, by their triangles
 * @param {number} count - Triangles in the mesh
 * @return {import('./slicerProject.js').Volume[]} Them in order; empty when they make no sense
 */
function coveringRuns(runs, count) {
	const covering = []
	let next = 0
	const fill = (to) => {
		if (to > next) {
			covering.push({ name: '', extruder: 0, helper: false, first: next, last: to - 1 })
		}
	}
	for (const run of [...runs].sort((a, b) => a.first - b.first)) {
		if (!(Number.isInteger(run.first) && Number.isInteger(run.last) && run.first >= next && run.last >= run.first && run.last < count)) {
			return []
		}
		fill(run.first)
		covering.push(run)
		next = run.last + 1
	}
	fill(count)
	return covering
}

/**
 * Some of a mesh's triangles as a geometry of their own, with only the corners they use: a
 * corner left over from a helper would still count in the size of the part.
 *
 * @param {BufferGeometry} geometry - The mesh's, indexed
 * @param {number} first - The first triangle
 * @param {number} last - The last
 * @return {BufferGeometry}
 */
function extractTriangles(geometry, first, last) {
	const corners = geometry.index.array.subarray(first * 3, (last + 1) * 3)
	const positions = geometry.getAttribute('position').array
	const places = new Map()
	const index = new Uint32Array(corners.length)
	corners.forEach((corner, i) => {
		if (!places.has(corner)) {
			places.set(corner, places.size)
		}
		index[i] = places.get(corner)
	})
	const own = new Float32Array(places.size * 3)
	places.forEach((place, corner) => {
		own.set(positions.subarray(corner * 3, corner * 3 + 3), place * 3)
	})
	const extracted = new BufferGeometry()
	extracted.setAttribute('position', new BufferAttribute(own, 3))
	extracted.setIndex(new BufferAttribute(index, 1))
	return extracted
}

/**
 * @param {string} colour - A filament's, `#rrggbb`
 * @return {Color} What to draw it in: itself, or a dark one lifted, black to a dark grey, with
 *   the same tint. The darker, the more, so that no two filaments become one colour.
 */
function drawnColour(colour) {
	const channels = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255)
	const lift = DARKEST * Math.max(0, 1 - Math.max(...channels) / DARK)
	return new Color().setRGB(...channels.map((channel) => channel + lift), SRGBColorSpace)
}

/**
 * Keeps one value for each key, made when it is first asked for.
 *
 * @template K, V
 * @param {Map<K, V>} map - Those made
 * @param {K} key - Which
 * @param {() => V} make - Makes it
 * @return {V}
 */
function once(map, key, make) {
	if (!map.has(key)) {
		map.set(key, make())
	}
	return map.get(key)
}

/**
 * @param {import('three').Object3D} node - A node of the scene
 * @param {string} name - What the slicer calls it; the file's own name stays
 */
function giveName(node, name) {
	if (name && !node.name) {
		node.name = name
	}
}

/**
 * @param {import('three').Object3D} node - A node to take out of the scene, with the groups
 *   that held nothing else
 * @param {import('three').Group} root - The scene
 */
function takeOut(node, root) {
	const { parent } = node
	parent.remove(node)
	if (parent !== root && parent.children.length === 0) {
		takeOut(parent, root)
	}
}

/**
 * Colours the parts of a slicer's project, names them and takes out its helper volumes. The
 * scene is left as it is when the file is no such project, or does not have its shape.
 *
 * @param {import('three').Group} root - The scene three's loader made of the file, changed
 * @param {Uint8Array} bytes - The 3MF archive
 * @param {string} rootPath - The model part with the plate
 * @return {boolean} Whether it was a slicer's project
 */
export function applySlicerProject(root, bytes, rootPath) {
	const project = readSlicerProject(bytes)
	if (!project) {
		return false
	}
	const { leaves, names } = findLeaves(root, modelParts(bytes), rootPath, project)

	// Told apart first and changed after, so that a file that turns out to have another
	// shape is shown as three made it
	for (const leaf of leaves) {
		const { node, part, mesh } = leaf
		// Colours by the 3MF standard come before the slicer's
		leaf.plain = node.children.every((one) => one.material?.name === Loader.DEFAULT_MATERIAL_NAME)
		const count = (node.children[0]?.geometry.index?.count ?? 0) / 3
		const triangles = leaf.plain && node.children.length === 1 && (leaf.runs.length > 0 || part.painted)
			? once(part.triangles, mesh, () => readTriangles(part.text, mesh))
			: null
		// Two model parts may use an id twice, and three then takes the later object for both
		const same = triangles?.count === count
		leaf.runs = same && leaf.runs.length > 0 ? coveringRuns(leaf.runs, count) : []
		leaf.codes = same ? triangles.codes : new Map()
	}
	const isPart = ({ volume, runs }) => (runs.length > 0 ? runs.some((run) => !run.helper) : !volume.helper)
	// Nothing but helpers: better those than nothing
	const showAll = !leaves.some(isPart)

	const materials = new Map()
	const extracted = new Map()
	const paintings = new Map()
	const { colours } = project
	const materialFor = (mesh, extruder) => {
		const colour = colours[extruder - 1] ?? colours[0] ?? null
		return colour === null
			? mesh.material
			: once(materials, `${colour} ${mesh.material.flatShading}`, () => {
				const material = mesh.material.clone()
				material.color.copy(drawnColour(colour))
				return material
			})
	}

	/**
	 * Gives a mesh its filament's colour, and its painted faces theirs.
	 *
	 * @param {Mesh} mesh - A part, changed
	 * @param {number} extruder - Its filament
	 * @param {Map<number, string>} codes - The codes of the painted triangles it was read with
	 * @param {number} first - The number of its first triangle among those
	 */
	const colourMesh = (mesh, extruder, codes, first) => {
		const own = extruder > colours.length ? 1 : Math.max(extruder, 1)
		// Copies of an object share their geometry, so they share the painted one too
		const painted = codes.size > 0 && colours.length > 0
			? once(paintings, `${mesh.geometry.uuid} ${own}`, () => paintGeometry(mesh.geometry, codes, { own, filaments: colours.length, first }))
			: null
		if (!painted) {
			mesh.material = materialFor(mesh, own)
			return
		}
		const materials = painted.extruders.map((one) => materialFor(mesh, one))
		mesh.geometry = painted.geometry
		mesh.material = materials.length === 1 ? materials[0] : materials
	}

	for (const { node, volume, settings, runs, plain, codes } of leaves) {
		if (!showAll && !isPart({ volume, runs })) {
			takeOut(node, root)
			continue
		}
		if (!plain) {
			continue
		}
		const extruder = volume.extruder || settings.extruder
		const kept = runs.filter((run) => showAll || !run.helper)
		if (runs.length > 1) {
			const [mesh] = node.children
			node.clear()
			for (const run of kept) {
				const geometry = once(extracted, `${mesh.geometry.uuid} ${run.first}`, () => extractTriangles(mesh.geometry, run.first, run.last))
				const piece = new Mesh(geometry, mesh.material)
				colourMesh(piece, run.extruder || extruder, codes, run.first)
				giveName(piece, run.name)
				node.add(piece)
			}
			continue
		}
		for (const mesh of node.children) {
			colourMesh(mesh, kept[0]?.extruder || extruder, codes, 0)
			giveName(mesh, kept[0]?.name || volume.name)
		}
	}
	names.forEach((name, node) => giveName(node, name))
	return true
}
