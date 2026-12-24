<template>
	<!--
		Teleported: Nextcloud gives `#content-vue` a backdrop-filter, which makes it the
		containing block for every fixed-position descendant — so a backdrop written
		`position: fixed; inset: 0` inside the app covered the app content and left the
		navigation and the page header lit, with the dialog centred on what was left. No
		z-index reaches that; the element has to be outside the box to be fixed to the page.
	-->
	<Teleport to="body">
		<div v-if="isOpen" class="slicer-modal-backdrop" @click="handleBackdropClick">
			<div ref="modalRef"
				class="slicer-modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="slicer-modal-title"
				tabindex="-1"
				@click.stop>
				<!-- Modal Header -->
				<div class="modal-header">
					<h2 id="slicer-modal-title" class="modal-title">
						{{ t('threedviewer', 'Send to Slicer') }}
					</h2>
					<button class="tdv-btn tdv-btn--icon close-btn"
						:aria-label="t('threedviewer', 'Close')"
						:title="t('threedviewer', 'Close')"
						@click="closeModal">
						<ViewerIcon name="close" :size="18" />
					</button>
				</div>

				<!-- Modal Content -->
				<div class="modal-content">
					<p class="modal-description">
						{{ t('threedviewer', 'Send your model to a slicer. Formats you mark as passthrough are sent as-is when the slicer opens them; everything else is converted.') }}
					</p>

					<!--
						Offered for a file that would go as it is, but was turned or scaled here: a
						copy as placed leaves things out that the file holds, so neither goes unsaid
					-->
					<div v-if="!exporting && offersOriginal" class="placing">
						<div class="format-selector">
							<span id="slicer-placing-label" class="format-label">{{ t('threedviewer', 'Send') }}</span>
							<div class="format-buttons"
								role="group"
								aria-labelledby="slicer-placing-label"
								aria-describedby="slicer-placing-note">
								<button v-for="original in [false, true]"
									:key="String(original)"
									class="format-btn"
									:class="{ active: sendOriginal === original }"
									:aria-pressed="sendOriginal === original"
									@click="sendOriginal = original">
									{{ original ? t('threedviewer', 'The original file') : t('threedviewer', 'As placed here') }}
								</button>
							</div>
						</div>
						<p id="slicer-placing-note" class="placing-note">
							{{ t('threedviewer', 'The model is placed differently here than in its file. A copy as placed leaves out the colours and print settings the file may hold.') }}
						</p>
					</div>

					<!-- Export Format Selector -->
					<!--
						One row, per the sheet. The label was a `<label>` with no `for`, stacked
						above the control: it named nothing, so the segmented buttons were three
						unrelated toggles as far as a screen reader was concerned. A labelled group
						with a pressed state says what the sighted layout already says.
					-->
					<div v-if="!exporting && !isPassthrough" class="format-selector">
						<span id="slicer-format-label" class="format-label">{{ t('threedviewer', 'Format') }}</span>
						<div class="format-buttons" role="group" aria-labelledby="slicer-format-label">
							<button v-for="fmt in formats"
								:key="fmt"
								class="format-btn"
								:class="{ active: selectedFormat === fmt }"
								:aria-pressed="selectedFormat === fmt"
								@click="selectedFormat = fmt">
								{{ fmt.toUpperCase() }}
							</button>
						</div>
					</div>

					<!-- Loading State -->
					<div v-if="exporting" class="loading-state">
						<div class="spinner" />
						<p>{{ exportMessage }}</p>
						<!-- Upload progress bar -->
						<div v-if="uploadProgress > 0" class="upload-progress">
							<div class="progress-bar-track">
								<div class="progress-bar-fill" :style="{ width: uploadProgress + '%' }" />
							</div>
							<span class="progress-text">{{ uploadProgress }}%</span>
						</div>
					</div>

					<!-- Error State -->
					<div v-if="errorMessage" class="error-state">
						<ViewerIcon class="error-icon" name="alert" :size="20" />
						<p>{{ errorMessage }}</p>
						<button class="retry-btn" @click="clearError">
							{{ t('threedviewer', 'Dismiss') }}
						</button>
					</div>

					<!-- Slicer Grid -->
					<div v-if="!exporting" class="slicer-grid">
						<div v-for="slicer in slicers"
							:key="slicer.id"
							class="tdv-dialog-row slicer-card"
							:class="{ 'last-used': slicer.id === lastUsedSlicer }"
							:style="{ '--slicer-color': slicer.color }">
							<div class="slicer-icon">
								<img :src="slicer.icon"
									:alt="slicer.name"
									@error="handleImageError">
							</div>
							<div class="slicer-info">
								<h3 class="slicer-name">
									{{ slicer.name }}
									<span v-if="slicer.id === lastUsedSlicer" class="last-used-badge">
										{{ t('threedviewer', 'Last used') }}
									</span>
								</h3>
								<p class="slicer-description">
									{{ slicer.description }}
								</p>
							</div>
							<div class="slicer-actions">
								<!--
									"Open", not "Open in PrusaSlicer": the row names the slicer two
									inches to the left, and four buttons whose width is set by the
									length of a brand name make a ragged column of the one thing every
									row has in common. The accessible name keeps the slicer, since
									nothing places it next to the button for a screen reader.
								-->
								<!-- A slicer no link opens from Nextcloud is given the file to open by hand -->
								<button v-if="slicer.supportLevel === 'download-only'"
									class="slicer-btn primary"
									:disabled="!modelObject"
									:aria-label="t('threedviewer', 'Download for {name}', { name: slicer.name })"
									:title="t('threedviewer', 'Download the file to open in {name}', { name: slicer.name })"
									@click="handleOpenInSlicer(slicer.id)">
									{{ t('threedviewer', 'Download') }}
								</button>
								<button v-else
									class="slicer-btn primary"
									:disabled="!modelObject"
									:aria-label="t('threedviewer', 'Open in {name}', { name: slicer.name })"
									:title="t('threedviewer', 'Open directly in {name}', { name: slicer.name })"
									@click="handleOpenInSlicer(slicer.id)">
									{{ t('threedviewer', 'Open') }}
								</button>
							</div>
						</div>
					</div>

					<!-- Share link copy -->
					<div v-if="lastShareUrl" class="share-link-row">
						<input type="text"
							:value="lastShareUrl"
							readonly
							:aria-label="t('threedviewer', 'Share link')"
							class="share-link-input"
							@focus="$event.target.select()"
							@copy="keepLink">
						<button class="copy-btn"
							:aria-label="t('threedviewer', 'Copy link')"
							:title="t('threedviewer', 'Copy link')"
							@click="copyShareLink">
							<ViewerIcon :name="copied ? 'check' : 'copy'" :size="16" />
						</button>
					</div>

					<!-- Info Footer -->
					<div v-if="!exporting" class="modal-info">
						<p class="info-text">
							<ViewerIcon class="info-icon" name="hint" :size="18" />
							<strong>{{ t('threedviewer', 'Tip:') }}</strong> {{ t('threedviewer', 'The app creates a temporary Nextcloud share link that works with slicer applications. The link works for one hour, or for 24 hours if you copy it.') }}
						</p>
					</div>
				</div>
			</div>
		</div>
	</Teleport>
