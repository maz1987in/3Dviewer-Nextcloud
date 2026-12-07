/**
 * Slicer Integration composable for sending 3D models to slicer applications
 * Supports URL schemes and fallback STL downloads for popular 3D printing slicers
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { ref, readonly } from 'vue'
import { imagePath } from '@nextcloud/router'
import { logger } from '../utils/logger.js'

// Slicer configuration with URL schemes and metadata
// Generate slicer configs using Nextcloud's imagePath helper
// This ensures correct paths in all environments (local, production, subdirectory installations)
const SLICER_CONFIGS = [
	{
		id: 'prusaslicer',
		name: 'PrusaSlicer',
		icon: imagePath('threedviewer', 'slicers/prusaslicer.png'),
		urlScheme: 'prusaslicer',
		description: 'Open-source slicer from Prusa Research (the file is downloaded)',
		// full: opened by a link; download-only: the file is downloaded to open by hand.
		// Its link downloads only from printables.com, thingiverse.com and cults3d.com
		// (Downloader::start_download), so a Nextcloud link opens it to an error
		supportLevel: 'download-only',
		color: '#FA6831', // Prusa orange
	},
	{
		id: 'cura',
		name: 'UltiMaker Cura',
		icon: imagePath('threedviewer', 'slicers/cura.png'),
		urlScheme: 'cura',
		description: 'Popular open-source slicer (sent as STL)',
		supportLevel: 'full',
		// It names a download from `attachment; filename=`, but Nextcloud sends `filename*=`
		// first, so every download is saved as "download.stl" and read as an STL
		// (CuraApplication._openUrl)
		linkFormats: ['stl'],
		color: '#0E8EE9', // Cura blue
	},
	{
		id: 'bambu',
		name: 'BambuStudio',
		icon: imagePath('threedviewer', 'slicers/bambu.png'),
		urlScheme: 'bambustudio',
		description: 'Slicer for Bambu Lab printers (sent as 3MF)',
		supportLevel: 'full',
		color: '#00AE42', // Bambu green
		// The formats it opens from a link: its link import refuses anything else before
		// downloading (Plater::import_model_id)
		linkFormats: ['3mf'],
	},
	{
		id: 'orca',
		name: 'OrcaSlicer',
		icon: imagePath('threedviewer', 'slicers/orca.png'),
		urlScheme: 'orcaslicer',
		description: 'Fork of BambuStudio with advanced features',
		supportLevel: 'full',
		// What Plater::load_files opens from a download: no PLY
		linkFormats: ['stl', '3mf', 'obj', 'amf', 'gcode', 'g'],
		color: '#7B2CBF', // Orca purple
	},
	{
		id: 'simplify3d',
		name: 'Simplify3D',
		icon: imagePath('threedviewer', 'slicers/simplify3d.png'),
		urlScheme: 'simplify3d',
		description: 'Professional 3D printing software (the file is downloaded)',
		// It documents no link that opens a file
		supportLevel: 'download-only',
		color: '#E85D25', // Simplify3D orange-red
	},
	{
		id: 'eufystudio',
		name: 'Eufy Studio',
		icon: imagePath('threedviewer', 'slicers/eufystudio.png'),
		urlScheme: 'eufystudio',
		description: 'Slicer for Eufy 3D printers',
		supportLevel: 'full',
		// What Plater::priv::on_download_complete opens
		linkFormats: ['stl', '3mf', 'obj'],
		color: '#E91E63', // Eufy pink
	},
	/*
	{
		id: 'anycubicslicer',
		name: 'AnycubicSlicer',
		icon: imagePath('threedviewer', 'slicers/anycubicslicer.png'),
		urlScheme: 'anycubicslicer',
		description: 'Slicer for Anycubic 3D printers',
		supportLevel: 'full',
		color: '#FF6B00', // Anycubic orange
	},
	*/
]

/**
 * Whether the browser runs on macOS, where BambuStudio registers a link of its own.
 *
 * @return {boolean}
 */
function isMac() {
	const platform = navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || ''
	return /mac/i.test(platform)
}

