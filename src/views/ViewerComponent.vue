<template>
	<div class="threedviewer-wrapper" :class="{ 'showing-progress': loadingProgress?.show, 'is-embed': embed }">
		<!-- One canvas per load: a canvas whose WebGL context was given up never gets another -->
		<canvas
			:key="loadSerial"
			ref="canvas"
			class="threedviewer-canvas"
			:class="{ 'has-keys': keysSteer }"
			:tabindex="hasLoaded ? 0 : null"
			:role="hasLoaded ? 'application' : null"
			:aria-label="hasLoaded ? `${effectiveFilename.split('/').pop()}. ${keysHelp}` : null"
			@focus="onCanvasFocus"
			@blur="keysSteer = false"
			@keydown="onCanvasKey" />

		<!-- The keys, for whoever came to the picture with them; a screen reader has them in its name.
			Or how the wheel zooms, once it scrolled the page around a frame -->
		<p v-if="keysSteer || wheelHint" class="viewer-hint" aria-hidden="true">
			{{ keysSteer ? keysHelp : wheelHint }}
		</p>

		<!-- Progress bar for loading states -->
		<div v-if="loadingProgress?.show" class="threedviewer-progress">
			<p>{{ loadingProgress?.message }}</p>
			<NcProgressBar
				:value="loadingProgress?.value ?? 0"
				:max="100"
				:size="'small'"
				:indeterminate="loadingProgress?.indeterminate ?? true" />
			<p v-if="loadingProgress?.details">
				{{ loadingProgress?.details }}
			</p>
		</div>

		<!-- Why the model did not open: Nextcloud's Viewer would only say "Error loading" -->
		<div v-if="loadFailure" role="alert" class="threedviewer-error">
			<ViewerIcon name="alert" :size="32" />
			<h2 class="threedviewer-error-message">
				{{ loadFailure.message }}
			</h2>
			<p v-if="loadFailure.details" class="threedviewer-error-details">
				{{ loadFailure.details }}
			</p>
			<ul v-if="loadFailure.suggestions.length > 0" class="threedviewer-error-suggestions">
				<li v-for="suggestion in loadFailure.suggestions" :key="suggestion">
					{{ suggestion }}
				</li>
			</ul>
		</div>

		<!-- CSP Texture Warning Banner -->
		<div v-if="hasLoaded && showTextureWarning" role="alert" class="texture-warning-banner">
			<div class="texture-warning-content">
				<svg class="texture-warning-icon"
					width="20"
					height="20"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2">
					<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
					<line x1="12"
						y1="9"
						x2="12"
						y2="13" />
					<line x1="12"
						y1="17"
						x2="12.01"
						y2="17" />
				</svg>
				<div class="texture-warning-text">
					<strong>{{ t('threedviewer', 'Textures not supported in preview') }}</strong>
					<p>{{ t('threedviewer', 'Some textures may not load in this preview. For full texture support, open the model in the main 3D Viewer.') }}</p>
				</div>
				<NcButton
					v-if="offersFullViewer"
					variant="primary"
					class="texture-warning-button"
					:title="t('threedviewer', 'Open this model in the 3D Viewer app, in a new tab')"
					@click.prevent="openInFullViewer">
					<span class="open-in-app-label">
						{{ t('threedviewer', 'Open in 3D Viewer') }}
						<ViewerIcon name="openExternal" :size="16" />
					</span>
				</NcButton>
			</div>
		</div>

		<!-- Open in full viewer button -->
		<NcButton
			v-if="hasLoaded && !showTextureWarning && offersFullViewer"
			variant="secondary"
			class="open-in-app-button"
			:title="t('threedviewer', 'Open this model in the 3D Viewer app, in a new tab')"
			@click.prevent="openInFullViewer">
			<span class="open-in-app-label">
				{{ t('threedviewer', 'Open in 3D Viewer') }}
				<ViewerIcon name="openExternal" :size="20" />
			</span>
		</NcButton>

		<!-- Animation controls (simple play/pause button) -->
		<NcButton
			v-if="hasLoaded && hasAnimationsComputed"
			variant="secondary"
			class="animation-control-button"
			:title="isAnimationPlayingComputed ? t('threedviewer', 'Pause animation') : t('threedviewer', 'Play animation')"
			@click.prevent="toggleAnimation">
			<ViewerIcon :name="isAnimationPlayingComputed ? 'animationPause' : 'animationPlay'" :size="18" />
		</NcButton>

		<!-- Bottom-right action buttons; an embed has its own few -->
		<div v-if="hasLoaded" ref="actions" class="viewer-bottom-actions">
			<!-- The looks the file itself offers, such as a product's colours -->
			<VariantSelect v-if="variants"
				class="viewer-variant-select"
				:aria-label="t('threedviewer', 'Variant')"
				:title="t('threedviewer', 'Variant')"
				:variants="variants"
				@choose="selectVariant" />
			<!-- What an OpenSCAD design offers to change; in words, as a visitor can't guess it's there -->
			<button v-if="scadDesign"
				type="button"
				class="viewer-action-btn viewer-ar-btn"
				:class="{ active: showDesign }"
				:aria-expanded="showDesign ? 'true' : 'false'"
				aria-controls="viewer-design-panel"
				@click.prevent="toggleDesign">
				{{ t('threedviewer', 'Customize') }}
			</button>
			<button
				v-if="embed && canFullscreen"
				type="button"
				class="viewer-action-btn"
				:aria-label="t('threedviewer', 'Full screen')"
				:aria-pressed="isFullscreen ? 'true' : 'false'"
				:title="isFullscreen ? t('threedviewer', 'Exit full screen') : t('threedviewer', 'Full screen')"
				@click.prevent="toggleFullscreen">
				<ViewerIcon :name="isFullscreen ? 'fullscreenExit' : 'fullscreen'" :size="18" />
			</button>
			<a v-if="embed?.downloadUrl"
				class="viewer-action-btn"
				:href="embed.downloadUrl"
				target="_blank"
				rel="noopener noreferrer"
				:aria-label="t('threedviewer', 'Download')"
				:title="t('threedviewer', 'Download')">
				<ViewerIcon name="download" :size="18" />
			</a>
			<!--
				View in AR, only where the device has a way (a phone or tablet) and not in a
				frame on another site (utils/viewInAr.js). It says what it does, unlike the
				icons beside it: on a phone it is the one a visitor came for, and "Open in AR"
				has to be read to be pressed. aria-disabled while it works, so focus stays; a
				scan or splat has it off, described by the line saying why.
			-->
			<button
				v-if="showAr"
				type="button"
				class="viewer-action-btn viewer-ar-btn"
				:aria-busy="arState === 'preparing' ? 'true' : 'false'"
				:aria-disabled="arOff || arBusy ? 'true' : null"
				:aria-describedby="arOff ? arOffId : null"
				@click.prevent="startViewInAR">
				<ViewerIcon name="ar" :size="18" />
				<span>{{ arLabel }}</span>
			</button>
			<span v-if="showAr && arOff" :id="arOffId" class="viewer-link-status">{{ arOffNote }}</span>
			<!-- Measuring, a cut and the parts, for whoever has no full viewer to go to; in words, as
				nobody looks for them behind an icon -->
			<button v-if="offersTools"
				ref="toolsButton"
				type="button"
				class="viewer-action-btn viewer-ar-btn"
				:class="{ active: showTools || toolsKept }"
				:aria-expanded="showTools ? 'true' : 'false'"
				aria-controls="viewer-tools-panel"
				@click.prevent="showTools ? closeTools() : openTools()">
				<ViewerIcon name="tools" :size="18" />
				<span>{{ t('threedviewer', 'Tools') }}</span>
			</button>
			<button
				v-if="!embed"
				class="viewer-action-btn"
				:aria-label="t('threedviewer', 'Screenshot')"
				:title="t('threedviewer', 'Screenshot')"
				@click.prevent="captureScreenshot">
				<ViewerIcon name="camera" :size="18" />
			</button>
			<button
				v-if="!embed"
				class="viewer-action-btn"
				:class="{ active: showStats }"
				:aria-label="t('threedviewer', 'Model info')"
				:aria-expanded="showStats"
				aria-controls="viewer-stats-panel"
				:title="t('threedviewer', 'Model info')"
				@click.prevent="toggleStats">
				<ViewerIcon name="statistics" :size="18" />
			</button>
			<button
				v-if="!embed && !version"
				class="viewer-action-btn"
				:aria-label="t('threedviewer', 'Copy link to this view')"
				:title="t('threedviewer', 'Copy link to this view')"
				@click.prevent="copyViewLink">
				<ViewerIcon :name="linkCopied ? 'check' : 'copyLink'" :size="18" />
			</button>
			<!-- Said beside the button that copied it, where the eye already is -->
			<span role="status" class="viewer-link-status">{{ linkStatus }}</span>
		</div>

		<!--
			A view that hides some parts or is cut says so, whether a link or the Tools panel made
			it so: with the panel closed, or in a frame, which has none, the note is the way back to
			the whole model. A drawing says that it has sheets as well, so that a title block isn't
			looked for in vain.
		-->
		<div class="viewer-notes">
			<div v-if="hasLoaded && somePartsHidden && !showTools" class="viewer-parts-note" role="status">
				<span>{{ t('threedviewer', 'Some parts are hidden in this view') }}</span>
				<button type="button" class="viewer-parts-show-all" @click.prevent="showAllParts">
					{{ t('threedviewer', 'Show all') }}
				</button>
			</div>
			<div v-if="hasLoaded && tools?.kept.value.cut && !showTools" class="viewer-parts-note viewer-cut-note" role="status">
				<span>{{ t('threedviewer', 'The model is cut open in this view') }}</span>
				<button type="button" class="viewer-parts-show-all" @click.prevent="tools.clipping.toggle()">
					{{ t('threedviewer', 'Remove cut') }}
				</button>
			</div>
			<div v-if="hasLoaded && sheetsNote && !sheetsNoteDismissed" class="viewer-sheets-note" role="status">
				<span>{{ sheetsNote }}</span>
				<button type="button"
					class="viewer-note-dismiss"
					:aria-label="t('threedviewer', 'Dismiss')"
					@click.prevent="sheetsNoteDismissed = true">
					<ViewerIcon name="close" :size="16" />
				</button>
			</div>
		</div>

		<!--
			What View in AR is doing, or why not, said beside the button rather than in a toast,
			which comes and goes. Both are always there, so a screen reader hears each change.
		-->
		<div v-if="hasLoaded && showAr" class="viewer-ar-messages">
			<p role="status" class="viewer-ar-message" :class="{ shown: arMessage.status }">
				{{ arMessage.status }}
			</p>
			<p role="alert" class="viewer-ar-message viewer-ar-message--error" :class="{ shown: arMessage.alert }">
				{{ arMessage.alert }}
			</p>
		</div>

		<!-- Where the embedded model lives, for whoever wants more than the frame -->
		<a v-if="embed"
			class="viewer-embed-open"
			:href="embed.shareUrl"
			target="_blank"
			rel="noopener noreferrer">
			{{ t('threedviewer', 'Open in Nextcloud') }}
		</a>

		<div v-if="hasLoaded && scadDesign"
			v-show="showDesign"
			id="viewer-design-panel"
			role="region"
			:aria-label="t('threedviewer', 'Customize')"
			class="viewer-design-panel">
			<ScadControls :design="scadDesign"
				:can-download="designDownload"
				@set="designControls.set"
				@reset="designControls.reset"
				@use-set="designControls.useSet"
				@save-set="designControls.saveSet"
				@download="downloadDesign" />
		</div>

		<LightTools v-if="hasLoaded && showTools && tools"
			id="viewer-tools-panel"
			class="viewer-tools-panel"
			:tools="tools"
			:tabs="toolTabs"
			:scan="Boolean(linkModel?.userData?.tdvPointCloud)"
			:snaps="!drawingOpen"
			@close="closeTools" />

		<!-- Stats panel overlay -->
		<div v-if="showStats && modelStats && !(scadDesign && showDesign)"
			id="viewer-stats-panel"
			role="region"
			:aria-label="t('threedviewer', 'Model statistics')"
			class="viewer-stats-panel">
			<div v-if="modelStats.splats" class="stats-row">
				<span class="stats-label">{{ t('threedviewer', 'Splats') }}</span>
				<span class="stats-value">{{ formatNumber(modelStats.splats) }}</span>
			</div>
			<template v-else>
				<div class="stats-row">
					<span class="stats-label">{{ t('threedviewer', 'Meshes') }}</span>
					<span class="stats-value">{{ modelStats.meshes }}</span>
				</div>
				<div class="stats-row">
					<span class="stats-label">{{ t('threedviewer', 'Vertices') }}</span>
					<span class="stats-value">{{ formatNumber(modelStats.vertices) }}</span>
				</div>
				<div class="stats-row">
					<span class="stats-label">{{ t('threedviewer', 'Faces') }}</span>
					<span class="stats-value">{{ formatNumber(modelStats.faces) }}</span>
				</div>
			</template>
			<div class="stats-row">
				<span class="stats-label">{{ t('threedviewer', 'Size') }}</span>
				<span class="stats-value"><bdi dir="ltr">{{ sizeText }}</bdi></span>
			</div>
			<p class="stats-note">
				{{ sizeNote }}
			</p>
		</div>
	</div>
</template>