</template>

<script>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick, toRaw } from 'vue'
import ViewerIcon from './ViewerIcon.vue'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { generateUrl } from '@nextcloud/router'
import { showWarning } from '@nextcloud/dialogs'
import { useSlicerIntegration } from '../composables/useSlicerIntegration.js'
import { useFocusTrap } from '../composables/useFocusTrap.js'
import { logger } from '../utils/logger.js'
import { displayNumber } from '../utils/displayNumber.js'
import { uploadTempFile, deleteTempFile } from '../utils/slicerApi.js'
import { holdsDrafting } from '../drawings/drawing.js'
import { tempFiles } from '../utils/tempFiles.js'
import { withOwnTransforms, MOVED_BY } from '../utils/viewerTransforms.js'
import { parseInMillimetres, sendsFileAsIs, sendFormat, hasSurface, sentName, placedOtherwise } from '../utils/slicerExport.js'

export default {
	name: 'SlicerModal',

	components: {
		ViewerIcon,
	},

	props: {
		isOpen: {
			type: Boolean,
			default: false,
		},
		modelObject: {
			type: Object,
			default: null,
		},
		modelName: {
			type: String,
			default: 'model',
		},
		fileId: {
			type: [Number, String],
			default: null,
		},
		filename: {
			type: String,
			default: null,
		},
		passthroughFormats: {
			type: Array,
			default: () => [],
		},
		exportFormat: {
			type: String,
			default: 'stl',
			validator: (value) => ['stl', 'obj', 'ply'].includes(value),
		},
		// Millimetres per scene unit of the open model (utils/sourceUnits.js): the copy
		// is written in millimetres, which is what a slicer reads it as
		millimetresPerUnit: {
			type: Number,
			default: 1,
		},
		// Whether a unit was chosen for the file in the viewer (it records none)
		unitChosen: {
			type: Boolean,
			default: false,
		},
		// Send only the parts showing (the tools panel's "Only the parts showing"): a copy
		// is always written, as the file holds every part
		shownOnly: {
			type: Boolean,
			default: false,
		},

		// Send only these parts (the tools panel's "Only the parts chosen"), as chosen when
		// the dialog opened; null for every part. A copy is always written, as for shownOnly
		chosenParts: {
			type: Array,
			default: null,
		},
		// Sets Exploded view and the Parts panel aside for a write that spans `await`s
		// (the viewer's holdModelForSlicer); returns what puts them back
		holdModel: {
			type: Function,
			default: () => () => {},
		},

		// Which way is up in the copy, as chosen in Print check: 'y', turned to the slicer's
		// Z up, or 'z', written as it is
		exportUp: {
			type: String,
			default: 'y',
		},
	},

	emits: ['close', 'success', 'error'],

	setup(props, { emit }) {
		// Composables
		const slicerIntegration = useSlicerIntegration()
		const modalRef = ref(null)
		const focusTrap = useFocusTrap(modalRef)

		// Local state
		const exporting = ref(false)
		// Counts sends and closes: a send whose number is no longer this one is stale
		let sendAttempt = 0
		const exportMessage = ref('')
		const errorMessage = ref(null)
		const tempBlobUrl = ref(null)
		const uploadProgress = ref(0)
		const selectedFormat = ref(props.exportFormat || 'stl')
		const lastShareUrl = ref(null)
		// The id of the file that link is for
		let lastFileId = null
		const uploaded = tempFiles({
			remove: (id) => {
				// A link to nothing is not left to copy
				if (id === lastFileId) {
					lastShareUrl.value = null
				}
				deleteTempFile(id)
					.catch(err => logger.warn('SlicerModal', 'Auto-cleanup failed', err))
			},
		})
		const copied = ref(false)
		const sourceExtension = computed(() => {
			if (!props.filename) return ''
			const parts = props.filename.split('.')
			return parts.length > 1 ? parts.pop().toLowerCase() : ''
		})

		// Get slicers from composable, with last used on top
		const slicers = computed(() => {
			const allSlicers = slicerIntegration.getSlicers()
			const lastUsed = slicerIntegration.lastUsedSlicer.value

			if (!lastUsed) {
				return allSlicers
			}

			// Sort to put last used slicer first
			return [...allSlicers].sort((a, b) => {
				if (a.id === lastUsed) return -1
				if (b.id === lastUsed) return 1
				return 0
			})
		})
		const lastUsedSlicer = computed(() => slicerIntegration.lastUsedSlicer.value)

		// Whether the model is placed otherwise here than its file has it, as the dialog opened
		const placedHere = ref(false)
		// Whether the file is sent as it is all the same
		const sendOriginal = ref(false)
		const goesAsIs = (moved) => sendsFileAsIs({
			extension: sourceExtension.value,
			passthroughFormats: props.passthroughFormats,
			fileId: props.fileId,
			unitChosen: props.unitChosen,
			millimetresPerUnit: props.millimetresPerUnit,
			shownOnly: props.shownOnly,
			chosen: props.chosenParts,
			moved,
		})
		// Whether there is a choice: its file would go as it is, were it not for the placing
		const offersOriginal = computed(() => placedHere.value && goesAsIs(false) && !goesAsIs(true))
		// Whether current file is a passthrough format (no conversion needed)
		const isPassthrough = computed(() => goesAsIs(placedHere.value && !sendOriginal.value))
		// A 3MF sent as placed stays a 3MF unless another is picked: it keeps its parts
		const formats = computed(() => (offersOriginal.value && sourceExtension.value === '3mf' ? ['3mf', 'stl', 'obj', 'ply'] : ['stl', 'obj', 'ply']))
		const noteHowPlaced = () => {
			placedHere.value = placedOtherwise(toRaw(props.modelObject), { extension: sourceExtension.value, up: props.exportUp })
			sendOriginal.value = false
			if (formats.value.includes('3mf')) {
				selectedFormat.value = '3mf'
			} else if (selectedFormat.value === '3mf') {
				selectedFormat.value = props.exportFormat
			}
		}
		if (props.isOpen) {
			noteHowPlaced()
		}

		/**
		 * Close the modal
		 */
		const closeModal = () => {
			// Clean up any temporary blob URLs
			if (tempBlobUrl.value) {
				slicerIntegration.revokeBlobUrl(tempBlobUrl.value)
				tempBlobUrl.value = null
			}
			emit('close')
		}

		/**
		 * Handle backdrop click (close modal)
		 */
		const handleBackdropClick = () => {
			if (!exporting.value) {
				closeModal()
			}
		}

		/**
		 * Handle image load error (fallback to text)
		 * @param event
		 */
		const handleImageError = (event) => {
			// On error, replace with a simple colored circle
			event.target.style.display = 'none'
			const fallback = document.createElement('div')
			fallback.className = 'slicer-icon-fallback'
			fallback.textContent = '?'
			event.target.parentElement.appendChild(fallback)
		}

		/**
		 * Handle ESC key to close modal
		 * @param event
		 */
		const handleKeyPress = (event) => {
			if (event.key === 'Escape' && props.isOpen && !exporting.value) {
				closeModal()
			}
		}

		/**
		 * Export model in specified format and return blob
		 * @param {string} format - Export format ('stl', 'obj', 'ply' or '3mf')
		 * @return {Promise<Blob>} Exported blob
		 */
		// What leaves out the parts not showing or not chosen, and the text, dimensions and points
		// in a DXF, which are nothing to print; loaded only when some are to be
		const loadShown = async () => (props.shownOnly || props.chosenParts || holdsDrafting(props.modelObject)
			// The model's own nodes, not proxies of them, which would match none of it
			? (await import('../utils/shownForExport.js')).exportScope({ shown: props.shownOnly, chosen: props.chosenParts && toRaw(props.chosenParts).map((node) => toRaw(node)), drafting: false })
			: null)

		// Writes the model as it is to be sent: as placed here or, for a slicer that does not
		// open the original file asked for, a copy standing as that file does
		const asSent = (fn) => (offersOriginal.value && sendOriginal.value
			? withOwnTransforms(toRaw(props.modelObject), fn, { movedBy: [MOVED_BY.gizmo] })
			: fn())
		const upSent = () => (offersOriginal.value && sendOriginal.value ? 'y' : props.exportUp)

		const exportModel = async (format = 'stl') => {
			if (!props.modelObject) {
				throw new Error('No model object provided')
			}

			exporting.value = true
			errorMessage.value = null
			const formatUpper = format.toUpperCase()
			exportMessage.value = t('threedviewer', 'Exporting model to {format}...', { format: formatUpper })

			try {
				let exportedBlob
				const shown = await loadShown()

				if (format === 'stl') {
					const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js')
					const exporter = new STLExporter()
					exportMessage.value = t('threedviewer', 'Converting to STL format...')
					await new Promise(resolve => setTimeout(resolve, 100))
					const result = asSent(() => parseInMillimetres(props.modelObject, props.millimetresPerUnit, (model) => exporter.parse(model, { binary: true }), { shown, up: upSent() }))
					exportMessage.value = t('threedviewer', 'Creating file...')
					await new Promise(resolve => setTimeout(resolve, 100))
					// Match useExport.js: STL is a first-class format with a registered MIME.
					exportedBlob = new Blob([result], { type: 'model/stl' })
				} else if (format === 'obj') {
					const { OBJExporter } = await import('three/examples/jsm/exporters/OBJExporter.js')
					const exporter = new OBJExporter()
					exportMessage.value = t('threedviewer', 'Converting to OBJ format...')
					await new Promise(resolve => setTimeout(resolve, 100))
					const result = asSent(() => parseInMillimetres(props.modelObject, props.millimetresPerUnit, (model) => exporter.parse(model), { shown, up: upSent() }))
					exportMessage.value = t('threedviewer', 'Creating file...')
					await new Promise(resolve => setTimeout(resolve, 100))
					exportedBlob = new Blob([result], { type: 'model/obj' })
				} else if (format === 'ply') {
					const { PLYExporter } = await import('three/examples/jsm/exporters/PLYExporter.js')
					const exporter = new PLYExporter()
					exportMessage.value = t('threedviewer', 'Converting to PLY format...')
					await new Promise(resolve => setTimeout(resolve, 100))
					// parse(object, onDone, options): passed second, the options were ignored
					const result = asSent(() => parseInMillimetres(props.modelObject, props.millimetresPerUnit, (model) => exporter.parse(model, null, { binary: true, littleEndian: true }), { shown, up: upSent() }))
					exportMessage.value = t('threedviewer', 'Creating file...')
					await new Promise(resolve => setTimeout(resolve, 100))
					exportedBlob = new Blob([result], { type: 'application/octet-stream' })
				} else if (format === '3mf') {
					exportMessage.value = t('threedviewer', 'Converting to 3MF format…')
					const { build3MF } = await import('../utils/threeMFWriter.js')
					// Written in millimetres, as the other formats; null when there is no mesh to write
					const scope = (fn) => (shown ? shown.withShownOnly(props.modelObject, fn) : asSent(fn))
					// Its parts together and every part in it, as the other formats are written
					// (withExportState): the 3MF is written across `await`s
					const release = props.holdModel({ shownOnly: props.shownOnly })
					let result
					try {
						result = await build3MF(props.modelObject, { millimetresPerUnit: props.millimetresPerUnit, scope, up: upSent() })
					} finally {
						release()
					}
					if (!result) {
						throw new Error(t('threedviewer', 'This model has no surface to write to a 3MF file'))
					}
					exportedBlob = new Blob([result], { type: 'model/3mf' })
				} else {
					throw new Error(`Unsupported export format: ${format}`)
				}

				logger.info('SlicerModal', `${formatUpper} export complete`, {
					format,
					size: exportedBlob.size,
					sizeMB: (exportedBlob.size / 1024 / 1024).toFixed(2),
				})

				return exportedBlob
			} catch (error) {
				logger.error('SlicerModal', `Failed to export ${formatUpper}`, error)
				throw error
			}
		}

		/**
		 * Fetch the original file via backend (avoids STL reconversion for slicer-native formats).
		 */
		const fetchOriginalFile = async () => {
			if (!props.fileId) {
				throw new Error('No file ID available to fetch original file')
			}

			exporting.value = true
			errorMessage.value = null
			exportMessage.value = t('threedviewer', 'Preparing original file...')

			const response = await fetch(generateUrl(`/apps/threedviewer/api/file/${props.fileId}`), {
				method: 'GET',
				credentials: 'include',
			})

			if (!response.ok) {
				throw new Error(`Failed to fetch original file (HTTP ${response.status})`)
			}

			exportMessage.value = t('threedviewer', 'Reading file...')
			const blob = await response.blob()
			return blob
		}

		// The link shown was copied, so its file stays for as long as the dialog says
		const keepLink = () => uploaded.keep(lastFileId)

		/**
		 * Copy last share link to clipboard
		 */
		const copyShareLink = async () => {
			if (!lastShareUrl.value) return
			keepLink()
			try {
				await navigator.clipboard.writeText(lastShareUrl.value)
			} catch {
				const input = document.querySelector('.share-link-input')
				if (input) { input.select(); document.execCommand('copy') }
			}
			copied.value = true
			setTimeout(() => { copied.value = false }, 2000)
		}

		/**
		 * Save a file through the browser.
		 *
		 * @param {Blob} blob - The file
		 * @param {string} filename - Its name
		 */
		const downloadBlob = (blob, filename) => {
			const url = URL.createObjectURL(blob)
			const link = document.createElement('a')
			link.href = url
			link.download = filename
			link.style.display = 'none'
			document.body.appendChild(link)
			link.click()
			setTimeout(() => {
				document.body.removeChild(link)
				URL.revokeObjectURL(url)
			}, 100)
		}

		/**
		 * Handle opening model in slicer
		 * @param {string} slicerId - Slicer ID
		 */
		const handleOpenInSlicer = async (slicerId) => {
			// Closing the dialog, or another send, makes this one stale: from then on it
			// changes nothing the person sees, so a dialog opened since is left alone
			const attempt = ++sendAttempt
			const stale = () => attempt !== sendAttempt
			try {
				const slicer = slicerIntegration.getSlicerById(slicerId)

				exportMessage.value = t('threedviewer', 'Preparing file for {name}...', { name: slicer.name })
				uploadProgress.value = 0
				lastShareUrl.value = null
				copied.value = false

				let blob
				// A slicer that opens only some formats from a link (BambuStudio: 3MF) gets one of them
				const { format: fmt, asIs } = sendFormat({
					linkFormats: slicer.linkFormats,
					selected: selectedFormat.value,
					extension: sourceExtension.value,
					asIs: isPassthrough.value,
				})
				let filename = `${props.modelName}_for_${slicer.name.replace(/\s+/g, '_')}.${fmt}`

				if (asIs) {
					blob = await fetchOriginalFile()
					filename = sentName(props.filename || filename)
				} else {
					// G-code is lines, and a point cloud has no faces: either would be an empty file
					const shown = await loadShown()
					if (!hasSurface(props.modelObject, { shown })) {
						throw new Error(isPassthrough.value
							? t('threedviewer', '{name} cannot open a {format} file from a link, and this model has no surface to convert', { name: slicer.name, format: sourceExtension.value.toUpperCase() })
							: t('threedviewer', 'This model has no surface to write to a {format} file', { format: fmt.toUpperCase() }))
					}
					blob = await exportModel(fmt)
				}
				if (stale()) {
					return
				}

				// Downloads the file for the person to open by hand, saying why
				const handOver = async (message) => {
					exporting.value = true
					downloadBlob(blob, filename)
					slicerIntegration.saveLastUsedSlicer(slicerId)
					exportMessage.value = message
					logger.info('SlicerModal', 'Downloaded, to open by hand', { slicerId, filename })
					await new Promise(resolve => setTimeout(resolve, 3500))
					if (stale()) {
						return
					}
					emit('success', { slicerId, method: 'download' })
					exporting.value = false
				}

				if (slicer.supportLevel === 'download-only') {
					await handOver(t('threedviewer', '{name} cannot open a file from a Nextcloud link, so it was downloaded. Open it in {name}.', { name: slicer.name }))
					return
				}

				// Check size before uploading
				const sizeMB = blob.size / 1024 / 1024
				if (sizeMB > 50) {
					await handOver(t('threedviewer', 'Too large to send by link, so it was downloaded. Open it in {name}.', { name: slicer.name }))
					return
				}

				exportMessage.value = sizeMB > 5
					? t('threedviewer', 'Uploading {size}MB...', { size: displayNumber(sizeMB.toFixed(1)) })
					: t('threedviewer', 'Creating temporary share link...')

				try {
					const data = await uploadTempFile(filename, blob, (percent) => { uploadProgress.value = percent })

					if (!data.success || !data.downloadUrl) {
						throw new Error('Server did not return download URL')
					}

					// Removed later, whatever becomes of this send
					uploaded.add(data.fileId)
					// Closed before the link came: the slicer is not opened
					if (stale()) {
						return
					}

					lastShareUrl.value = data.downloadUrl
					lastFileId = data.fileId

					logger.info('SlicerModal', 'Got public share URL', {
						url: data.downloadUrl,
						token: data.shareToken,
						expiresAt: data.expiresAt,
					})

					exportMessage.value = t('threedviewer', 'Opening in {name}...', { name: slicer.name })

					// Try to open in slicer with public Nextcloud URL
					// This will trigger the URL scheme and set up error detection
					slicerIntegration.openInSlicer(slicerId, data.downloadUrl, data.filename || filename)

					// Wait for the error detection timeout (2 seconds in useSlicerIntegration)
					await new Promise(resolve => setTimeout(resolve, 2500))
					if (stale()) {
						return
					}

					// Check if there was an error (scheme not registered)
					if (slicerIntegration.error.value) {
						logger.info('SlicerModal', 'Detected slicer not installed, showing notification', {
							slicerId,
							hasError: !!slicerIntegration.error.value,
							error: slicerIntegration.error.value,
						})

						// Show error message to user with notification
						showWarning(
							t('threedviewer', '{name} is not installed on your system. Downloading the file instead...', { name: slicer.name }),
							{ timeout: 8000 },
						)

						exportMessage.value = t('threedviewer', '{name} not found - downloading file...', { name: slicer.name })

						// Wait a bit then offer download
						await new Promise(resolve => setTimeout(resolve, 500))
						if (stale()) {
							return
						}

						// Auto-download as fallback
						window.open(data.downloadUrl, '_blank')
						logger.warn('SlicerModal', 'Slicer not installed, downloading file', { slicerId })

						await new Promise(resolve => setTimeout(resolve, 2000))
						if (stale()) {
							return
						}
						exporting.value = false

						// Clear error for next attempt
						slicerIntegration.clearError()
						return
					}

					// If no error, slicer opened successfully
					const success = true

					if (success) {
						exportMessage.value = t('threedviewer', 'Opened in {name}!', { name: slicer.name })
						logger.info('SlicerModal', 'Slicer launched with URL', { slicerId })
					} else {
						exportMessage.value = t('threedviewer', 'Opening download link...', { name: slicer.name })
						// Fallback: Open in browser tab
						window.open(data.downloadUrl, '_blank')
						logger.info('SlicerModal', 'Opened in browser (URL scheme not supported)', { slicerId })
					}

					await new Promise(resolve => setTimeout(resolve, 2000))
					if (stale()) {
						return
					}

					emit('success', { slicerId, method: success ? 'url-scheme' : 'download', shareToken: data.shareToken })
					exporting.value = false

				} catch (serverError) {
					// Server approach failed, fallback to direct download
					logger.warn('SlicerModal', 'Server upload failed, using direct download', serverError)

					if (stale()) {
						return
					}
					exportMessage.value = t('threedviewer', 'Downloading file...')
					await new Promise(resolve => setTimeout(resolve, 200))
					if (stale()) {
						return
					}

					downloadBlob(blob, filename)

					slicerIntegration.saveLastUsedSlicer(slicerId)

					exportMessage.value = t('threedviewer', 'Downloaded! Open the file in {name}', { name: slicer.name })
					await new Promise(resolve => setTimeout(resolve, 2500))
					if (stale()) {
						return
					}

					emit('success', { slicerId, method: 'download' })
					exporting.value = false

					logger.info('SlicerModal', 'STL downloaded to browser (fallback)', { slicerId, filename })
				}
			} catch (error) {
				logger.error('SlicerModal', 'Failed to open in slicer', error)
				if (stale()) {
					return
				}
				errorMessage.value = t('threedviewer', 'Failed to prepare file: {error}', { error: error.message })
				exporting.value = false
				emit('error', error)
			}
		}

		/**
		 * Clear error message
		 */
		const clearError = () => {
			errorMessage.value = null
		}

		// Watch for modal open/close: activate focus trap on open, deactivate on close.
		// Trap is installed after nextTick so v-if has rendered the modal element.
		watch(() => props.isOpen, (isOpen) => {
			if (isOpen) {
				noteHowPlaced()
				nextTick(() => focusTrap.activate())
			} else {
				// A send under way changes nothing from here on
				sendAttempt++
				focusTrap.deactivate()
				exporting.value = false
				errorMessage.value = null
				exportMessage.value = ''
				uploadProgress.value = 0
				lastShareUrl.value = null
				copied.value = false
			}
		})

		// Keyboard event listeners
		onMounted(() => {
			window.addEventListener('keydown', handleKeyPress)
			// If the modal is mounted already open (e.g. test harness), activate now.
			if (props.isOpen) {
				nextTick(() => focusTrap.activate())
			}
		})

		onBeforeUnmount(() => {
			window.removeEventListener('keydown', handleKeyPress)
			focusTrap.deactivate()
			// Cleanup blob URL
			if (tempBlobUrl.value) {
				slicerIntegration.revokeBlobUrl(tempBlobUrl.value)
			}
		})

		return {
			t,
			modalRef,
			slicers,
			lastUsedSlicer,
			exporting,
			exportMessage,
			errorMessage,
			uploadProgress,
			selectedFormat,
			lastShareUrl,
			copied,
			isPassthrough,
			offersOriginal,
			sendOriginal,
			formats,
			closeModal,
			handleBackdropClick,
			handleImageError,
			handleOpenInSlicer,
			clearError,
			copyShareLink,
			keepLink,
		}
	},
}
</script>

