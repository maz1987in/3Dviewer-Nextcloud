/**
 * Export composable for 3D model export functionality
 * Supports GLB, STL, OBJ, PLY, 3MF and USDZ formats
 */

import { ref, readonly } from 'vue'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { NothingToExportError } from '../utils/exportErrors.js'
import { buildUsdz, hasSurfaces, inMetres } from '../utils/usdz.js'
import { withExportState, withMillimetres } from '../utils/ownDisplayState.js'
import { isLaidOut, withOwnPlace } from '../compare/openPlace.js'
import { showsViewerValues, giveOwnMaterialCopies } from '../utils/viewerMaterialProps.js'
import { holdsDrafting } from '../drawings/drawing.js'
import { logger } from '../utils/logger.js'

/**
 * Count vertices and triangles in an object hierarchy.
 * @param {THREE.Object3D} object
 * @return {{ vertices: number, triangles: number }}
 */
export function getGeometryStats(object) {
	let vertices = 0
	let triangles = 0
	object.traverse((child) => {
		if (child.isMesh && child.geometry) {
			// Every copy an InstancedMesh draws is written
			const copies = child.isInstancedMesh ? child.count : 1
			const pos = child.geometry.attributes.position
			if (pos) vertices += pos.count * copies
			if (child.geometry.index) {
				triangles += child.geometry.index.count / 3 * copies
			} else if (pos) {
				triangles += pos.count / 3 * copies
			}
		}
	})
	return { vertices: Math.round(vertices), triangles: Math.round(triangles) }
}

/**
 * The code that leaves out the parts not showing or not chosen (shownForExport.js), loaded
 * only for an export that asks for it, bound to what the export writes.
 *
 * @param {boolean} shownOnly - Only the parts showing
 * @param {?THREE.Object3D[]} chosen - Only these parts, with all under them; null for all
 * @param {?THREE.Object3D} [shape] - The model, for a format of shapes alone: the text,
 *   dimensions and points in one from a DXF would be loose flat pieces of it, and are left out
 * @return {Promise<?object>} Its `exportScope`, or null for an export of the whole model
 */
async function loadShown(shownOnly, chosen, shape = null) {
	const drafting = !holdsDrafting(shape)
	if (!shownOnly && !chosen && drafting) {
		return null
	}
	const { exportScope } = await import('../utils/shownForExport.js')
	return exportScope({ shown: Boolean(shownOnly), chosen: chosen ?? null, drafting })
}

/**
 * The model a GLB or USDZ is written from: the model itself, or a copy. Those two
 * exporters read the model across `await`s, so neither the parts left out
 * (shownForExport.js), the viewer's material values (viewerMaterialProps.js) nor the place
 * Compare gave it (compare/openPlace.js) can be set aside in the model for them. A copy holds
 * only the parts showing, in the model's own place, and copies of the materials the viewer
 * changed, with their own values.
 *
 * @param {THREE.Object3D} object - The model, in the state the export writes
 * @param {?object} shown - shownForExport.js, for only the parts showing
 * @param {string} format - The format's name, for NothingToExportError
 * @return {Promise<THREE.Object3D>}
 * @throws {NothingToExportError} When no surface is showing
 */
async function exportInput(object, shown, format) {
	const laidOut = isLaidOut(object)
	if (!shown && !laidOut && !showsViewerValues(object)) {
		return object
	}
	const { clone } = await import('three/examples/jsm/utils/SkeletonUtils.js')
	// A copy of all of it, for Compare, shares `userData` as one of the parts showing does
	const parts = shown ?? (laidOut ? (await import('../utils/shownForExport.js')).exportScope({ shown: false }) : null)
	const copy = withOwnPlace(object, () => (parts ? parts.copyShown(object, clone) : clone(object)))
	if (shown && !hasSurfaces(copy)) {
		throw new NothingToExportError(format)
	}
	// Wireframe, a cross-section's two sides and G-code's single colour are how the
	// viewer shows the model, not the model
	giveOwnMaterialCopies(copy)
	return copy
}