<script>
import { defineAsyncComponent, markRaw, toRaw } from 'vue'
// Here as well as in main.js: the Files page loads that script without its stylesheet
import '../css/design-system.css'
import ViewerIcon from '../components/ViewerIcon.vue'
import VariantSelect from '../components/VariantSelect.vue'
import { useScadDesign } from '../composables/useScadDesign.js'
import { reportOf } from '../openscad/designs.js'
import { problemsToast } from '../openscad/problemsToast.js'
import { NcProgressBar, NcButton } from '@nextcloud/vue'
import { generateUrl } from '@nextcloud/router'
import { buildFileUrl, getPublicShareContext, isPublicShare, mayDownload } from '../composables/usePublicShare.js'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import axios from '@nextcloud/axios'
import { loadModelWithDependencies } from '../loaders/multiFileHelpers.js'
import { removePlaceholders } from '../utils/scene-helpers.js'
import { useScene } from '../composables/useScene.js'
import { useCamera } from '../composables/useCamera.js'
import { useAnimation } from '../composables/useAnimation.js'
import { awaitStatusBeforeDownload, scheduleCapture } from '../thumbnails/captureFromViewer.js'
import { useScreenshot } from '../composables/useScreenshot.js'
import { useModelEdges } from '../composables/useModelEdges.js'
import { edgesKind, readEdgesChoice } from '../edges/edgesChoice.js'
import { LIGHT_EDGE_LIMITS } from '../edges/limits.js'
import { logger } from '../utils/logger.js'
import { createErrorState, downloadError, graphicsError, isModelError, outOfMemory } from '../utils/error-handler.js'
import { computeCameraFit } from '../thumbnails/cameraFit.js'
import { isDrafting, isFlatDrawing, sheetsNotShown } from '../drawings/drawing.js'
import { steerAsDrawing, steerAsModel, stopGliding } from '../drawings/drawingControls.js'
import { sheetsNote } from '../drawings/sheetsNote.js'
import { downloadVersion, versionOf } from '../utils/openedVersion.js'
import { buildViewUrl, cameraFromScene, cameraToScene, isUsableCamera, takeViewFromUrl, viewerLinkBase } from '../utils/viewLink.js'
import { copyText } from '../utils/clipboard.js'
import { showVariant, variantMaterials, variantsOf } from '../utils/materialVariants.js'
import { createMetalReflections } from '../utils/metalReflections.js'
import { createIdleDrawing } from '../utils/idleDrawing.js'
import { createFileSettingsApi } from '../utils/fileSettingsApi.js'
import { isScanExtension } from '../pointclouds/scanExtensions.js'
import { isSplatExtension } from '../splats/splatExtensions.js'
import { disposeObject } from '../utils/three-utils.js'
import { disposeSplat } from '../splats/disposeSplat.js'
import { sidesOf, sizeNote } from '../utils/sizeOrder.js'
import { steerByKey } from '../utils/viewKeys.js'
import { shareScrolling, shareSwipes } from '../utils/framedScrolling.js'
import { defaultDisplayUnit, displayLengthFactor, isUnitChangeable, millimetresPerFileUnit, millimetresPerUnit } from '../utils/sourceUnits.js'
import { displayCount, displayNumber } from '../utils/displayNumber.js'
import { MULTI_FILE_FORMATS, VIEWER_CONFIG } from '../config/viewer-config.js'
import { useViewInAR } from '../composables/useViewInAR.js'
import { AR_PATH, arButtonLabel, isArBusy, lightViewerOffersAr } from '../utils/viewInAr.js'
import { offToolsFor } from '../utils/offTools.js'
import { toolTabs } from '../light/toolTabs.js'
import { skippedFilesToast } from '../utils/skippedFilesToast.js'
import { missingFilesToast } from '../utils/missingFilesToast.js'
import { leftOutToast } from '../utils/leftOutToast.js'
import { applyPreviewSettings } from '../utils/previewSettings.js'

// Only an OpenSCAD design with settings needs these, so they load with the first one
const ScadControls = defineAsyncComponent(() => import('../components/ScadControls.vue'))
// Its code loads with the first press of the button that opens it
const LightTools = defineAsyncComponent(() => import('../components/LightTools.vue'))

/** How long a View in AR message stays, in ms; an error stays longer, to be read */
const AR_MESSAGE_MS = { status: 6000, alert: 10000 }

const inMegabytes = (bytes) => `${displayNumber(Math.round(bytes / 1024 / 1024 * 10) / 10)} MB`

