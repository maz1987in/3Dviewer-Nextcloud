import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js'
import { BaseLoader } from '../BaseLoader.js'
import { isModelError, noGeometry, unreadable } from '../../utils/error-handler.js'
import { applySlicerProject } from '../slicerParts.js'
import { unzip, unzipSync, Unzip, UnzipInflate, DecodeUTF8, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js'

// A top-level model part: three's loader takes the last of these as the root model when
// the package names none
const ROOT_MODEL = /^3D\/[^/]*\.model$/
// The package relationships, which name the 3D model part (the StartPart)
const PACKAGE_RELS = '_rels/.rels'
const RELATIONSHIP = /^(?:[\w.-]{1,64}:)?Relationship[\s/>]/
const MODEL_RELATIONSHIP_TYPE = /\/3dmodel$/
const TARGET_ATTRIBUTE = /\sTarget\s{0,64}=\s{0,64}(["'])([^"']{0,1024})\1/
const TYPE_ATTRIBUTE = /\sType\s{0,64}=\s{0,64}(["'])([^"']{0,1024})\1/
// The root element, when it is <model>, with or without a namespace prefix; tested on
// one start tag of at most MAX_TAG characters, never on the text around it
const MODEL_START = /^<(?:[\w.-]{1,64}:)?model[\s/>]/
const UNIT_ATTRIBUTE = /\sunit\s{0,64}=\s{0,64}(["'])([^"']{0,64})\1/
// The longest start tag read. <model> carries a unit, a language and a handful of
// namespace declarations, well under this.
const MAX_TAG = 4096
// The most of the model part read before giving up: its root element comes after an XML
// declaration and perhaps a comment or two
const HEAD_LIMIT = 64 * 1024
// Bytes of the archive fed to the reader at a time
const SLICE = 16 * 1024

/**
 * Reads the root element of an XML text as it arrives, a piece at a time, and settles on
 * the unit once it has seen the root's start tag. The work is linear in the text read:
 * every search resumes where the last one stopped, and a start tag is matched only once
 * its closing `>` is in, on that tag alone, so no piece of text is scanned twice however
 * the file is crafted.
 *
 * @return {{ push: function(string): boolean, finish: function(): void, unit: function(): ?string }}
 *   push a piece of text (true once settled), finish at the end of the text, and the
 *   unit settled on: as written, "millimeter" for a <model> without one, null when the
 *   root is not <model> or was not found
 */
function rootUnitScanner() {
	let head = ''
	let pos = 0 // where the next markup is looked for
	let settled = false
	let unit = null

	// indexOf that never searches a stretch of `head` twice for the same needle
	const finder = (needle) => {
		let at = -1
		let searched = 0
		return (from) => {
			if (at >= from) { return at }
			at = head.indexOf(needle, Math.max(from, searched - needle.length + 1))
			searched = at === -1 ? head.length : at
			return at
		}
	}
	const nextOpen = finder('<')
	const nextClose = finder('>')
	const nextCommentEnd = finder('-->')

	const settle = (value) => {
		settled = true
		unit = value
		return true
	}

	// Skip the prolog (declaration, comments, doctype) and read the root's start tag
	const scan = () => {
		for (;;) {
			const open = nextOpen(pos)
			if (open === -1 || head.length < open + 4) { return false }
			if (head.startsWith('<!--', open)) {
				const end = nextCommentEnd(open + 4)
				if (end === -1) { return false }
				pos = end + 3
				continue
			}
			if (head[open + 1] === '?' || head[open + 1] === '!') {
				const end = nextClose(open + 2)
				if (end === -1) { return false }
				pos = end + 1
				continue
			}
			// The root element's start tag
			const close = nextClose(open + 1)
			if (close === -1) {
				return head.length - open > MAX_TAG ? settle(null) : false
			}
			if (close - open > MAX_TAG) { return settle(null) }
			const tag = head.slice(open, close + 1)
			if (!MODEL_START.test(tag)) { return settle(null) }
			return settle(tag.match(UNIT_ATTRIBUTE)?.[2].trim() || 'millimeter')
		}
	}

	return {
		push(text) {
			if (settled) { return true }
			head += text.slice(0, HEAD_LIMIT - head.length)
			return scan() || (head.length >= HEAD_LIMIT && settle(null))
		},
		finish() {
			if (!settled) { settle(null) }
		},
		unit: () => unit,
	}
}

/**
 * The model part whose unit counts: the one the package relationships name as the 3D
 * model, as three's loader builds the scene from, or failing that the part three takes
 * as its root model, the last .model directly under 3D/. Only the entry list and the
 * small relationships part are read.
 *
 * @param {Uint8Array} bytes - The 3MF archive
 * @return {?string} The part's name in the archive, or null when there is none
 */
function rootModelPart(bytes) {
	const names = []
	let relsSize = 0
	const parts = unzipSync(bytes, {
		filter: (file) => {
			names.push(file.name)
			if (file.name !== PACKAGE_RELS || file.originalSize > HEAD_LIMIT) { return false }
			relsSize = file.originalSize
			return true
		},
	})
	if (relsSize > 0 && parts[PACKAGE_RELS]) {
		let first = null
		let typed = null
		// Split at each '<': every piece is looked at once, with bounded patterns
		for (const piece of strFromU8(parts[PACKAGE_RELS]).split('<')) {
			if (typed || !RELATIONSHIP.test(piece)) { continue }
			const end = piece.indexOf('>')
			const tag = ' ' + piece.slice(0, end === -1 ? MAX_TAG : Math.min(end, MAX_TAG))
			let target = tag.match(TARGET_ATTRIBUTE)?.[2]
			if (!target || !/\.model$/i.test(target)) { continue }
			try {
				target = decodeURIComponent(target)
			} catch {
				// Not percent-encoded after all; taken as written
			}
			target = target.replace(/^\//, '')
			if (!names.includes(target)) { continue }
			first ??= target
			if (MODEL_RELATIONSHIP_TYPE.test(tag.match(TYPE_ATTRIBUTE)?.[2] ?? '')) { typed = target }
		}
		if (typed || first) { return typed || first }
	}
	return names.filter((name) => ROOT_MODEL.test(name)).pop() ?? null
}

/**
 * The unit a 3MF file is written in: the `unit` attribute of its root model's <model>
 * element. three's ThreeMFLoader reads it and then never applies it, so a file in
 * metres comes out a thousandth of its size; the loader records it on the model for
 * utils/sourceUnits.js instead of rescaling the scene.
 *
 * Only the start of the root model part is inflated: the attribute is on the root
 * element, and the part can be hundreds of megabytes of mesh after it.
 *
 * @param {ArrayBuffer|Uint8Array} data - The 3MF archive
 * @return {?string} The unit as written ("millimeter" when the attribute is absent, as
 *   the spec says), or null when there is no root model to read
 */
export function read3MFUnit(data) {
	const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
	const scanner = rootUnitScanner()
	let done = false
	try {
		const root = rootModelPart(bytes)
		if (!root) {
			return null
		}
		const archive = new Unzip()
		archive.register(UnzipInflate)
		archive.onfile = (file) => {
			if (done || file.name !== root) {
				return
			}
			let fed = 0
			const decoder = new DecodeUTF8((text) => {
				done = scanner.push(text) || done
			})
			file.ondata = (error, chunk, final) => {
				if (done) {
					return
				}
				if (error) {
					done = true
					return
				}
				// No more of the part is decoded than the scanner will read
				const piece = chunk.subarray(0, Math.max(0, HEAD_LIMIT * 4 - fed))
				fed += piece.length
				decoder.push(piece, final)
				if (final || piece.length < chunk.length) {
					done = true
				}
			}
			file.start()
		}
		for (let offset = 0; offset < bytes.length && !done; offset += SLICE) {
			archive.push(bytes.subarray(offset, offset + SLICE), offset + SLICE >= bytes.length)
		}
	} catch {
		// A damaged archive: three's loader reports it; the unit falls back to millimetres
	}
	scanner.finish()
	return scanner.unit()
}

// A plate's G-code, in a 3MF that Bambu Studio or OrcaSlicer saved sliced
const PLATE_GCODE = /^Metadata\/plate_(\d{1,4})\.gcode$/
const SLICED_NAME = /\.gcode\.3mf$/i

/**
 * The sliced plates in a 3MF: Bambu Studio and OrcaSlicer put each plate's G-code beside
 * the model, and `.gcode.3mf`, the file their printers take, holds only that.
 *
 * @param {Uint8Array} bytes - The 3MF archive
 * @return {Array<{ plate: number, name: string }>} The plates, in order; empty when the
 *   file is not sliced, or can't be read
 */
export function slicedPlates(bytes) {
	const plates = []
	try {
		// Reads the list of entries and inflates none
		unzipSync(bytes, {
			filter: ({ name }) => {
				const plate = PLATE_GCODE.exec(name)
				if (plate) {
					plates.push({ plate: Number(plate[1]), name })
				}
				return false
			},
		})
	} catch {
		// A damaged archive: three's loader reports it
	}
	return plates.sort((a, b) => a.plate - b.plate)
}

class ThreeMfLoader extends BaseLoader {

	/**
	 * Constructor
	 */
	constructor() {
		super('ThreeMFLoader', ['3mf'])
		this.loader = new ThreeMFLoader()
	}

	/**
	 * Inspect 3MF ZIP structure
	 * @param {ArrayBuffer} arrayBuffer - 3MF file data
	 * @return {Promise<object>} ZIP structure info
	 */
	async inspectZipStructure(arrayBuffer) {
		return new Promise((resolve, reject) => {
			try {
				unzip(new Uint8Array(arrayBuffer), (err, unzipped) => {
					if (err) {
						reject(err)
						return
					}

					const files = Object.keys(unzipped).map(path => ({
						path,
						size: unzipped[path].length,
						isModel: path.endsWith('.model'),
					}))

					resolve({
						files,
						hasStandardPath: files.some(f => f.path === '3D/3dmodel.model'),
						modelFiles: files.filter(f => f.isModel),
						allPaths: files.map(f => f.path),
					})
				})
			} catch (error) {
				reject(error)
			}
		})
	}

	/**
	 * The toolpath of one plate of a sliced 3MF, the first unless `context.plate` asks for
	 * another. Each plate is a print of its own, with its own layers, so one is shown; which
	 * there are goes with the model, for the plate picker.
	 *
	 * @param {Uint8Array} bytes - The 3MF archive
	 * @param {Array<{ plate: number, name: string }>} plates - From slicedPlates
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadPlate(bytes, plates, context) {
		const { plate, name } = plates.find((item) => item.plate === context.plate) ?? plates[0]
		const gcode = unzipSync(bytes, { filter: (file) => file.name === name })[name]
		const { default: GCodeLoader } = await import('./gcode.js')
		const toolpath = new GCodeLoader().buildToolpath(new TextDecoder('utf-8').decode(gcode), context)
		toolpath.userData.slicedPlate = { plate, plates: plates.map((item) => item.plate) }
		this.logInfo('Sliced 3MF loaded as a toolpath', { plate, plates: plates.length })
		return this.processModel(toolpath, context)
	}

	/**
	 * Load 3MF model
	 * @param {ArrayBuffer} arrayBuffer - File data
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadModel(arrayBuffer, context) {
		const { fileId, filename } = context

		try {
			// Validate that we have data
			if (!arrayBuffer || arrayBuffer.byteLength === 0) {
				throw noGeometry('3MF', '3MF file is empty')
			}

			// Check if it's a valid ZIP file (3MF files are ZIP archives)
			const uint8Array = new Uint8Array(arrayBuffer)
			const isZip = uint8Array[0] === 0x50 && uint8Array[1] === 0x4B // "PK" ZIP signature

			if (!isZip) {
				this.logWarn('File does not appear to be a valid 3MF/ZIP archive', { filename })
				throw unreadable('3MF', 'Invalid 3MF file format - not a ZIP archive')
			}

			// A file sliced for the printer shows what it prints, as a .gcode does; a project
			// that also keeps its model shows the model
			const plates = slicedPlates(uint8Array)
			if (plates.length > 0 && SLICED_NAME.test(filename ?? '')) {
				return await this.loadPlate(uint8Array, plates, context)
			}

			// Parse the 3MF file
			const object = this.loader.parse(arrayBuffer)

			// Validate the parsed result
			if (!object || !object.children || object.children.length === 0) {
				if (plates.length > 0) {
					return await this.loadPlate(uint8Array, plates, context)
				}
				throw noGeometry('3MF', '3MF file contains no valid 3D models')
			}

			try {
				applySlicerProject(object, uint8Array, rootModelPart(uint8Array))
			} catch (error) {
				// The model itself is fine: it is shown as the 3MF standard has it
				this.logWarning('Slicer settings could not be applied', { error: error.message })
			}

			// 3MF format uses Z-up coordinate system (3D printing standard)
			// Rotate to Y-up (Three.js standard) by rotating -90° around X-axis
			object.rotation.x = -Math.PI / 2

			// The file's unit, recorded rather than applied: the scene keeps the file's
			// numbers, so framing and thumbnails are as before, and measurements and export
			// convert (utils/sourceUnits.js)
			const unit = read3MFUnit(uint8Array)
			if (unit) {
				object.userData.threeMFUnit = unit
			}

			this.logInfo('3MF model loaded successfully', {
				children: object.children.length,
				unit,
			})

			return this.processModel(object, { fileId, filename })
		} catch (error) {
			// Already says why, in the viewer's language
			if (isModelError(error)) {
				throw error
			}
			// If standard parsing fails, inspect ZIP structure for better diagnostics
			try {
				this.logWarn('Standard 3MF parsing failed, inspecting ZIP structure', {
					error: error.message,
					filename,
				})

				const structure = await this.inspectZipStructure(arrayBuffer)

				this.logInfo('3MF ZIP structure analysis', {
					fileCount: structure.files.length,
					hasStandardPath: structure.hasStandardPath,
					modelFileCount: structure.modelFiles.length,
					paths: structure.allPaths,
				})

				// Provide helpful error message based on structure
				let errorMessage = 'Failed to parse 3MF model'
				let suggestions = []

				if (!structure.hasStandardPath && structure.modelFiles.length === 0) {
					errorMessage = '3MF file has non-standard structure with no recognizable .model files'
					suggestions = [
						'Re-export the model from your 3D software',
						'Ensure standard 3MF format is used during export',
						'Try converting to GLB or STL format instead',
					]
				} else if (structure.modelFiles.length > 0 && !structure.hasStandardPath) {
					const foundPath = structure.modelFiles[0].path
					errorMessage = `3MF file uses non-standard structure. Expected '3D/3dmodel.model' but found '${foundPath}'`
					suggestions = [
						'Re-export using standard 3MF format',
						'Use Blender, Fusion 360, or PrusaSlicer for export',
						'Convert to GLB format for better compatibility',
					]
				} else if (error.message.includes('3dmodel.model')) {
					errorMessage = '3MF file structure is invalid - missing required 3D model data'
					suggestions = [
						'Verify the file is not corrupted',
						'Re-export from the original 3D modeling software',
						'Try opening in another 3D viewer to verify file integrity',
					]
				} else if (error.message.includes('Cannot read properties of null')) {
					errorMessage = '3MF file has corrupted internal XML structure'
					suggestions = [
						'The 3D model data is malformed or incomplete',
						'Re-export the model from your 3D software',
						'Verify the export completed successfully',
					]
				} else {
					errorMessage = `Unable to parse 3MF file: ${error.message}`
					suggestions = [
						'Verify the file is a valid 3MF format',
						'Try re-exporting from your 3D software',
						'Consider using GLB or STL format instead',
					]
				}

				this.logError(errorMessage, {
					error: error.message,
					filename,
					fileSize: arrayBuffer.byteLength,
					zipFiles: structure.allPaths,
					suggestions,
				})

				// Create detailed error for user
				const detailedError = unreadable('3MF', new Error(errorMessage, { cause: error }))
				detailedError.suggestions = suggestions
				detailedError.zipStructure = structure.allPaths
				throw detailedError

			} catch (inspectionError) {
				// If ZIP inspection also fails, provide basic error
				let errorMessage = 'Failed to parse 3MF model'

				if (error.message.includes('3dmodel.model')) {
					errorMessage = '3MF file is corrupted or has invalid structure - missing 3D model data'
				} else if (error.message.includes('ZIP')) {
					errorMessage = 'Invalid 3MF file format - not a valid ZIP archive'
				} else if (error.message.includes('Cannot read properties of null')) {
					errorMessage = '3MF file has corrupted internal structure - the 3D model data is malformed or incomplete'
				} else if (error.message) {
					errorMessage = `Unable to parse 3MF file: ${error.message}`
				}

				this.logError(errorMessage, {
					error: error.message,
					filename,
					fileSize: arrayBuffer.byteLength,
					inspectionFailed: true,
				})

				throw unreadable('3MF', new Error(errorMessage, { cause: error }))
			}
		}
	}

}

export { ThreeMfLoader }
