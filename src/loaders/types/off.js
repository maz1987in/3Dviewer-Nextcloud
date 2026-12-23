import * as THREE from 'three'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { BaseLoader } from '../BaseLoader.js'
import { isOffHeader, readOffModel } from '../offText.js'
import { ERROR_TYPES, isModelError, modelError, noGeometry, unreadable } from '../../utils/error-handler.js'

/**
 * Geomview OFF (Object File Format) loader.
 *
 * OFF is a plain-text geometry format used by Geomview, CGAL, Princeton's
 * Shape Retrieval benchmark, and many academic/research toolchains. The
 * format is trivial enough that no third-party loader is worth the
 * dependency weight — we parse it here directly.
 *
 * Grammar (one vertex or face to a line, optional `#` comments; read by offText.js):
 *     [ST][C][N][4]OFF, the C and N in either order
 *     numVerts numFaces numEdges
 *     x y z [w] [nx ny nz] [r g b [a]] [s t]   (numVerts lines)
 *     n v1 v2 ... vn [r g b [a]]               (numFaces lines)
 *
 * Support matrix:
 *   ✓ OFF           plain verts + faces
 *   ✓ COFF          per-vertex colours, 0-255 or 0-1; an alpha is read past, not drawn
 *   ✓ Face colours  on any of the faces, over a vertex's own
 *   ~ NOFF / CNOFF  the normals are left out (we recompute per face)
 *   ~ STOFF, 4OFF   the places on a texture and the w are left out
 *   ✓ Polygons > 3  cut into triangles
 *
 * Binary OFF ("OFF BINARY" header) is not supported — it's rare in practice
 * and the binary spec is less consistently implemented than the text one.
 */
class OffLoader extends BaseLoader {

	constructor() {
		super('OFFLoader', ['off'])
	}

	async loadModel(arrayBuffer, context) {
		const text = new TextDecoder('utf-8', { fatal: false }).decode(arrayBuffer)
		let parsed
		try {
			parsed = this.parse(text)
		} catch (error) {
			// parse() says what broke in English; the person is told the file could not be read
			throw isModelError(error) ? error : unreadable('OFF', error)
		}
		const { geometry, hasColors } = parsed

		if (!geometry.attributes.position || geometry.attributes.position.count === 0) {
			throw noGeometry('OFF', 'No valid geometry found in OFF file')
		}

		geometry.computeVertexNormals()
		geometry.computeBoundingBox()

		const material = this.createMaterial({
			side: THREE.DoubleSide,
			vertexColors: hasColors,
			// The material's own colour multiplies the file's
			...(hasColors ? { color: 0xffffff } : {}),
		})

		const mesh = this.createMesh(geometry, material)

		this.logInfo('OFF model loaded successfully', {
			vertices: geometry.attributes.position.count,
			hasColors,
		})

		return this.processModel(mesh, context)
	}

	/**
	 * Parse OFF text into a BufferGeometry.
	 *
	 * Expanded (non-indexed) vertex list is used so per-face colors (when
	 * present) can be replicated per triangle vertex without complicating
	 * the color-attribute shape.
	 *
	 * @param {string} text - OFF file contents
	 * @return {{ geometry: THREE.BufferGeometry, hasColors: boolean }}
	 */
	parse(text) {
		const lines = this.contentLines(text)
		// The header and the counts, which may share a line, and share it with the first vertex
		let head = []
		let read = 0
		while (head.length < 4 && read < lines.length) {
			head = head.concat(lines[read++].split(/\s+/))
		}

		const header = head[0]
		if (!isOffHeader(header)) {
			throw new Error(`Not an OFF file — header was ${JSON.stringify(header)}`)
		}
		// Optional BINARY keyword follows the header keyword per Geomview spec.
		if (/^BINARY$/i.test(head[1] ?? '')) {
			throw modelError(ERROR_TYPES.FORMAT, t('threedviewer', 'Binary OFF files can\'t be opened here. Save the model as a text OFF file.'), 'Binary OFF files are not supported')
		}

		// numEdges is documented but almost never used
		const [numVerts, numFaces] = head.slice(1, 4).map((word, i) => this.toCount(word, i))
		if (head.length < 4) {
			throw new Error('OFF parse error: the file ends before its counts')
		}
		if (numVerts <= 0 || numFaces <= 0) {
			throw noGeometry('OFF', `OFF declared empty geometry (${numVerts} verts, ${numFaces} faces)`)
		}

		const rest = lines.slice(read)
		if (head.length > 4) {
			rest.unshift(head.slice(4).join(' '))
		}
		const { positions, colours } = readOffModel(header, [numVerts, numFaces], rest)

		const geometry = new THREE.BufferGeometry()
		geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
		if (colours) {
			geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
		}
		return { geometry, hasColors: !!colours }
	}

	/**
	 * @param {string} text - raw file
	 * @return {string[]} Its lines, without comments (from a `#` on) and blank ones
	 */
	contentLines(text) {
		return text.split(/\r?\n/).map((line) => line.split('#')[0].trim()).filter(Boolean)
	}

	/**
	 * @param {string} word - as the file has it
	 * @param {number} i - which count it is
	 * @return {number} The count
	 */
	toCount(word, i) {
		const count = parseInt(word, 10)
		if (Number.isNaN(count)) {
			throw new Error(`OFF parse error at count ${i}: expected integer, got ${JSON.stringify(word)}`)
		}
		return count
	}

}

export default OffLoader