export default {
	name: 'ViewerComponent',
	components: {
		ViewerIcon,
		VariantSelect,
		ScadControls,
		LightTools,
		NcProgressBar,
		NcButton,
	},

	props: {
		// Viewer passes these props automatically
		davPath: {
			type: String,
			required: true,
		},

		// Its WebDAV address, which the Viewer app of Nextcloud 33-35 gives a version
		source: {
			type: String,
			default: '',
		},
		filename: {
			type: String,
			required: true,
		},
		basename: {
			type: String,
			required: true,
		},
		mime: {
			type: String,
			required: true,
		},
		fileid: {
			type: [String, Number],
			required: true,
		},
		// Viewer passes this to indicate if this instance is active
		active: {
			type: Boolean,
			default: false,
		},
		// Optional: Viewer passes this for multi-file navigation
		files: {
			type: Array,
			required: false,
			default: () => [],
		},
	},
	emits: [
		'update:loaded',
		'error',
		'push-toast',
		'model-loaded',
	],

	// Setup function - integrates composables with Options API
	setup() {
		// Initialize composables
		const sceneComposable = useScene()
		const cameraComposable = useCamera()
		const animationComposable = useAnimation()
		const screenshotComposable = useScreenshot()
		// View in AR, as the full viewer has it (useViewInAR); the template reads its path and state
		const viewInAR = useViewInAR()

		// The settings of an OpenSCAD design; `created` gives it what to do with a new model
		const designModel = { show: () => {} }
		const designControls = useScadDesign({ onDrawn: (object) => designModel.show(object) })

		// Return composables for use in Options API methods
		return {
			designModel,
			designControls,
			scadDesign: designControls.state,
			sceneComposable,
			cameraComposable,
			animationComposable,
			screenshotComposable,
			modelEdges: useModelEdges({ limits: LIGHT_EDGE_LIMITS }),
			viewInAR,
			arPath: viewInAR.path,
			arState: viewInAR.state,
		}
	},

	data() {
		return {
			// The model a view link's camera is held relative to (utils/viewLink.js)
			linkModel: null,
			// Whether a view link shows the model with its edges; null where none says
			linkEdges: null,
			// The looks the model comes in (utils/materialVariants.js), null when it has one only
			variants: null,
			// Whether an OpenSCAD design's settings show, and whether it may be downloaded as an STL
			showDesign: false,
			designDownload: false,
			// The parts a view link hid, while they are hidden, and how to show them again
			partsHidden: false,
			linkParts: null,
			showLinkedParts: null,
			// Measuring, the cut and the parts (light/lightTools.js), once asked for
			tools: null,
			showTools: false,
			sheetsNoteDismissed: false,
			linkCopied: false,
			linkStatus: '',
			scene: null,
			camera: null,
			renderer: null,
			metalReflections: null,
			controls: null,
			loadingProgress: {
				show: false,
				value: 0,
				message: '',
				details: '',
				indeterminate: true,
			},
			isActive: false, // Track if this instance is the active one
			hasLoaded: false, // Track if model has been loaded
			// The error box's state for a model that did not open (createErrorState)
			loadFailure: null,
			// Counts initViewer runs: a load that is no longer the latest reports nothing
			loadSerial: 0,
			// The picture was reached with the keyboard, whose arrows then steer it
			keysSteer: false,
			wheelHint: null, // How the wheel zooms in a frame, for a moment; '' once it was said
			// Where the file of the earlier version shown is (utils/openedVersion.js), else ''
			versionPath: '',
			animationFrameId: null, // Track animation frame for cleanup
			cleanupTimeoutId: null, // Track cleanup timeout for proper disposal
			internalFilesList: [], // Store files list for Viewer API
			showTextureWarning: false, // Show warning if textures fail due to CSP
			cspErrorListener: null, // Listener for CSP errors
			sizeObserver: null, // Follows the room the picture has
			fittedAt: null, // Where the last fit put the camera
			fittedBox: null, // The box of the model it framed
			lastAnimationTime: 0, // Track time for animation delta
			// Animation state (for reactivity in Options API)
			hasAnimations: false,
			isAnimationPlaying: false,
			// Thumbnail setting
			enableThumbnails: true, // Default to enabled
			savedSettings: null, // The user's own, once they arrive (previewSettings.js)
			// Stats panel
			showStats: false,
			modelStats: null,
			// The model's size in scene units, and the unit chosen for its file (if any)
			modelSize: null,
			chosenUnit: null,
			// Full screen, offered in an embed only, where the frame may be small
			canFullscreen: typeof document !== 'undefined' && document.fullscreenEnabled === true,
			isFullscreen: false,
			// What View in AR says on this page, in a polite line and an urgent one
			arMessage: { status: '', alert: '' },
			// Why View in AR is off for a scan, splat or drawing (their unavailable.js)
			arOffNote: '',
		}
	},

	computed: {
		/** The model opened, or is known not to: making the file active again starts nothing */
		settled() {
			return this.hasLoaded || this.loadFailure !== null
		},
		/**
		 * The model's size, in its file's unit: the one chosen for the file, or the one the
		 * format records or assumes (utils/sourceUnits.js). Read-only here; it is chosen in
		 * the full viewer.
		 */
		sizeText() {
			if (!this.modelSize) {
				return ''
			}
			const name = this.effectiveFilename
			const root = this.linkModel
			const display = VIEWER_CONFIG.measurement.unitScales[defaultDisplayUnit(name, root, this.chosenUnit)]
			const factor = displayLengthFactor(display, millimetresPerUnit(name, root, this.chosenUnit), millimetresPerFileUnit(name, root, this.chosenUnit))
			const fmt = (v) => displayNumber(v < 0.01 ? v.toExponential(1) : v.toFixed(2))
			return `${sidesOf(this.modelSize, isFlatDrawing(root)).map((side) => fmt(side * factor)).join(' × ')} ${display.suffix}`
		},

		keysHelp() {
			return isFlatDrawing(this.linkModel)
				? this.t('threedviewer', 'Arrow keys move the drawing, + and - zoom, and Home shows all of it.')
				: this.t('threedviewer', 'Arrow keys turn the model, Shift and the arrow keys move it, + and - zoom, and Home shows all of it.')
		},

		/** Which number is which, and where the unit comes from */
		sizeNote() {
			const name = this.effectiveFilename
			const root = this.linkModel
			const display = VIEWER_CONFIG.measurement.unitScales[defaultDisplayUnit(name, root, this.chosenUnit)]
			const assumed = this.chosenUnit ? 'chosen' : 'default'
			return sizeNote(isUnitChangeable(name, root) ? assumed : 'file', isFlatDrawing(root), display.suffix)
		},

		/**
		 * True on a public share page, where anything requiring a user account
		 * must stay hidden rather than bouncing the visitor to a login screen.
		 */
		isPublic() {
			return isPublicShare()
		},

		/** The earlier version this is (utils/openedVersion.js), null for the file as it is now */
		version() {
			return versionOf({ source: this.source, davPath: this.davPath, filename: this.filename })
		},

		/** The file's settings are saved for its id, which a version may not be given with */
		settingsFileId() {
			return this.fileid || this.version?.fileId || getPublicShareContext()?.fileId
		},

		/** The full viewer opens the file as it is now, so an earlier version has no way there */
		offersFullViewer() {
			return !this.isPublic && !this.version
		},

		/** The file's path, where this viewer was given one; an earlier version's is not it */
		filePath() {
			return this.versionPath || this.filename || ''
		},

		/**
		 * The embed page's links, when this viewer is in a frame on another site: then it
		 * shows only full screen, a download if the share allows one, and a link to the share.
		 */
		embed() {
			return getPublicShareContext()?.embed ?? null
		},

		/** View in AR is offered: a phone or tablet with a way, and not in a frame on another site */
		showAr() {
			return lightViewerOffersAr(this.arPath, { embedded: Boolean(this.embed) })
		},

		/** A scan, a splat or a drawing has no surface to stand in a room (utils/offTools.js) */
		arOff() {
			const data = this.linkModel?.userData
			return offToolsFor({ pointCloud: data?.tdvPointCloud, splat: data?.tdvSplat, drawing: isFlatDrawing(this.linkModel) }).includes('ar')
		},

		drawingOpen() {
			return isFlatDrawing(this.linkModel)
		},

		/** The tabs of the Tools panel for what is open; its numbers are in once the model is */
		toolTabs() {
			return toolTabs(this.linkModel, this.modelStats?.pieces ?? 0)
		},

		/** Not in a frame on another site, which may be small */
		offersTools() {
			return !this.embed && this.toolTabs.length > 0
		},

		/** Something made with the tools is still on the model */
		toolsKept() {
			return Object.values(this.tools?.kept.value ?? {}).includes(true)
		},

		somePartsHidden() {
			return this.partsHidden || Boolean(this.tools?.kept.value.parts)
		},

		/** What there is to say of a drawing's sheets, if it has any that aren't shown */
		sheetsNote() {
			return sheetsNote(sheetsNotShown(this.linkModel))
		},

		arBusy() {
			return isArBusy(this.arState)
		},

		arLabel() {
			return arButtonLabel(this.arState)
		},

		/** The Files viewer mounts one of these per file, so the id is this instance's own */
		arOffId() {
			return `viewer-ar-off-${this.$.uid}`
		},

		/**
		 * Filename to derive the loader extension from.
		 *
		 * On a single-file public share the Viewer opens us with the public DAV root
		 * as davPath and a filename of '/', because there is no path component to
		 * take a name from. The share's initial state carries the real name, so
		 * prefer that whenever the passed-in prop has no usable extension.
		 */
		effectiveFilename() {
			const own = this.filePath
			if (own.includes('.')) {
				return own
			}
			return getPublicShareContext()?.filename || own
		},

		/**
		 * Generate URL to open model in full 3D viewer app
		 */
		fullViewerUrl() {
			const dir = this.filename.substring(0, this.filename.lastIndexOf('/'))
			return generateUrl('/apps/threedviewer')
				+ `?fileId=${this.fileid}`
				+ `&filename=${encodeURIComponent(this.filename)}`
				+ `&dir=${encodeURIComponent(dir)}`
		},

		/**
		 * Check if model has animations (reactive)
		 * Returns data property for proper reactivity
		 */
		hasAnimationsComputed() {
			return this.hasAnimations
		},

		/**
		 * Check if animation is playing (reactive)
		 * Returns data property for proper reactivity
		 */
		isAnimationPlayingComputed() {
			return this.isAnimationPlaying
		},
	},

	watch: {
		// The buttons are there from now on, and their row may grow with a button or a word
		hasLoaded: {
			flush: 'post',
			handler(loaded) {
				if (loaded && this.$refs.actions) {
					this.sizeObserver?.observe(this.$refs.actions)
				}
			},
		},

		// Watch for active prop changes from Viewer
		active(newActive, oldActive) {
			logger.info('ViewerComponent', 'Active prop changed', { newActive, oldActive, filename: this.filename })

			if (newActive && !oldActive && !this.settled) {
				// Component became active - start loading
				logger.info('ViewerComponent', 'Instance activated via prop, starting load', { filename: this.filename })
				this.isActive = true
				this.$emit('update:loaded', false)
				this.initViewer()
			} else if (newActive && !oldActive && this.settled) {
				// Component became active but already loaded, or known not to open (its message
				// stays) - ensure progress is hidden
				logger.info('ViewerComponent', 'Instance activated, already loaded', { filename: this.filename })
				this.isActive = true
				this.updateProgress(false)
				this.resumeDrawing()
				this.$emit('update:loaded', true)
			} else if (!newActive && oldActive) {
				// Component became inactive - cancel loading if in progress, and stop drawing what
				// nobody sees: the Viewer keeps it beside the one shown
				logger.info('ViewerComponent', 'Instance deactivated, cancelling load', { filename: this.filename })
				if (!this.settled) {
					this.loadController?.abort()
				}
				this.isActive = false
				this.dropTools()
				this.pauseDrawing()
			}
		},
		// Watch for file changes when navigating in Viewer
		fileid(newId, oldId) {
			if (newId && newId !== oldId) {
				logger.info('ViewerComponent', 'File changed, reloading viewer', { newId, oldId })
				this.hasLoaded = false
				this.loadFailure = null
				this.sheetsNoteDismissed = false
				this.initViewer()
			}
		},

		// Versions of one file have its id in common
		version(newVersion, oldVersion) {
			if (newVersion?.url !== oldVersion?.url) {
				this.hasLoaded = false
				this.sheetsNoteDismissed = false
				this.initViewer()
			}
		},
	},

	mounted() {
		logger.info('ViewerComponent', 'Component mounted', {
			filename: this.filename,
			mime: this.mime,
			davPath: this.davPath,
			active: this.active,
		})

		// Load the user's preferences
		this.loadSettings()

		// Set up CSP error listener to detect texture loading failures
		this.setupCSPErrorListener()

		document.addEventListener('fullscreenchange', this.onFullscreenChange)

		// Whether this device can show a model in the room; not asked in a frame, which never offers it
		if (!this.embed) {
			this.viewInAR.detect()
		}

		// Check if we're already active on mount (initial file)
		if (this.active) {
			logger.info('ViewerComponent', 'Instance is active on mount, starting load', { filename: this.filename })
			this.isActive = true
			this.$emit('update:loaded', false)
			this.initViewer()
		} else {
			// Wait for active prop to change
			this.isActive = false
			logger.info('ViewerComponent', 'Instance created, waiting for active prop from Viewer')
		}
	},

	beforeUnmount() {
		this.loadController?.abort()
		this.designControls.dispose()
		this.dropSplatHost()
		clearTimeout(this.linkCopiedTimer)
		clearTimeout(this.wheelHintTimer)
		clearTimeout(this.arMessageTimers?.status)
		clearTimeout(this.arMessageTimers?.alert)
		// Ends a session and lets go of a file that waits for a tap
		this.viewInAR.dispose()
		document.removeEventListener('fullscreenchange', this.onFullscreenChange)
		this.sizeObserver?.disconnect()
		// Restore console error handler
		if (this.cspErrorListener && this.cspErrorListener.restore) {
			this.cspErrorListener.restore()
			this.cspErrorListener = null
		}

		this.pauseDrawing()
		this.idleDrawing?.dispose()

		// No thumbnail of a closed viewer's model
		this.isActive = false

		// Use the enhanced cleanup method
		this.cleanupWebGLContext()

		// Cleanup composables (hybrid integration)
		if (this.sceneComposable && typeof this.sceneComposable.dispose === 'function') {
			this.sceneComposable.dispose()
		}
		if (this.cameraComposable && typeof this.cameraComposable.dispose === 'function') {
			this.cameraComposable.dispose()
		}
		if (this.animationComposable && typeof this.animationComposable.dispose === 'function') {
			this.animationComposable.dispose()
		}
		// Reset animation state
		this.hasAnimations = false
		this.isAnimationPlaying = false

		// Additional cleanup for any remaining resources
		if (this.scene) {
			this.scene.clear()
		}
		if (this.controls) {
			this.controls.dispose()
		}

		// Clear any pending cleanup timeout
		if (this.cleanupTimeoutId !== null) {
			clearTimeout(this.cleanupTimeoutId)
			this.cleanupTimeoutId = null
		}

		// Schedule garbage collection with tracked timeout
		this.cleanupTimeoutId = setTimeout(() => {
			if (window.gc) {
				window.gc()
			}
			this.cleanupTimeoutId = null
		}, 100)
	},

	methods: {
		/**
		 * Where the open design is, for its parameter sets: its folder as the loader reads
		 * the files around it, and its name, which a single-file link gives only in the
		 * share's state.
		 *
		 * @return {import('../openscad/parameterSets.js').DesignPlace}
		 */
		designPlace() {
			const own = this.filePath
			return {
				dir: own.substring(0, own.lastIndexOf('/')),
				name: this.effectiveFilename.split('/').pop(),
			}
		},

		toggleFullscreen() {
			const request = document.fullscreenElement ? document.exitFullscreen() : this.$el.requestFullscreen()
			request?.catch((error) => logger.warn('ViewerComponent', 'Full screen was refused', error))
		},

		onFullscreenChange() {
			this.isFullscreen = Boolean(document.fullscreenElement)
			if (this.embed && this.controls) {
				shareSwipes(this.renderer.domElement)
			}
		},

		/**
		 * Load the user's preferences: whether to make thumbnails, and how the model is shown.
		 * The model is not held back for them; they are here long before it, as a rule.
		 */
		async loadSettings() {
			// Per-user preferences do not exist for an anonymous share visitor; the
			// request would 401 and the default below is the right answer anyway.
			if (isPublicShare()) {
				return
			}
			try {
				const response = await axios.get(generateUrl('/apps/threedviewer/settings'))
				const settings = response.data?.settings || {}
				if (settings.thumbnails && typeof settings.thumbnails.enabled === 'boolean') {
					this.enableThumbnails = settings.thumbnails.enabled
				}
				this.savedSettings = markRaw(settings)
				// A model already framed was framed for the field of view it has
				this.applySettings(this.fittedAt ? null : this.camera)
			} catch (error) {
				// Default to enabled if settings can't be loaded
				logger.warn('ViewerComponent', 'Could not load the settings, using the defaults', error)
			}
		},

		/**
		 * Show the model as the user's preferences say, if both are here.
		 *
		 * @param {?object} camera - The camera, unless its field of view has to stay
		 */
		applySettings(camera) {
			if (this.savedSettings && this.scene && this.controls) {
				applyPreviewSettings(this.savedSettings, { scene: this.scene, camera, controls: this.controls })
			}
		},

		/**
		 * Capture a thumbnail for the model that just loaded, once per file version.
		 * It is rendered off-screen with a fixed look, so the viewer's own camera and
		 * helpers are not part of it.
		 *
		 * Everything comes from the load that produced the model, never from `this`: the
		 * `fileid` watcher can start a second load in this instance while the first runs.
		 *
		 * @param {THREE.Object3D} object3D - The loaded model
		 * @param {string} extension - Extension of the file the model was loaded from
		 * @param {number|string} fileId - File id this load started with
		 * @param {?Map<number, object>} statuses - Status this load received
		 *   before downloading; null when there is nothing to capture
		 * @param {?File[]} [sourceFiles] - The files the load used, the model included; a
		 *   cached one skips the capture
		 */
		captureThumbnail(object3D, extension, fileId, statuses, sourceFiles = null) {
			if (!this.enableThumbnails) return

			scheduleCapture({
				fileId: Number(fileId),
				extension,
				object3D,
				statuses,
				sourceFiles,
				// Only to notice that the load was cancelled or superseded by a later one
				isCurrent: () => this.isActive && this.thumbnailStatus?.statuses === statuses,
			})
		},

		/**
		 * Called by Viewer app when this file becomes active/visible
		 * This is when we should actually load the model
		 */
		update() {
			if (!this.isActive && !this.settled) {
				logger.info('ViewerComponent', 'Instance activated, starting load', { filename: this.filename })
				this.isActive = true

				// Signal that we're handling loading
				this.$emit('update:loaded', false)

				// Start loading this file
				this.initViewer()
			} else if (!this.isActive && this.settled) {
				// Already loaded, or known not to open, just mark as active and hide any lingering progress
				logger.info('ViewerComponent', 'Instance activated, already loaded', { filename: this.filename })
				this.isActive = true
				this.updateProgress(false)
				this.resumeDrawing()
				this.$emit('update:loaded', true)
			}
		},

		/*
		 * Called by Viewer app to update the files list
		 * This is part of the Viewer API contract for multi-file navigation
		 * MUST store and return the fileList for Viewer to know which files are available
		 * @param {Array} fileList - Array of file objects from Viewer
		 * @return {Array} Array of files (same as input)
		 */
		// eslint-disable-next-line vue/no-dupe-keys -- Required by Nextcloud Viewer API: needs both prop AND method
		files(fileList) {
			logger.info('ViewerComponent', 'Files method called', { count: fileList?.length || 0 })

			// Store the files list internally for Viewer API
			if (fileList && Array.isArray(fileList) && fileList.length > 0) {
				this.internalFilesList = fileList
				logger.info('ViewerComponent', 'Files list stored and returned', {
					count: fileList.length,
					firstFile: fileList[0]?.basename || 'unknown',
				})
				return fileList
			}

			// If fileList is invalid, try to construct from props
			if (this.fileid && this.filename && this.basename) {
				const syntheticFile = {
					fileid: this.fileid,
					filename: this.filename,
					basename: this.basename,
					mime: this.mime,
					davPath: this.davPath,
				}
				this.internalFilesList = [syntheticFile]
				logger.info('ViewerComponent', 'Created synthetic file list from props', {
					filename: this.filename,
				})
				return [syntheticFile]
			}

			// Last resort: return empty array (but log warning)
			logger.warn('ViewerComponent', 'No valid files list available, returning empty array')
			this.internalFilesList = []
			return []
		},

		updateProgress(show, value = 0, message = '', details = '', indeterminate = true) {
			this.loadingProgress = {
				show,
				value,
				message,
				details,
				indeterminate,
			}
		},

		/**
		 * Say how much of the model has arrived. The download is the first half of the bar.
		 *
		 * @param {number} received - Bytes so far
		 * @param {number} total - Bytes in all, 0 when the server did not say
		 */
		showDownload(received, total) {
			this.updateProgress(
				true,
				total > 0 ? Math.round((received / total) * 50) : 0,
				this.t('threedviewer', 'Downloading model...'),
				total > 0 ? `${inMegabytes(received)} / ${inMegabytes(total)}` : inMegabytes(received),
				false,
			)
		},

		/**
		 * Open the model in the full 3D Viewer app (new tab)
		 */
		openInFullViewer() {
			window.open(this.fullViewerUrl, '_blank', 'noopener,noreferrer')
		},

		toggleDesign() {
			this.showDesign = !this.showDesign
			if (this.showDesign) {
				this.showStats = false
				this.showTools = false
			}
		},

		toggleStats() {
			this.showStats = !this.showStats
			if (this.showStats) {
				this.showDesign = false
				this.showTools = false
			}
		},

		/** Show the Tools panel, in the place Model info and an OpenSCAD design's settings have. */
		async openTools() {
			this.showStats = false
			this.showDesign = false
			this.showTools = true
			const tools = await this.loadTools()
			if (!tools) {
				this.showTools = false
			}
		},

		/** Put the panel away; what was made with it stays on the model. */
		closeTools() {
			this.showTools = false
			this.$refs.toolsButton?.focus()
		},

		/**
		 * Load the tools for the model on screen, once.
		 *
		 * @return {Promise<?object>} The tools (light/lightTools.js); null when the model has
		 *   gone meanwhile, or they could not be loaded
		 */
		async loadTools() {
			const load = this.loadSerial
			try {
				const { createLightTools } = await import('../light/lightTools.js')
				if (this.tools || load !== this.loadSerial || !this.isActive || !this.linkModel || !this.renderer) {
					return this.tools
				}
				this.tools = markRaw(createLightTools({
					scene: this.scene,
					renderer: toRaw(this.renderer),
					model: this.linkModel,
					camera: () => this.camera,
					controls: () => this.controls,
					units: () => this.sceneUnits(),
					sourceFile: () => this.sourceFile ?? null,
					linkedParts: () => {
						const { linkParts, showLinkedParts } = this
						showLinkedParts?.()
						this.forgetLinkedParts()
						return linkParts
					},
					// An AR file that waits for its tap shows the parts there were
					partsChanged: () => this.viewInAR.dropReady(),
				}))
			} catch (error) {
				logger.error('ViewerComponent', 'Could not load the tools', error)
				this.$emit('push-toast', { type: 'error', title: this.t('threedviewer', 'Tools'), message: this.t('threedviewer', 'Network error. Please check your connection and try again.') })
			}
			return this.tools
		},

		/** Let go of the tools, with what was made with them, for a model that is going. */
		dropTools() {
			this.showTools = false
			this.tools?.dispose()
			this.tools = null
		},

		/** @return {{scale: number, perFileUnit: number, unit: string}} The model's units, for the tools */
		sceneUnits() {
			const of = [this.effectiveFilename, this.linkModel, this.chosenUnit]
			return { scale: millimetresPerUnit(...of), perFileUnit: millimetresPerFileUnit(...of), unit: defaultDisplayUnit(...of) }
		},

		captureScreenshot() {
			if (!this.renderer) return
			const name = this.basename?.replace(/\.[^.]+$/, '') || 'model'
			this.screenshotComposable.captureAndDownload(this.renderer, {
				format: 'png',
				filename: `${name}-screenshot.png`,
			})
		},

		computeModelStats() {
			if (!this.scene || !this._THREE) return
			let meshes = 0
			let vertices = 0
			let faces = 0
			let splats = 0
			// What the list of parts would list
			let pieces = 0
			const box = new this._THREE.Box3()
			let hasGeometry = false

			// Without the marks measuring leaves in the scene
			const shown = this.scene.children.filter((child) => child.name !== 'measurementGroup')
			shown.forEach((top) => top.traverse((child) => {
				// A tool's highlight, or the model's edges
				if (child.userData?.tdvHelper) {
					return
				}
				if (child.geometry && (child.isMesh || child.isLine || child.isPoints)) {
					pieces++
				}
				// A splat: its splats, and its size from the box that measures it
				// (splats/loadSplat.js); Spark's renderer in the scene is no part of it
				if (child.userData?.tdvSplat) {
					splats += child.userData.tdvSplat.count
				} else if (child.userData?.tdvBoundsProxy) {
					box.expandByObject(child)
					hasGeometry = true
				} else if (child.name === 'tdv-spark' || isDrafting(child)) {
					// Spark's renderer, or text and points that lie in a model from a DXF
				} else if (child.isPoints && child.geometry) {
					// A scan: its points, and its size
					vertices += child.geometry.attributes.position?.count ?? 0
					box.expandByObject(child)
					hasGeometry = true
				} else if (child.isMesh && child.geometry) {
					meshes++
					const pos = child.geometry.attributes.position
					if (pos) vertices += pos.count
					if (child.geometry.index) {
						faces += child.geometry.index.count / 3
					} else if (pos) {
						faces += pos.count / 3
					}
					box.expandByObject(child)
					hasGeometry = true
				}
			}))

			this.modelSize = null
			if (hasGeometry && !box.isEmpty()) {
				const size = new this._THREE.Vector3()
				box.getSize(size)
				this.modelSize = { x: size.x, y: size.y, z: size.z }
			}

			this.modelStats = { meshes, vertices: Math.round(vertices), faces: Math.round(faces), splats, pieces }
			this.loadChosenUnit()
			this.loadArOffNote()
		},

		/**
		 * The line saying why View in AR is off, for a scan, splat or drawing on a device that has a
		 * way. Its words load with it, as the full viewer's panel loads them.
		 */
		async loadArOffNote() {
			this.arOffNote = ''
			if (!this.arOff) {
				return
			}
			const root = this.linkModel
			let list
			if (isFlatDrawing(root)) {
				list = (await import('../drawings/unavailable.js')).DRAWING_UNAVAILABLE
			} else if (root?.userData?.tdvSplat) {
				list = (await import('../splats/unavailable.js')).SPLAT_UNAVAILABLE
			} else {
				list = (await import('../pointclouds/unavailable.js')).POINT_CLOUD_UNAVAILABLE
			}
			if (root === this.linkModel) {
				this.arOffNote = list.find((entry) => entry.key === 'ar')?.note ?? ''
			}
		},

		/**
		 * Say what View in AR is doing or why not: on the page beside the button, rather than in
		 * a toast (useViewInAR's `notify`). An error goes in the urgent line.
		 *
		 * @param {string} type - 'info', 'warning' or 'error'
		 * @param {string} message - The words
		 */
		showArMessage(type, message) {
			const line = type === 'error' ? 'alert' : 'status'
			this.arMessageTimers = this.arMessageTimers ?? {}
			clearTimeout(this.arMessageTimers[line])
			this.arMessage[line] = message
			this.arMessageTimers[line] = setTimeout(() => {
				this.arMessage[line] = ''
			}, AR_MESSAGE_MS[line])
		},

		/** Clear what View in AR said last, for a new press. */
		clearArMessages() {
			for (const line of ['status', 'alert']) {
				clearTimeout(this.arMessageTimers?.[line])
				this.arMessage[line] = ''
			}
		},

		/**
		 * View in AR: put the open model in the room at real size (useViewInAR, the same
		 * flow as the full viewer's). On an iPhone or iPad this opens AR Quick Look with a
		 * USDZ file made here; on Android Chrome it starts a WebXR session over the camera
		 * with this viewer's renderer, scene and camera, and hands the frames back after.
		 */
		async startViewInAR() {
			if (!this.showAr || this.arBusy) {
				return
			}
			// A scan or a splat: say why, since a tap on a phone shows no description
			if (this.arOff) {
				this.showArMessage('info', this.arOffNote)
				return
			}
			const renderer = toRaw(this.renderer)
			const model = this.linkModel
			if (!renderer || !model || !this.scene || !this.camera || renderer.xr.isPresenting) {
				return
			}
			this.clearArMessages()
			// The size chosen for the file, if it is still being asked for. A second tap
			// meanwhile is the same press.
			if (this.arWaiting) {
				return
			}
			this.arWaiting = true
			try {
				await this.chosenUnitLoad
			} finally {
				this.arWaiting = false
			}
			if (toRaw(this.renderer) !== renderer || this.linkModel !== model) {
				return
			}
			if (this.arPath === AR_PATH.WEBXR) {
				// Needed before a session can draw; drawing outside one is unchanged
				renderer.xr.enabled = true
			}

			const result = await this.viewInAR.start({
				object: model,
				millimetresPerUnit: millimetresPerUnit(this.effectiveFilename, model, this.chosenUnit),
				triangles: this.modelStats?.faces ?? 0,
				hold: () => this.tools?.hold() ?? (() => {}),
				notify: (type, message) => this.showArMessage(type, message),
				xr: {
					renderer,
					scene: this.scene,
					camera: this.camera,
					// The session's loop draws; the orbit controls rest, as the phone is the camera
					renderFrame: () => this.drawFrame({ controls: false }),
					// The session has given the renderer back: the page draws its own frames
					// again, unless the viewer has since moved on to another file or closed
					onEnd: () => {
						if (toRaw(this.renderer) !== renderer) {
							return
						}
						// A phone turned during the session: the page's size was left alone until now
						this.pauseDrawing()
						this.resumeDrawing()
					},
				},
			})

			// The session draws the frames now
			if (result.status === 'session') {
				this.pauseDrawing()
			}
		},

		/**
		 * Ask for the unit chosen for the file, for a file that records none. An answer for
		 * a file since replaced is dropped; a failed one leaves the format's own. View in AR
		 * waits for the answer, so the model is put in the room at the size chosen for it.
		 *
		 * @return {Promise<void>} Settled once the answer is in, or there is none to ask for
		 */
		loadChosenUnit() {
			this.chosenUnitLoad = this.readChosenUnit()
			return this.chosenUnitLoad
		},

		/**
		 * Offer an OpenSCAD design as an STL, unless whoever shared it turned downloading off:
		 * on a link the page says so, and for a colleague's share the server is asked.
		 *
		 * @param {THREE.Object3D} object - The design, drawn
		 */
		async offerDesignDownload(object) {
			this.designDownload = false
			if (!this.scadDesign || isFlatDrawing(object) || !mayDownload()) {
				return
			}
			const fileId = this.settingsFileId
			let allowed = true
			if (!isPublicShare()) {
				try {
					allowed = (await createFileSettingsApi({ fileId }).get()).canDownload
				} catch (error) {
					logger.warn('ViewerComponent', 'Could not read whether the design may be downloaded', error)
				}
			}
			if (fileId === this.settingsFileId) {
				this.designDownload = allowed
			}
		},

		/** loadChosenUnit's request */
		async readChosenUnit() {
			this.chosenUnit = null
			const share = getPublicShareContext()
			const fileId = this.settingsFileId
			if (!fileId || !isUnitChangeable(this.effectiveFilename, this.linkModel)) {
				return
			}
			try {
				const { unit } = await createFileSettingsApi({ fileId, shareToken: share?.token ?? null }).get()
				if (fileId === this.settingsFileId) {
					this.chosenUnit = unit
					this.tools?.unitsChanged()
				}
			} catch (error) {
				logger.warn('ViewerComponent', 'Could not read the file\'s unit', error)
			}
		},

		/**
		 * Turn a scan or splat the way its file's settings say is up (useFileUp in the full viewer),
		 * for everyone who opens it, public-link visitors too. A failed read keeps the
		 * format's own; an answer for a file since replaced is dropped.
		 *
		 * @param {object} object3D - The scan
		 * @param {object} THREE - three.js
		 */
		async applySavedUp(object3D, THREE) {
			const share = getPublicShareContext()
			const fileId = this.settingsFileId
			// A scan or a splat (splats/loadSplat.js)
			const cloud = object3D.userData.tdvPointCloud ?? object3D.userData.tdvSplat
			let up
			try {
				({ up } = await createFileSettingsApi({ fileId, shareToken: share?.token ?? null }).get())
			} catch (error) {
				logger.warn('ViewerComponent', 'Could not read which way is up', error)
				return
			}
			if (!up || up === cloud.up || fileId !== this.settingsFileId) {
				return
			}
			const { applyUp } = await import('../pointclouds/upAxis.js')
			applyUp(object3D, up)
			cloud.up = up
			if (cloud.colourBy === 'height') {
				const { setColourBy } = await import('../pointclouds/buildPointCloud.js')
				setColourBy(object3D, 'height')
			}
			this.fitCameraToModel(object3D, THREE)
		},

		/** Let go of Spark's renderer for a splat that is no longer shown. */
		dropSplatHost() {
			this.splatHost?.dispose()
			this.splatHost = null
		},

		formatNumber(n) {
			return typeof n === 'number' ? displayCount(n) : n
		},

		/**
		 * Initialize the 3D viewer
		 * Sets up Three.js scene, camera, controls, and loads the model
		 */
		async initViewer() {
			// Only the latest load says whether the model opened: a load for a file that has
			// since changed is dropped when it finishes
			const load = ++this.loadSerial
			this.loadFailure = null
			// Each load is stopped by its own signal: when the reader moves on, when a later load
			// takes its place, and when the viewer closes (beforeUnmount)
			this.loadController?.abort()
			const controller = this.loadController = new AbortController()
			const { signal } = controller
			const stopped = () => {
				if (signal.aborted && load === this.loadSerial) {
					logger.info('ViewerComponent', 'Loading cancelled', { filename: this.filename })
					this.updateProgress(false)
				}
				return signal.aborted
			}
			try {
				this.updateProgress(true, 0, this.t('threedviewer', 'Initializing 3D viewer...'), '', false)

				// View in AR was for the previous model: its session ends, its file is let go
				this.viewInAR.stop().catch((error) => logger.warn('ViewerComponent', 'The AR session was already over', error))
				this.viewInAR.dropReady()
				this.clearArMessages()

				// Clean up any existing WebGL context first
				this.cleanupWebGLContext()

				// This load's canvas
				await this.$nextTick()
				if (stopped()) {
					return
				}
				if (!this.$refs.canvas) {
					throw new Error('Canvas element not available')
				}

				// Import Three.js dynamically
				this.updateProgress(true, 10, this.t('threedviewer', 'Loading 3D engine...'), '', false)

				const THREE = await import(/* webpackChunkName: "three" */ 'three')
				const { OrbitControls } = await import(/* webpackChunkName: "OrbitControls" */ 'three/examples/jsm/controls/OrbitControls.js')
				this._THREE = THREE

				// Check cancellation after imports
				if (stopped()) {
					return
				}

				// Setup scene - manually create for now (composable expects container without canvas)
				this.updateProgress(true, 20, this.t('threedviewer', 'Setting up 3D scene...'), '', false)

				// Create scene
				this.scene = markRaw(new THREE.Scene())
				this.scene.background = new THREE.Color(0xf0f0f0)

				// Store in composable for state management
				this.sceneComposable.scene.value = this.scene

				// Create renderer
				try {
					this.renderer = new THREE.WebGLRenderer({
						canvas: this.$refs.canvas,
						antialias: true,
						alpha: false,
						premultipliedAlpha: false,
						preserveDrawingBuffer: true, // Required for screenshots
						powerPreference: 'high-performance',
						failIfMajorPerformanceCaveat: false,
						desynchronized: true,
					})
				} catch (error) {
					throw graphicsError(error)
				}
				this.metalReflections = markRaw(createMetalReflections())
				this.renderer.setSize(this.$refs.canvas.clientWidth, this.$refs.canvas.clientHeight)
				// Many phones have 3 pixels to a CSS pixel: past 2 nobody sees the difference, and
				// each frame costs more than twice as much
				this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
				this.renderer.shadowMap.enabled = false
				this.renderer.outputColorSpace = THREE.SRGBColorSpace

				// Store in composable
				this.sceneComposable.renderer.value = this.renderer

				// Suppress specific WebGL warnings
				this.setupWebGLErrorHandling()

				// Setup camera and controls using composable
				this.updateProgress(true, 25, this.t('threedviewer', 'Setting up camera...'), '', false)

				const aspect = this.$refs.canvas.clientWidth / this.$refs.canvas.clientHeight
				this.camera = markRaw(new THREE.PerspectiveCamera(75, aspect, 0.1, 1000))
				this.camera.position.z = 5
				this.fittedAt = null

				// Store in composable
				this.cameraComposable.camera.value = this.camera

				// Setup controls
				this.controls = markRaw(new OrbitControls(this.camera, this.renderer.domElement))
				this.controls.enableDamping = true
				if (this.embed) {
					shareScrolling(this.renderer.domElement, () => this.sayWheelZooms())
				}

				// Store in composable
				this.cameraComposable.controls.value = this.controls

				this.followSize()

				// Add lights using composable
				this.updateProgress(true, 30, this.t('threedviewer', 'Setting up lighting...'), '', false)

				// Use composable for lighting setup
				this.sceneComposable.setupLighting()
				this.applySettings(this.camera)

				// Load model
				this.updateProgress(true, 40, this.t('threedviewer', 'Loading 3D model...'), '', false)

				const failure = await this.loadModel(THREE, controller)

				// Check cancellation after model load
				if (stopped()) {
					return
				}

				// The model did not open, and the light viewer says why: Nextcloud's Viewer
				// is told it is done, so it keeps the light viewer rather than its own
				// "Error loading"
				if (failure) {
					this.loadFailure = failure
					this.$emit('update:loaded', true)
					return
				}

				// Start animation loop
				this.updateProgress(true, 95, this.t('threedviewer', 'Finalizing...'), '', false)
				this.animate()

				// Mark as loaded
				this.hasLoaded = true
				this.computeModelStats()

				// Hide progress and tell Viewer we're done loading
				this.updateProgress(false)
				this.$emit('update:loaded', true)

			} catch (err) {
				// Don't show errors if loading was cancelled
				if (stopped()) {
					return
				}

				logger.error('ViewerComponent', 'Error initializing viewer', err)
				this.updateProgress(false)
				// Said here, as a model that did not open is: in Files, an error emitted would
				// become Nextcloud's "Error loading", and a public page hears none
				this.loadFailure = createErrorState(err)
				this.$emit('update:loaded', true)
			}
		},

		/**
		 * Load model with multiple associated files (e.g., OBJ with MTL)
		 * @param {object} result - Result from loadModelWithDependencies
		 * @param {object} THREE - Three.js module
		 * @param {string} fallbackExtension - Extension to dispatch on when the main
		 *   file carries no name of its own, as on a single-file public share
		 * @param {number|string} fileId - File id the calling load started with
		 * @param {?Map<number, object>} statuses - Thumbnail status the calling load
		 *   received before downloading
		 * @param {AbortController} controller - Stops the calling load
		 */
		async loadModelWithFiles(result, THREE, fallbackExtension, fileId, statuses, controller) {
			try {
				logger.info('ViewerComponent', 'Loading model with files', {
					mainFile: result.mainFile.name,
					dependencies: result.dependencies.length,
				})

				// The main file names itself when it can. A single-file public share has
				// no path to take a name from, so fall back to the extension we already
				// dispatched on rather than handing the registry a '/'.
				const mainName = result.mainFile.name || ''
				const extension = mainName.includes('.')
					? mainName.split('.').pop().toLowerCase()
					: (fallbackExtension || '').toLowerCase()

				// Create a mock context for multi-file loading
				const context = {
					THREE,
					scene: this.scene,
					renderer: this.renderer,
					fileId,
					fileName: mainName,
					abortController: controller,
					additionalFiles: result.dependencies, // Pass dependencies to loader
					applyWireframe: (enabled) => this.applyWireframe(enabled),
					ensurePlaceholderRemoved: () => removePlaceholders(this.scene),
				}

				// Convert main file to ArrayBuffer
				const arrayBuffer = await result.mainFile.arrayBuffer()

				// Load model using the registry
				const { loadModelByExtension } = await import('../loaders/registry.js')
				const modelResult = await loadModelByExtension(extension, arrayBuffer, context)
				controller.signal.throwIfAborted()

				if (modelResult && modelResult.object3D) {
					this.modelRoot = modelResult.object3D
					this.scene.add(this.modelRoot)
					this.metalReflections.apply(this.modelRoot)

					// Fit camera to model
					this.fitCameraToModel(this.modelRoot, THREE)

					// Update progress
					this.updateProgress(true, 100, this.t('threedviewer', 'Model loaded'), '', false)
					logger.info('ViewerComponent', 'Model loaded successfully')

					// Capture thumbnail for supported 3D formats
					this.captureThumbnail(modelResult.object3D, extension, fileId, statuses, result.allFiles)

					// Initialize animations if present
					if (modelResult.animations && modelResult.animations.length > 0) {
						this.animationComposable.initAnimations(this.modelRoot, modelResult.animations)
						// Update data properties for reactivity - check composable's hasAnimations to ensure initialization succeeded
						this.hasAnimations = this.animationComposable.hasAnimations.value
						this.isAnimationPlaying = this.animationComposable.isPlaying.value
						logger.info('ViewerComponent', 'Animations initialized', {
							count: modelResult.animations.length,
							clips: modelResult.animations.map(clip => clip.name || 'unnamed'),
							hasAnimations: this.hasAnimations,
							isAnimationPlaying: this.isAnimationPlaying,
							composableHasAnimations: this.animationComposable.hasAnimations.value,
						})
					} else {
						// Reset animation state if no animations
						this.hasAnimations = false
						this.isAnimationPlaying = false
						logger.info('ViewerComponent', 'No animations found in model')
					}

					// Check for loading warnings (missing files/textures)
					// A loader that reads the files itself knows better which it lacked
					const missingFiles = modelResult.missingFiles ?? result.missingFiles ?? []
					const totalMissing = missingFiles.length + (context.missingTextures?.length || 0)
					const warnings = []
					if (totalMissing > 0) {
						const missingList = [
							...missingFiles,
							...(context.missingTextures || []),
						]

						logger.warn('ViewerComponent', 'Model loaded with warnings', {
							missingCount: totalMissing,
							missingFiles: missingList,
						})

						warnings.push(missingFilesToast(missingFiles, context.missingTextures))
					}
					const problems = problemsToast(reportOf(modelResult.object3D).problems)
					if (problems) {
						warnings.push(problems)
					}
					// Named, but more than the viewer fetches: not looked for, so not called missing
					const skipped = skippedFilesToast(result.skippedFiles)
					if (skipped) {
						warnings.push(skipped)
					}
					for (const warning of warnings) {
						this.$emit('push-toast', warning)
					}

					// Emit success event
					this.$emit('model-loaded', {
						filename: result.mainFile.name,
						fileId,
						dependencies: result.dependencies.length,
					})

					// Check for texture loading issues after model loads successfully
					// This allows time for texture loading attempts to complete
					setTimeout(() => {
						this.checkForTextureIssues()
					}, 2000)
				} else {
					throw new Error('No valid 3D object returned from loader')
				}

			} catch (error) {
				// Said by loadModel, which this is part of: an `error` would have Nextcloud's
				// Viewer put "Error loading" in the light viewer's place
				logger.error('ViewerComponent', 'Error loading model with files', error)
				throw error
			}
		},

		/**
		 * Load a 3D model from file ID
		 * @param {object} THREE - Three.js module
		 * @param {AbortController} controller - Stops this load: its download and its loader
		 * @return {Promise<?object>} Why it did not open (createErrorState), or nothing when it
		 *   opened or the load was cancelled
		 */
		async loadModel(THREE, controller) {
			const { signal } = controller
			try {
				// An earlier version comes with no name of its own, so its download is asked for
				// first: the answer has the file's name
				const version = this.version
				this.versionPath = ''
				let response = null
				if (version) {
					const download = await downloadVersion(version, { signal })
					signal.throwIfAborted()
					response = download.response
					this.versionPath = download.path
				}

				// Extract extension from filename
				const extension = this.effectiveFilename.split('.').pop().toLowerCase()

				// Everything this load needs later is read now, not when it finishes: the
				// `fileid` watcher can start another load in this instance meanwhile.
				const fileId = this.fileid || version?.fileId

				// Wait for the thumbnail status before any bytes are downloaded: the etag it
				// reports is what the upload is stored under, so it must not be newer than
				// the model the render is made from, and only a status that has arrived
				// guarantees that. It never fails the load; a failed status only skips the
				// capture. The instance keeps the latest load's entry (not reactive data,
				// on purpose) only to tell a superseded load; it is claimed before the wait
				// so a slower earlier load cannot take it back.
				const thumbnailLoad = { statuses: null }
				this.thumbnailStatus = thumbnailLoad
				// A version's picture and numbers are not the file's: with no status, none are stored
				if (this.enableThumbnails && !version) {
					thumbnailLoad.statuses = await awaitStatusBeforeDownload({ fileId, extension })
				}
				signal.throwIfAborted()
				const statuses = thumbnailLoad.statuses

				logger.info('ViewerComponent', 'Loading model', {
					filename: this.filename,
					extension,
					fileId,
					mime: this.mime,
					davPath: this.davPath,
				})

				// Extract directory path from filename for multi-file loading
				const dirPath = this.filePath.substring(0, this.filePath.lastIndexOf('/'))

				// A format that names files beside it (viewer-config's multiFile)
				const isMultiFile = MULTI_FILE_FORMATS.includes(extension)

				if (isMultiFile) {
					logger.info('ViewerComponent', 'Multi-file format detected, loading with dependencies')

					try {
						// Load model with dependencies for multi-file formats.
						// effectiveFilename, not filename: the main file is named after what
						// is passed here, and on a single-file public share the raw prop is
						// '/' — which leaves the loader with no extension to dispatch on and
						// silently drops every dependency it just fetched.
						const result = await loadModelWithDependencies(
							fileId,
							this.effectiveFilename,
							extension,
							dirPath,
							{
								signal,
								response,
								onModelBytes: (loaded, total) => this.showDownload(loaded, total),
								onCompanionBytes: (loaded) => this.updateProgress(true, 50, this.t('threedviewer', 'Loading the files the model uses…'), loaded > 0 ? inMegabytes(loaded) : '', false),
							},
						)
						signal.throwIfAborted()

						logger.info('ViewerComponent', 'Multi-file loading successful', { mainFile: result.mainFile?.name })

						// Process the result and load the model
						await this.loadModelWithFiles(result, THREE, extension, fileId, statuses, controller)
						return

					} catch (error) {
						// The model's own download, or the model itself, says why: loaded on
						// its own, it would fail the same way, as would one the browser has no
						// room for
						if (isModelError(error) || outOfMemory(error) || signal.aborted) {
							throw error
						}
						logger.warn('ViewerComponent', 'Multi-file loading failed, falling back to single-file', error)
						// Continue to single-file loading below
					}
				}

				// Single-file loading (fallback or non-multi-file formats)
				// Fetch model data from ApiController endpoint
				this.updateProgress(true, 0, this.t('threedviewer', 'Downloading model...'), this.filePath, false)
				// buildFileUrl resolves to the token-keyed public endpoint on a share
				// page, where the session-authenticated route below would 404.
				if (version && response.bodyUsed) {
					response = (await downloadVersion(version, { signal })).response
				}
				response ??= await fetch(buildFileUrl(fileId), { signal })

				if (!response.ok) {
					throw downloadError(response.status, `Failed to fetch model: ${response.status} ${response.statusText}`)
				}

				// Get array buffer with progress tracking
				const contentLength = response.headers.get('content-length')
				const total = contentLength ? parseInt(contentLength, 10) : 0

				const downloading = (receivedLength) => this.showDownload(receivedLength, total)

				let arrayBuffer
				if (isScanExtension(extension) || extension === 'ply') {
					// A scan (a PLY may be one) stays a Blob, which the scan reader takes a window at a
					// time; a PLY whose header says it is a splat is held to a splat's ceiling
					const [{ readScanBody }, { plyDownloadLimit }] = await Promise.all([
						import('../pointclouds/blobReader.js'),
						import('../splats/downloadLimit.js'),
					])
					arrayBuffer = await readScanBody(response, { onBytes: downloading, ceilingFor: extension === 'ply' ? plyDownloadLimit : null, signal })
				} else if (isSplatExtension(extension)) {
					// A splat too, within this device's ceiling
					const [{ readScanBody }, { splatDownloadLimit }] = await Promise.all([
						import('../pointclouds/blobReader.js'),
						import('../splats/downloadLimit.js'),
					])
					arrayBuffer = await readScanBody(response, { onBytes: downloading, ...splatDownloadLimit(), signal })
				} else if (total > 0 && response.body) {
					// Track download progress
					const reader = response.body.getReader()
					const chunks = []
					let receivedLength = 0

					while (true) {
						const { done, value } = await reader.read()

						if (done) break

						chunks.push(value)
						receivedLength += value.length
						downloading(receivedLength)
					}

					// Combine chunks into array buffer
					const chunksAll = new Uint8Array(receivedLength)
					let position = 0
					for (const chunk of chunks) {
						chunksAll.set(chunk, position)
						position += chunk.length
					}

					arrayBuffer = chunksAll.buffer
				} else {
					// Fallback if content-length not available
					arrayBuffer = await response.arrayBuffer()
				}

				logger.info('ViewerComponent', 'Downloaded model data', { bytes: arrayBuffer.byteLength ?? arrayBuffer.size })

				// Dynamically load the appropriate loader from registry
				this.updateProgress(true, 50, this.t('threedviewer', 'Loading 3D loader...'), '', false)
				const { loadModelByExtension } = await import(/* webpackChunkName: "loader-registry" */ '../loaders/registry.js')

				// Prepare context for loader
				const context = {
					THREE,
					scene: this.scene,
					renderer: this.renderer,
					wireframe: false,
					fileExtension: extension,
					fileName: this.effectiveFilename,
					abortController: controller,
					applyWireframe: (enabled) => {
						// Simple wireframe toggle implementation
						this.scene.traverse((child) => {
							if (child.isMesh && child.material) {
								child.material.wireframe = enabled
							}
						})
					},
					ensurePlaceholderRemoved: () => removePlaceholders(this.scene),
					hasDraco: true, // DRACO decoders available
					hasKtx2: true, // KTX2 transcoders available
				}

				// The list of parts reads an IFC model's names and properties from its file
				this.sourceFile = extension === 'ifc' && !this.embed ? markRaw(new Blob([arrayBuffer])) : null

				// Load model using registry
				this.updateProgress(true, 60, this.t('threedviewer', 'Parsing 3D model...'), extension.toUpperCase(), false)
				const result = await loadModelByExtension(extension, arrayBuffer, context)
				signal.throwIfAborted()

				if (result && result.object3D) {
					// A scan or splat, turned to its format's up before it is shown
					const cloud = result.object3D.userData?.tdvPointCloud ?? result.object3D.userData?.tdvSplat ?? null
					if (cloud) {
						const { applyUp } = await import('../pointclouds/upAxis.js')
						applyUp(result.object3D, cloud.up)
						signal.throwIfAborted()
					}
					// Add loaded model to scene
					this.updateProgress(true, 80, this.t('threedviewer', 'Adding model to scene...'), '', false)
					this.scene.add(result.object3D)
					this.metalReflections.apply(result.object3D)
					// A splat is drawn by Spark, with this viewer's renderer (splats/sparkHost.js).
					// Closed while it attaches, the viewer has already been cleaned up
					this.dropSplatHost()
					if (result.object3D.userData?.tdvSplat) {
						const { attachSpark } = await import('../splats/sparkHost.js')
						const host = await attachSpark(this.scene, this.renderer)
						if (signal.aborted) {
							host.dispose()
							return
						}
						this.dropSplatHost()
						this.splatHost = markRaw(host)
					}

					// Auto-fit camera to model
					this.updateProgress(true, 90, this.t('threedviewer', 'Positioning camera...'), '', false)
					this.fitCameraToModel(result.object3D, THREE)
					if (cloud) {
						this.applySavedUp(result.object3D, THREE)
					}

					logger.info('ViewerComponent', 'Model loaded successfully')

					// Capture thumbnail for supported 3D formats
					this.captureThumbnail(result.object3D, extension, fileId, statuses)

					// Initialize animations if present
					if (result.animations && result.animations.length > 0) {
						this.animationComposable.initAnimations(result.object3D, result.animations)
						// Update data properties for reactivity - check composable's hasAnimations to ensure initialization succeeded
						this.hasAnimations = this.animationComposable.hasAnimations.value
						this.isAnimationPlaying = this.animationComposable.isPlaying.value
						logger.info('ViewerComponent', 'Animations initialized', {
							count: result.animations.length,
							clips: result.animations.map(clip => clip.name || 'unnamed'),
							hasAnimations: this.hasAnimations,
							isAnimationPlaying: this.isAnimationPlaying,
							hasLoaded: this.hasLoaded,
							hasAnimationsComputed: this.hasAnimationsComputed,
							composableHasAnimations: this.animationComposable.hasAnimations.value,
						})
					} else {
						// Reset animation state if no animations
						this.hasAnimations = false
						this.isAnimationPlaying = false
						logger.info('ViewerComponent', 'No animations found in model')
					}

					const leftOut = leftOutToast(result.leftOut)
					if (leftOut) {
						this.$emit('push-toast', leftOut)
					}

					// Check for texture issues after a delay to allow textures to load
					// The CSP error handler will show the warning if CSP errors are detected
					setTimeout(() => {
						this.checkForTextureIssues()
					}, 2000)
				} else {
					throw new Error('Loader did not return a valid object3D')
				}

			} catch (err) {
				// initViewer puts the progress of a stopped load away, unless a later one has it
				if (signal.aborted) {
					return null
				}
				this.updateProgress(false)
				if (err?.name === 'AbortError') {
					return null
				}
				logger.error('ViewerComponent', 'Error loading model', err)
				// Shown by initViewer, with what to try. Emitting `error` would have
				// Nextcloud's Viewer put "Error loading" in its place
				return createErrorState(err)

			}
		},

		/**
		 * Put the camera where a fit says.
		 *
		 * @param {{position: number[], target: number[]}} fit - From computeCameraFit
		 * @return {number} How far the camera is from the model
		 */
		placeCamera(fit) {
			const distance = fit.position[2] - fit.target[2]
			this.camera.position.set(...fit.position)
			this.camera.lookAt(...fit.target)
			this.camera.near = distance / 100
			this.camera.far = distance * 100
			this.camera.updateProjectionMatrix()
			this.controls?.target.set(...fit.target)
			this.controls?.update()
			this.fittedAt = markRaw(this.camera.position.clone())
			return distance
		},

		/**
		 * Frame the open model as it was at first: to the box it was fitted by, as an animation
		 * may have moved the model since.
		 */
		showWhole() {
			const fit = this.fittedBox && computeCameraFit(this.fittedBox, this.camera.fov, { facing: isFlatDrawing(this.linkModel), aspect: this.camera.aspect })
			if (fit) {
				stopGliding(this.controls)
				this.placeCamera(fit)
			}
		},

		/**
		 * Steer with the keys only for whoever came with the keyboard: Nextcloud's viewer changes
		 * the file with the arrows, also after the model was turned with the mouse.
		 *
		 * @param {FocusEvent} event - The picture got the focus
		 */
		onCanvasFocus(event) {
			this.keysSteer = event.target.matches(':focus-visible')
		},

		/** The wheel scrolled the page around the frame: say once how it zooms. */
		sayWheelZooms() {
			if (this.wheelHint === null) {
				this.wheelHint = this.t('threedviewer', 'Hold {key} and scroll to zoom', { key: /mac/i.test(navigator.platform) ? '⌘' : 'Ctrl' })
				this.wheelHintTimer = setTimeout(() => {
					this.wheelHint = ''
				}, 3000)
			}
		},

		/**
		 * @param {KeyboardEvent} event - A key pressed on the picture
		 */
		onCanvasKey(event) {
			if (this.keysSteer && this.controls && steerByKey(event, this.controls, this.showWhole)) {
				event.preventDefault()
				event.stopPropagation()
			}
		},

		/**
		 * Keep the picture as large as the room it has, which changes with the window, a
		 * phone turned and the Files sidebar.
		 */
		followSize() {
			this.sizeObserver?.disconnect()
			if (typeof ResizeObserver === 'undefined') return
			this.sizeObserver = markRaw(new ResizeObserver(() => {
				this.takeSize()
				this.placeAboveActions()
			}))
			this.sizeObserver.observe(this.$refs.canvas.parentElement)
		},

		/** Keep the panels and notes clear of the buttons, which take two rows on a narrow phone. */
		placeAboveActions() {
			const height = this.$refs.actions?.offsetHeight
			if (height) {
				this.$el.style.setProperty('--viewer-actions-height', `${height}px`)
			}
		},

		/** Draw at the size of the room there is now; a View in AR session has a size of its own. */
		takeSize() {
			const { clientWidth: width, clientHeight: height } = this.$refs.canvas?.parentElement ?? {}
			if (!width || !height || !this.renderer || !this.camera || this.renderer.xr?.isPresenting) return
			const { width: oldWidth, height: oldHeight } = this.$refs.canvas.style
			if (oldWidth === `${width}px` && oldHeight === `${height}px`) return
			this.renderer.setSize(width, height)
			this.camera.aspect = width / height
			this.camera.updateProjectionMatrix()

			// The model was fitted to the room there was: fit it again, unless the reader moved it
			if (this.fittedAt?.distanceTo(this.camera.position) < this.camera.near) {
				this.showWhole()
			}
			// Setting the size clears the picture, and the loop's next frame comes after this one is
			// shown. Before the loop runs the canvas stays black, under the white text of the progress
			if (this.animationFrameId !== null) this.drawFrame()
		},

		/**
		 * Fit camera to view the entire model
		 * @param {THREE.Object3D} object - 3D object to fit camera to
		 * @param {object} THREE - Three.js module
		 */
		fitCameraToModel(object, THREE) {
			if (!object || !this.camera) {
				logger.warn('ViewerComponent', 'Cannot fit camera: missing object or camera')
				return
			}

			try {
				const box = new THREE.Box3().setFromObject(object)

				// Validate bounding box
				if (box.isEmpty()) {
					logger.warn('ViewerComponent', 'Cannot fit camera: model bounding box is empty')
					return
				}

				const size = box.getSize(new THREE.Vector3())
				const center = box.getCenter(new THREE.Vector3())

				// Same framing the background thumbnails use (see computeCameraFit)
				const fit = computeCameraFit(box, this.camera.fov, { facing: isFlatDrawing(object), aspect: this.camera.aspect })
				if (!fit) {
					logger.error('ViewerComponent', 'Invalid camera position calculated', { center })
					return
				}
				this.fittedBox = markRaw(box)
				const cameraDistance = this.placeCamera(fit)
				this.steerFor(object)

				logger.info('ViewerComponent', 'Camera fitted to model', {
					size: { x: size.x.toFixed(2), y: size.y.toFixed(2), z: size.z.toFixed(2) },
					center: { x: center.x.toFixed(2), y: center.y.toFixed(2), z: center.z.toFixed(2) },
					distance: cameraDistance.toFixed(2),
				})

				// What a link's camera is held relative to, and copied relative to
				if (this.linkModel !== object) {
					this.forgetLinkedParts()
				}
				this.linkModel = markRaw(object)
				this.tools?.takeModel(object)
				this.variants = variantsOf(object)
				this.designControls.describe(object, this.designPlace())
				this.designModel.show = (drawn) => this.showRedrawn(drawn, THREE)
				this.offerDesignDownload(object)
				this.applyLinkedView(box)
				this.showEdges()
			} catch (error) {
				logger.error('ViewerComponent', 'Failed to fit camera to model', error)
			}
		},

		/**
		 * Slide a flat drawing, and turn anything else.
		 *
		 * @param {object} object - The model shown, which fittedBox is of
		 */
		steerFor(object) {
			if (isFlatDrawing(object)) {
				steerAsDrawing(this.controls, (this.fittedBox.min.z + this.fittedBox.max.z) / 2)
			} else {
				steerAsModel(this.controls)
			}
		},

		/**
		 * Put the camera where a view link says, the first time this page shows a model
		 * (utils/viewLink.js), show its variant and its edges, cut it as it is cut, hide the
		 * parts it hides and draw a design with its settings. This viewer has no shading modes
		 * or exploded view, so these are all of a link it applies; and it draws in perspective
		 * only, so an orthographic link's zoom is left out. The link holds the camera relative to the
		 * model; an older `cam=` link was in the full viewer's scene, which this viewer
		 * doesn't share, so it is left alone, as it always was here. A camera that no
		 * longer frames the model keeps the usual framing.
		 *
		 * @param {object} box - THREE.Box3 of the model
		 */
		applyLinkedView(box) {
			const view = takeViewFromUrl()
			this.linkEdges = view?.edges ?? null
			if (!view || !this.linkModel) return
			if (view.variant !== undefined) this.selectVariant(view.variant)
			// The model may be another one once it is drawn: flat, or not
			const drawn = view.design
				? this.applyLinkedDesign(view).catch((error) => logger.warn('ViewerComponent', 'Could not draw the design with a view link\'s settings', error))
				: Promise.resolve()
			if (view.parts) this.applyLinkedParts(view.parts)
			if (view.clipping) {
				const load = this.loadSerial
				drawn.then(async () => {
					if (load === this.loadSerial && toolTabs(this.linkModel, 0).includes('crossSection')) {
						(await this.loadTools())?.showCut(view.clipping)
					}
				})
			}
			this.applyLinkedCamera(view, box)
		},

		/**
		 * Draw the model's edges where the link says, or else for a CAD file, unless this
		 * browser's user turned them off for those in the full viewer; there is no switch here.
		 */
		showEdges() {
			const shown = this.linkEdges ?? (edgesKind(this.effectiveFilename) === 'cad' && readEdgesChoice().cad)
			this.modelEdges.show(this.scene, shown ? [this.linkModel] : []).then(() => this.idleDrawing?.wake())
		},

		/**
		 * Put the camera where a view link says.
		 *
		 * @param {object} view - A ViewState
		 * @param {object} box - THREE.Box3 of the model
		 */
		applyLinkedCamera(view, box) {
			if (!view.camera || view.inScene) return
			const linked = view.camera
			const { position, target } = cameraToScene(linked, this.linkModel)
			if (!isUsableCamera(position, target, box)) return
			this.camera.position.set(...position)
			this.controls?.target.set(...target)
			this.camera.lookAt(...target)
			if (linked.projection === 'perspective') this.camera.zoom = linked.zoom
			// The fit set the clipping range for its own distance
			const distance = this.camera.position.distanceTo(this.controls?.target ?? this.camera.position)
			if (distance > 0) {
				this.camera.near = distance / 100
				this.camera.far = distance * 100
			}
			this.camera.updateProjectionMatrix()
			this.controls?.update()
			logger.info('ViewerComponent', 'Camera set from a view link')
		},

		/**
		 * Draw an OpenSCAD design with the settings a view link gives it. The camera and the
		 * hidden parts were for the model drawn with them, so they are put back once it is.
		 *
		 * @param {object} view - A ViewState with `design`
		 */
		async applyLinkedDesign(view) {
			const model = this.linkModel
			const drawing = this.designControls.take(view.design)
			if (!drawing || !(await drawing) || this.linkModel === model) return
			const THREE = await import(/* webpackChunkName: "three" */ 'three')
			if (view.parts) this.applyLinkedParts(view.parts)
			this.applyLinkedCamera(view, new THREE.Box3().setFromObject(toRaw(this.linkModel)))
		},

		/**
		 * Hide what a view link hides (utils/partsInView.js), loaded only for a link that
		 * hides something. A scan or a splat has no parts to hide.
		 *
		 * @param {{count: number, runs: number[]}} parts - The link's parts
		 */
		async applyLinkedParts(parts) {
			const model = this.linkModel
			if (model.userData?.tdvPointCloud || model.userData?.tdvSplat) return
			try {
				const { hidePartsOf } = await import(/* webpackChunkName: "parts-in-view" */ '../utils/partsInView.js')
				if (this.linkModel !== model) return
				const showAll = hidePartsOf(model, parts)
				if (!showAll) {
					logger.info('ViewerComponent', 'A view\'s hidden parts were not applied: the model has other parts than it was made for')
					return
				}
				this.showLinkedParts = showAll
				this.linkParts = parts
				this.partsHidden = true
				this.tools?.takeLinkedParts()
			} catch (error) {
				logger.warn('ViewerComponent', 'Could not hide the parts a view link hides', error)
			}
		},

		/**
		 * Show one of the looks the model comes in.
		 *
		 * @param {?number} variant - The variant's number, null for the file's own look
		 */
		selectVariant(variant) {
			// An AR file that waits for its tap shows the variant before
			this.viewInAR.dropReady()
			const change = () => showVariant(this.linkModel, variant)
			if (this.tools) {
				this.tools.clipping.aroundMaterialSwap(change)
			} else {
				change()
			}
			this.variants = variantsOf(this.linkModel)
		},

		/**
		 * Show an OpenSCAD design as it is drawn with other settings, in place of the model on
		 * screen. The camera stays, unless the new model is of quite another size, or is flat
		 * where the last one was not.
		 *
		 * @param {object} object - The model, as its loader gives it
		 * @param {object} THREE - Three.js module
		 */
		showRedrawn(object, THREE) {
			const old = this.linkModel
			if (!this.scene || !old) {
				disposeObject(object)
				return
			}
			// An AR file that waits for its tap shows the last one
			this.viewInAR.dropReady()
			this.forgetLinkedParts()
			const sizeOf = (model) => new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).length()
			const oldSize = sizeOf(old)
			this.scene.remove(toRaw(old))
			disposeObject(toRaw(old))

			this.modelRoot = markRaw(object)
			this.linkModel = markRaw(object)
			this.scene.add(object)
			this.metalReflections.apply(object)
			this.tools?.takeModel(object)
			this.fittedBox = markRaw(new THREE.Box3().setFromObject(object))
			this.steerFor(object)
			const grown = sizeOf(object) / oldSize
			if (!(grown > 0.5 && grown < 1.5) || isFlatDrawing(object) !== isFlatDrawing(old)) {
				this.showWhole()
			}
			this.computeModelStats()
			this.showEdges()
		},

		/** Save the design, drawn as it is now, as an STL. */
		async downloadDesign() {
			const { downloadDesignStl } = await import('../openscad/designStl.js')
			if (this.linkModel) {
				downloadDesignStl(toRaw(this.linkModel), this.effectiveFilename)
			}
		},

		/** Show every part a view link or the tools hid. */
		showAllParts() {
			this.tools?.parts.showAll()
			this.showLinkedParts?.()
			this.forgetLinkedParts()
		},

		/** Forget the parts a view link hid, for a model that is going. */
		forgetLinkedParts() {
			this.showLinkedParts = null
			this.linkParts = null
			this.partsHidden = false
		},

		/**
		 * Copy a link to this model with the camera, the variant, the cut and the hidden parts as
		 * they are now: the share link for a visitor, the full viewer for a
		 * logged-in user.
		 */
		async copyViewLink() {
			if (!this.camera || !this.controls) return
			const view = { camera: cameraFromScene(this.camera, this.controls, this.linkModel) }
			const parts = this.linkParts ?? this.tools?.partsInView()
			if (parts) {
				view.parts = parts
			}
			const cut = this.tools?.cutInView()
			if (cut) {
				view.clipping = cut
			}
			if (this.linkEdges !== null) {
				view.edges = this.linkEdges
			}
			if (Number.isInteger(this.variants?.shown)) view.variant = this.variants.shown
			const design = this.designControls.changes()
			if (design) view.design = design
			const base = viewerLinkBase({ isPublic: this.isPublic, pageUrl: window.location.href, origin: window.location.origin, fileId: this.fileid })
			try {
				await copyText(buildViewUrl(base, view))
				this.linkCopied = true
				this.linkStatus = this.t('threedviewer', 'Link copied')
				clearTimeout(this.linkCopiedTimer)
				this.linkCopiedTimer = setTimeout(() => {
					this.linkCopied = false
					this.linkStatus = ''
				}, 2000)
			} catch (error) {
				logger.error('ViewerComponent', 'Failed to copy a view link', error)
				this.linkCopied = false
				// Emptied first, so a second failure is a change a screen reader announces
				this.linkStatus = ''
				await this.$nextTick()
				this.linkStatus = this.t('threedviewer', 'Copy failed')
			}
		},

		/**
		 * Animation loop for rendering the 3D scene
		 * Tracks animation frame ID for proper cleanup
		 */
		animate() {
			if (!this.renderer || !this.scene || !this.camera) {
				return
			}

			this.animationFrameId = requestAnimationFrame(this.animate)
			// A picture standing still is drawn a few times a second
			this.idleDrawing ??= markRaw(createIdleDrawing())
			const now = performance.now()
			const moving = (this.animationComposable.mixer.value && this.animationComposable.isPlaying.value) || this.loadingProgress.show || Boolean(this.splatHost?.busy)
			if (this.idleDrawing.skips(now, moving)) {
				return
			}
			this.drawFrame()
			this.idleDrawing.drew(now, this.camera)
		},

		/** Stop the page's own frames: out of sight, or while a View in AR session draws them. */
		pauseDrawing() {
			if (this.animationFrameId !== null) {
				cancelAnimationFrame(this.animationFrameId)
				this.animationFrameId = null
			}
		},

		/** Draw again after pauseDrawing, at the size of the room there is now. */
		resumeDrawing() {
			if (!this.hasLoaded || !this.isActive || this.animationFrameId !== null || this.renderer?.xr?.isPresenting) {
				return
			}
			// An animation goes on from where it stopped, not from where it would have been
			this.lastAnimationTime = 0
			this.takeSize()
			this.animate()
		},

		/**
		 * Draw one frame: the page's loop does each frame, and a View in AR session does
		 * while it runs (without the orbit controls, as the phone is the camera then).
		 *
		 * @param {object} [options] - Options
		 * @param {boolean} [options.controls] - Let the orbit controls move the camera
		 */
		drawFrame({ controls = true } = {}) {
			if (!this.renderer || !this.scene || !this.camera) {
				return
			}

			// Update animation mixer if animations are active
			if (this.animationComposable.mixer.value && this.animationComposable.isPlaying.value) {
				const currentTime = performance.now()
				let deltaTime = 0
				if (this.lastAnimationTime > 0) {
					deltaTime = (currentTime - this.lastAnimationTime) / 1000 // Convert to seconds
				} else {
					// First frame: use a small default delta to start animation smoothly
					// This prevents the animation from being stuck on the first frame
					deltaTime = 0.016 // ~60fps frame time
				}
				this.lastAnimationTime = currentTime
				this.animationComposable.update(deltaTime)
				// Sync data property (only update if changed to avoid unnecessary reactivity)
				if (!this.isAnimationPlaying) {
					this.isAnimationPlaying = true
				}
			} else {
				this.lastAnimationTime = 0
				// Sync data property if animation stopped
				if (this.hasAnimations && this.isAnimationPlaying) {
					this.isAnimationPlaying = false
				}
			}

			if (controls && this.controls) {
				this.controls.update()
			}

			this.tools?.beforeFrame()
			this.renderer.render(this.scene, this.camera)
		},

		/**
		 * Clean up Three.js resources for the current model
		 */
		cleanup() {
			logger.info('ViewerComponent', 'Starting cleanup for model', { filename: this.filename })
			this.modelEdges.clear()
			this.dropSplatHost()

			// Dispose of geometries, materials, and textures; a splat's splats are Spark's
			this.scene.children.forEach((child) => disposeSplat(child))
			this.scene.children.forEach((child) => variantMaterials(child).forEach((material) => this.disposeMaterial(material)))
			this.scene.traverse((object) => {
				if (object.geometry) {
					object.geometry.dispose()
				}
				if (object.material) {
					if (Array.isArray(object.material)) {
						object.material.forEach(material => {
							this.disposeMaterial(material)
						})
					} else {
						this.disposeMaterial(object.material)
					}
				}
			})

			// Clear the scene
			this.scene.clear()

			// Force garbage collection of textures
			if (this.renderer && this.renderer.info) {
				logger.info('ViewerComponent', 'Renderer info before cleanup', { info: this.renderer.info })
			}

			// Dispose of renderer and controls
			this.metalReflections?.dispose()
			if (this.renderer) {
				this.renderer.dispose()
			}
			if (this.controls) {
				this.controls.dispose()
			}

			logger.info('ViewerComponent', 'Cleanup completed for model', { filename: this.filename })
		},

		cleanupWebGLContext() {
			this.dropTools()

			// Restore original WebGL getError method
			if (this.renderer && this.renderer.getContext && this.originalGetError) {
				const context = this.renderer.getContext()
				context.getError = this.originalGetError
				this.originalGetError = null
			}

			// Clear any existing WebGL state
			if (this.renderer) {
				this.cleanup()

				// Give the context up now, as a browser allows only a few; the next load has a
				// canvas of its own
				this.renderer.getContext()?.getExtension?.('WEBGL_lose_context')?.loseContext()

				// Dispose renderer completely
				this.renderer.dispose()
				this.renderer = null
			}

			// Force garbage collection if available
			if (window.gc) {
				window.gc()
			}
		},

		/**
		 * Setup WebGL error handling to suppress harmless warnings
		 * Uses targeted approach instead of global console override
		 */
		setupWebGLErrorHandling() {
			// Suppress specific WebGL warnings that are harmless but noisy
			if (this.renderer && this.renderer.getContext) {
				const context = this.renderer.getContext()

				// Override getError to filter out texture immutable warnings
				const originalGetError = context.getError
				context.getError = () => {
					const error = originalGetError.call(context)
					// Filter out GL_INVALID_OPERATION for texture immutable warnings
					if (error === 1282) { // GL_INVALID_OPERATION
						// Check if this is likely a texture immutable warning
						const stack = new Error().stack
						if (stack && stack.includes('glTexStorage2D')) {
							return 0 // GL_NO_ERROR
						}
					}
					return error
				}

				// Store original method for cleanup
				this.originalGetError = originalGetError

				logger.info('ViewerComponent', 'WebGL error handling configured to suppress texture immutable warnings')
			}
		},

		/**
		 * Dispose of a material and all its textures
		 * @param {THREE.Material} material - Material to dispose
		 */
		disposeMaterial(material) {
			// Dispose all possible texture properties
			const textureProperties = [
				'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap',
				'aoMap', 'displacementMap', 'bumpMap', 'alphaMap', 'lightMap',
				'envMap', 'specularMap', 'specularColorMap', 'specularIntensityMap', 'clearcoatMap', 'clearcoatNormalMap',
				'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap',
				'transmissionMap', 'thicknessMap', 'iridescenceMap', 'iridescenceThicknessMap',
			]

			textureProperties.forEach(prop => {
				if (material[prop]) {
					material[prop].dispose()
					delete material[prop]
				}
			})

			// Dispose the material itself
			material.dispose()
		},

		/**
		 * Set up listener to detect CSP errors for texture loading
		 */
		setupCSPErrorListener() {
			// Track CSP errors
			let cspErrorCount = 0
			const maxErrors = 2 // Show warning after 2 CSP errors

			// Listen for console errors (CSP violations appear in console)
			const originalError = console.error
			// eslint-disable-next-line no-console -- Intentional console override for CSP detection
			const originalWarn = console.warn

			const cspErrorHandler = (message, ...args) => {
				const messageStr = String(message || '')
				const argsStr = args.map(arg => String(arg || '')).join(' ')
				const fullMessage = messageStr + ' ' + argsStr

				// Check for CSP-related errors - be more lenient with matching
				if (fullMessage.includes('Content Security Policy')
				    || fullMessage.includes('CSP')
				    || fullMessage.includes('violates')
				    || (fullMessage.includes('blob:') && (fullMessage.includes('violates') || fullMessage.includes('Refused')))
				    || fullMessage.includes('THREE.GLTFLoader: Couldn\'t load texture blob:')) {
					cspErrorCount++
					logger.warn('ViewerComponent', 'CSP error detected for texture loading', {
						count: cspErrorCount,
						message: messageStr.substring(0, 100),
					})

					// Show warning after detecting CSP errors
					if (cspErrorCount >= maxErrors && !this.showTextureWarning) {
						this.showTextureWarning = true
						logger.info('ViewerComponent', 'Showing texture warning banner due to CSP errors', { count: cspErrorCount })
					}
				}

				// Call original error handler
				originalError.apply(console, [message, ...args])
			}

			// Override console.error temporarily
			console.error = cspErrorHandler

			// Store original for cleanup
			this.cspErrorListener = {
				restore: () => {
					/* eslint-disable no-console -- Restoring original console methods */
					console.error = originalError
					console.warn = originalWarn
					/* eslint-enable no-console */
				},
			}
		},

		/**
		 * Check for texture loading issues after model loads
		 * This detects missing textures that may have failed due to CSP
		 */
		checkForTextureIssues() {
			if (!this.scene) return

			let missingTextures = 0
			let totalTextures = 0

			this.scene.traverse((object) => {
				if (object.material) {
					const materials = Array.isArray(object.material) ? object.material : [object.material]

					materials.forEach((material) => {
						// Check common texture properties
						const textureProps = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']
						textureProps.forEach((prop) => {
							if (material[prop]) {
								totalTextures++
								const texture = material[prop]
								// Check if texture image failed to load
								if (!texture.image || texture.image.width === 0 || texture.image.height === 0) {
									missingTextures++
								}
							}
						})
					})
				}
			})

			// If we have textures but many are missing, likely CSP issue
			if (totalTextures > 0 && missingTextures > 0) {
				const missingRatio = missingTextures / totalTextures
				// Show warning if more than 50% of textures are missing
				if (missingRatio > 0.5) {
					this.showTextureWarning = true
					logger.info('ViewerComponent', 'Texture warning shown due to missing textures', {
						missing: missingTextures,
						total: totalTextures,
						ratio: missingRatio.toFixed(2),
					})
				}
			}
		},

		/**
		 * Toggle animation play/pause
		 */
		toggleAnimation() {
			if (this.animationComposable) {
				this.animationComposable.togglePlay()
				// Update data property for reactivity
				this.isAnimationPlaying = this.animationComposable.isPlaying.value
			}
		},

	},
}
</script>