/**
 * The link that opens a file in a slicer.
 *
 * BambuStudio reads a different link on each system (src/slic3r/GUI/GUI_App.cpp): on macOS
 * it registers only `bambustudioopen://`, followed by the encoded address; on Windows and
 * Linux it is started with `bambustudio://open?file=`. Either way it names the download by
 * what follows `&name=`, or else by the last part of the path, which for a Nextcloud share
 * is "download", and it opens nothing but a .3mf.
 *
 * @param {object} slicer - Its configuration from SLICER_CONFIGS
 * @param {string} fileUrl - Where the slicer downloads the file
 * @param {object} [options] - How to send it
 * @param {string} [options.filename] - The file's name, with its extension
 * @param {boolean} [options.mac] - Whether the browser runs on macOS
 * @return {string}
 */
export function slicerLink(slicer, fileUrl, { filename = '', mac = false } = {}) {
	const file = encodeURIComponent(fileUrl)
	switch (slicer.id) {
	case 'bambu': {
		const named = filename ? `${fileUrl}&name=${filename}` : fileUrl
		return mac
			? `bambustudioopen://${encodeURIComponent(named)}`
			: `${slicer.urlScheme}://open?file=${encodeURIComponent(named)}`
	}
	case 'simplify3d':
		return `${slicer.urlScheme}://import?file=${file}`
	case 'eufystudio': {
		let name = filename
		if (!name) {
			try {
				const parsed = new URL(fileUrl)
				name = parsed.searchParams.get('filename') || parsed.pathname.split('/').filter(Boolean).pop()
			} catch {
				name = fileUrl.split('/').pop()
			}
		}
		return `${slicer.urlScheme}://open/?file=${file}&name=${encodeURIComponent(name || 'model')}`
	}
	default:
		// PrusaSlicer, Cura, OrcaSlicer
		return `${slicer.urlScheme}://open?file=${file}`
	}
}