<style scoped>
/* Modal Backdrop */
.slicer-modal-backdrop {
	position: fixed;
	inset: 0;
	z-index: 10000;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 20px;

	/* The sheet dims to 35%, not 60%: the dialog is a step in a task, and the model
	   behind it is the thing the task is about. */
	background: rgb(0 0 0 / 35%);
	backdrop-filter: blur(4px);
	animation: fadeIn 0.2s ease;
}

@keyframes fadeIn {
	from {
		opacity: 0;
	}

	to {
		opacity: 1;
	}
}

/* Modal Container */

.slicer-modal {
	display: flex;
	flex-direction: column;
	width: 100%;
	max-width: 560px;
	max-height: 90vh;
	border-radius: var(--tdv-radius-dialog);
	background: var(--tdv-color-surface);

	/* Set here as well as on the individual lines: a surface that states its background and
	   not its foreground leaves anything without a colour of its own inheriting the page's,
	   which on a light instance is near-black — and this dialog's background is near-black
	   on the dark theme. */
	color: var(--tdv-color-text);
	box-shadow: var(--tdv-shadow-dialog);
	animation: slideUp 0.3s ease;
}

@keyframes slideUp {
	from {
		transform: translateY(20px);
		opacity: 0;
	}

	to {
		transform: translateY(0);
		opacity: 1;
	}
}

