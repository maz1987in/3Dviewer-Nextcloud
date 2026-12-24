/**
 * Model loading and file handling composable
 * Handles model loading, file processing, and error management
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { ref, shallowRef, computed, markRaw, toRaw } from 'vue'
import * as THREE from 'three'
import { loadModelByExtension, isSupportedExtension } from '../loaders/registry.js'
import { createErrorState, downloadError, isModelError, outOfMemory } from '../utils/error-handler.js'
import { loadModelWithDependencies } from '../loaders/multiFileHelpers.js'
import { buildFileUrl } from './usePublicShare.js'
import { isScanExtension } from '../pointclouds/scanExtensions.js'
import { isSplatExtension } from '../splats/splatExtensions.js'
import { logger } from '../utils/logger.js'
import { displayNumber } from '../utils/displayNumber.js'
import { MULTI_FILE_FORMATS, VIEWER_CONFIG } from '../config/viewer-config.js'
import { LOADING_STAGES } from '../constants/index.js'
import { disposeObject } from '../utils/three-utils.js'
import { formatBytes } from '../utils/validation.js'
import { throwIfAborted } from '../utils/readBody.js'
import { disposeSplat } from '../splats/disposeSplat.js'

export function useModelLoading() {
	// Loading state
	const loading = ref(false)
	const progress = ref({
		loaded: 0,
		total: 0,
		message: null,
		stage: null,
		percentage: 0,
		estimatedTimeRemaining: null,
		speed: 0,
		startTime: null,
	})
	const retryCount = ref(0)
	const maxRetries = ref(VIEWER_CONFIG.limits.maxRetries)

	// Error state
	const error = ref(null)
	const errorState = ref(null)

	// Model state
	const modelRoot = shallowRef(null)
	const currentFileId = ref(null)
	const abortController = ref(null)

	// Decoder availability
	const hasDraco = ref(false)
	const hasKtx2 = ref(false)

	// Computed properties
	const isLoading = computed(() => loading.value)
	const hasError = computed(() => error.value !== null)
	// Not for a failure that loading the same file again meets again, such as one with no geometry
	const canRetry = computed(() => retryCount.value < maxRetries.value && hasError.value && errorState.value?.canRetry !== false)
	const progressPercentage = computed(() => {
		if (progress.value.total === 0) return 0
		return Math.round((progress.value.loaded / progress.value.total) * 100)
	})

	/**
	 * Initialize decoder availability
	 */
	const initDecoders = async () => {
		try {
			// Check DRACO availability
			try {
				await import('three/examples/jsm/loaders/DRACOLoader.js')
				hasDraco.value = true
			} catch (e) {
				hasDraco.value = false
			}

			// Check KTX2 availability
			try {
				await import('three/examples/jsm/loaders/KTX2Loader.js')
				hasKtx2.value = true
			} catch (e) {
				hasKtx2.value = false
			}

			logger.info('useModelLoading', 'Decoders initialized', {
				draco: hasDraco.value,
				ktx2: hasKtx2.value,
			})
		} catch (error) {
			logger.error('useModelLoading', 'Failed to initialize decoders', error)
		}
	}

	/**
	 * Load model from file ID with multi-file support
	 * @param {number} fileId - File ID
	 * @param {string} filename - File name
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 * @throws {Error} If parameters are invalid or file format is unsupported
	 */
	const loadModelFromFileId = async (fileId, filename, context) => {
		// Input validation
		if (!fileId || (typeof fileId !== 'number' && typeof fileId !== 'string')) {
			logger.error('useModelLoading', 'Invalid file ID')
			throw new Error('Valid file ID is required')
		}
		if (!filename || typeof filename !== 'string') {
			logger.error('useModelLoading', 'Invalid filename')
			throw new Error('Valid filename is required')
		}
		if (!context) {
			logger.error('useModelLoading', 'Loading context is required')
			throw new Error('Loading context is required')
		}

		try {
			const extension = filename.split('.').pop().toLowerCase()

			if (!isSupportedExtension(extension)) {
				const error = new Error(`Unsupported file extension: ${extension}`)
				logger.error('useModelLoading', error.message)
				throw error
			}

			// Create abort controller for this load operation. Its signal is kept here too:
			// cancelLoad forgets the controller, and a read still running must see the abort
			const controller = new AbortController()
			abortController.value = controller
			const { signal } = controller

			loading.value = true
			error.value = null
			errorState.value = null
			updateProgress(0, 0, LOADING_STAGES.INITIALIZING, t('threedviewer', 'Getting the model ready…'))

			// Extract directory path for multi-file loading
			// Use dirPath from context if provided, otherwise extract from filename
			let dirPath = context.dirPath || context.dir || null
			if (!dirPath) {
				const lastSlashIndex = filename.lastIndexOf('/')
				// Only extract path if '/' exists (lastIndexOf returns -1 if not found)
				if (lastSlashIndex >= 0) {
					const extractedPath = filename.substring(0, lastSlashIndex)
					// If filename has a path, use it; otherwise keep null
					if (extractedPath && extractedPath.length > 0) {
						dirPath = extractedPath
					}
				}
				// If no '/' found, dirPath remains null (filename has no directory component)
			}

			// Log directory path for debugging
			logger.info('useModelLoading', 'Directory path for multi-file loading', {
				dirPath,
				contextDirPath: context.dirPath,
				contextDir: context.dir,
				filename,
				extractedFromFilename: filename.substring(0, filename.lastIndexOf('/')),
			})

			// A format that names files beside it (viewer-config's multiFile)
			const isMultiFile = MULTI_FILE_FORMATS.includes(extension)

			if (isMultiFile) {
				logger.info('useModelLoading', 'Multi-file format detected', { extension, fileId })

				try {
					// Update progress
					updateProgress(0, 0, LOADING_STAGES.DOWNLOADING, t('threedviewer', 'Downloading model…'))

					// Set for each piece that arrives: updateProgress would log every one
					const showDownloaded = (loaded, total, message) => {
						if (!signal.aborted) {
							progress.value = { ...progress.value, loaded, total, message }
						}
					}

					// Load model with dependencies
					const result = await loadModelWithDependencies(fileId, filename, extension, dirPath, {
						signal,
						onModelBytes: (loaded, total) => showDownloaded(loaded, total, t('threedviewer', 'Downloading model…')),
						// How many there will be is not known, as one file names the next: what has
						// arrived says it is not stuck
						onCompanionBytes: (loaded) => {
							const message = t('threedviewer', 'Loading the files the model uses…')
							showDownloaded(0, 0, loaded > 0 ? `${message} ${formatBytes(loaded)}` : message)
						},
					})

					logger.info('useModelLoading', 'Multi-file loading successful', {
						mainFile: result.mainFile.name,
						dependencies: result.dependencies.length,
					})

					// Update progress
					updateProgress(50, 100, LOADING_STAGES.PROCESSING, t('threedviewer', 'Processing model data…'))

					// Convert main file to ArrayBuffer
					const arrayBuffer = await result.mainFile.arrayBuffer()
					// Cancelled as the last of the files arrived: don't start the parse
					throwIfAborted(signal)

					// Prepare context with additional files
					const loadingContext = {
						...context,
						fileId,
						fileName: filename,
						additionalFiles: result.dependencies,
						abortController: controller,
						fileExtension: extension,
						updateProgress,
						hasDraco: hasDraco.value,
						hasKtx2: hasKtx2.value,
						progressive: true, // Enable progressive texture loading
					}

					// Load the model with dependencies
					const modelResult = await loadModelByExtension(extension, arrayBuffer, loadingContext)

					if (modelResult && modelResult.object3D) {
						modelRoot.value = markRaw(modelResult.object3D)
						currentFileId.value = fileId

						// Clear loading state
						loading.value = false
						updateProgress(100, 100, LOADING_STAGES.COMPLETE, t('threedviewer', 'Model loaded'))

						logger.info('useModelLoading', 'Multi-file model loaded successfully', {
							fileId,
							extension,
							children: modelResult.object3D.children.length,
							dependencies: result.dependencies.length,
						})

						// Attach source files for ZIP export
						modelResult.sourceFiles = result.allFiles || [result.mainFile, ...result.dependencies]
						// Add missing files info to result for error reporting
						modelResult.missingFiles ??= result.missingFiles || []
						modelResult.skippedFiles = result.skippedFiles || []
						modelResult.missingTextures = loadingContext.missingTextures || []

						return modelResult
					} else {
						throw new Error('No valid 3D object returned from loader')
					}
				} catch (multiFileError) {
					// The model's own download, or the model itself, says why: loaded on its own it
					// would fail the same way, as would one the browser has no room for. And a
					// cancelled load is not started again
					if (signal.aborted) {
						throw new DOMException('Aborted', 'AbortError')
					}
					if (isModelError(multiFileError) || outOfMemory(multiFileError)) {
						throw multiFileError
					}
					logger.warn('useModelLoading', 'Multi-file loading failed, falling back to single-file', multiFileError)
					// Fall through to single-file loading
				}
			}

			// Single-file loading (fallback or non-multi-file formats)
			progress.value = { loaded: 0, total: 0, message: t('threedviewer', 'Downloading model…') }

			// buildFileUrl picks the public token endpoint on a share page, where the
			// session-authenticated route below would 404.
			const response = await fetch(buildFileUrl(fileId), {
				signal: abortController.value?.signal,
				headers: {
					Accept: 'application/octet-stream',
					'X-Requested-With': 'XMLHttpRequest',
				},
				credentials: 'same-origin',
			})

			if (!response.ok) {
				// Try to extract error message from response
				let errorMessage = `Failed to fetch model: ${response.status} ${response.statusText}`
				try {
					const errorData = await response.json()
					if (errorData?.error || errorData?.message) {
						errorMessage = errorData.error || errorData.message
					}
				} catch (e) {
					// Response is not JSON, use status text
				}

				logger.error('useModelLoading', 'Failed to fetch model file', {
					fileId,
					filename,
					status: response.status,
					statusText: response.statusText,
					errorMessage,
				})

				// A 404, 403 or 401 says what it means in the viewer's language
				throw downloadError(response.status, errorMessage)
			}

			// Get content length for progress tracking
			const contentLength = parseInt(response.headers.get('content-length') || '0', 10)
			const showDownloaded = (loaded) => {
				// Without a content-length, just show bytes downloaded
				progress.value = { loaded, total: contentLength > 0 ? contentLength : 0, message: t('threedviewer', 'Downloading model…') }
			}

			// A scan is kept as a Blob, never one ArrayBuffer: the browser may hold a large
			// one on disk, and the scan reader takes it a window at a time
			let body
			let receivedLength = 0
			// A PLY may be a scan, and is read the same way until its header says; once the
			// header says it is a splat, the download is held to a splat's ceiling
			if (isScanExtension(extension) || extension === 'ply') {
				const [{ readScanBody }, { plyDownloadLimit }] = await Promise.all([
					import('../pointclouds/blobReader.js'),
					import('../splats/downloadLimit.js'),
				])
				body = await readScanBody(response, { onBytes: showDownloaded, ceilingFor: extension === 'ply' ? plyDownloadLimit : null, signal })
				receivedLength = body.size
			} else if (isSplatExtension(extension)) {
				// A splat too, within this device's ceiling: Spark is streamed the Blob
				const [{ readScanBody }, { splatDownloadLimit }] = await Promise.all([
					import('../pointclouds/blobReader.js'),
					import('../splats/downloadLimit.js'),
				])
				body = await readScanBody(response, { onBytes: showDownloaded, ...splatDownloadLimit(), signal })
				receivedLength = body.size
			} else {
				// Stream the response with progress tracking
				const reader = response.body.getReader()
				const chunks = []

				while (true) {
					const { done, value } = await reader.read()

					if (done) break

					chunks.push(value)
					receivedLength += value.length
					showDownloaded(receivedLength)
				}

				// Combine chunks into single ArrayBuffer
				const bytes = new Uint8Array(receivedLength)
				let position = 0
				for (const chunk of chunks) {
					bytes.set(chunk, position)
					position += chunk.length
				}
				body = bytes.buffer
			}

			// Cancelled as the download finished: don't start the parse
			if (signal.aborted) {
				throw new DOMException('Aborted', 'AbortError')
			}
			progress.value = { loaded: receivedLength, total: receivedLength, message: t('threedviewer', 'Parsing model…') }

			// Prepare context
			const loadingContext = {
				...context,
				fileId,
				fileName: filename,
				abortController: controller,
				fileExtension: extension,
				updateProgress,
				hasDraco: hasDraco.value,
				hasKtx2: hasKtx2.value,
			}

			const result = await loadModelByExtension(extension, body, loadingContext)

			if (result && result.object3D) {
				modelRoot.value = markRaw(result.object3D)
				currentFileId.value = fileId

				// Attach source file for ZIP export (single-file models). A splat has no export,
				// and keeping its file would hold up to a gigabyte for nothing
				if (!result.object3D.userData?.tdvSplat) {
					result.sourceFiles = [new File([body], filename)]
				}

				// Clear loading state
				loading.value = false
				progress.value = { loaded: receivedLength, total: receivedLength, message: t('threedviewer', 'Complete') }

				logger.info('useModelLoading', 'Model loaded successfully', {
					fileId,
					extension,
					children: result.object3D.children.length,
				})

				return result
			} else {
				throw new Error('No valid 3D object returned from loader')
			}
		} catch (error) {
			handleLoadError(error, filename)
			throw error
		}
	}

	/**
	 * Load a model from ArrayBuffer
	 * @param {ArrayBuffer} arrayBuffer - File data
	 * @param {string} extension - File extension
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	const loadModel = async (arrayBuffer, extension, context) => {
		if (!isSupportedExtension(extension)) {
			throw new Error(`Unsupported file extension: ${extension}`)
		}

		loading.value = true
		error.value = null
		errorState.value = null
		progress.value = { loaded: 0, total: arrayBuffer.byteLength, message: t('threedviewer', 'Loading…') }

		try {
			// Create abort controller for this load
			abortController.value = new AbortController()

			// Prepare loading context
			const loadingContext = {
				THREE, // Pass THREE.js to loaders
				...context,
				abortController: abortController.value,
				fileExtension: extension,
				updateProgress,
				hasDraco: hasDraco.value,
				hasKtx2: hasKtx2.value,
			}

			// Load the model
			const result = await loadModelByExtension(extension, arrayBuffer, loadingContext)

			if (result && result.object3D) {
				modelRoot.value = markRaw(result.object3D)
				currentFileId.value = context.fileId || null

				// Clear loading state
				loading.value = false
				progress.value = { loaded: arrayBuffer.byteLength, total: arrayBuffer.byteLength, message: t('threedviewer', 'Complete') }

				logger.info('useModelLoading', 'Model loaded successfully', {
					fileId: currentFileId.value,
					extension,
					children: result.object3D.children.length,
				})

				return result
			} else {
				throw new Error('No valid 3D object returned from loader')
			}
		} catch (error) {
			handleLoadError(error, extension)
			throw error
		}
	}

	/**
	 * Load model from file
	 * @param {File} file - File object
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	const loadModelFromFile = async (file, context) => {
		try {
			const arrayBuffer = await readFileAsArrayBuffer(file)
			const extension = file.name.split('.').pop().toLowerCase()

			return await loadModel(arrayBuffer, extension, context)
		} catch (error) {
			handleLoadError(error, file.name)
			throw error
		}
	}

	/**
	 * Load model from URL
	 * @param {string} url - File URL
	 * @param {string} extension - File extension
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	const loadModelFromUrl = async (url, extension, context) => {
		try {
			const response = await fetch(url, {
				signal: abortController.value?.signal,
				headers: {
					Accept: 'application/octet-stream',
					'X-Requested-With': 'XMLHttpRequest',
				},
				credentials: 'same-origin',
			})

			if (!response.ok) {
				throw downloadError(response.status, `Failed to fetch file: ${response.status} ${response.statusText}`)
			}

			const arrayBuffer = await response.arrayBuffer()
			return await loadModel(arrayBuffer, extension, context)
		} catch (error) {
			handleLoadError(error, url)
			throw error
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
	 * Update loading progress with enhanced tracking
	 * @param {number} loaded - Bytes loaded
	 * @param {number} total - Total bytes
	 * @param {string} stage - Loading stage
	 * @param {string} message - Detailed message
	 */
	const updateProgress = (loaded, total, stage = null, message = null) => {
		const now = Date.now()
		const currentProgress = progress.value

		// Initialize start time on first progress update
		if (!currentProgress.startTime) {
			currentProgress.startTime = now
		}

		// Calculate percentage
		const percentage = total > 0 ? Math.round((loaded / total) * 100) : 0

		// Calculate speed (bytes per second)
		const elapsed = (now - currentProgress.startTime) / 1000
		const speed = elapsed > 0 ? loaded / elapsed : 0

		// Calculate estimated time remaining
		let estimatedTimeRemaining = null
		if (total > 0 && speed > 0 && loaded < total) {
			const remainingBytes = total - loaded
			estimatedTimeRemaining = Math.round(remainingBytes / speed)
		}

		// Update progress with enhanced information
		progress.value = {
			loaded,
			total,
			message: message || stage,
			stage,
			percentage,
			estimatedTimeRemaining,
			speed,
			startTime: currentProgress.startTime,
		}

		// Log progress updates (throttled to avoid spam)
		if (stage && (percentage % 10 === 0 || percentage === 100 || stage !== currentProgress.stage)) {
			logger.info('useModelLoading', 'Progress update', {
				loaded,
				total,
				stage,
				percentage,
				speed: Math.round(speed / 1024), // KB/s
				estimatedTimeRemaining,
			})
		}
	}

	/**
	 * Handle loading errors
	 * @param {Error} loadError - Error object
	 * @param {string} filename - File name
	 */
	const handleLoadError = (loadError, filename) => {
		// Don't treat abort as an error
		if (loadError.name === 'AbortError' || loadError.message?.includes('aborted')) {
			loading.value = false
			logger.info('useModelLoading', 'Load cancelled by user', { filename })
			return
		}

		loading.value = false
		error.value = loadError
		errorState.value = createErrorState(loadError, (key) => key) // Simple translation function

		logger.error('useModelLoading', 'Model loading failed', {
			error: loadError,
			filename,
			retryCount: retryCount.value,
			maxRetries: maxRetries.value,
		})
	}

	/**
	 * Retry loading the current model
	 * @param {Function} loadFunction - Function to retry
	 * @return {Promise<object>} Load result
	 */
	const retryLoad = async (loadFunction) => {
		if (retryCount.value >= maxRetries.value) {
			throw new Error('Maximum retry attempts reached')
		}

		retryCount.value++
		error.value = null
		errorState.value = null

		logger.info('useModelLoading', 'Retrying model load', {
			attempt: retryCount.value,
			maxRetries: maxRetries.value,
		})

		// A failure the loading catches is already in the error box; one after it returned
		// is the caller's to report, as on a first load
		return loadFunction()
	}

	/**
	 * @param {unknown} failure - What a load threw
	 * @return {boolean} Whether the error box shows this failure, rather than an older one
	 */
	const showsError = (failure) => failure != null && toRaw(error.value) === failure

	/**
	 * Cancel ongoing load
	 */
	const cancelLoad = () => {
		if (abortController.value) {
			abortController.value.abort()
			abortController.value = null
		}

		loading.value = false
		progress.value = { loaded: 0, total: 0, message: null }
		logger.info('useModelLoading', 'Load cancelled')

		// Test harness hook
		if (typeof window !== 'undefined') {
			window.__ABORTED = true
		}
	}

	/**
	 * Clear error state
	 */
	const clearError = () => {
		error.value = null
		errorState.value = null
		retryCount.value = 0
	}

	/**
	 * Clear model
	 */
	const clearModel = () => {
		if (modelRoot.value) {
			// Dispose of the model; a splat's splats are Spark's, outside any geometry
			disposeObject(modelRoot.value)
			disposeSplat(modelRoot.value)
			modelRoot.value = null
		}

		currentFileId.value = null
		clearError()

		logger.info('useModelLoading', 'Model cleared')
	}

	/**
	 * Get file size category
	 * @param {number} size - File size in bytes
	 * @return {string} Size category
	 */
	const getFileSizeCategory = (size) => {
		if (size < 1 * 1024 * 1024) return 'very_small'
		if (size < 10 * 1024 * 1024) return 'small'
		if (size < 100 * 1024 * 1024) return 'medium'
		if (size < 500 * 1024 * 1024) return 'large'
		return 'very_large'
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

		return `${displayNumber(Math.round(size * 100) / 100)} ${units[unitIndex]}`
	}

	/**
	 * Get loading stage text
	 * @param {string} stage - Loading stage
	 * @return {string} Human-readable stage text
	 */
	const getStageText = (stage) => {
		const stageTexts = {
			[LOADING_STAGES.INITIALIZING]: t('threedviewer', 'Initializing…'),
			[LOADING_STAGES.DOWNLOADING]: t('threedviewer', 'Downloading…'),
			[LOADING_STAGES.DOWNLOADED]: t('threedviewer', 'Downloaded'),
			[LOADING_STAGES.PARSING]: t('threedviewer', 'Parsing…'),
			[LOADING_STAGES.PROCESSING]: t('threedviewer', 'Processing…'),
			[LOADING_STAGES.COMPLETE]: t('threedviewer', 'Complete'),
			[LOADING_STAGES.RETRYING]: t('threedviewer', 'Retrying…'),
			[LOADING_STAGES.ERROR]: t('threedviewer', 'Error'),
		}

		return stageTexts[stage] || stage
	}

	/**
	 * Format estimated time remaining in human-readable format
	 * @param {number} seconds - Time in seconds
	 * @return {string} Formatted time string
	 */
	const formatTimeRemaining = (seconds) => {
		if (!seconds || seconds <= 0) return null

		if (seconds < 60) {
			return `${Math.round(seconds)}s`
		} else if (seconds < 3600) {
			const minutes = Math.round(seconds / 60)
			return `${minutes}m`
		} else {
			const hours = Math.round(seconds / 3600)
			return `${hours}h`
		}
	}

	/**
	 * Format download speed in human-readable format
	 * @param {number} bytesPerSecond - Speed in bytes per second
	 * @return {string} Formatted speed string
	 */
	const formatSpeed = (bytesPerSecond) => {
		if (!bytesPerSecond || bytesPerSecond <= 0) return '0 B/s'

		const units = ['B/s', 'KB/s', 'MB/s', 'GB/s']
		let size = bytesPerSecond
		let unitIndex = 0

		while (size >= 1024 && unitIndex < units.length - 1) {
			size /= 1024
			unitIndex++
		}

		return `${displayNumber(Math.round(size * 100) / 100)} ${units[unitIndex]}`
	}

	/**
	 * Get enhanced progress information for UI display
	 * @return {object} Enhanced progress information
	 */
	const getEnhancedProgressInfo = () => {
		const current = progress.value
		return {
			percentage: current.percentage,
			loaded: formatFileSize(current.loaded),
			total: current.total > 0 ? formatFileSize(current.total) : 'Unknown',
			speed: formatSpeed(current.speed),
			timeRemaining: formatTimeRemaining(current.estimatedTimeRemaining),
			stage: getStageText(current.stage),
			message: current.message,
			elapsed: current.startTime ? Math.round((Date.now() - current.startTime) / 1000) : 0,
		}
	}

	/**
	 * Dispose of model loading resources
	 */
	const dispose = () => {
		// Cancel any ongoing load operations
		cancelLoad()

		// Clear the current model
		clearModel()

		// Clear error state
		clearError()

		// Reset loading state
		loading.value = false
		progress.value = { loaded: 0, total: 0, message: '' }
		retryCount.value = 0

		logger.info('useModelLoading', 'Model loading resources disposed')
	}

	return {
		// State (mutable refs - consumer can modify these)
		loading,
		progress,
		error,
		errorState,
		modelRoot,
		currentFileId,
		retryCount,
		maxRetries,
		hasDraco,
		hasKtx2,

		// Computed (already readonly by nature)
		isLoading,
		hasError,
		canRetry,
		progressPercentage,

		// Methods
		initDecoders,
		loadModel,
		loadModelFromFile,
		loadModelFromFileId,
		loadModelFromUrl,
		readFileAsArrayBuffer,
		updateProgress,
		handleLoadError,
		retryLoad,
		showsError,
		cancelLoad,
		clearError,
		clearModel,
		getFileSizeCategory,
		formatFileSize,
		getStageText,
		formatTimeRemaining,
		formatSpeed,
		getEnhancedProgressInfo,
		dispose,
	}
}
