import * as THREE from 'three'
import { decodeBinaryGcode, isBinaryGcode } from '../../gcode/binaryGcode.js'
import { setKinds } from '../../gcode/features.js'
import { readToolpath } from '../../gcode/toolpath.js'
import { parseSlicerSummary } from '../../printCheck/slicerSummary.js'
import { BaseLoader } from '../BaseLoader.js'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { ERROR_TYPES, modelError, noGeometry } from '../../utils/error-handler.js'

/**
 * Binary G-code of a kind the viewer can't read: not Prusa's (gcode/binaryGcode.js), and
 * with no G-code to be found in it as text.
 *
 * @param {string} cause - What went wrong, in the loader's words
 * @return {Error}
 */
const binaryGcode = (cause) => modelError(ERROR_TYPES.FORMAT, t('threedviewer', 'Binary G-code can\'t be opened here. Export plain .gcode from your slicer.'), cause)

/**
 * G-code loader class for CNC/3D printing toolpath visualization
 */
class GCodeLoader extends BaseLoader {

	constructor() {
		super('GCodeLoader', ['gcode', 'bgcode', 'gco', 'nc', 'acode', 'gx', 'g', 'g3drem', 'makerbot', 'thing'])
		this.loader = null
	}

	/**
	 * Load G-code file
	 * @param {ArrayBuffer} arrayBuffer - File data
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadModel(arrayBuffer, context) {
		const { text, binary } = this.readText(arrayBuffer)

		if (!text || text.trim().length === 0) {
			throw noGeometry('G-code', 'Empty G-code file')
		}

		return this.processModel(this.buildToolpath(text, context, binary), context)
	}

	/**
	 * The file's G-code as text.
	 *
	 * @param {ArrayBuffer} arrayBuffer - File data
	 * @return {{ text: string, binary: boolean }} The text, and whether it came out of a binary file
	 */
	readText(arrayBuffer) {
		if (isBinaryGcode(arrayBuffer)) {
			try {
				return { text: decodeBinaryGcode(arrayBuffer), binary: true }
			} catch (error) {
				throw binaryGcode(error.message)
			}
		}
		if (this.detectBinaryFormat(arrayBuffer)) {
			// FlashForge and Dremel put a header and a picture before G-code in plain text
			const text = this.extractTextFromBinary(arrayBuffer)
			if (!text) {
				throw binaryGcode('Binary G-code format not supported')
			}
			return { text, binary: true }
		}
		return { text: new TextDecoder('utf-8').decode(arrayBuffer), binary: false }
	}

	/**
	 * The toolpath a G-code text describes, as the group the viewer's G-code tools work on.
	 * Also used for the G-code a sliced 3MF holds (threeMF.js).
	 *
	 * @param {string} text - The G-code
	 * @param {object} context - Loading context
	 * @param {boolean} [isBinary] - Whether the text came out of a binary file
	 * @return {THREE.Group} The toolpath
	 */
	buildToolpath(text, context, isBinary = false) {
		// Parse the G-code and generate geometry
		const { geometries, layers, named } = this.parseGCode(text)

		if (geometries.length === 0) {
			if (isBinary) {
				throw binaryGcode('Could not extract G-code commands from binary format')
			}
			throw noGeometry('G-code', 'No valid G-code movement commands found')
		}

		// Create a group to hold all line segments
		const gcodeGroup = new THREE.Group()
		gcodeGroup.name = 'GCodeToolpath'
		// The print time and filament the slicer wrote into the file, for Print check
		gcodeGroup.userData.slicerSummary = parseSlicerSummary(text)

		// Resolve color mode options from context
		const colorMode = context?.gcodeOptions?.colorMode === 'single' ? 'single' : 'gradient'
		const singleColor = context?.gcodeOptions?.singleColor || '#ff5722'

		// For gradient mode, count total vertices first for smooth progression
		let totalVertices = 0
		if (colorMode === 'gradient') {
			geometries.forEach((geometry) => {
				if (geometry.attributes.position) {
					totalVertices += geometry.attributes.position.count
				}
			})
		}

		let globalVertexIndex = 0

		// Add each layer with appropriate coloring
		geometries.forEach((geometry, index) => {
			let material

			if (colorMode === 'single') {
				// Single color mode: use uniform material color
				material = new THREE.LineBasicMaterial({
					color: new THREE.Color(singleColor),
					linewidth: 2,
					transparent: true,
					opacity: 0.9,
				})
			} else {
				// Gradient mode: use vertex colors for smooth transitions across entire model
				const posCount = geometry.attributes.position?.count || 0
				const colors = new Float32Array(posCount * 3)

				// Color each vertex based on its position in the entire sequence
				for (let i = 0; i < posCount; i++) {
					const hue = totalVertices > 0 ? (globalVertexIndex / totalVertices) * 360 : 0
					const color = new THREE.Color().setHSL(hue / 360, 0.8, 0.5)
					colors[i * 3] = color.r
					colors[i * 3 + 1] = color.g
					colors[i * 3 + 2] = color.b
					globalVertexIndex++
				}

				geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
				material = new THREE.LineBasicMaterial({
					vertexColors: true,
					linewidth: 2,
					transparent: true,
					opacity: 0.9,
				})
			}

			// Positions are stored as start/end pairs, one pair per move. A `Line` would join
			// the end of each move to the start of the next, drawing the very travel moves
			// the parser filtered out; `LineSegments` draws each pair on its own.
			const line = new THREE.LineSegments(geometry, material)
			line.name = `Layer_${index + 1}`
			// Read by the layer slider (useGcodeLayers) to group and label layers
			line.userData.gcodeLayerZ = layers[index]?.z ?? null
			// Read by the colour by type (utils/gcodeColorScheme.js)
			if (named) {
				setKinds(line, Uint8Array.from(layers[index].kinds))
			}
			gcodeGroup.add(line)
		})

		this.logInfo('G-code loaded successfully', {
			layers: layers.length,
			segments: geometries.reduce((sum, geo) => sum + (geo.attributes.position?.count || 0), 0),
		})

		return gcodeGroup
	}