/* Modal Header */
.modal-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 20px 16px 16px 24px;
}

.modal-title {
	margin: 0;
	font-size: var(--tdv-font-size-heading);
	font-weight: var(--tdv-font-weight-bold);
	color: var(--tdv-color-text);
}

.close-btn.close-btn {
	color: var(--tdv-color-text-secondary);
	transition: background 0.2s ease;
}

.close-btn.close-btn:hover {
	background: var(--tdv-color-hover-bg);
}

.close-btn.close-btn .icon {
	display: block;
}

/* Modal Content */
.modal-content {
	flex: 1;
	overflow: auto;
	padding: 0 24px 20px;
}

.modal-description {
	margin-bottom: 20px;
	color: var(--tdv-color-text-secondary);
	font-size: 14px;
	line-height: 1.5;
}

/* Loading State */
.loading-state {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	padding: 60px 20px;
	text-align: center;
}

.spinner {
	width: 48px;
	height: 48px;
	border: 4px solid var(--tdv-color-border);
	border-top-color: var(--tdv-color-primary);
	border-radius: 50%;
	animation: spin 0.8s linear infinite;
	margin-bottom: 16px;
}

@keyframes spin {
	to {
		transform: rotate(360deg);
	}
}

.loading-state p {
	margin: 0;
	color: var(--tdv-color-text);
	font-size: 14px;
}