/**
 * Run a synchronous STL or OBJ write: of the whole model, or of the parts showing, the
 * others listed before withExportState shows them again and left out around the
 * exporter's own call. An export of the parts showing that would hold no surface throws
 * rather than write an empty file.
 *
 * @param {THREE.Object3D} object - The model
 * @param {?object} shown - shownForExport.js, for only the parts showing
 * @param {string} format - The format's name
 * @param {Function} parse - The exporter's `parse()` of the model
 * @return {*} What `parse` returns
 * @throws {NothingToExportError}
 */
function writeSync(object, shown, format, parse) {
	if (!shown) {
		return withExportState(object, parse)
	}
	const plan = shown.planShownOnly(object)
	if (!shown.withPlan(plan, () => withOwnPlace(object, () => hasSurfaces(object)))) {
		throw new NothingToExportError(format)
	}
	return withExportState(object, () => shown.withPlan(plan, parse))
}

export function useExport() {
	// State
	const exporting = ref(false)
	const exportProgress = ref({ stage: '', percentage: 0 })
	const exportError = ref(null)

	/**
	 * Trigger file download
	 * @param {Blob} blob - File data
	 * @param {string} filename - Download filename
	 */
	const triggerDownload = (blob, filename) => {
		try {
			const url = URL.createObjectURL(blob)
			const link = document.createElement('a')
			link.href = url
			link.download = filename
			link.style.display = 'none'
			document.body.appendChild(link)
			link.click()

			// Cleanup
			setTimeout(() => {
				document.body.removeChild(link)
				URL.revokeObjectURL(url)
			}, 100)

			logger.info('useExport', 'Download triggered', { filename, size: blob.size })
		} catch (error) {
			logger.error('useExport', 'Failed to trigger download', error)
			throw new Error('Failed to trigger download: ' + error.message)
		}
	}

	/**
	 * Hand a finished export over: to `onFile` when one is given (such as saving it into
	 * the model's folder), as a download otherwise.
	 * @param {Blob} blob - The file
	 * @param {string} filename - Its name, with the extension
	 * @param {Function} [onFile] - async (blob, filename) => void
	 * @return {Promise<void>}
	 */
	const deliver = async (blob, filename, onFile) => {
		if (onFile) {
			await onFile(blob, filename)
			return
		}
		triggerDownload(blob, filename)
	}

	/**
	 * A pause that lets one export's progress be read; none for an export of many files, each
	 * part to its own, where they would add up to most of the time taken.
	 *
	 * @param {number} ms - How long
	 * @param {boolean} paced - Whether to pause at all
	 * @return {Promise<void>}
	 */
	const pause = (ms, paced) => (paced ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve())

	/**
	 * Export model as GLB (binary glTF)
	 * @param {THREE.Object3D} object - 3D object to export
	 * @param {string} filename - Base filename (without extension)
	 * @param {object} [options] - Options
	 * @param {Function} [options.onFile] - async (blob, filename) => void, given the file
	 *   instead of it being downloaded
	 * @param {boolean} [options.shownOnly] - Write only the parts showing
	 * @param {?THREE.Object3D[]} [options.chosen] - Write only these parts, with all under them
	 * @param {boolean} [options.paced] - Pause so the progress can be read (each part to its
	 *   own file does not)
	 * @param {number} [options.millimetresPerUnit] - Millimetres per scene unit, from the
	 *   format the model was loaded from (utils/sourceUnits.js). glTF is in metres, so an
	 *   STL's millimetres are written as thousandths.
	 * @return {Promise<void>}
	 */
	const exportAsGLB = async (object, filename = 'model', { onFile, shownOnly = false, chosen = null, paced = true, millimetresPerUnit = 1 } = {}) => {
		if (!object) {
			throw new Error('No object provided for export')
		}

		exporting.value = true
		exportError.value = null
		exportProgress.value = { stage: t('threedviewer', 'Preparing GLB export…'), percentage: 0 }

		try {
			logger.info('useExport', 'Starting GLB export', { filename })

			// Small delay to show initial progress
			await pause(100, paced)

			const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
			const exporter = new GLTFExporter()
			const input = inMetres(await exportInput(object, await loadShown(shownOnly, chosen), 'GLB'), millimetresPerUnit)

			return new Promise((resolve, reject) => {
				exportProgress.value = { stage: t('threedviewer', 'Exporting to GLB…'), percentage: 30 }

				exporter.parse(
					input,
					async (result) => {
						try {
							exportProgress.value = { stage: t('threedviewer', 'Processing model data…'), percentage: 60 }
							await pause(100, paced)

							exportProgress.value = { stage: t('threedviewer', 'Creating download file…'), percentage: 80 }
							await pause(100, paced)

							// Result is ArrayBuffer for binary export
							const blob = new Blob([result], { type: 'model/gltf-binary' })

							// Check file size
							const sizeMB = (blob.size / 1024 / 1024).toFixed(2)
							logger.info('useExport', 'GLB export complete', { filename, sizeMB: `${sizeMB}MB` })

							if (blob.size > 100 * 1024 * 1024) { // 100MB warning
								logger.warn('useExport', 'Large file export', { sizeMB: `${sizeMB}MB` })
							}

							exportProgress.value = { stage: t('threedviewer', 'Starting the download…'), percentage: 95 }
							await pause(100, paced)

							await deliver(blob, `${filename}.glb`, onFile)

							exportProgress.value = { stage: t('threedviewer', 'Export complete'), percentage: 100 }

							// Keep progress visible for a moment before closing
							await pause(500, paced)

							exporting.value = false
							resolve()
						} catch (error) {
							logger.error('useExport', 'Failed to create GLB blob', error)
							exporting.value = false
							reject(error)
						}
					},
					(error) => {
						logger.error('useExport', 'GLB export failed', error)
						exportError.value = error.message
						exporting.value = false
						reject(error)
					},
					{
						binary: true,
						embedImages: true,
						includeCustomExtensions: true,
						maxTextureSize: 4096,
					},
				)
			})
		} catch (error) {
			logger.error('useExport', 'GLB export error', error)
			exportError.value = error.message
			exporting.value = false
			throw error
		}
	}

	/**
	 * Export model as STL (for 3D printing)
	 * @param {THREE.Object3D} object - 3D object to export
	 * @param {string} filename - Base filename (without extension)
	 * @param {object} [options] - Options
	 * @param {Function} [options.onFile] - async (blob, filename) => void, given the file
	 *   instead of it being downloaded
	 * @param {boolean} [options.shownOnly] - Write only the parts showing
	 * @param {?THREE.Object3D[]} [options.chosen] - Write only these parts, with all under them
	 * @param {boolean} [options.paced] - Pause so the progress can be read (each part to its
	 *   own file does not)
	 * @param {number} [options.millimetresPerUnit] - Millimetres per scene unit, from the
	 *   format the model was loaded from (utils/sourceUnits.js). An STL is read as
	 *   millimetres with Z up, so it is written so: a glTF's metres as millimetres, and
	 *   turned so that what is up in the viewer is up in the file.
	 * @param {string} [options.up] - `'z'` for a model whose Z axis is up, as chosen in Print
	 *   check: its axes are kept, not turned from the viewer's Y up
	 * @return {Promise<void>}
	 */
	const exportAsSTL = async (object, filename = 'model', { onFile, shownOnly = false, chosen = null, paced = true, millimetresPerUnit = 1, up } = {}) => {
		if (!object) {
			throw new Error('No object provided for export')
		}

		exporting.value = true
		exportError.value = null
		exportProgress.value = { stage: t('threedviewer', 'Preparing STL export…'), percentage: 0 }

		try {
			logger.info('useExport', 'Starting STL export', { filename })

			await pause(100, paced)

			const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js')
			const { drawnModel } = await import('../utils/drawnMeshes.js')
			const exporter = new STLExporter()

			exportProgress.value = { stage: t('threedviewer', 'Exporting geometry to STL…'), percentage: 40 }
			await pause(150, paced)

			// Parse with binary option for smaller file size
			// The model as an export writes it, for exactly this synchronous call: a
			// render mode's stand-ins come off and exploded parts go back together, as
			// placed with the gizmo and posed by its animation
			const shown = await loadShown(shownOnly, chosen, object)
			// In millimetres with Z up, as a slicer reads it
			const result = writeSync(object, shown, 'STL', () => withMillimetres(object, millimetresPerUnit, () => exporter.parse(drawnModel(object), { binary: true }), { zUp: up !== 'z' }))

			exportProgress.value = { stage: t('threedviewer', 'Creating binary STL file…'), percentage: 70 }
			await pause(100, paced)

			const blob = new Blob([result], { type: 'model/stl' })

			const sizeMB = (blob.size / 1024 / 1024).toFixed(2)
			logger.info('useExport', 'STL export complete', { filename, sizeMB: `${sizeMB}MB` })

			exportProgress.value = { stage: t('threedviewer', 'Starting the download…'), percentage: 95 }
			await pause(100, paced)

			await deliver(blob, `${filename}.stl`, onFile)

			exportProgress.value = { stage: t('threedviewer', 'Export complete'), percentage: 100 }
			await pause(500, paced)

			exporting.value = false
		} catch (error) {
			logger.error('useExport', 'STL export error', error)
			exportError.value = error.message
			exporting.value = false
			throw error
		}
	}

	/**
	 * Export model as OBJ (universal format)
	 * @param {THREE.Object3D} object - 3D object to export
	 * @param {string} filename - Base filename (without extension)
	 * @param {object} [options] - Options
	 * @param {Function} [options.onFile] - async (blob, filename) => void, given the file
	 *   instead of it being downloaded
	 * @param {boolean} [options.shownOnly] - Write only the parts showing
	 * @param {?THREE.Object3D[]} [options.chosen] - Write only these parts, with all under them
	 * @param {boolean} [options.paced] - Pause so the progress can be read (each part to its
	 *   own file does not)
	 * @return {Promise<void>}
	 */
	const exportAsOBJ = async (object, filename = 'model', { onFile, shownOnly = false, chosen = null, paced = true } = {}) => {
		if (!object) {
			throw new Error('No object provided for export')
		}

		exporting.value = true
		exportError.value = null
		exportProgress.value = { stage: t('threedviewer', 'Preparing OBJ export…'), percentage: 0 }

		try {
			logger.info('useExport', 'Starting OBJ export', { filename })

			await pause(100, paced)

			const { OBJExporter } = await import('three/examples/jsm/exporters/OBJExporter.js')
			const { drawnModel } = await import('../utils/drawnMeshes.js')
			const exporter = new OBJExporter()

			exportProgress.value = { stage: t('threedviewer', 'Exporting geometry to OBJ…'), percentage: 40 }
			await pause(150, paced)

			// Parse returns a string
			// OBJ names each part's material; write the model's own, not a stand-in's, and
			// its parts together, not where Exploded view moved them
			const shown = await loadShown(shownOnly, chosen, object)
			const result = writeSync(object, shown, 'OBJ', () => exporter.parse(drawnModel(object)))

			exportProgress.value = { stage: t('threedviewer', 'Creating text file…'), percentage: 70 }
			await pause(100, paced)

			const blob = new Blob([result], { type: 'model/obj' })

			const sizeMB = (blob.size / 1024 / 1024).toFixed(2)
			logger.info('useExport', 'OBJ export complete', { filename, sizeMB: `${sizeMB}MB` })

			exportProgress.value = { stage: t('threedviewer', 'Starting the download…'), percentage: 95 }
			await pause(100, paced)

			await deliver(blob, `${filename}.obj`, onFile)

			exportProgress.value = { stage: t('threedviewer', 'Export complete'), percentage: 100 }
			await pause(500, paced)

			exporting.value = false
		} catch (error) {
			logger.error('useExport', 'OBJ export error', error)
			exportError.value = error.message
			exporting.value = false
			throw error
		}
	}

	/**
	 * Run one export: produce the file's bytes, then hand them over (deliver), tracking progress and errors the same way for every format.
	 * @param {object} spec
	 * @param {string} spec.label - format name for progress and logs
	 * @param {THREE.Object3D} spec.object - what to export
	 * @param {string} spec.filename - base filename, without extension
	 * @param {string} spec.extension - file extension, without the dot
	 * @param {string} spec.mimeType - MIME type of the file
	 * @param {Function} spec.produce - async (object, progress, shown) => file contents; may
	 *   call progress(0..1) as it goes; `shown` is shownForExport.js with `shownOnly`
	 * @param {boolean} [spec.points] - The format holds point clouds as well as meshes
	 * @param {boolean} [spec.asSeen] - It is for looking at: a DXF's text goes in with its shape
	 * @param {Function} [spec.onFile] - async (blob, filename) => void, given the file
	 *   instead of it being downloaded
	 * @param {?THREE.Object3D[]} [spec.chosen] - Only these parts are written
	 * @param {boolean} [spec.shownOnly] - Only the parts showing are written; `produce`
	 *   leaves the others out, and this checks that something is left
	 * @return {Promise<void>}
	 * @throws {NothingToExportError} When the model has nothing the format can hold
	 */
	const runExport = async ({ label, object, filename, extension, mimeType, produce, points = false, asSeen = false, onFile, shownOnly = false, chosen = null }) => {
		if (!object) {
			throw new Error('No object provided for export')
		}
		const shown = await loadShown(shownOnly, chosen, asSeen ? null : object)
		const check = () => withOwnPlace(object, () => hasSurfaces(object, { points }))
		if (!(shown ? shown.withShownOnly(object, check) : check())) {
			const error = new NothingToExportError(label)
			exportError.value = error.message
			throw error
		}

		exporting.value = true
		exportError.value = null
		exportProgress.value = { stage: t('threedviewer', 'Preparing {format} export…', { format: label }), percentage: 0 }

		try {
			logger.info('useExport', `Starting ${label} export`, { filename })

			exportProgress.value = { stage: t('threedviewer', 'Exporting geometry to {format}…', { format: label }), percentage: 40 }
			const result = await produce(object, (fraction) => {
				exportProgress.value = { stage: t('threedviewer', 'Exporting geometry to {format}…', { format: label }), percentage: 40 + Math.round(fraction * 50) }
			}, shown)

			const blob = new Blob([result], { type: mimeType })
			const sizeMB = (blob.size / 1024 / 1024).toFixed(2)
			logger.info('useExport', `${label} export complete`, { filename, sizeMB: `${sizeMB}MB` })

			exportProgress.value = { stage: t('threedviewer', 'Starting the download…'), percentage: 95 }
			await deliver(blob, `${filename}.${extension}`, onFile)

			exportProgress.value = { stage: t('threedviewer', 'Export complete'), percentage: 100 }
			exporting.value = false
		} catch (error) {
			logger.error('useExport', `${label} export error`, error)
			exportError.value = error.message
			exporting.value = false
			throw error
		}
	}

	/**
	 * Export model as binary PLY (meshes with vertex colours; common for scans)
	 * @param {THREE.Object3D} object - 3D object to export
	 * @param {string} filename - Base filename (without extension)
	 * @param {object} [options] - Options
	 * @param {Function} [options.onFile] - async (blob, filename) => void, given the file
	 *   instead of it being downloaded
	 * @param {boolean} [options.shownOnly] - Write only the parts showing
	 * @param {?THREE.Object3D[]} [options.chosen] - Write only these parts, with all under them
	 * @param {number} [options.millimetresPerUnit] - Millimetres per scene unit (utils/sourceUnits.js).
	 *   A PLY is read as millimetres with Z up, by the viewer as by a slicer, so it is written so.
	 * @param {string} [options.up] - `'z'` for a model whose Z axis is up, as chosen in Print
	 *   check: its axes are kept, not turned from the viewer's Y up
	 * @return {Promise<void>}
	 */
	const exportAsPLY = (object, filename = 'model', { onFile, shownOnly = false, chosen = null, millimetresPerUnit = 1, up } = {}) => runExport({
		onFile,
		shownOnly,
		chosen,
		label: 'PLY',
		object,
		filename,
		extension: 'ply',
		mimeType: 'model/ply',
		points: true,
		produce: async (obj, progress, shown) => {
			const { PLYExporter } = await import('three/examples/jsm/exporters/PLYExporter.js')
			const { drawnModel } = await import('../utils/drawnMeshes.js')
			// parse(object, onDone, options): the options are the third argument
			// PLYExporter writes every mesh and point cloud it walks to, hidden or not; it
			// reads only traverse() and each object's own matrixWorld, so hand it just the
			// ones the viewer shows, as 3MF, USDZ and the surface check take
			const drawn = []
			const walk = typeof obj.traverseVisible === 'function' ? 'traverseVisible' : 'traverse'
			const collect = () => obj[walk]((child) => { if (child.isMesh || child.isPoints) drawn.push(child) })
			withOwnPlace(obj, () => (shown ? shown.withShownOnly(obj, collect) : collect()))
			const visibleOnly = { traverse: (callback) => drawn.forEach(callback) }
			return withExportState(obj, () => withMillimetres(obj, millimetresPerUnit, () => new PLYExporter().parse(drawnModel(visibleOnly), null, { binary: true, littleEndian: true }), { zUp: up !== 'z' }))
		},
	})

	/**
	 * Export model as 3MF (the slicers' native format; Z-up, millimetres)
	 * @param {THREE.Object3D} object - 3D object to export
	 * @param {string} filename - Base filename (without extension)
	 * @param {object} [options] - Options
	 * @param {number} [options.millimetresPerUnit] - Millimetres per scene unit, from the
	 *   format the model was loaded from (utils/sourceUnits.js)
	 * @param {Function} [options.onFile] - async (blob, filename) => void, given the file
	 *   instead of it being downloaded
	 * @param {boolean} [options.shownOnly] - Write only the parts showing
	 * @param {?THREE.Object3D[]} [options.chosen] - Write only these parts, with all under them
	 * @param {string} [options.up] - `'z'` for a model whose Z axis is up, as chosen in Print
	 *   check: its axes are kept, not turned from the viewer's Y up
	 * @return {Promise<void>}
	 */
	const exportAs3MF = (object, filename = 'model', { millimetresPerUnit = 1, onFile, shownOnly = false, chosen = null, up } = {}) => runExport({
		onFile,
		shownOnly,
		chosen,
		label: '3MF',
		object,
		filename,
		extension: '3mf',
		mimeType: 'model/3mf',
		produce: async (obj, progress, shown) => {
			const { build3MF } = await import('../utils/threeMFWriter.js')
			// Null when welding left no triangle that the surface check could not foresee
			const scope = shown ? (fn) => shown.withShownOnly(obj, fn) : undefined
			const file = await build3MF(obj, { millimetresPerUnit, onProgress: progress, scope, up })
			if (!file) {
				throw new NothingToExportError('3MF')
			}
			return file
		},
	})

	/**
	 * Export model as USDZ (opens in AR Quick Look on iPhone and iPad).
	 *
	 * AR Quick Look shows a model at its real size, and three's exporter declares one
	 * unit a metre (`metersPerUnit = 1`). A model in millimetres (an STL, say) goes in
	 * under a 1/1000 scale, so a 100 mm part is 100 mm on the table, not 100 m; a glTF,
	 * already in metres, goes in as it is.
	 * @param {THREE.Object3D} object - 3D object to export
	 * @param {string} filename - Base filename (without extension)
	 * @param {object} [options] - Options
	 * @param {number} [options.millimetresPerUnit] - Millimetres per scene unit, from the
	 *   format the model was loaded from (utils/sourceUnits.js)
	 * @param {Function} [options.onFile] - async (blob, filename) => void, given the file
	 *   instead of it being downloaded
	 * @param {boolean} [options.shownOnly] - Write only the parts showing
	 * @param {?THREE.Object3D[]} [options.chosen] - Write only these parts, with all under them
	 * @return {Promise<void>}
	 */
	const exportAsUSDZ = (object, filename = 'model', { millimetresPerUnit = 1, onFile, shownOnly = false, chosen = null } = {}) => runExport({
		onFile,
		shownOnly,
		chosen,
		label: 'USDZ',
		asSeen: true,
		object,
		filename,
		extension: 'usdz',
		mimeType: 'model/vnd.usdz+zip',
		produce: async (obj, progress, shown) => buildUsdz(await exportInput(obj, shown, 'USDZ'), { millimetresPerUnit }),
	})

	/**
	 * Export source files as a ZIP archive (model + textures + materials)
	 * @param {File[]} sourceFiles - Array of File objects from loading pipeline
	 * @param {string} filename - Base filename (without extension)
	 * @param {object} [options] - Options
	 * @param {Function} [options.onFile] - async (blob, filename) => void, given the file
	 *   instead of it being downloaded
	 * @return {Promise<void>}
	 */
	const exportAsZIP = async (sourceFiles, filename = 'model', { onFile } = {}) => {
		if (!sourceFiles || sourceFiles.length === 0) {
			throw new Error('No source files available for ZIP export')
		}

		exporting.value = true
		exportError.value = null
		exportProgress.value = { stage: t('threedviewer', 'Preparing ZIP archive…'), percentage: 0 }

		try {
			logger.info('useExport', 'Starting ZIP export', { filename, fileCount: sourceFiles.length })

			// Dynamic import of fflate (bundled with Three.js)
			const { zipSync } = await import('three/examples/jsm/libs/fflate.module.js')

			const zipData = {}
			const totalFiles = sourceFiles.length

			for (let i = 0; i < totalFiles; i++) {
				const file = sourceFiles[i]
				const progress = Math.round(((i + 1) / totalFiles) * 80)
				exportProgress.value = {
					stage: t('threedviewer', 'Packing {file} ({n} of {total})…', { file: file.name, n: i + 1, total: totalFiles }, undefined, { escape: false, sanitize: false }),
					percentage: progress,
				}

				const buffer = await file.arrayBuffer()
				// Prefer the relative path (preserves subdirectory layout) when present;
				// fall back to the basename for files at the model's root. A file from a folder
				// above the model's goes at the top: an archive's paths can't climb out of it.
				const entryPath = file._relativePath?.replace(/^(?:\.\.\/)+/, '') || file.name
				zipData[entryPath] = new Uint8Array(buffer)
			}

			exportProgress.value = { stage: t('threedviewer', 'Compressing…'), percentage: 85 }
			await new Promise(resolve => setTimeout(resolve, 50))

			const zipped = zipSync(zipData, { level: 6 })

			exportProgress.value = { stage: t('threedviewer', 'Creating download file…'), percentage: 95 }
			await new Promise(resolve => setTimeout(resolve, 50))

			const blob = new Blob([zipped], { type: 'application/zip' })
			const sizeMB = (blob.size / 1024 / 1024).toFixed(2)
			logger.info('useExport', 'ZIP export complete', {
				filename,
				files: totalFiles,
				sizeMB: `${sizeMB}MB`,
			})

			await deliver(blob, `${filename}.zip`, onFile)

			exportProgress.value = { stage: t('threedviewer', 'Export complete'), percentage: 100 }
			await new Promise(resolve => setTimeout(resolve, 500))

			exporting.value = false
		} catch (error) {
			logger.error('useExport', 'ZIP export error', error)
			exportError.value = error.message
			exporting.value = false
			throw error
		}
	}

	/**
	 * Clear error state
	 */
	const clearError = () => {
		exportError.value = null
	}

	return {
		// State (readonly to prevent external modification)
		exporting: readonly(exporting),
		exportProgress: readonly(exportProgress),
		exportError: readonly(exportError),

		// Methods
		exportAsGLB,
		exportAsSTL,
		exportAsOBJ,
		exportAsPLY,
		exportAs3MF,
		exportAsUSDZ,
		exportAsZIP,
		// A file made elsewhere, such as Print check's repaired model, downloaded
		downloadFile: triggerDownload,
		clearError,
	}
}