<style scoped>
.threedviewer-wrapper {
	position: relative;
	width: 100%;
	height: 100%;
	display: flex;
	align-items: center;
	justify-content: center;
}

/* The progress is white: behind it is the Viewer's dark page in Files, but a public link's white one */
.threedviewer-wrapper.showing-progress {
	background: #000;
}

.threedviewer-canvas {
	/* Out of the flow: it has the size of the last room, and must not hold a smaller one open */
	position: absolute;
	inset: 0;
	width: 100%;
	height: 100%;
	display: block;
}

/* Inside the picture, which fills the viewer; so an outline around it would be cut off */
.threedviewer-canvas.has-keys {
	outline: 3px solid var(--tdv-color-primary);
	outline-offset: -3px;
}

.threedviewer-canvas:focus:not(.has-keys) {
	outline: none;
}

/* Says for a moment how the picture is steered; never in the way of the pointer */
.viewer-hint {
	position: absolute;
	top: 16px;
	inset-inline: 16px;
	z-index: 998;
	width: fit-content;
	margin: 0 auto;
	padding: 6px 14px;
	border-radius: var(--tdv-radius-panel);
	background: rgb(0, 0, 0, 0.75);
	color: #fff;
	font-size: var(--tdv-font-size-secondary);
	line-height: 1.4;
	text-align: center;
	pointer-events: none;
}