export function useSlicerIntegration() {
	// State
	const processing = ref(false)
	const lastUsedSlicer = ref(null)
	const error = ref(null)

	/**
	 * Get all available slicer configurations
	 * @return {Array} Array of slicer configurations
	 */
	const getSlicers = () => {
		return SLICER_CONFIGS
	}

	/**
	 * Get slicer configuration by ID
	 * @param {string} slicerId - Slicer ID
	 * @return {object | null} Slicer configuration or null
	 */
	const getSlicerById = (slicerId) => {
		return SLICER_CONFIGS.find(s => s.id === slicerId) || null
	}

	/**
	 * Load last used slicer from localStorage
	 */
	const loadLastUsedSlicer = () => {
		try {
			const saved = localStorage.getItem('3dviewer-last-slicer')
			if (saved) {
				const slicerId = JSON.parse(saved)
				const slicer = getSlicerById(slicerId)
				if (slicer) {
					lastUsedSlicer.value = slicerId
					logger.info('useSlicerIntegration', 'Loaded last used slicer', { slicerId })
				}
			}
		} catch (e) {
			logger.warn('useSlicerIntegration', 'Failed to load last used slicer', e)
		}
	}

	/**
	 * Save last used slicer to localStorage
	 * @param {string} slicerId - Slicer ID
	 */
	const saveLastUsedSlicer = (slicerId) => {
		try {
			localStorage.setItem('3dviewer-last-slicer', JSON.stringify(slicerId))
			lastUsedSlicer.value = slicerId
			logger.info('useSlicerIntegration', 'Saved last used slicer', { slicerId })
		} catch (e) {
			logger.warn('useSlicerIntegration', 'Failed to save last used slicer', e)
		}
	}

	/**
	 * Check if browser supports File System Access API
	 * @return {boolean} True if supported
	 */
	const supportsFileSystemAccess = () => {
		return 'showSaveFilePicker' in window
	}

	/**
	 * Check if browser supports custom URL schemes
	 * @return {boolean} True if supported
	 */
	const supportsUrlSchemes = () => {
		// Most modern browsers support custom URL schemes
		// However, they may show security prompts
		return true
	}

	/**
	 * Save blob to local file system using File System Access API
	 * @param {Blob} blob - File blob to save
	 * @param {string} suggestedName - Suggested filename
	 * @return {Promise<string|null>} File path or null if cancelled
	 */
	const saveToLocalFileSystem = async (blob, suggestedName) => {
		if (!supportsFileSystemAccess()) {
			logger.warn('useSlicerIntegration', 'File System Access API not supported')
			return null
		}

		try {
			// Show save file picker
			const handle = await window.showSaveFilePicker({
				suggestedName,
				types: [
					{
						description: 'STL Files',
						accept: {
							'application/octet-stream': ['.stl'],
						},
					},
				],
			})

			// Write the file
			const writable = await handle.createWritable()
			await writable.write(blob)
			await writable.close()

			// Get the file path (this varies by browser)
			// Note: For security, browsers don't expose full file paths
			// We can only get the file name, not the full path
			logger.info('useSlicerIntegration', 'File saved to local file system', { name: handle.name })

			// Return the file handle for later use
			return handle

		} catch (error) {
			if (error.name === 'AbortError') {
				logger.info('useSlicerIntegration', 'User cancelled file save')
				return null
			}
			logger.error('useSlicerIntegration', 'Failed to save to file system', error)
			throw error
		}
	}

	/**
	 * Attempt to open file in slicer using URL scheme
	 * @param {string} slicerId - Slicer ID
	 * @param {string} filePath - Path or URL to the STL file
	 * @param {string} [filename] - The file's name, with its extension
	 * @return {Promise<boolean>} True if successful, false if needs fallback
	 */
	const openInSlicer = async (slicerId, filePath, filename = '') => {
		const slicer = getSlicerById(slicerId)
		if (!slicer) {
			logger.error('useSlicerIntegration', 'Unknown slicer', { slicerId })
			return false
		}

		if (!supportsUrlSchemes() || slicer.supportLevel === 'download-only') {
			logger.info('useSlicerIntegration', 'URL schemes not supported, using download fallback')
			return false
		}

		processing.value = true
		error.value = null

		const url = slicerLink(slicer, filePath, { filename, mac: isMac() })

		logger.info('useSlicerIntegration', 'Attempting to open in slicer', { slicerId, url })

		// Try to open the URL scheme
		// Note: Modern browsers may block this or show a permission dialog
		try {
			// Set up timeout to detect if URL scheme failed
			let hasFocusLost = false

			const focusLostHandler = () => {
				hasFocusLost = true
				clearTimeout(schemeCheckTimeout)
			}

			window.addEventListener('blur', focusLostHandler, { once: true })

			// If window doesn't lose focus in 2 seconds, scheme likely failed
			const schemeCheckTimeout = setTimeout(() => {
				window.removeEventListener('blur', focusLostHandler)
				if (!hasFocusLost) {
					// URL scheme not registered - show error
					error.value = `${slicer.name} is not installed or registered on your system. Please install ${slicer.name} and try again, or use the download button to save the file manually.`
					processing.value = false
					logger.warn('useSlicerIntegration', 'URL scheme not registered', { slicerId, slicer: slicer.name })
				}
			}, 2000)

			window.location.href = url

			// Save as last used slicer (only if it might have worked)
			setTimeout(() => {
				if (hasFocusLost) {
					saveLastUsedSlicer(slicerId)
				}
			}, 100)

			processing.value = false
			return true
		} catch (e) {
			logger.error('useSlicerIntegration', 'Failed to open URL scheme', e)
			error.value = t('threedviewer', 'Failed to open {slicer}: {error}', { slicer: slicer.name, error: e.message }, undefined, { escape: false, sanitize: false })
			processing.value = false
			return false
		}
	}

	/**
	 * Create a temporary blob URL for the STL file
	 * @param {Blob} blob - STL file blob
	 * @return {string} Blob URL
	 */
	const createBlobUrl = (blob) => {
		return URL.createObjectURL(blob)
	}

	/**
	 * Revoke a blob URL to free memory
	 * @param {string} url - Blob URL to revoke
	 */
	const revokeBlobUrl = (url) => {
		try {
			URL.revokeObjectURL(url)
		} catch (e) {
			logger.warn('useSlicerIntegration', 'Failed to revoke blob URL', e)
		}
	}

	/**
	 * Clear error state
	 */
	const clearError = () => {
		error.value = null
	}

	/**
	 * Reset state
	 */
	const reset = () => {
		processing.value = false
		error.value = null
	}

	// Load last used slicer on initialization
	loadLastUsedSlicer()

	return {
		// State (readonly)
		processing: readonly(processing),
		lastUsedSlicer: readonly(lastUsedSlicer),
		error: readonly(error),

		// Methods
		getSlicers,
		getSlicerById,
		supportsFileSystemAccess,
		supportsUrlSchemes,
		saveToLocalFileSystem,
		openInSlicer,
		createBlobUrl,
		revokeBlobUrl,
		saveLastUsedSlicer,
		clearError,
		reset,
	}
}
