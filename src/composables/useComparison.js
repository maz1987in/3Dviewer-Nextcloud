/**
 * Comparison mode composable
 * Handles model comparison functionality, file selection, and dual model management
 */

import { ref, shallowRef, computed, readonly, markRaw, toRaw } from 'vue'
import * as THREE from 'three'
import { AnimationMixer, LoopRepeat } from 'three'
import { generateUrl } from '@nextcloud/router'
import { loadModelByExtension } from '../loaders/registry.js'
import { MULTI_FILE_FORMATS } from '../config/viewer-config.js'
import { logger } from '../utils/logger.js'
import { disposeObject } from '../utils/three-utils.js'
import { isHelperMesh } from '../utils/modelScaleUtils.js'
import { millimetresPerUnit, viewerScale } from '../utils/sourceUnits.js'
import { showStandIn, restoreOwnMaterial } from '../utils/materialStandIns.js'
import { getFileIdByPath, loadModelWithDependencies } from '../loaders/multiFileHelpers.js'
import { fetchVersion } from '../utils/fileVersions.js'
import { isScanExtension } from '../pointclouds/scanExtensions.js'
import { SCAN_CEILING_BYTES } from '../pointclouds/limits.js'

// The earlier version, drawn over the open model in Overlay: one flat translucent colour
export const GHOST_COLOR = 0x5b9bd5
export const GHOST_OPACITY = 0.35

// Formats whose model names other files (buffers, materials, layers, textures) to load
// beside it: viewer-config's multiFile, re-exported for the viewer
export { MULTI_FILE_FORMATS }

// A scan compared with the open one is read with this share of the device's point budget:
// the open scan may already hold all of it
const COMPARISON_BUDGET_SHARE = 1 / 4

/**
 * @param {string} extension - A file's lower-case extension
 * @return {boolean} Whether it may be a scan: a scan format, or a PLY, which is one when it
 *   has no faces
 */
const mayBeScan = (extension) => isScanExtension(extension) || extension === 'ply'

/**
 * Where a model's positions are measured from in its file: a scan's are stored relative to
 * its origin (pointclouds/pointSink.js), a mesh's are the file's own.
 *
 * @param {THREE.Object3D} root - A model as its loader handed it over
 * @return {THREE.Vector3} Its origin in the file's coordinates
 */
export function originOf(root) {
	const origin = root?.userData?.tdvPointCloud?.origin
	return Array.isArray(origin) && origin.length === 3 && origin.every(Number.isFinite) ? new THREE.Vector3(...origin) : new THREE.Vector3()
}

// Points of each model Align fits
const ALIGN_SAMPLES = 20000

/**
 * The model inside the comparison model's wrapper: Compare positions it by its wrapper, and
 * the model is the first child that is not itself a wrapper.
 *
 * @param {THREE.Object3D} wrapper - The comparison model as Compare holds it
 * @return {THREE.Object3D} The model
 */
export function comparisonModelRoot(wrapper) {
	let root = wrapper
	while (root.userData?.comparisonWrapper && root.children[0]) {
		root = root.children[0]
	}
	return root
}