/* Error State */
.error-state {
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 40px 20px;
	background: rgb(220, 53, 69, 0.1);
	border-radius: 8px;
	margin-bottom: 20px;
}

.error-icon {
	font-size: 48px;
	margin-bottom: 12px;
}

.error-state p {
	margin: 0 0 16px;
	color: var(--tdv-color-error);
	font-size: 14px;
	text-align: center;
}

.retry-btn.retry-btn {
	padding: 8px 16px;
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
	border: none;
	border-radius: 6px;
	cursor: pointer;
	font-size: 14px;
	font-weight: 500;
	transition: background 0.2s ease;
}

.retry-btn.retry-btn:hover {
	background: var(--tdv-color-primary-hover);
}

/* Format Selector */
.format-selector {
	display: flex;
	gap: 10px;
	align-items: center;
	margin-bottom: 16px;
}

.format-label {
	font-size: var(--tdv-font-size-secondary);
	font-weight: var(--tdv-font-weight-medium);
	color: var(--tdv-color-text-secondary);
}

.format-buttons {
	display: inline-flex;
	overflow: hidden;
	border: 2px solid var(--tdv-color-primary);
	border-radius: 20px;
}

.placing .format-selector {
	margin-bottom: 8px;
}

.placing-note {
	margin: 0 0 16px;
	font-size: 13px;
	line-height: 1.5;
	color: var(--tdv-color-text-secondary);
}