.threedviewer-progress {
	position: absolute;
	top: 50%;
	inset-inline-start: 50%;
	transform: translate(-50%, -50%);
	text-align: center;
	min-width: 300px;
}

.threedviewer-progress p {
	color: #fff;
	font-weight: 500;
	margin: 8px 0;
}

/*
 * Open in full viewer: an outlined pill, per the mockup.
 *
 * It floats on the preview, where a filled button competes with the model for the eye and a
 * plain one disappears into it. The outline gives it an edge against anything behind it
 * while leaving the render the brightest thing on screen.
 *
 * The class is doubled because NcButton states its own background, border and radius at a
 * specificity a single class ties with, and a tie is decided by which stylesheet the
 * bundler happened to emit last.
 */
.open-in-app-button.open-in-app-button {
	position: absolute;
	top: var(--threedviewer-overlay-top, 60px);
	inset-inline-end: 16px;
	z-index: 1000;
	height: var(--tdv-hit-target);
	padding: 0 20px;
	border: 2px solid var(--tdv-color-primary);
	border-radius: var(--tdv-radius-pill);
	background: var(--tdv-color-surface);
	color: var(--tdv-color-primary-text);
	font-weight: var(--tdv-font-weight-bold);
	box-shadow: 0 2px 8px rgb(0 0 0 / 22%);
}

