/**
 * A tessellated part's triangles by the colour they are drawn in.
 *
 * OCCT gives a mesh the part's colour and, in `brep_faces`, the first and last triangle of
 * each face with the face's own colour, or null where it has none. The triangles are put
 * in one run a colour, so a part of thousands of painted faces is drawn once a colour, not
 * once a face.
 *
 * @param {{color?: number[], brep_faces?: Array<{first: number, last: number, color: ?number[]}>}} occMesh -
 *   A mesh as OCCT returns it
 * @param {number[]} index - Its triangles' corners
 * @return {Array<{colour: ?number[], index: number[]}>} Each colour, null for no colour of
 *   its own, and its triangles, in the order the colours first appear; at least one
 */
export function trianglesByColour(occMesh, index) {
	const own = isColour(occMesh.color) ? occMesh.color : null
	const faces = (occMesh.brep_faces ?? []).filter((face) => isColour(face?.color))
	const triangles = Math.floor(index.length / 3)
	if (faces.length === 0 || triangles === 0) {
		return [{ colour: own, index }]
	}

	const colourOf = new Array(triangles).fill(own)
	for (const { first, last, color } of faces) {
		for (let t = Math.max(0, first); t <= last && t < triangles; t++) {
			colourOf[t] = color
		}
	}
	const runs = new Map()
	colourOf.forEach((colour, t) => {
		const key = String(colour)
		if (!runs.has(key)) {
			runs.set(key, { colour, index: [] })
		}
		runs.get(key).index.push(index[3 * t], index[3 * t + 1], index[3 * t + 2])
	})
	return [...runs.values()]
}

/**
 * Colour what OCCT read from a shape file, which holds no colours.
 *
 * @param {object} result - The result of ReadBrepFile, changed
 * @param {{colour: ?number[], faces: ?number[][]}} look - What it is drawn in
 */
export function paintResult(result, { colour, faces }) {
	const drawn = result.meshes.flatMap((mesh) => mesh.brep_faces ?? [])
	// FreeCAD and OCCT list a shape's faces in the same order; one list of another length
	// belongs to an older state of the shape, or is the part's one colour
	const each = faces && faces.length === drawn.length ? faces : null
	for (const mesh of result.meshes) {
		mesh.color = colour ?? faces[0]
	}
	drawn.forEach((face, i) => {
		face.color = each ? each[i] : null
	})
}

/**
 * @param {unknown} value - What OCCT gives for a colour
 * @return {boolean} Whether it is one: red, green and blue
 */
function isColour(value) {
	return Array.isArray(value) && value.length >= 3
}