/*
 * Doubled class, for the same reason the design system's button primitive is.
 *
 * Nextcloud's server stylesheet reaches every button on the page through
 * `button:not(.button-vue, [class^="vs__"])`, which scores (0,1,1) and beats a single
 * class. Two of the things it sets are a border radius and `margin: 3px` on three sides,
 * and inside a segmented control those turn one control into three rounded chips floating
 * in their own track — a 5px gap above and below the selected segment where the mockup has
 * none. Its hover rule wins the same way, so the states are doubled too.
 *
 * The track's `overflow: hidden` and its radius are what shape the ends, so the segments
 * themselves are square.
 */
.format-btn.format-btn {
	height: 36px;
	margin: 0;
	padding: 0 20px;
	border: none;
	border-radius: 0;
	background: transparent;
	font-family: inherit;
	font-size: var(--tdv-font-size-secondary);
	font-weight: var(--tdv-font-weight-medium);
	color: var(--tdv-color-primary-text);
	cursor: pointer;
	transition: background 0.15s ease;
}

.format-btn.format-btn:hover,
.format-btn.format-btn:focus,
.format-btn.format-btn:focus-visible {
	background: var(--tdv-color-primary-light);
}

.format-btn.format-btn.active {
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
}

/*
 * `!important`, and only here. Nextcloud's pressed state is
 * `button:not(…):not(:disabled, .primary):not(.app-navigation-entry-button):active`, which
 * scores (0,4,1) — no reasonable stacking of this class outranks it, and without this the
 * segment you are clicking flashes to the page background under its own label.
 */