/* NcButton wraps its default slot in one text span, so the label and the icon are laid out
   by an element of this component's own rather than by the button's flex row — which also
   keeps the rule off a class belonging to somebody else's component. */
.open-in-app-label {
	display: flex;
	gap: 10px;
	align-items: center;
}

/*
 * `!important`: NcButton's hover is `.button-vue--secondary[data-v-…]:hover:not(:disabled)`,
 * which scores (0,4,0) — the same as a doubled class inside this component's scope, and a
 * tie there is settled by emission order rather than by intent.
 *
 * It sets a colour as well as a background, and both have to be answered. Leaving the
 * colour to it turned the label from the accent to `--color-primary-element-light-text`
 * under the pointer: legible, and a different button.
 */
.open-in-app-button.open-in-app-button:hover {
	background: var(--tdv-color-primary-light) !important;
	color: var(--tdv-color-primary-text) !important;
	box-shadow: 0 4px 12px rgb(0 0 0 / 30%);
}

/* Animation control button */
.animation-control-button {
	position: absolute !important;
	top: var(--threedviewer-overlay-top, 60px);
	inset-inline-start: 16px;
	z-index: 1000;
	box-shadow: 0 2px 8px rgb(0 0 0 / 30%);
	min-width: 44px;
	padding: 8px 12px !important;
}