	/**
	 * Parse G-code text into geometry, one for each run of moves at a height
	 * @param {string} text - G-code content
	 * @return {{ geometries: THREE.BufferGeometry[], layers: Array<{ z: number, points: number, kinds: number[] }>, named: boolean }} Parsed geometries and layer information
	 */
	parseGCode(text) {
		const { layers, named } = readToolpath(text)
		return {
			geometries: layers.map(({ positions }) => {
				const geometry = new THREE.BufferGeometry()
				geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
				return geometry
			}),
			layers: layers.map(({ z, positions, kinds }) => ({ z, points: positions.length / 3, kinds })),
			named,
		}
	}

	/**
	 * Detect if this is a binary G-code format
	 * @param {ArrayBuffer} arrayBuffer - File data
	 * @return {boolean} True if binary format detected
	 */
	detectBinaryFormat(arrayBuffer) {
		// Check for high ratio of non-printable characters (likely binary)
		const sample = new Uint8Array(arrayBuffer.slice(0, Math.min(1024, arrayBuffer.byteLength)))
		let nonPrintable = 0
		for (let i = 0; i < sample.length; i++) {
			const byte = sample[i]
			// Count bytes that aren't typical text characters
			if ((byte < 32 || byte > 126) && byte !== 10 && byte !== 13 && byte !== 9) {
				nonPrintable++
			}
		}

		// If more than 30% non-printable, likely binary
		return (nonPrintable / sample.length) > 0.3
	}

	/**
	 * Attempt to extract text from binary G-code format
	 * @param {ArrayBuffer} arrayBuffer - Binary file data
	 * @return {string|null} Extracted text or null if failed
	 */
	extractTextFromBinary(arrayBuffer) {
		// For now, try to find ASCII G-code commands in the binary data
		const data = new Uint8Array(arrayBuffer)
		const chunks = []
		let currentChunk = []
		const MAX_CHUNK_SIZE = 1000 // Prevent stack overflow with fromCharCode

		for (let i = 0; i < data.length; i++) {
			const byte = data[i]
			// Collect printable ASCII and newlines
			if ((byte >= 32 && byte <= 126) || byte === 10 || byte === 13) {
				currentChunk.push(byte)

				// Process chunk if it gets too large
				if (currentChunk.length >= MAX_CHUNK_SIZE) {
					chunks.push(String.fromCharCode.apply(null, currentChunk))
					currentChunk = []
				}
			} else if (currentChunk.length > 10) {
				// End of text chunk
				chunks.push(String.fromCharCode.apply(null, currentChunk))
				currentChunk = []
			} else {
				// Reset if chunk too small
				currentChunk = []
			}
		}

		// Add final chunk
		if (currentChunk.length > 10) {
			chunks.push(String.fromCharCode.apply(null, currentChunk))
		}

		const extracted = chunks.join('\n')

		// Verify we found G-code commands
		if (extracted.match(/[GM]\d+/)) {
			return extracted
		}

		return null
	}

}

// Export the class as default so the registry can instantiate it
export default GCodeLoader