.format-btn.format-btn:active {
	background: var(--tdv-color-primary-light) !important;
	color: var(--tdv-color-primary-text) !important;
}

.format-btn.format-btn.active:active {
	background: var(--tdv-color-primary) !important;
	color: var(--tdv-color-on-primary) !important;
}

/* Upload Progress */
.upload-progress {
	display: flex;
	align-items: center;
	gap: 10px;
	margin-top: 12px;
}

.progress-bar-track {
	flex: 1;
	height: 6px;
	background: var(--tdv-color-surface-sunken);
	border-radius: 3px;
	overflow: hidden;
}

.progress-bar-fill {
	height: 100%;
	background: var(--tdv-color-primary);
	border-radius: 3px;
	transition: width 0.2s ease;
}

.progress-text {
	font-size: 12px;
	font-weight: 600;
	color: var(--tdv-color-text);
	min-width: 36px;
	text-align: end;
}

/* Share Link Copy */
.share-link-row {
	display: flex;
	gap: 6px;
	margin-bottom: 12px;
}

.share-link-input {
	flex: 1;
	padding: 6px 10px;
	border: 1px solid var(--tdv-color-border);
	border-radius: 6px;
	background: var(--tdv-color-surface-sunken);
	color: var(--tdv-color-text);
	font-size: 12px;
}

.copy-btn.copy-btn {
	padding: 6px 10px;
	border: 1px solid var(--tdv-color-border);
	border-radius: 6px;
	background: var(--tdv-color-surface);
	cursor: pointer;
	font-size: 14px;
	transition: all 0.15s ease;
}

.copy-btn.copy-btn:hover {
	background: var(--tdv-color-hover-bg);
	border-color: var(--tdv-color-primary);
}

/* Slicer Grid */
.slicer-grid {
	display: grid;
	grid-template-columns: 1fr;
	gap: 16px;
	margin-bottom: 20px;
}

/* Slicer Card */
.slicer-card {
	display: grid;
	grid-template-columns: auto 1fr auto;
	gap: 14px;
	align-items: center;
	transition: border-color 0.2s ease;
}