/* Hide Nextcloud Viewer's loading spinner when our progress bar is showing */
.showing-progress .icon-loading,
.showing-progress [class*="loading"] {
	display: none !important;
}

/* Texture warning banner - lighter, less prominent */
.texture-warning-banner {
	position: absolute;
	top: 10px;
	left: 10px;
	right: 10px;
	z-index: 20;
	background: rgb(255, 193, 7, 0.25); /* Increased opacity for better visibility */
	border: 1px solid rgb(255, 193, 7, 0.5);
	border-radius: var(--border-radius-large, 8px);
	padding: 10px 14px;
	box-shadow: 0 1px 4px rgb(0, 0, 0, 0.1);
	max-width: 500px;
	margin: 0 auto;
	backdrop-filter: blur(4px);
}

.texture-warning-content {
	display: flex;
	align-items: flex-start;
	gap: 10px;
	color: var(--tdv-color-text);
}

.texture-warning-icon {
	flex-shrink: 0;
	margin-top: 2px;
	color: var(--tdv-color-warning);
	opacity: 1;
}

.texture-warning-text {
	flex: 1;
	color: var(--tdv-color-surface-sunken);
	text-align: start;
}

.texture-warning-text strong {
	display: block;
	margin-bottom: 3px;
	font-size: 14px;
	font-weight: 600;
	color: var(--tdv-color-surface-sunken);
}