export function useComparison() {
	// Comparison state
	const comparisonMode = ref(false)
	const comparisonModel = shallowRef(null)
	const comparisonIndicator = shallowRef(null)
	const comparisonFilename = ref(null)
	// Where the comparison model came from: another file, or an earlier version of the open one
	const comparisonSource = ref(null)
	const comparisonVersion = shallowRef(null)
	// Overlay: the earlier version on top of the open model instead of beside it
	const overlayActive = ref(false)
	// What Overlay moved, and where Compare had put it
	let overlayPlaced = null
	// The ghost's materials: one for meshes, and one for each scan, at its point size
	let ghostMaterials = []
	// Millimetres per scene unit of the comparison model, from its own format: it may
	// not be in the original's unit (a glTF in metres beside an STL in millimetres)
	let comparisonMillimetresPerUnit = 1
	// Align: a matrix from the compared root's space into the open root's, and the root it
	// was found for; Overlay and Changes use it instead of the files' own coordinates
	let alignment = null
	let alignedRoot = null
	const aligned = ref(false)
	// How close the fit is: the median gap, in millimetres
	const alignMedianMm = ref(null)
	// The fit as the worker gave it, from the compared model's millimetres to the open one's,
	// and its median: what is saved with the model, and laid again by applyAlignment
	const alignmentFit = ref(null)
	// The compared file's id, when it is another Nextcloud file: a saved fit names it
	const comparisonFileId = ref(null)

	// Animation state for comparison model
	const comparisonMixer = shallowRef(null)
	const comparisonActions = ref([])
	const comparisonAnimations = ref([])

	// File loading state
	const loadingComparison = ref(false)
	const comparisonError = ref(null)
	const abortController = ref(null)

	// Diff overlay state — populated by computeDiffStats() once both models are loaded
	const diffStats = shallowRef(null)
	const showDiffOverlay = ref(true)

	// Computed properties
	const isComparisonMode = computed(() => comparisonMode.value)
	const hasComparisonModel = computed(() => comparisonModel.value !== null)
	const isComparisonLoading = computed(() => loadingComparison.value)

	/**
	 * Toggle comparison mode
	 */
	const toggleComparisonMode = () => {
		comparisonMode.value = !comparisonMode.value

		if (comparisonMode.value) {
			setupComparisonMode()
		} else {
			clearComparison()
		}

		logger.info('useComparison', 'Comparison mode toggled', { enabled: comparisonMode.value })
	}

	/**
	 * Setup comparison mode
	 */
	const setupComparisonMode = () => {
		// This would typically open a file picker or modal
		// The actual implementation depends on the UI framework
		logger.info('useComparison', 'Comparison mode setup')
	}

	/**
	 * Open native Nextcloud file picker to select comparison model
	 *
	 * TODO: Currently not working due to Nextcloud file picker API limitations
	 * The picker opens but file selection is not properly captured.
	 * This is a known issue with the @nextcloud/dialogs FilePicker API.
	 *
	 * @return {Promise<string>} Selected file path
	 */
	const openFilePicker = async () => {
		try {
			// Supported 3D model mime types
			const mimeTypes = [
				'model/gltf-binary',
				'model/gltf+json',
				'model/obj',
				'model/stl',
				'model/x.fbx',
				'model/vnd.collada+xml',
				'model/ply',
				'application/x-3ds',
				'application/x-3mf',
				'model/x3d+xml',
				'model/vrml',
				// Scans (lib/Constants/SupportedFormats.php)
				'application/vnd.las',
				'application/vnd.laszip',
				'model/e57',
				'application/x-pcd',
				'application/x-xyz-pointcloud',
			]

			logger.info('useComparison', 'Opening native file picker with mime types', { mimeTypes })

			// Build file picker with custom button
			let selectedNodes = null

			// Loaded here: from @nextcloud/dialogs 8 its entry brings the picker's
			// breadcrumbs and empty state with it, 17 KB the app's chunk would carry
			const { getFilePickerBuilder } = await import('@nextcloud/dialogs')
			const picker = getFilePickerBuilder(t('threedviewer', 'Select 3D Model to Compare'))
				.setMultiSelect(false)
				.setMimeTypeFilter(mimeTypes)
				.allowDirectories(false)
				.addButton({
					label: t('threedviewer', 'Select'),
					type: 'primary',
					callback: (nodes) => {
						logger.info('useComparison', 'Selection callback invoked', { nodes, count: nodes ? nodes.length : 0 })
						selectedNodes = nodes
					},
				})
				.build()

			logger.info('useComparison', 'File picker built, calling pick()')

			// Use pick() - the callback will set selectedNodes
			const picked = await picker.pick()

			logger.info('useComparison', 'Pick result', { picked, selectedNodes, hasNodes: !!selectedNodes })

			// Check if we have selected nodes from the button callback
			if (selectedNodes && selectedNodes.length > 0) {
				const selectedPath = selectedNodes[0].path
				logger.info('useComparison', 'File selected via button', { path: selectedPath })
				return selectedPath
			}

			// Fallback to direct pick result
			if (picked && typeof picked === 'string' && picked.trim() !== '') {
				logger.info('useComparison', 'File selected via direct pick', { path: picked })
				return picked
			}

			logger.info('useComparison', 'File picker cancelled - no selection')
			return null
		} catch (error) {
			logger.error('useComparison', 'File picker error details', {
				message: error.message,
				name: error.name,
				stack: error.stack,
			})

			// Treat "No nodes selected" as user cancellation, not an error
			if (error.message === 'User canceled the picker' || error.message === 'FilePicker: No nodes selected') {
				logger.info('useComparison', 'File picker cancelled by user')
				return null
			}

			logger.error('useComparison', 'Failed to open file picker', error)
			throw error
		}
	}

	/**
	 * The model file and the files it names, for a format that names other files.
	 * @param {number} fileId - The model file
	 * @param {string} filename - Its name
	 * @param {string} extension - Its lower-case extension
	 * @param {?string} dirPath - The folder it is in
	 * @return {Promise<?{mainFile: File, dependencies: File[]}>} Null for a single-file
	 *   format, or when the supporting files could not be gathered
	 */
	const loadWithDependencies = async (fileId, filename, extension, dirPath) => {
		if (!MULTI_FILE_FORMATS.includes(extension)) {
			return null
		}
		logger.info('useComparison', 'Multi-file format detected, loading dependencies', { extension, fileId, dirPath })
		try {
			const dependencyResult = await loadModelWithDependencies(fileId, filename, extension, dirPath)
			logger.info('useComparison', 'Dependencies loaded', {
				filename,
				dependencies: dependencyResult.dependencies?.length || 0,
				missing: dependencyResult.missingFiles?.length || 0,
			})
			return { mainFile: dependencyResult.mainFile, dependencies: dependencyResult.dependencies || [] }
		} catch (multiFileError) {
			logger.warn('useComparison', 'Multi-file loading failed, falling back to single-file', multiFileError)
			return null
		}
	}

	/**
	 * The comparison was stopped while its loader ran: take what the loader made out of the
	 * scene (it adds the model as it finishes) and dispose it.
	 *
	 * @throws {DOMException} Always, an AbortError
	 */
	const dropCancelled = () => {
		const model = comparisonModel.value ? toRaw(comparisonModel.value) : null
		if (model) {
			model.parent?.remove(model)
			disposeObject(model)
			comparisonModel.value = null
		}
		throw new DOMException('Comparison cancelled', 'AbortError')
	}

	/**
	 * Load an earlier version of the open file as the comparison model. The model file is
	 * the version's; the files it names (textures, buffers) are today's, because Nextcloud
	 * keeps versions per file, not per folder.
	 * @param {import('../utils/fileVersions.js').Version} version - The version
	 * @param {object} file - The open file
	 * @param {number} file.fileId - Its id
	 * @param {string} file.filename - Its name
	 * @param {?string} file.dirPath - The folder it is in
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	const loadComparisonModelFromVersion = async (version, { fileId, filename, dirPath }, context) => {
		if (comparisonModel.value && context.scene) {
			clearComparison(context.scene)
		}
		const controller = new AbortController()
		abortController.value = controller
		loadingComparison.value = true
		comparisonError.value = null
		const extension = filename.split('.').pop().toLowerCase()
		// A scan is read as a Blob, which the browser may keep on disk, a window at a time
		const scan = mayBeScan(extension)

		try {
			if (scan && version.size > SCAN_CEILING_BYTES) {
				throw new Error(`The version is ${version.size} bytes, more than a scan may be`)
			}
			const arrayBuffer = await fetchVersion(version, scan ? { signal: controller.signal, responseType: 'blob' } : { signal: controller.signal })
			const withDependencies = controller.signal.aborted ? null : await loadWithDependencies(fileId, filename, extension, dirPath)
			if (controller.signal.aborted) {
				throw new DOMException('Comparison cancelled', 'AbortError')
			}

			comparisonFilename.value = filename
			const result = await loadComparisonModelFromArrayBuffer(arrayBuffer, extension, filename, {
				...context,
				// Cancelling stops the loader too: a scan's worker is ended
				abortController: controller,
				fileId,
				additionalFiles: withDependencies?.dependencies ?? [],
				fileExtension: extension,
			})
			if (controller.signal.aborted) {
				dropCancelled()
			}
			comparisonSource.value = 'version'
			comparisonVersion.value = version
			comparisonFileId.value = null
			return result
		} catch (error) {
			if (controller.signal.aborted) {
				// However it was stopped (axios rejects with its own CanceledError), it was cancelled
				throw new DOMException('Comparison cancelled', 'AbortError')
			}
			comparisonError.value = error
			logger.error('useComparison', 'Error loading an earlier version', error)
			throw error
		} finally {
			if (abortController.value === controller) {
				abortController.value = null
			}
			loadingComparison.value = false
		}
	}

	/**
	 * Load comparison model from Nextcloud file path
	 * @param {string} filePath - File path from file picker
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 * @throws {Error} If filePath or context are invalid
	 */
	const loadComparisonModelFromPath = async (filePath, context) => {
		// Input validation
		if (!filePath || typeof filePath !== 'string') {
			logger.error('useComparison', 'Invalid file path provided')
			throw new Error('Valid file path is required')
		}
		if (!context) {
			logger.error('useComparison', 'Loading context is required')
			throw new Error('Loading context is required')
		}
		const controller = new AbortController()

		try {
			// Clear existing comparison model before loading new one
			if (comparisonModel.value && context.scene) {
				clearComparison(context.scene)
			}

			// Create new abort controller for this load operation
			abortController.value = controller

			loadingComparison.value = true
			comparisonError.value = null

			logger.info('useComparison', 'Loading comparison model from path', { filePath })

			// Extract filename and extension from the full path
			const pathParts = filePath.split('/')
			const filename = pathParts.pop()
			const extension = filename.split('.').pop().toLowerCase()

			// Track filename so the diff overlay can label rows
			comparisonFilename.value = filename

			// Get file ID from path using the same method as the main viewer.
			// getFileIdByPath returns { id, subdir } | null — destructure the integer.
			const fileLookup = await getFileIdByPath(filePath)
			if (!fileLookup || typeof fileLookup.id !== 'number') {
				throw new Error(`Failed to get file ID for path: ${filePath}`)
			}
			const fileId = fileLookup.id

			logger.info('useComparison', 'Found file ID', { filePath, fileId, filename })

			// Extract directory path for multi-file loading
			const lastSlashIndex = filePath.lastIndexOf('/')
			const dirPath = lastSlashIndex >= 0 ? filePath.substring(0, lastSlashIndex) : null

			let arrayBuffer
			let additionalFiles = []
			let multiFileLoaded = false

			const withDependencies = await loadWithDependencies(fileId, filename, extension, dirPath)
			if (withDependencies) {
				arrayBuffer = await withDependencies.mainFile.arrayBuffer()
				additionalFiles = withDependencies.dependencies
				multiFileLoaded = true
			}

			// Single-file loading (fallback or non-multi-file formats)
			if (!multiFileLoaded) {
				const downloadUrl = generateUrl(`/apps/threedviewer/api/file/${fileId}`)
				logger.info('useComparison', 'Attempting download', { downloadUrl, fileId, filename })

				const fileResponse = await fetch(downloadUrl, {
					method: 'GET',
					headers: {
						Accept: 'application/octet-stream, */*',
						'X-Requested-With': 'XMLHttpRequest',
					},
					credentials: 'same-origin',
					signal: controller.signal,
				})

				if (!fileResponse.ok) {
					throw new Error(`Failed to load file: ${fileResponse.status}`)
				}

				if (mayBeScan(extension)) {
					// As the open scan is: a Blob the browser may keep on disk, within the scan
					// ceiling, read a window at a time
					const { readScanBody } = await import('../pointclouds/blobReader.js')
					arrayBuffer = await readScanBody(fileResponse, { signal: controller.signal })
				} else {
					arrayBuffer = await fileResponse.arrayBuffer()
				}
				logger.info('useComparison', 'File downloaded', {
					filename,
					fileId,
					size: arrayBuffer.byteLength ?? arrayBuffer.size,
					contentType: fileResponse.headers.get('content-type'),
				})
			}

			// Use common loading logic with additional files if available
			const loadingContext = {
				...context,
				// Ending the comparison stops the loader too: a scan's worker is ended
				abortController: controller,
				fileId,
				additionalFiles,
				fileExtension: extension,
			}
			const result = await loadComparisonModelFromArrayBuffer(arrayBuffer, extension, filename, loadingContext)
			if (controller.signal.aborted) {
				dropCancelled()
			}
			comparisonSource.value = 'file'
			comparisonVersion.value = null
			comparisonFileId.value = fileId
			logger.info('useComparison', 'Comparison model loaded successfully from path')
			return result
		} catch (error) {
			if (controller.signal.aborted) {
				throw new DOMException('Comparison cancelled', 'AbortError')
			}
			comparisonError.value = error
			logger.error('useComparison', 'Error loading comparison model from path', error)
			throw error
		} finally {
			if (abortController.value === controller) {
				abortController.value = null
			}
			loadingComparison.value = false
		}
	}

	/**
	 * Load comparison model from Nextcloud (legacy method for backward compatibility)
	 * @param {object} file - File object
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	const loadComparisonModelFromNextcloud = async (file, context) => {
		try {
			// Clear existing comparison model before loading new one
			if (comparisonModel.value && context && context.scene) {
				clearComparison(context.scene)
			}

			// Create new abort controller for this load operation
			abortController.value = new AbortController()

			loadingComparison.value = true
			comparisonError.value = null

			logger.info('useComparison', 'Loading comparison model from Nextcloud', file, 'info')

			// Skip dummy files
			if (String(file.id).startsWith('dummy')) {
				throw new Error('Dummy file selected - no actual file to load')
			}

			// Try multiple API endpoints
			const apiEndpoints = [
				generateUrl(`/apps/threedviewer/api/file/${file.id}`),
				generateUrl(`/ocs/v2.php/apps/threedviewer/api/file/${file.id}`),
				generateUrl(`/index.php/apps/files/ajax/download.php?dir=${encodeURIComponent(file.path.split('/').slice(0, -1).join('/'))}&files=${encodeURIComponent(file.name)}`),
				generateUrl(`/remote.php/dav/files/admin${file.path}`),
			]

			let response = null
			let usedEndpoint = ''

			for (const endpoint of apiEndpoints) {
				try {
					const headers = {
						Accept: 'application/octet-stream',
						'X-Requested-With': 'XMLHttpRequest',
					}

					if (endpoint.includes('/ocs/')) {
						headers['OCS-APIRequest'] = 'true'
					}

					response = await fetch(endpoint, {
						headers,
						credentials: 'same-origin',
						signal: abortController.value?.signal,
					})

					if (response.ok) {
						usedEndpoint = endpoint
						break
					}
				} catch (e) {
					logger.info('useComparison', `API endpoint failed: ${endpoint}`, e)
				}
			}

			if (!response || !response.ok) {
				throw new Error(`Failed to load file from all endpoints. Last status: ${response?.status}`)
			}

			const arrayBuffer = await response.arrayBuffer()
			const extension = file.name.split('.').pop().toLowerCase()

			logger.info('useComparison', 'Successfully loaded file from', usedEndpoint, 'info')
			logger.info('useComparison', 'Detected file extension', extension, 'info')

			// Use common loading logic
			const loadingContext = { ...context, fileId: file.id }
			return await loadComparisonModelFromArrayBuffer(arrayBuffer, extension, file.name, loadingContext)
		} catch (error) {
			comparisonError.value = error
			logger.error('useComparison', 'Error loading comparison model from Nextcloud', error)
			throw error
		} finally {
			loadingComparison.value = false
		}
	}

	/**
	 * Load comparison model from file
	 * @param {File} file - File object
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	const loadComparisonModel = async (file, context) => {
		try {
			// Clear existing comparison model before loading new one
			if (comparisonModel.value && context && context.scene) {
				clearComparison(context.scene)
			}

			// Create new abort controller for this load operation
			abortController.value = new AbortController()

			loadingComparison.value = true
			comparisonError.value = null

			const arrayBuffer = await readFileAsArrayBuffer(file)
			const extension = file.name.split('.').pop().toLowerCase()

			// Use common loading logic
			const loadingContext = { ...context, fileId: 'comparison' }
			return await loadComparisonModelFromArrayBuffer(arrayBuffer, extension, file.name, loadingContext)
		} catch (error) {
			comparisonError.value = error
			logger.error('useComparison', 'Error loading comparison model', error)
			throw error
		} finally {
			loadingComparison.value = false
		}
	}

	/**
	 * Read file as ArrayBuffer
	 * @param {File} file - File object
	 * @return {Promise<ArrayBuffer>} File data
	 */
	const readFileAsArrayBuffer = (file) => {
		return new Promise((resolve, reject) => {
			const reader = new FileReader()

			reader.onload = (e) => {
				resolve(e.target.result)
			}

			reader.onerror = (e) => {
				reject(new Error('Failed to read file'))
			}

			reader.readAsArrayBuffer(file)
		})
	}

	/**
	 * @return {Promise<number>} The points a scan compared with the open one is read with
	 */
	const comparisonPointBudget = async () => {
		const { currentBudget } = await import('../pointclouds/budget.js')
		return Math.floor(currentBudget() * COMPARISON_BUDGET_SHARE)
	}

	/**
	 * Turn a scan so `up` points up, and colour its heights for that up. The scan's loader
	 * brought these modules, so importing them costs nothing more.
	 *
	 * @param {THREE.Points} points - The scan
	 * @param {string} up - One of UPS
	 */
	const turnScan = async (points, up) => {
		const [{ applyUp }, { setColourBy }] = await Promise.all([
			import('../pointclouds/upAxis.js'),
			import('../pointclouds/buildPointCloud.js'),
		])
		const meta = points.userData.tdvPointCloud
		applyUp(points, up)
		if (meta.up !== up) {
			meta.up = up
			setColourBy(points, meta.colourBy)
		}
	}

	/**
	 * Turn the scan compared as the open scan was turned. The caller lays the two out again.
	 *
	 * @param {string} up - One of UPS
	 * @return {Promise<boolean>} Whether there was a scan to turn
	 */
	const turnComparisonScan = async (up) => {
		const root = comparisonModel.value ? comparisonModelRoot(toRaw(comparisonModel.value)) : null
		if (!root?.userData?.tdvPointCloud) {
			return false
		}
		await turnScan(root, up)
		return true
	}

	/**
	 * Common model loading logic to reduce duplication
	 * @param {ArrayBuffer|Blob} arrayBuffer - Model data
	 * @param {string} extension - File extension
	 * @param {string} filename - File name
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	const loadComparisonModelFromArrayBuffer = async (arrayBuffer, extension, filename, context) => {
		// Initialize decoder availability if not provided
		let hasDraco = context.hasDraco
		let hasKtx2 = context.hasKtx2
		let hasMeshopt = context.hasMeshopt

		if (hasDraco === undefined || hasKtx2 === undefined || hasMeshopt === undefined) {
			// Check decoder availability
			try {
				await import('three/examples/jsm/loaders/DRACOLoader.js')
				hasDraco = true
			} catch (e) {
				hasDraco = false
			}

			try {
				await import('three/examples/jsm/loaders/KTX2Loader.js')
				hasKtx2 = true
			} catch (e) {
				hasKtx2 = false
			}

			hasMeshopt = false // Disabled due to CSP restrictions
		}

		const result = await loadModelByExtension(extension, arrayBuffer, {
			...context,
			pointBudget: mayBeScan(extension) ? await comparisonPointBudget() : undefined,
			fileId: context.fileId || 'comparison',
			filename,
			THREE: context.THREE,
			scene: context.scene,
			renderer: context.renderer || null,
			hasDraco,
			hasKtx2,
			hasMeshopt,
			applyWireframe: context.applyWireframe,
			ensurePlaceholderRemoved: context.ensurePlaceholderRemoved,
			wireframe: context.wireframe,
		})

		if (result && result.object3D) {
			// A scan is turned the way the open scan is (context.scanUp), or else its own way
			const cloud = result.object3D.userData?.tdvPointCloud
			if (cloud) {
				await turnScan(result.object3D, context.scanUp ?? cloud.up)
			}
			comparisonModel.value = markRaw(result.object3D)
			comparisonMillimetresPerUnit = millimetresPerUnit(filename, result.object3D, context.fileUnit ?? null)

			// Store animations if present
			if (result.animations && result.animations.length > 0) {
				comparisonAnimations.value = result.animations
				logger.info('useComparison', 'Comparison model has animations', {
					count: result.animations.length,
					clips: result.animations.map(clip => clip.name || 'unnamed'),
				})
			} else {
				comparisonAnimations.value = []
			}

			// Add comparison indicator with proper error handling
			if (context && context.scene) {
				addComparisonIndicator(result.object3D, filename, context.scene)
			}

			logger.info('useComparison', 'Comparison model loaded successfully')
			return result
		} else {
			throw new Error('No valid 3D object returned from loader')
		}
	}

	/**
	 * Add comparison indicator to model
	 * @param {THREE.Object3D} model - Model object
	 * @param {string} filename - File name
	 * @param {THREE.Scene} scene - Scene object
	 */
	const addComparisonIndicator = (model, filename, scene) => {
		try {
			if (!model || !scene) {
				return
			}

			// Comparison indicator DISABLED per user request
			// No visual indicator - just side-by-side comparison
			comparisonIndicator.value = null

			logger.info('useComparison', 'Comparison mode active (indicator disabled)', {
				filename,
				modelPosition: model.position,
			})
		} catch (error) {
			// Error adding comparison indicator
			logger.error('useComparison', 'Failed to add comparison indicator', error)
		}
	}

	/**
	 * Ensure all objects in a scene hierarchy have valid matrices
	 * Recursively traverses the object tree and initializes matrices if missing
	 * This prevents "Cannot read properties of undefined (reading 'multiplyMatrices')" errors
	 * @param {THREE.Object3D} object - Root object to validate
	 * @param {number} depth - Current recursion depth (prevents infinite loops)
	 * @param {Set} visited - Set of visited objects to prevent cycles
	 */
	const ensureMatricesValid = (object, depth = 0, visited = new Set()) => {
		// Prevent infinite recursion
		if (!object || depth > 500) return

		// Skip if already validated
		if (visited.has(object)) return
		visited.add(object)

		try {
			// CRITICAL: Validate parent matrices FIRST before validating this object
			// updateMatrixWorld multiplies child.matrix with parent.matrixWorld
			// So parent matrices MUST be valid before we can safely update child matrices
			if (object.parent && depth < 100) {
				ensureMatricesValid(object.parent, depth + 1, visited)
			}

			// Validate Object3D instances or check if it has matrix properties
			if (object.isObject3D) {
				// Ensure matrix exists and is valid Matrix4 instance
				if (!object.matrix || !(object.matrix instanceof THREE.Matrix4)) {
					object.matrix = new THREE.Matrix4()
					object.matrix.identity()
				} else if (!object.matrix.elements || !Array.isArray(object.matrix.elements) || object.matrix.elements.length !== 16) {
					// Also ensure it's not corrupted (has valid elements array)
					object.matrix = new THREE.Matrix4()
					object.matrix.identity()
				}

				// Ensure matrixWorld exists and is valid Matrix4 instance
				if (!object.matrixWorld || !(object.matrixWorld instanceof THREE.Matrix4)) {
					object.matrixWorld = new THREE.Matrix4()
					object.matrixWorld.identity()
				} else if (!object.matrixWorld.elements || !Array.isArray(object.matrixWorld.elements) || object.matrixWorld.elements.length !== 16) {
					// Also ensure it's not corrupted (has valid elements array)
					object.matrixWorld = new THREE.Matrix4()
					object.matrixWorld.identity()
				}

				// Ensure modelViewMatrix exists (used by renderer)
				if (!object.modelViewMatrix || !(object.modelViewMatrix instanceof THREE.Matrix4)) {
					object.modelViewMatrix = new THREE.Matrix4()
				}
				// Ensure normalMatrix exists (used for lighting calculations)
				if (!object.normalMatrix || !(object.normalMatrix instanceof THREE.Matrix3)) {
					object.normalMatrix = new THREE.Matrix3()
				}
			} else {
				// Check for matrix properties or updateMatrixWorld method
				const hasMatrix = typeof object.matrix !== 'undefined'
				const hasMatrixWorld = typeof object.matrixWorld !== 'undefined'
				const hasUpdateMethod = typeof object.updateMatrixWorld === 'function'

				if (hasMatrix || hasMatrixWorld || hasUpdateMethod) {
					if (!object.matrix || !(object.matrix instanceof THREE.Matrix4)) {
						object.matrix = new THREE.Matrix4()
						object.matrix.identity()
					}
					if (!object.matrixWorld || !(object.matrixWorld instanceof THREE.Matrix4)) {
						object.matrixWorld = new THREE.Matrix4()
						object.matrixWorld.identity()
					}
				} else {
					return
				}
			}

			// Recursively validate children
			if (object.children && Array.isArray(object.children) && object.children.length > 0) {
				for (const child of object.children) {
					ensureMatricesValid(child, depth + 1, visited)
				}
			}

			// SPECIAL CASE: Validate Skeleton bones for SkinnedMesh
			// Bones might not be direct children but are accessed during render
			if (object.isSkinnedMesh && object.skeleton && Array.isArray(object.skeleton.bones)) {
				for (const bone of object.skeleton.bones) {
					ensureMatricesValid(bone, depth + 1, visited)
				}
			}
		} catch (error) {
			// Silently skip objects that can't be validated (e.g., materials, geometries)
			// This prevents errors from non-Object3D objects in the hierarchy
		}
	}

	/**
	 * Fit both models to view
	 * @param {THREE.Object3D} model1 - First model
	 * @param {THREE.Object3D} model2 - Second model
	 * @param {Function} fitFunction - Function to fit camera to both models
	 * @param scene
	 */
	const fitBothModelsToView = (model1, model2, fitFunction, scene) => {
		if (!model1 || !model2 || !fitFunction) {
			return
		}

		try {
			// Indicator feature disabled - skip indicator handling

			// CRITICAL: Validate entire scene hierarchy, not just models
			// Scene may contain grid, axes, lights, and other objects that need valid matrices
			if (scene) {
				ensureMatricesValid(scene, 0, new Set())
			}

			// CRITICAL: Validate all matrices BEFORE calling updateMatrixWorld
			// updateMatrixWorld multiplies with parent matrices, so all parents must be valid first
			ensureMatricesValid(model1, 0, new Set())
			ensureMatricesValid(model2, 0, new Set())

			// CRITICAL: Call updateMatrix() on all objects BEFORE updateMatrixWorld()
			// Ensure matrices exist before calling updateMatrix()
			const updateAllMatrices = (obj, depth = 0) => {
				if (!obj || depth > 500) return
				try {
					// Check if this is an Object3D-like object that has matrices
					const hasMatrix = typeof obj.matrix !== 'undefined'
					const hasMatrixWorld = typeof obj.matrixWorld !== 'undefined'

					if (obj.isObject3D) {
						if (!obj.matrix || !(obj.matrix instanceof THREE.Matrix4)) {
							obj.matrix = new THREE.Matrix4()
							obj.matrix.identity()
						}
						if (!obj.matrixWorld || !(obj.matrixWorld instanceof THREE.Matrix4)) {
							obj.matrixWorld = new THREE.Matrix4()
							obj.matrixWorld.identity()
						}
						if (!obj.modelViewMatrix || !(obj.modelViewMatrix instanceof THREE.Matrix4)) {
							obj.modelViewMatrix = new THREE.Matrix4()
						}
						// Ensure normalMatrix exists (used for lighting calculations)
						if (!obj.normalMatrix || !(obj.normalMatrix instanceof THREE.Matrix3)) {
							obj.normalMatrix = new THREE.Matrix3()
						}
						if (typeof obj.updateMatrix === 'function') {
							obj.updateMatrix()
						}
					} else if (hasMatrix || hasMatrixWorld) {
						// Ensure matrices exist and are valid before calling updateMatrix()
						if (hasMatrix && (!obj.matrix || !(obj.matrix instanceof THREE.Matrix4))) {
							obj.matrix = new THREE.Matrix4()
							obj.matrix.identity()
						}
						if (hasMatrixWorld && (!obj.matrixWorld || !(obj.matrixWorld instanceof THREE.Matrix4))) {
							obj.matrixWorld = new THREE.Matrix4()
							obj.matrixWorld.identity()
						}

						// Only call updateMatrix() if it exists and object is Object3D-like
						if (typeof obj.updateMatrix === 'function' && obj.isObject3D !== false) {
							obj.updateMatrix()
						}
					}

					// Recursively process children
					if (obj.children && Array.isArray(obj.children)) {
						for (const child of obj.children) {
							updateAllMatrices(child, depth + 1)
						}
					}

					// SPECIAL CASE: Validate Skeleton bones for SkinnedMesh
					if (obj.isSkinnedMesh && obj.skeleton && Array.isArray(obj.skeleton.bones)) {
						for (const bone of obj.skeleton.bones) {
							updateAllMatrices(bone, depth + 1)
						}
					}
				} catch (e) {
					// Skip objects that can't be updated (materials, geometries, etc.)
				}
			}

			// Update all local matrices first
			updateAllMatrices(model1, 0)
			updateAllMatrices(model2, 0)

			// Re-validate after updateMatrix() calls to catch any missed objects
			ensureMatricesValid(model1, 0, new Set())
			ensureMatricesValid(model2, 0, new Set())

			// Now safe to update matrices
			try {
				model1.updateMatrixWorld(true)
				model2.updateMatrixWorld(true)
			} catch (updateError) {
				logger.warn('useComparison', 'Initial updateMatrixWorld failed, re-validating', updateError)
				// Re-validate
				ensureMatricesValid(model1, 0, new Set())
				ensureMatricesValid(model2, 0, new Set())

				// Update local matrices again before retry
				updateAllMatrices(model1, 0)
				updateAllMatrices(model2, 0)

				model1.updateMatrixWorld(true)
				model2.updateMatrixWorld(true)
			}

			// CRITICAL FIX: model2's position is immutable (set by centerObject during loading)
			// Solution: Wrap model2 in a new Group and apply inverse offset to neutralize the baked position
			logger.info('useComparison', 'Model2 has immutable position, wrapping in Group', {
				model2Type: model2.type,
				model2Position: { x: model2.position.x, y: model2.position.y, z: model2.position.z },
			})

			// CRITICAL: Use toRaw to get the actual Three.js object, not Vue proxy
			// This ensures parent-child relationships work correctly and animations work properly
			const given = toRaw(model2)
			// Laid out before (Fit Both): reuse that wrapper rather than wrapping the wrapper,
			// which would leave the model one level further down than Overlay looks for it
			const existingWrapper = given.userData?.comparisonWrapper ? given : null
			const rawModel2 = existingWrapper ? existingWrapper.children[0] : given

			// Store model2's current local position before wrapping
			const model2LocalOffset = new THREE.Vector3(
				rawModel2.position.x,
				rawModel2.position.y,
				rawModel2.position.z,
			)

			// Create a new Group to wrap model2
			// Don't pre-position it - we'll calculate the final position after getting the bounding box
			const originalParent = rawModel2.parent
			const model2Wrapper = existingWrapper || new THREE.Group()
			if (!existingWrapper) {
				// Remove model2 from scene
				if (rawModel2.parent) {
					rawModel2.parent.remove(rawModel2)
				}
				// Overlay looks for this to find the model inside
				model2Wrapper.userData.comparisonWrapper = true
				// Add model2 to wrapper - this should set the parent automatically
				model2Wrapper.add(rawModel2)
			}
			// CRITICAL: Ensure matrixAutoUpdate is enabled so wrapper updates during render loop
			model2Wrapper.matrixAutoUpdate = true

			// CRITICAL: Force parent reference update (Three.js should do this, but ensure it's set)
			// Check both the raw object and the proxy
			if (rawModel2.parent !== model2Wrapper) {
				rawModel2.parent = model2Wrapper
			}
			// Also ensure the proxy's parent is updated if it's different. Not when model2 is
			// the wrapper itself (laid out again), which this would make its own parent
			if (!existingWrapper && model2 !== rawModel2 && model2.parent !== model2Wrapper) {
				model2.parent = model2Wrapper
			}

			// Force matrix updates to establish parent-child relationship
			rawModel2.updateMatrix()
			model2Wrapper.updateMatrix()
			model2Wrapper.updateMatrixWorld(true)

			// CRITICAL: Ensure wrapper and all children have matrixAutoUpdate enabled
			// This ensures they update during the render loop
			model2Wrapper.matrixAutoUpdate = true
			rawModel2.matrixAutoUpdate = true
			// Recursively enable matrixAutoUpdate for all children
			const enableMatrixAutoUpdate = (obj) => {
				if (obj && obj.isObject3D) {
					obj.matrixAutoUpdate = true
					if (obj.children) {
						obj.children.forEach(enableMatrixAutoUpdate)
					}
				}
			}
			enableMatrixAutoUpdate(rawModel2)

			// scene.add of an object already in the scene would list it a second time
			if (model2Wrapper.parent !== scene) {
				scene.add(model2Wrapper)
			}

			// CRITICAL: Update comparisonModel.value to point to the wrapper so it's properly tracked
			// This ensures the wrapper is part of the scene hierarchy and gets updated during rendering
			comparisonModel.value = markRaw(model2Wrapper)

			// CRITICAL: Force one more matrix update after adding to scene to ensure everything is synced
			scene.updateMatrixWorld(true)

			// VERIFY: Check if model2 is actually in the wrapper
			const isInWrapper = model2.parent === model2Wrapper
			const wrapperChildCount = model2Wrapper.children.length
			const model2ParentUUID = model2.parent ? model2.parent.uuid : 'null'
			const wrapperUUID = model2Wrapper.uuid
			const model2UUID = model2.uuid

			// Check what's ACTUALLY in the wrapper
			const wrapperChild0 = model2Wrapper.children[0]
			const child0UUID = wrapperChild0 ? wrapperChild0.uuid : 'null'
			const child0Type = wrapperChild0 ? wrapperChild0.type : 'null'
			const isChild0Model2 = wrapperChild0 === model2

			logger.info('useComparison', '🔍 WRAPPING VERIFICATION (immediately after wrapper.add)', {
				originalParentType: originalParent ? originalParent.type : 'null',
				wrapperUUID,
				model2ParentUUID,
				isModel2InWrapper: isInWrapper,
				wrapperChildCount,
				expectedChildCount: 1,
				model2Type: model2.type,
				model2UUID,
				wrapperChild0UUID: child0UUID,
				wrapperChild0Type: child0Type,
				isChild0SameAsModel2: isChild0Model2,
				UUIDsMatch: model2UUID === child0UUID,
			})

			// Now model2Wrapper is the object we'll position (model2's local position is neutralized)
			const model2Positionable = model2Wrapper

			logger.info('useComparison', 'Model2 wrapped in Group', {
				model2LocalOffset: { x: model2LocalOffset.x, y: model2LocalOffset.y, z: model2LocalOffset.z },
				wrapperInitialPosition: { x: model2Wrapper.position.x, y: model2Wrapper.position.y, z: model2Wrapper.position.z },
				note: 'Wrapper at (0,0,0), model2 has baked offset, will position wrapper to compensate',
			})

			// Reset model1 to origin
			model1.position.x = 0
			model1.position.y = 0
			model1.position.z = 0
			model1.updateMatrix()
			model1.updateMatrixWorld(true)

			// Update wrapper matrices
			model2Wrapper.updateMatrix()
			model2Wrapper.updateMatrixWorld(true)

			// Validate and ensure matrices are valid before updating
			ensureMatricesValid(model1, 0, new Set())
			ensureMatricesValid(model2, 0, new Set())

			// Update local matrices first
			const updateLocalMatrices = (obj, depth = 0) => {
				if (!obj || depth > 500) return
				try {
					const hasMatrix = typeof obj.matrix !== 'undefined'
					if (obj.isObject3D) {
						if (!obj.matrix || !(obj.matrix instanceof THREE.Matrix4)) {
							obj.matrix = new THREE.Matrix4()
							obj.matrix.identity()
						}
						if (!obj.modelViewMatrix || !(obj.modelViewMatrix instanceof THREE.Matrix4)) {
							obj.modelViewMatrix = new THREE.Matrix4()
						}
						// Ensure normalMatrix exists (used for lighting calculations)
						if (!obj.normalMatrix || !(obj.normalMatrix instanceof THREE.Matrix3)) {
							obj.normalMatrix = new THREE.Matrix3()
						}
						if (typeof obj.updateMatrix === 'function') {
							obj.updateMatrix()
						}
					} else if (hasMatrix) {
						if (!obj.matrix || !(obj.matrix instanceof THREE.Matrix4)) {
							obj.matrix = new THREE.Matrix4()
							obj.matrix.identity()
						}
						if (typeof obj.updateMatrix === 'function' && obj.isObject3D !== false) {
							obj.updateMatrix()
						}
					}
					if (obj.children && Array.isArray(obj.children)) {
						for (const child of obj.children) {
							updateLocalMatrices(child, depth + 1)
						}
					}

					// SPECIAL CASE: Validate Skeleton bones for SkinnedMesh
					if (obj.isSkinnedMesh && obj.skeleton && Array.isArray(obj.skeleton.bones)) {
						for (const bone of obj.skeleton.bones) {
							updateLocalMatrices(bone, depth + 1)
						}
					}
				} catch (e) {
					// Skip objects that can't be updated
				}
			}

			updateLocalMatrices(model1, 0)
			updateLocalMatrices(model2, 0)

			// Re-validate before calling updateMatrixWorld
			ensureMatricesValid(model1, 0, new Set())
			ensureMatricesValid(model2, 0, new Set())

			// Update matrices to ensure bounding boxes reflect new positions
			try {
				model1.updateMatrixWorld(true)
				model2.updateMatrixWorld(true)
			} catch (updateError) {
				logger.warn('useComparison', 'Error updating matrices after position reset', updateError)
				// Try to recover
				ensureMatricesValid(model1, 0, new Set())
				ensureMatricesValid(model2, 0, new Set())
				updateLocalMatrices(model1, 0)
				updateLocalMatrices(model2, 0)
				model1.updateMatrixWorld(true)
				model2.updateMatrixWorld(true)
			}

			// Get bounding boxes for both models AFTER resetting positions
			// These are now relative to each model's local origin
			const box1 = new THREE.Box3().setFromObject(model1)
			const box2 = new THREE.Box3().setFromObject(model2)

			// Check if bounding boxes are valid
			if (box1.isEmpty() || box2.isEmpty()) {
				logger.warn('useComparison', 'Cannot fit models: one or both bounding boxes are empty')
				return
			}

			// Calculate sizes and centers (relative to each model's local origin)
			const size1 = box1.getSize(new THREE.Vector3())
			const size2 = box2.getSize(new THREE.Vector3())
			const center1 = box1.getCenter(new THREE.Vector3())
			const center2 = box2.getCenter(new THREE.Vector3())

			// Calculate separation - use a reasonable gap between model CENTERS
			const maxDimension = Math.max(size1.x, size1.y, size1.z, size2.x, size2.y, size2.z)
			const separation = maxDimension * 1.5 // Distance between model centers

			// Position models symmetrically around center (origin) at the same Y level
			// Layout: [model1]   •   [model2]
			// Where • is the center point (origin 0,0,0)
			// The origin should be exactly between the two model centers

			// Calculate where each model's bottom is (relative to model's local origin)
			// The model's bottom is at center.y - size.y/2 relative to its local origin
			const bottom1Local = center1.y - size1.y / 2
			const bottom2Local = center2.y - size2.y / 2

			logger.info('useComparison', 'Bounding box details BEFORE indicator re-add', {
				box1: { min: { x: box1.min.x, y: box1.min.y, z: box1.min.z }, max: { x: box1.max.x, y: box1.max.y, z: box1.max.z } },
				box2: { min: { x: box2.min.x, y: box2.min.y, z: box2.min.z }, max: { x: box2.max.x, y: box2.max.y, z: box2.max.z } },
				center1: { x: center1.x, y: center1.y, z: center1.z },
				center2: { x: center2.x, y: center2.y, z: center2.z },
				size1: { x: size1.x, y: size1.y, z: size1.z },
				size2: { x: size2.x, y: size2.y, z: size2.z },
				bottom1Local,
				bottom2Local,
			})

			// Calculate INDIVIDUAL Y offsets for each model to place their bottoms at Y=0
			// Each model needs its own offset because they might have different bounding box centers
			const model1YOffset = -bottom1Local // Model 1's Y position to place its bottom at Y=0
			const model2YOffset = -bottom2Local // Model 2's Y position to place its bottom at Y=0

			// Position model1 (original) to the left of center
			// Model center should be at -separation/2 so origin is exactly between them
			model1.position.x = -separation / 2
			model1.position.y = model1YOffset
			model1.position.z = 0
			model1.updateMatrix()

			// Position model2's WRAPPER (comparison) to the right of center
			// Model center should be at +separation/2 so origin is exactly between them
			// For Y: model2YOffset already accounts for the local offset (calculated from world bbox)
			// For X/Z: we need to compensate for the local offset to position correctly
			const targetWrapperX = separation / 2 - model2LocalOffset.x
			const targetWrapperY = model2YOffset // DON'T subtract local offset here!
			const targetWrapperZ = 0 - model2LocalOffset.z

			model2Positionable.position.x = targetWrapperX
			model2Positionable.position.y = targetWrapperY
			model2Positionable.position.z = targetWrapperZ
			model2Positionable.updateMatrix()
			model2Positionable.updateMatrixWorld(true)

			// Calculate expected model2 world position
			const expectedModel2WorldY = targetWrapperY + model2LocalOffset.y

			logger.info('useComparison', 'Wrapper positioning calculation', {
				model2LocalOffsetY: model2LocalOffset.y,
				model2YOffset,
				targetWrapperY,
				expectedModel2WorldY,
				shouldBeZero: 'expectedModel2WorldY should be close to 0!',
			})

			logger.info('useComparison', 'Target positions set', {
				model1: { x: model1.position.x, y: model1.position.y, z: model1.position.z },
				model2Wrapper: { x: model2Positionable.position.x, y: model2Positionable.position.y, z: model2Positionable.position.z },
				model2Local: { x: model2.position.x, y: model2.position.y, z: model2.position.z },
			})

			// Log positions IMMEDIATELY after setting them
			logger.info('useComparison', 'Positions IMMEDIATELY after position.set()', {
				model1Pos: { x: model1.position.x, y: model1.position.y, z: model1.position.z },
				model2WrapperPos: { x: model2Positionable.position.x, y: model2Positionable.position.y, z: model2Positionable.position.z },
				expectedModel2WrapperPos: { x: separation / 2, y: model2YOffset, z: 0 },
			})

			// Reset validation cache

			// CRITICAL: Validate entire scene hierarchy, not just models
			// Scene may contain grid, axes, lights, and other objects that need valid matrices
			if (scene) {
				ensureMatricesValid(scene, 0, new Set())
			}

			// CRITICAL: Validate all matrices BEFORE calling updateMatrixWorld
			// updateMatrixWorld multiplies with parent matrices, so all parents must be valid first
			ensureMatricesValid(model1, 0, new Set())
			ensureMatricesValid(model2, 0, new Set())

			// CRITICAL: Call updateMatrix() on all objects BEFORE updateMatrixWorld()
			// Ensure matrices exist before calling updateMatrix()
			updateLocalMatrices(model1, 0)
			updateLocalMatrices(model2, 0)

			// Re-validate after updateMatrix() calls to catch any missed objects
			ensureMatricesValid(model1, 0, new Set())
			ensureMatricesValid(model2, 0, new Set())

			// Now safe to update all world matrices recursively
			try {
				model1.updateMatrixWorld(true)
				model2.updateMatrixWorld(true)
			} catch (updateError) {
				logger.error('useComparison', 'Failed to update matrices after positioning', updateError)
				// Try one more time with full re-validation
				ensureMatricesValid(model1, 0, new Set())
				ensureMatricesValid(model2, 0, new Set())
				updateLocalMatrices(model1, 0)
				updateLocalMatrices(model2, 0)

				try {
					model1.updateMatrixWorld(true)
					model2.updateMatrixWorld(true)
				} catch (retryError) {
					logger.error('useComparison', 'Matrix update retry also failed', retryError)
					throw new Error('Failed to update model matrices: ' + retryError.message)
				}
			}

			logger.info('useComparison', 'Models positioned side by side centered around origin', {
				separation,
				model1Pos: { x: model1.position.x, y: model1.position.y, z: model1.position.z },
				model2WrapperPos: { x: model2Positionable.position.x, y: model2Positionable.position.y, z: model2Positionable.position.z },
				model1YOffset,
				model2YOffset,
				model1Size: { x: size1.x, y: size1.y, z: size1.z },
				model2Size: { x: size2.x, y: size2.y, z: size2.z },
				model1Center: { x: center1.x, y: center1.y, z: center1.z },
				model2Center: { x: center2.x, y: center2.y, z: center2.z },
				model1Bottom: bottom1Local,
				model2Bottom: bottom2Local,
			})

			// Validate scene again before calling fit function
			if (scene) {
				ensureMatricesValid(scene, 0, new Set())
			}
			ensureMatricesValid(model1, 0, new Set())
			ensureMatricesValid(model2, 0, new Set())

			// Log positions BEFORE fitFunction
			logger.info('useComparison', 'Model positions BEFORE fitFunction', {
				model1Pos: { x: model1.position.x, y: model1.position.y, z: model1.position.z },
				model2WrapperPos: { x: model2Positionable.position.x, y: model2Positionable.position.y, z: model2Positionable.position.z },
			})

			// Use the provided fit function to fit camera to both models
			// The fit function should handle OrbitControls.update() to ensure matrices are valid
			// Pass the wrapper for model2 so fitFunction sees the correct position
			fitFunction(model1, model2Positionable)

			// Log positions AFTER fitFunction
			logger.info('useComparison', 'Model positions AFTER fitFunction', {
				model1Pos: { x: model1.position.x, y: model1.position.y, z: model1.position.z },
				model2WrapperPos: { x: model2Positionable.position.x, y: model2Positionable.position.y, z: model2Positionable.position.z },
			})

			// Force scene update and verify final positions
			model1.updateMatrixWorld(true)
			model2Positionable.updateMatrixWorld(true)
			model2.updateMatrixWorld(true)

			// Recalculate bounding boxes to verify positioning
			const verifyBox2 = new THREE.Box3().setFromObject(model2Positionable)
			const verifyBottom2 = verifyBox2.min.y

			logger.info('useComparison', '🔍 FINAL VERIFICATION after all positioning', {
				model2WrapperWorldY: model2Positionable.position.y,
				model2LocalY: model2.position.y,
				model2WorldY: model2.getWorldPosition(new THREE.Vector3()).y,
				recalculatedBottom: verifyBottom2,
				shouldBeZero: 'recalculatedBottom should be ≈ 0',
				isModel2InWrapper: model2.parent === model2Positionable,
				isWrapperInScene: model2Positionable.parent === scene,
			})

			// Initialize animations for comparison model if present
			// Use rawModel2 (the actual model) not the wrapper, as AnimationMixer needs the root object
			if (comparisonAnimations.value && comparisonAnimations.value.length > 0) {
				initComparisonAnimations(rawModel2, comparisonAnimations.value)
			}

			// Indicator feature disabled - models positioned, no indicator to add
		} catch (error) {
			logger.error('useComparison', 'Failed to fit both models to view', error)
		}
	}

	/**
	 * Toggle original model visibility
	 * @param {THREE.Object3D} model - Model to toggle
	 */
	const toggleOriginalModel = (model) => {
		if (model) {
			model.visible = !model.visible
			logger.info('useComparison', 'Original model visibility toggled', { visible: model.visible })
		}
	}

	/**
	 * Toggle comparison model visibility
	 */
	const toggleComparisonModel = () => {
		if (comparisonModel.value) {
			comparisonModel.value.visible = !comparisonModel.value.visible
			logger.info('useComparison', 'Comparison model visibility toggled', {
				visible: comparisonModel.value.visible,
			})
		}
	}

	/**
	 * Initialize animations for comparison model
	 * @param {THREE.Object3D} object3D - The model object (should be the actual model, not the wrapper)
	 * @param {Array<THREE.AnimationClip>} animations - Array of animation clips
	 */
	const initComparisonAnimations = (object3D, animations) => {
		if (!object3D || !animations || animations.length === 0) {
			logger.warn('useComparison', 'Cannot initialize comparison animations: invalid input', {
				hasObject3D: !!object3D,
				animationsCount: animations?.length || 0,
			})
			return
		}

		try {
			// Dispose existing mixer if any
			disposeComparisonAnimations()

			// Create new AnimationMixer for comparison model
			comparisonMixer.value = new AnimationMixer(object3D)

			// Create clip actions for all animations
			comparisonActions.value = animations.map((clip) => {
				const action = comparisonMixer.value.clipAction(clip)
				action.setLoop(LoopRepeat) // Default to looping
				return action
			})

			// Auto-play animations
			comparisonActions.value.forEach((action) => {
				action.play()
			})

			logger.info('useComparison', 'Comparison animations initialized', {
				count: animations.length,
				clips: animations.map(clip => clip.name || 'unnamed'),
			})
		} catch (error) {
			logger.error('useComparison', 'Failed to initialize comparison animations', error)
			disposeComparisonAnimations()
		}
	}

	/**
	 * Update comparison animation mixer (call from animation loop)
	 * @param {number} deltaTime - Time delta in seconds
	 */
	const updateComparisonAnimations = (deltaTime) => {
		if (comparisonMixer.value) {
			comparisonMixer.value.update(deltaTime)
		}
	}

	/**
	 * Dispose of comparison animation resources
	 */
	const disposeComparisonAnimations = () => {
		if (comparisonMixer.value) {
			// Stop all actions
			comparisonActions.value.forEach((action) => {
				action.stop()
			})

			// Clear actions
			comparisonActions.value = []

			// Dispose mixer
			comparisonMixer.value = null
		}

		comparisonAnimations.value = []
		logger.info('useComparison', 'Comparison animations disposed')
	}

	/**
	 * Detect helper meshes (transform gizmo pickers, axes, grids, annotations,
	 * measurement points, comparison indicators) so they don't pollute diff stats.
	 * Mirrors the filter used in useAnnotation.js for the annotation overlay fix.
	 * @param {THREE.Object3D} obj - Candidate object to test
	 * @return {boolean} True if obj should be excluded from stats
	 */
	/**
	 * Walk a model tree and collect raw geometry counts + a Box3 for the
	 * non-helper meshes only.
	 * @param {THREE.Object3D} root - Model root (or wrapper Group)
	 * @return {{vertices: number, faces: number, meshes: number, points: number, box: THREE.Box3}}
	 *   points: those in a scan's file, not those drawn, since two scans compared are thinned
	 *   to different budgets
	 */
	const collectModelStats = (root) => {
		let vertices = 0
		let faces = 0
		let meshes = 0
		let points = 0
		const box = new THREE.Box3()
		const tmpBox = new THREE.Box3()

		if (!root) {
			return { vertices, faces, meshes, points, box }
		}

		// Make sure world matrices are current before reading bounds
		try {
			root.updateMatrixWorld(true)
		} catch (e) {
			// matrices may be in a partial state during a load — non-fatal
		}

		root.traverse((child) => {
			if (child?.isPoints && child.geometry) {
				points += child.userData?.tdvPointCloud?.total ?? child.geometry.attributes?.position?.count ?? 0
				tmpBox.setFromObject(child)
				if (!tmpBox.isEmpty()) {
					box.union(tmpBox)
				}
				return
			}
			if (!child || !child.isMesh || !child.geometry) return
			if (isHelperMesh(child)) return

			meshes++
			const pos = child.geometry.attributes && child.geometry.attributes.position
			if (pos) {
				vertices += pos.count
				if (child.geometry.index) {
					faces += child.geometry.index.count / 3
				} else {
					faces += pos.count / 3
				}
			}

			tmpBox.setFromObject(child)
			if (!tmpBox.isEmpty()) {
				box.union(tmpBox)
			}
		})

		return { vertices, faces: Math.floor(faces), meshes, points, box }
	}

	/** Forget the alignment: the files' own coordinates again. */
	const clearAlignment = () => {
		alignment = null
		alignedRoot = null
		aligned.value = false
		alignMedianMm.value = null
		alignmentFit.value = null
	}

	/**
	 * The unit chosen for the open file changed. An earlier version of the same file is in
	 * that unit too; a model from another file keeps its own.
	 *
	 * @param {?string} chosenUnit - A key of FILE_UNITS, or null (utils/sourceUnits.js)
	 */
	const setFileUnit = (chosenUnit) => {
		// The alignment carries the ratio of the two units, and its gap the old unit's size
		clearAlignment()
		if (comparisonSource.value === 'version' && comparisonModel.value) {
			comparisonMillimetresPerUnit = millimetresPerUnit(comparisonFilename.value, comparisonModel.value, chosenUnit)
		}
	}

	/**
	 * Compute side-by-side and delta stats for the original + comparison models.
	 * Result is stored in diffStats and consumed by the comparison diff overlay. Lengths
	 * are in millimetres, each model's converted from its own unit, so the two sides
	 * and their difference compare real sizes.
	 * @param {THREE.Object3D} originalModel - Currently loaded primary model
	 * @param {string} originalFilenameInput - Filename of the primary model
	 * @param {number} [originalMillimetresPerUnit] - Millimetres per scene unit of the
	 *   primary model (utils/sourceUnits.js)
	 * @param {?{original: string, comparison: string}} [labels] - Column names, when the
	 *   file names are not the right ones (a version comparison: "This version" and a date)
	 * @return {object|null} The diff stats object, or null if either model missing
	 */
	const computeDiffStats = (originalModel, originalFilenameInput = '', originalMillimetresPerUnit = 1, labels = null) => {
		if (!originalModel || !comparisonModel.value) {
			diffStats.value = null
			return null
		}

		try {
			const origRaw = collectModelStats(originalModel)
			const compRaw = collectModelStats(comparisonModel.value)

			const origSize = new THREE.Vector3()
			const compSize = new THREE.Vector3()
			if (!origRaw.box.isEmpty()) origRaw.box.getSize(origSize).multiplyScalar(originalMillimetresPerUnit)
			if (!compRaw.box.isEmpty()) compRaw.box.getSize(compSize).multiplyScalar(comparisonMillimetresPerUnit)

			const origStats = {
				vertices: origRaw.vertices,
				faces: origRaw.faces,
				meshes: origRaw.meshes,
				points: origRaw.points,
				bbox: { x: origSize.x, y: origSize.y, z: origSize.z },
				bboxDiagonal: origSize.length(),
			}
			const compStats = {
				vertices: compRaw.vertices,
				faces: compRaw.faces,
				meshes: compRaw.meshes,
				points: compRaw.points,
				bbox: { x: compSize.x, y: compSize.y, z: compSize.z },
				bboxDiagonal: compSize.length(),
			}

			const delta = {
				vertices: compStats.vertices - origStats.vertices,
				faces: compStats.faces - origStats.faces,
				meshes: compStats.meshes - origStats.meshes,
				points: compStats.points - origStats.points,
				bbox: {
					x: compStats.bbox.x - origStats.bbox.x,
					y: compStats.bbox.y - origStats.bbox.y,
					z: compStats.bbox.z - origStats.bbox.z,
				},
				bboxDiagonal: compStats.bboxDiagonal - origStats.bboxDiagonal,
			}

			const result = {
				originalLabel: labels?.original || (originalFilenameInput || '').split('/').pop() || 'Original',
				comparisonLabel: labels?.comparison || comparisonFilename.value || 'Comparison',
				original: origStats,
				comparison: compStats,
				delta,
				computedAt: Date.now(),
			}

			diffStats.value = result
			showDiffOverlay.value = true
			logger.info('useComparison', 'Diff stats computed', {
				origVerts: origStats.vertices,
				compVerts: compStats.vertices,
				vertDelta: delta.vertices,
			})
			return result
		} catch (error) {
			logger.error('useComparison', 'Failed to compute diff stats', error)
			diffStats.value = null
			return null
		}
	}

	/**
	 * Hide the diff overlay without clearing the underlying stats.
	 */
	const dismissDiffOverlay = () => {
		showDiffOverlay.value = false
	}

	/**
	 * Re-show the diff overlay (used by the "Diff" button in comparison controls).
	 */
	const showDiffOverlayPanel = () => {
		showDiffOverlay.value = true
	}

	/**
	 * Where Overlay puts the compared model: a matrix from its root's space into the open
	 * root's. Once aligned, the alignment; otherwise the files' own coordinates, moved by the
	 * difference of their origins (a scan's positions are stored from its own origin, so two
	 * scans of one site are each stored from a different point). Changes measures with it.
	 *
	 * @param {THREE.Object3D} open - The open model
	 * @return {THREE.Matrix4} The placing; identity with no compared model
	 */
	const placingOf = (open) => {
		const wrapper = comparisonModel.value ? toRaw(comparisonModel.value) : null
		if (!wrapper) {
			return new THREE.Matrix4()
		}
		const root = comparisonModelRoot(wrapper)
		if (alignment && alignedRoot === root) {
			return alignment.clone()
		}
		return new THREE.Matrix4().makeTranslation(originOf(root).sub(originOf(toRaw(open))))
	}

	/**
	 * Millimetres in one unit of each root's own space, which holds its file's units.
	 *
	 * @param {THREE.Object3D} open - The open model's root
	 * @param {THREE.Object3D} root - The compared model's root
	 * @param {number} openMmPerUnit - Millimetres in one scene unit of the open model
	 * @return {{openScale: number, comparedScale: number}} The two scales
	 */
	const scalesOf = (open, root, openMmPerUnit) => ({
		openScale: (openMmPerUnit || 1) * viewerScale(open),
		comparedScale: comparisonMillimetresPerUnit * viewerScale(root),
	})

	/**
	 * Keep a fit: from the compared root's units to millimetres, the fit, then the open
	 * root's units.
	 *
	 * @param {THREE.Object3D} open - The open model's root
	 * @param {THREE.Object3D} root - The compared model's root
	 * @param {number[]} matrix - The fit, column-major, in millimetres
	 * @param {number} median - Its median gap, in millimetres
	 * @param {number} openMmPerUnit - Millimetres in one scene unit of the open model
	 */
	const layFit = (open, root, matrix, median, openMmPerUnit) => {
		const { openScale, comparedScale } = scalesOf(open, root, openMmPerUnit)
		alignment = new THREE.Matrix4().makeScale(1 / openScale, 1 / openScale, 1 / openScale)
			.multiply(new THREE.Matrix4().fromArray(matrix))
			.multiply(new THREE.Matrix4().makeScale(comparedScale, comparedScale, comparedScale))
		alignedRoot = root
		aligned.value = true
		alignMedianMm.value = median
		alignmentFit.value = { matrix: [...matrix], medianMm: median, openScale }
	}

	/**
	 * Find where the compared model fits the open one, by turning and moving it, and keep it
	 * for Overlay and Changes. Each is sampled in its root's space and fitted in millimetres
	 * of its own file's unit, in the print-check worker (compare/align.js).
	 *
	 * @param {THREE.Object3D} openRoot - The open model
	 * @param {object} options - Options
	 * @param {number} options.openMmPerUnit - Millimetres in one scene unit of the open model
	 * @param {AbortSignal} [options.signal] - Stops the fit
	 * @param {function(number, number): void} [options.onProgress] - `(done, total)`
	 * @return {Promise<{median: number, inliers: number, refused: boolean}>} The fit; a refused
	 *   one is not kept. Rejects with an AbortError when stopped, or when the compared model
	 *   was replaced meanwhile
	 */
	const align = async (openRoot, { openMmPerUnit, signal, onProgress } = {}) => {
		const wrapper = comparisonModel.value ? toRaw(comparisonModel.value) : null
		const open = toRaw(openRoot)
		if (!wrapper || !open) {
			throw new Error('Nothing to align')
		}
		const root = comparisonModelRoot(wrapper)
		const [{ samplePointsWithNormals }, { alignModels }, { withPartsTogether }] = await Promise.all([
			import('../compare/samplePoints.js'),
			import('../printCheck/printCheckClient.js'),
			import('../utils/viewerTransforms.js'),
		])
		// Millimetres in one unit of each root's own space, which holds its file's units
		const { openScale, comparedScale } = scalesOf(open, root, openMmPerUnit)
		const inMillimetres = (points, scale) => {
			for (let i = 0; i < points.length; i++) {
				points[i] *= scale
			}
			return points
		}
		// Each model as it is drawn whole: an exploded view's spread is not its shape
		const compared = withPartsTogether(root, () => samplePointsWithNormals(root, ALIGN_SAMPLES, 1))
		const opened = withPartsTogether(open, () => samplePointsWithNormals(open, ALIGN_SAMPLES, 2))
		const source = inMillimetres(compared.points, comparedScale)
		const target = inMillimetres(opened.points, openScale)
		const result = await alignModels(source, target, { sourceNormals: compared.normals, targetNormals: opened.normals, signal, onProgress })
		if (!comparisonModel.value || comparisonModelRoot(toRaw(comparisonModel.value)) !== root) {
			throw new DOMException('The compared model was replaced', 'AbortError')
		}
		if (!result.refused) {
			layFit(open, root, result.matrix, result.median, openMmPerUnit)
		}
		return { median: result.median, inliers: result.inliers, refused: result.refused }
	}

	/**
	 * Lay the compared model where a saved fit says, as Align would have; Overlay and
	 * Changes then use it. Nothing happens with no compared model.
	 *
	 * A version is read in the open file's unit, so a unit chosen for the file since the fit
	 * was saved changes both models' millimetres alike: the fit is the same in the roots' own
	 * units, its move and median scaled by the new millimetres per unit over the old. Another
	 * file has its own unit, and its fit is laid in true millimetres.
	 *
	 * @param {THREE.Object3D} openRoot - The open model
	 * @param {object} fit - The saved fit
	 * @param {number[]} fit.matrix - Sixteen numbers, column-major, in millimetres
	 * @param {number} fit.medianMm - Its median gap, in millimetres
	 * @param {number} fit.openScale - Millimetres in one unit of the open root when saved
	 * @param {boolean} fit.sameUnit - The compared model is in the open file's unit (a version)
	 * @param {number} fit.openMmPerUnit - Millimetres in one scene unit of the open model
	 */
	const applyAlignment = (openRoot, { matrix, medianMm, openScale, sameUnit, openMmPerUnit }) => {
		const wrapper = comparisonModel.value ? toRaw(comparisonModel.value) : null
		const open = toRaw(openRoot)
		if (!wrapper || !open) {
			return
		}
		const root = comparisonModelRoot(wrapper)
		const ratio = sameUnit && openScale > 0 ? scalesOf(open, root, openMmPerUnit).openScale / openScale : 1
		const fit = [...matrix]
		fit[12] *= ratio
		fit[13] *= ratio
		fit[14] *= ratio
		layFit(open, root, fit, medianMm * ratio, openMmPerUnit)
	}

	/**
	 * Move the comparison model's wrapper so the model inside has the open model's world
	 * matrix times its placing (placingOf).
	 * @param {THREE.Object3D} wrapper - The comparison model as Compare holds it
	 * @param {THREE.Object3D} open - The open model
	 */
	const placeOver = (wrapper, open) => {
		const root = comparisonModelRoot(wrapper)
		open.updateMatrixWorld(true)
		const target = open.matrixWorld.clone().multiply(placingOf(open))
		if (root !== wrapper) {
			// Everything between the wrapper and the model stays as it is
			const inner = new THREE.Matrix4()
			for (let node = root; node && node !== wrapper; node = node.parent) {
				node.updateMatrix()
				inner.premultiply(node.matrix)
			}
			target.multiply(inner.invert())
		}
		if (wrapper.parent) {
			wrapper.parent.updateMatrixWorld(true)
			target.premultiply(wrapper.parent.matrixWorld.clone().invert())
		}
		target.decompose(wrapper.position, wrapper.quaternion, wrapper.scale)
		wrapper.updateMatrixWorld(true)
	}

	/**
	 * Keep the ghost on the open model after the open model moved (the transform gizmo).
	 * Cheap enough to call every frame; does nothing while Overlay is off.
	 * @param {THREE.Object3D} originalRoot - The open model
	 */
	const syncOverlay = (originalRoot) => {
		if (overlayActive.value && comparisonModel.value && originalRoot) {
			placeOver(toRaw(comparisonModel.value), toRaw(originalRoot))
		}
	}

	/**
	 * Show the comparison model over the open model as a ghost, or beside it again.
	 *
	 * The two are aligned by the file's own coordinates: the comparison model's root gets
	 * the open model's world matrix. Both went through the same loader, which only centres
	 * a model by moving its root, so this puts every shared part in the same place. A scan
	 * is stored from its own origin as well, which placeOver allows for.
	 * Aligning their bounding boxes instead would shift the whole ghost when one version
	 * has a part the other lacks.
	 * @param {boolean} on - Overlay or side by side
	 * @param {THREE.Object3D} originalRoot - The open model
	 * @param {Function} fitFunction - Fits the camera to `(model1, model2)`
	 * @param {THREE.Scene} scene - The scene both are in
	 */
	const setOverlay = (on, originalRoot, fitFunction, scene) => {
		const wrapper = comparisonModel.value ? toRaw(comparisonModel.value) : null
		if (!wrapper || !originalRoot || on === overlayActive.value) {
			return
		}

		if (on) {
			overlayPlaced = { object: wrapper, position: wrapper.position.clone(), quaternion: wrapper.quaternion.clone(), scale: wrapper.scale.clone() }
			placeOver(wrapper, toRaw(originalRoot))

			const meshGhost = new THREE.MeshBasicMaterial({ color: GHOST_COLOR, transparent: true, opacity: GHOST_OPACITY, depthWrite: false })
			ghostMaterials = [meshGhost]
			wrapper.traverse((child) => {
				if (child.isPoints) {
					// A scan's ghost: its points in one colour, at its own size
					const pointsGhost = new THREE.PointsMaterial({
						color: GHOST_COLOR,
						size: child.material?.size ?? 2,
						sizeAttenuation: false,
						transparent: true,
						opacity: GHOST_OPACITY,
						depthWrite: false,
					})
					ghostMaterials.push(pointsGhost)
					showStandIn(child, pointsGhost)
				} else if (child.isMesh && !isHelperMesh(child)) {
					showStandIn(child, meshGhost)
				}
			})
			overlayActive.value = true
		} else {
			removeGhost(wrapper)
			if (overlayPlaced) {
				const { object, position, quaternion, scale } = overlayPlaced
				object.position.copy(position)
				object.quaternion.copy(quaternion)
				object.scale.copy(scale)
				object.updateMatrixWorld(true)
				overlayPlaced = null
			}
		}

		if (typeof fitFunction === 'function') {
			fitFunction(toRaw(originalRoot), wrapper)
		}
		if (scene) {
			ensureMatricesValid(scene, 0, new Set())
		}
	}

	/**
	 * Give the comparison model its own materials back and forget the ghost.
	 * @param {?THREE.Object3D} model - The comparison model
	 */
	const removeGhost = (model) => {
		if (model) {
			model.traverse((child) => {
				if (child.isMesh || child.isPoints) {
					restoreOwnMaterial(child)
				}
			})
		}
		ghostMaterials.forEach((material) => material.dispose())
		ghostMaterials = []
		overlayActive.value = false
	}

	/**
	 * Clear comparison
	 * @param {THREE.Scene} scene - Optional scene to remove model from
	 */
	const clearComparison = (scene = null) => {
		// Cancel any ongoing load operations
		if (abortController.value) {
			abortController.value.abort()
			abortController.value = null
		}

		// Overlay off first, so the model gets its own materials back to be disposed
		if (overlayActive.value) {
			removeGhost(comparisonModel.value ? toRaw(comparisonModel.value) : null)
		}
		overlayPlaced = null

		// Dispose animations first
		disposeComparisonAnimations()

		if (comparisonModel.value) {
			// Out of the scene whether or not the caller passed it: disposed but still in the
			// scene, three.js would go on drawing it
			if (comparisonModel.value.parent) {
				comparisonModel.value.parent.remove(comparisonModel.value)
				logger.info('useComparison', 'Comparison model removed from scene')
			}

			// Dispose of the comparison model
			disposeObject(comparisonModel.value)
			comparisonModel.value = null
		}

		if (comparisonIndicator.value) {
			comparisonIndicator.value = null
		}

		comparisonError.value = null
		loadingComparison.value = false
		comparisonFilename.value = null
		comparisonSource.value = null
		comparisonVersion.value = null
		comparisonFileId.value = null
		comparisonMillimetresPerUnit = 1
		clearAlignment()
		diffStats.value = null
		showDiffOverlay.value = true

		logger.info('useComparison', 'Comparison cleared')
	}

	/**
	 * Format file size
	 * @param {number} bytes - File size in bytes
	 * @return {string} Formatted size
	 */
	const formatFileSize = (bytes) => {
		const units = ['B', 'KB', 'MB', 'GB', 'TB']
		let size = bytes
		let unitIndex = 0

		while (size >= 1024 && unitIndex < units.length - 1) {
			size /= 1024
			unitIndex++
		}

		return `${Math.round(size * 100) / 100} ${units[unitIndex]}`
	}

	/**
	 * Dispose of comparison resources
	 */
	const dispose = () => {
		// Clear comparison
		clearComparison()

		// Abort any ongoing operations
		if (abortController.value) {
			abortController.value.abort()
			abortController.value = null
		}

		logger.info('useComparison', 'Comparison resources disposed')
	}

	return {
		// State
		comparisonMode: readonly(comparisonMode),
		comparisonModel: readonly(comparisonModel),
		comparisonIndicator: readonly(comparisonIndicator),
		comparisonFilename: readonly(comparisonFilename),
		comparisonSource: readonly(comparisonSource),
		comparisonVersion: readonly(comparisonVersion),
		overlayActive: readonly(overlayActive),
		aligned: readonly(aligned),
		alignMedianMm: readonly(alignMedianMm),
		alignmentFit: readonly(alignmentFit),
		comparisonFileId: readonly(comparisonFileId),
		loadingComparison: readonly(loadingComparison),
		comparisonError: readonly(comparisonError),
		comparisonAnimations: readonly(comparisonAnimations),
		comparisonMixer: readonly(comparisonMixer),
		diffStats: readonly(diffStats),
		showDiffOverlay: readonly(showDiffOverlay),

		// Computed
		isComparisonMode,
		hasComparisonModel,
		isComparisonLoading,

		// Methods
		toggleComparisonMode,
		setupComparisonMode,
		openFilePicker,
		loadComparisonModelFromPath,
		loadComparisonModelFromVersion,
		setOverlay,
		syncOverlay,
		align,
		applyAlignment,
		clearAlignment,
		placingOf,
		turnComparisonScan,
		loadComparisonModelFromNextcloud,
		loadComparisonModel,
		addComparisonIndicator,
		ensureMatricesValid,
		fitBothModelsToView,
		toggleOriginalModel,
		toggleComparisonModel,
		clearComparison,
		formatFileSize,
		initComparisonAnimations,
		updateComparisonAnimations,
		disposeComparisonAnimations,
		computeDiffStats,
		setFileUnit,
		dismissDiffOverlay,
		showDiffOverlayPanel,
		dispose,
	}
}