.slicer-card:hover {
	border-color: var(--slicer-color, var(--tdv-color-primary));
}

.slicer-card.last-used {
	border-color: var(--slicer-color, var(--tdv-color-primary));
	background: var(--tdv-color-primary-light);
}

.slicer-icon {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 38px;
	height: 38px;
	padding: 4px;
	border-radius: 10px;
	background: var(--tdv-color-surface-sunken);
}

.slicer-icon img {
	width: 100%;
	height: 100%;
	object-fit: contain;
	filter: grayscale(0.1);
	transition: filter 0.2s ease;
}

.slicer-card:hover .slicer-icon img {
	filter: grayscale(0);
}

.slicer-icon-fallback {
	width: 48px;
	height: 48px;
	display: flex;
	align-items: center;
	justify-content: center;
	background: var(--slicer-color, #666);
	color: white;
	border-radius: 50%;
	font-size: 24px;
	font-weight: bold;
}

.slicer-info {
	display: flex;
	flex-direction: column;
	gap: 4px;
}

.slicer-name {
	display: flex;
	gap: 8px;
	align-items: center;
	margin: 0;
	font-size: var(--tdv-font-size-body);
	font-weight: var(--tdv-font-weight-medium);
	color: var(--tdv-color-text);
}

.last-used-badge {
	display: inline-block;
	padding: 2px 8px;
	background: var(--slicer-color, var(--tdv-color-primary));
	color: white;
	font-size: 11px;
	font-weight: 600;
	border-radius: 10px;
	text-transform: uppercase;
}

.slicer-description {
	margin: 0;
	font-size: 13px;
	color: var(--tdv-color-text-secondary);
	line-height: 1.4;
}

.slicer-actions {
	display: flex;
	align-items: center;
	min-width: 150px;
}

.slicer-btn.slicer-btn {
	display: flex;
	gap: 8px;
	align-items: center;
	justify-content: center;
	height: 34px;
	padding: 0 16px;
	border-radius: 17px;
	font-size: var(--tdv-font-size-secondary);
	font-weight: var(--tdv-font-weight-medium);
	white-space: nowrap;
	cursor: pointer;
	transition: background 0.2s ease;
}

/*
 * The instance's primary, not the slicer's own colour.
 *
 * This label used to be `--slicer-color`: PrusaSlicer orange on white measures 2.96:1 and
 * Cura green 2.94:1, and on the dark theme BambuStudio's purple on the card came out at
 * 1.78:1. A brand colour is picked to be recognisable, not to be legible as text on two
 * different surfaces, and there is no shade of it that is both. It stays where it is
 * decorative — the round icon tile and the "last used" badge, where it sits behind text
 * rather than being the text.
 */
.slicer-btn.slicer-btn.primary {
	border: 2px solid var(--tdv-color-primary);
	background: transparent;
	color: var(--tdv-color-primary-text);
}

.slicer-btn.primary:hover:not(:disabled),
.slicer-btn.slicer-btn.primary:focus-visible {
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
}

.slicer-btn.slicer-btn.primary:hover:not(:disabled) {
	filter: brightness(1.1);
	transform: translateY(-1px);
	box-shadow: 0 2px 8px rgb(0, 0, 0, 0.15);
}

.slicer-btn.slicer-btn:disabled {
	opacity: 0.5;
	cursor: not-allowed;
}

/* Modal Info */
.modal-info {
	padding: 16px;
	background: var(--tdv-color-surface-sunken);
	border-radius: 8px;
	border-left: 4px solid var(--tdv-color-primary);
}

.info-text {
	margin: 0;
	font-size: 13px;
	color: var(--tdv-color-text-secondary);
	display: flex;
	align-items: flex-start;
	gap: 8px;
	line-height: 1.5;
}

.info-icon {
	font-size: 18px;
	flex-shrink: 0;
}

/*
 * There was a hand-written dark block here — twenty-four rules restating this dialog in
 * near-blacks, from when the design tokens did not flip with the theme. They do now, and
 * the two disagreed: it painted the card `#2a2a2a` where the token says `#1e1e1e`, and it
 * covered the surfaces it remembered and not the ones added since, so a body line kept
 * `#222` on a `#2a2a2a` card — 1.03:1, which is not text. Deleted rather than corrected:
 * every rule in it was a second opinion about a colour this file already reads from a
 * token.
 */

/* Responsive */
@media (max-width: 768px) {
	.slicer-modal {
		max-width: 95%;
		max-height: 95vh;
	}

	.modal-header {
		padding: 16px 20px;
	}

	.modal-title {
		font-size: 18px;
	}

	.modal-content {
		padding: 20px;
	}

	.slicer-card {
		grid-template-columns: auto 1fr;
		gap: 12px;
	}

	.slicer-actions {
		grid-column: 1 / -1;
		width: 100%;
	}

	.slicer-icon {
		width: 48px;
		height: 48px;
		padding: 6px;
	}
}

/* Accessibility */
@media (prefers-reduced-motion: reduce) {
	.slicer-modal-backdrop,
	.slicer-modal,
	.slicer-card,
	.slicer-btn.slicer-btn {
		animation: none;
		transition: none;
	}

	.slicer-card:hover,
	.slicer-btn.slicer-btn:hover {
		transform: none;
	}
}
</style>