.texture-warning-text p {
	margin: 0;
	font-size: 13px;
	line-height: 1.4;
	opacity: 1;
	color: var(--tdv-color-surface-sunken);
}

/*
 * The primary colours it used to force by hand are what `variant="primary"` paints, now
 * that the variant is passed under the name the component reads. What is left is the fit
 * inside the banner.
 */
.texture-warning-button.texture-warning-button {
	flex-shrink: 0;
	margin-inline-start: auto;
	padding: 6px 12px;
	font-size: 12px;
}

.texture-warning-button .open-in-app-label {
	gap: 6px;
}

.texture-warning-button:hover {
	opacity: 0.85;
}

/* Why the model did not open, over the empty canvas */
.threedviewer-error {
	position: absolute;
	inset: 0;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 8px;
	padding: 24px;
	overflow-y: auto;
	color: var(--tdv-color-text);
	background: var(--tdv-color-surface);
	text-align: center;
}

.threedviewer-error-message {
	margin: 0;
	font-size: 20px;
}

.threedviewer-error-details {
	margin: 0;
	color: var(--tdv-color-text-secondary);
}

.threedviewer-error-suggestions {
	margin: 8px 0 0;
	padding-inline-start: 20px;
	text-align: start;
	list-style: disc;
}

/* Bottom-right action buttons — raised above NC footer bar */
.viewer-bottom-actions {
	position: absolute;
	bottom: var(--threedviewer-overlay-bottom, 56px);
	inset-inline-end: 16px;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: flex-end;
	gap: 6px;
	max-width: calc(100% - 32px);
	z-index: 1000;
}

.viewer-variant-select.viewer-variant-select {
	width: auto;
	max-width: 200px;
	height: 40px;
	margin: 0;
	padding-block: 0;
	padding-inline: 14px 32px;
	border: none;
	border-radius: var(--tdv-radius-pill);

	/* An arrow of its own: Nextcloud's is dark in the light theme */
	background: rgb(0, 0, 0, 0.55) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath fill='%23fff' d='M0 0h10L5 6z'/%3E%3C/svg%3E") no-repeat right 14px center / 10px 6px;
	color: #fff;
	font-size: var(--tdv-font-size-secondary);
	font-weight: bold;
	text-overflow: ellipsis;
	box-shadow: 0 2px 8px rgb(0 0 0 / 30%);
	cursor: pointer;
}

.viewer-variant-select.viewer-variant-select:hover {
	background-color: rgb(0, 0, 0, 0.75);
}

[dir='rtl'] .viewer-variant-select.viewer-variant-select {
	background-position-x: 14px;
}

/* The list itself is drawn by the browser, on its own light or dark background */
.viewer-variant-select.viewer-variant-select option {
	background-color: #222;
	color: #fff;
}

/* Read out, not shown: the button's icon turning into a tick says it visually */
.viewer-link-status {
	position: absolute;
	width: 1px;
	height: 1px;
	overflow: hidden;
	clip-path: inset(50%);
	white-space: nowrap;
}

.viewer-action-btn.viewer-action-btn {
	width: 40px;
	height: 40px;
	border: none;
	border-radius: 50%;
	background: rgb(0, 0, 0, 0.55);
	color: #fff;
	font-size: 18px;
	cursor: pointer;
	display: flex;
	align-items: center;
	justify-content: center;
	box-shadow: 0 2px 8px rgb(0 0 0 / 30%);
	transition: background 0.15s;
}

.viewer-action-btn.viewer-action-btn:hover {
	background: rgb(0, 0, 0, 0.75);
}

.viewer-action-btn.viewer-action-btn.active {
	background: var(--tdv-color-primary);
}

a.viewer-action-btn.viewer-action-btn {
	text-decoration: none;
}

/* View in AR says what it does: a pill with its words beside the icon */
.viewer-action-btn.viewer-action-btn.viewer-ar-btn {
	width: auto;
	gap: 6px;
	padding-block: 0;
	padding-inline: 12px 16px;
	border-radius: var(--tdv-radius-pill);
	font-size: var(--tdv-font-size-secondary);
	font-weight: bold;
	white-space: nowrap;
}

.viewer-action-btn.viewer-action-btn.viewer-ar-btn[aria-disabled='true'] {
	opacity: 0.6;
	cursor: default;
}

/* What is not shown of the model, in the corner across from the buttons */
.viewer-notes {
	position: absolute;
	bottom: var(--threedviewer-overlay-bottom, 56px);
	inset-inline-start: 16px;

	/* Under the panels that open from the buttons, which it can meet on a phone */
	z-index: 998;
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: 6px;
	max-width: min(360px, calc(100% - 32px));
}

/* Above the buttons in the other corner, where there is no room beside them */
@media (max-width: 768px) {
	.viewer-notes {
		bottom: calc(var(--threedviewer-overlay-bottom, 56px) + var(--viewer-actions-height, 40px) + 12px);
	}
}

.viewer-parts-note,
.viewer-sheets-note {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 6px 6px 6px 12px;
	border-radius: var(--border-radius-large, 8px);
	background: rgb(0, 0, 0, 0.75);
	color: #fff;
	font-size: var(--tdv-font-size-secondary);
	line-height: 1.4;
	box-shadow: 0 2px 8px rgb(0 0 0 / 30%);
}

/* Doubled, to outrank Nextcloud's rules for every button (tests/unit/buttonSpecificity.test.js) */
.viewer-parts-show-all.viewer-parts-show-all {
	flex: 0 0 auto;
	min-height: 32px;
	margin: 0;
	padding: 4px 10px;
	border: 1px solid rgb(255 255 255 / 50%);
	border-radius: var(--border-radius, 6px);
	background: transparent;
	color: inherit;
	font: inherit;
	cursor: pointer;
}

.viewer-note-dismiss.viewer-note-dismiss {
	display: flex;
	flex: 0 0 auto;
	align-items: center;
	justify-content: center;
	width: 32px;
	min-width: 32px;
	height: 32px;
	min-height: 32px;
	margin: 0;
	padding: 0;
	border: none;
	border-radius: var(--border-radius, 6px);
	background: transparent;
	color: inherit;
	cursor: pointer;
}

.viewer-note-dismiss.viewer-note-dismiss:hover,
.viewer-note-dismiss.viewer-note-dismiss:focus-visible,
.viewer-parts-show-all.viewer-parts-show-all:hover,
.viewer-parts-show-all.viewer-parts-show-all:focus-visible {
	background: rgb(255 255 255 / 15%);
}

/* What View in AR is doing, or why not, above the buttons */
.viewer-ar-messages {
	position: absolute;
	bottom: calc(var(--threedviewer-overlay-bottom, 56px) + var(--viewer-actions-height, 40px) + 8px);
	inset-inline-end: 16px;
	z-index: 1000;
	display: flex;
	flex-direction: column;
	align-items: flex-end;
	gap: 6px;
	max-width: min(360px, calc(100% - 32px));
	pointer-events: none;
}

.viewer-ar-message {
	margin: 0;
}

.viewer-ar-message.shown {
	padding: 8px 12px;
	border-radius: var(--border-radius-large, 8px);
	background: rgb(0, 0, 0, 0.75);
	color: #fff;
	font-size: var(--tdv-font-size-secondary);
	line-height: 1.4;
	box-shadow: 0 2px 8px rgb(0 0 0 / 30%);
}

.viewer-ar-message--error.shown {
	border-inline-start: 4px solid var(--tdv-color-error);
}

/* No Nextcloud footer under a frame's viewer */
.is-embed .viewer-bottom-actions {
	bottom: 16px;
}

/* Clear of "Open in Nextcloud" and the buttons, both lower here */
.is-embed .viewer-notes {
	bottom: 64px;
}

.viewer-embed-open {
	position: absolute;
	bottom: 16px;
	inset-inline-start: 16px;
	z-index: 1000;
	padding: 4px 10px;
	border-radius: var(--tdv-radius-pill);
	background: rgb(0, 0, 0, 0.55);
	color: #fff;
	font-size: var(--tdv-font-size-secondary);
	text-decoration: none;
}

.viewer-embed-open:hover,
.viewer-embed-open:focus-visible {
	background: rgb(0, 0, 0, 0.75);
	text-decoration: underline;
}

/* Stats panel — positioned above action buttons */
.viewer-stats-panel {
	position: absolute;
	bottom: calc(var(--threedviewer-overlay-bottom, 56px) + var(--viewer-actions-height, 40px) + 12px);
	inset-inline-end: 16px;
	background: rgb(0, 0, 0, 0.75);
	color: #fff;
	border-radius: var(--border-radius-large, 8px);
	padding: 10px 14px;
	z-index: 999;
	min-width: 180px;
	box-shadow: 0 2px 12px rgb(0 0 0 / 40%);
	backdrop-filter: blur(4px);
	font-size: 13px;
}

/* What an OpenSCAD design offers to change, in the same place */
.viewer-design-panel {
	position: absolute;
	bottom: calc(var(--threedviewer-overlay-bottom, 56px) + var(--viewer-actions-height, 40px) + 12px);
	inset-inline-end: 16px;
	z-index: 999;
	box-sizing: border-box;
	width: 300px;
	max-width: calc(100% - 32px);

	/* Clear of "Open in 3D Viewer" above */
	max-height: calc(100% - 220px);
	padding: 12px 16px 16px;
	overflow-y: auto;
	border-radius: var(--tdv-radius-panel);
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
	box-shadow: var(--tdv-shadow-floating);
}

/* Measuring, the cut and the parts, in the same place */
.viewer-tools-panel {
	position: absolute;
	bottom: calc(var(--threedviewer-overlay-bottom, 56px) + var(--viewer-actions-height, 40px) + 12px);
	inset-inline-end: 16px;
	z-index: 999;
	box-sizing: border-box;
	width: 380px;
	max-width: calc(100% - 32px);

	/* Clear of "Open in 3D Viewer" above */
	max-height: calc(100% - 220px);
}

/* Across the lower part of a phone, with the model in view above it */
@media (max-width: 768px) {
	.viewer-tools-panel {
		inset-inline: 8px;
		width: auto;
		max-width: none;
		max-height: 45%;
	}
}

.is-embed .viewer-design-panel {
	bottom: 68px;
	max-height: calc(100% - 84px);
}

.stats-row {
	display: flex;
	justify-content: space-between;
	gap: 16px;
	padding: 3px 0;
}

.stats-label {
	opacity: 0.75;
}

.stats-value {
	font-weight: 600;
	font-variant-numeric: tabular-nums;
}

.stats-note {
	/* Wraps under the numbers instead of widening the panel */
	width: 0;
	min-width: 100%;
	margin: 0;
	font-size: 12px;
	line-height: 1.4;
	opacity: 0.75;
}
</style>

<!-- Not scoped: these parts are the Viewer's, around the file -->
<style>
/* stylelint-disable selector-class-pattern -- the Viewer's own class names */

/*
 * The arrows to the files beside this one are white, for the Viewer's dark page, and a model is
 * shown on a light one: each gets a disc like the buttons on the model. Only while a model is
 * shown (Nextcloud 31-35 keep the ones beside the file shown on the page too).
 */
.modal-mask:has(.viewer__file--active .threedviewer-wrapper, .threedviewer-viewer-element) :is(.prev, .next) .button-vue__icon {
	border-radius: 50%;
	background: rgb(0, 0, 0, 0.55);
	color: #fff;
}

.modal-mask:has(.viewer__file--active .threedviewer-wrapper, .threedviewer-viewer-element) :is(.prev, .next):hover .button-vue__icon {
	background: rgb(0, 0, 0, 0.75);
}

/*
 * Nextcloud 36's viewer cuts off what is below the room it gives a file, where the model
 * reaches down to (viewer/element.js). The Viewer app of 31-35 shows it.
 */
.modal-mask:has(.threedviewer-viewer-element) .modal-container {
	overflow: visible !important;
}
</style>
