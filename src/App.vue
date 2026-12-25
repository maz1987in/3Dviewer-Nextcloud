<template>
	<!--
		App-specific skip link, teleported to <body> so it's reachable early
		in the tab order (before NcContent's nav chrome). Jumps keyboard users
		directly into the 3D viewer, bypassing Nextcloud's app header and the
		file navigation sidebar. Visually hidden until focused.
	-->
	<Teleport to="body">
		<a class="skip-to-viewer" href="#viewer-wrapper" @click.prevent="focusViewer">
			{{ t('threedviewer', 'Skip to 3D viewer') }}
		</a>
	</Teleport>
	<NcContent app-name="threedviewer">
		<FileNavigation
			ref="fileNavigation"
			:selected-file-id="openFileId"
			:default-sort="defaultSort"
			:restore-sort-state="handleRestoreSortState"
			@select-file="onSelectFile"
			@navigate-folder="onNavigateFolder"
			@navigate-type="onNavigateType"
			@navigate-date="onNavigateDate"
			@navigate-viewer="onNavigateViewer"
			@navigate-all="onNavigateAll"
			@list-refreshed="onListRefreshed"
			@open-sample="onRequestSample" />
		<NcAppContent>
			<!-- File Browser View -->
			<FileBrowser
				v-if="showFileBrowser"
				:files="browserFiles"
				:folders="browserFolders"
				:types="browserTypes"
				:dates="browserDates"
				:sort="browserSort"
				:loading="browserLoading"
				:current-path="browserPath"
				:current-type="browserType"
				:current-date="browserDate"
				:selected-file-id="openFileId"
				@select-file="onSelectFile"
				@navigate-folder="onNavigateFolder"
				@navigate-type="onNavigateType"
				@navigate-date="onNavigateDate"
				@navigate-all="onNavigateAll" />

			<!-- 3D Viewer -->
			<div v-else
				id="viewer-wrapper"
				ref="viewerWrapper"
				key="viewer-wrapper"
				tabindex="-1">
				<ToastContainer :toasts="toasts" :panels-beside="panelsAtTheEnd" @dismiss="dismissToast" />

				<!-- With no model open, a sample to try; after a few models, an admin is asked to rate -->
				<ViewerNudges v-if="signedIn"
					:no-model-open="!currentFileId && !isLoading && prefsLoaded"
					:model-opens="modelOpens"
					:sample-requests="sampleRequests"
					@open-file="onOpenSample"
					@browse="$refs.fileNavigation?.changeSort('folders')"
					@toast="pushToast" />

				<!-- Help Panel -->
				<HelpPanel v-if="showHelp" @close="showHelp = false" />

				<!-- Slicer Modal -->
				<SlicerModal
					:is-open="showSlicerModal"
					:model-object="getModelObject()"
					:model-name="getModelName()"
					:file-id="currentFileId"
					:filename="currentFilename"
					:passthrough-formats="slicerPassthroughFormats"
					:export-format="slicerExportFormat"
					:millimetres-per-unit="getModelMillimetresPerUnit()"
					:unit-chosen="getModelUnitChosen()"
					:shown-only="slicerShownOnly"
					:chosenParts="slicerChosen"
					:hold-model="holdModelForSlicer"
					:exportUp="exportUp"
					@close="showSlicerModal = false"
					@success="onSlicerSuccess"
					@error="onSlicerError" />

				<!-- Minimal Top Bar -->
				<MinimalTopBar
					:model-name="openFilename"
					:is-loading="isLoading"
					:fps="fps"
					:show-performance="showPerformance"
					:show-controller="showController"
					:is-mobile="isMobile"
					:has-animations="hasAnimationsComputed"
					:is-animation-playing="isAnimationPlayingComputed"
					:is-gcode-model="isGcodeModel"
					:gcode-color-mode="shownGcodeColorMode"
					:gcode-single-color="gcodeSingleColor"
					:webxr-supported="webxrSupported && !isOff('vr')"
					:webxr-active="webxrActive"
					:ar-path="isOff('ar') ? null : arPath"
					:ar-state="arState"
					@reset-view="onReset"
					@fit-to-view="onFitToView"
					@toggle-performance="onTogglePerformance"
					@toggle-controller="onToggleController"
					@take-screenshot="onTakeScreenshot"
					@toggle-vr="onToggleVR"
					@view-in-ar="onViewInAR"
					@toggle-help="onToggleHelp"
					@toggle-tools="onToggleTools"
					@toggle-animation-play="onToggleAnimationPlay"
					@toggle-gcode-color-mode="onToggleGcodeColorMode"
					@change-gcode-color="onChangeGcodeColor" />

				<!-- Slide-Out Tool Panel -->
				<SlideOutToolPanel
					ref="toolsPanel"
					:walk="walk"
					@panel-opened="toolsPanelOpen = true"
					@panel-closed="toolsPanelOpen = false"
					:auto-rotate="autoRotate"
					:camera-type="cameraType"
					:grid="grid"
					:axes="axes"
					:wireframe="wireframe"
					:edges="edges && edgesFit"
					:model-loaded="modelLoaded"
					:has-multiple-source-files="hasMultipleSourceFiles"
					:performance-mode="performanceMode"
					:theme-mode="themeMode"
					:has-animations="hasAnimations"
					:is-animation-playing="isAnimationPlaying"
					:is-animation-looping="isAnimationLooping"
					:animation-current-time="animationCurrentTime"
					:animation-duration="animationDuration"
					:animation-clip-names="animationClipNames"
					:animation-active-clip-index="animationActiveClipIndex"
					:clipping-active="clippingActive"
					:clipping-mode="clippingMode"
					:clipping-axis="clippingAxis"
					:clipping-position="clippingPosition"
					:clipping-flipped="clippingFlipped"
					:clipping-box-offsets="clippingBoxOffsets"
					:lighting-preset="lightingPreset"
					:lighting-presets="lightingPresetsList"
					:bookmarks="bookmarksList"
					:public-shares="publicShares"
					:embed-offered="embedOffered"
					:point-cloud="pointCloud"
					:splat="splat"
					:drawing="drawing"
					:sheets="modelMeta?.sheets ?? 0"
					:parts-available="modelLoaded && !isGcodeModel"
					:parts="partsApi"
					:off-tools="offTools"
					:colour-by="pointColourBy"
					:point-size="pointSize"
					:up-state="pointUpState"
					@set-up="$refs.viewer?.setUp($event)"
					@set-colour-by="$refs.viewer?.setColourBy($event)"
					@set-point-size="$refs.viewer?.setPointSize($event)"
					:model-path="publicSharesPath"
					:file-id="currentFileId"
					:exploded-view-active="explodedViewActive"
					:exploded-view-available="explodedViewAvailable"
					:exploded-view-factor="explodedViewFactor"
					:toolpath="toolpath"
					:variants="variants"
					:scad-design="scadDesign"
					@set-design-value="$refs.viewer?.setDesignValue($event.name, $event.value)"
					@reset-design="$refs.viewer?.resetDesign()"
					@use-design-set="$refs.viewer?.useDesignSet($event)"
					@save-design-set="$refs.viewer?.saveDesignSet($event)"
					@download-design="$refs.viewer?.downloadDesign()"
					:gcode-color-mode="shownGcodeColorMode"
					:gcode-layer-count="gcodeLayerCount"
					:gcode-layer="gcodeLayer"
					:gcode-layer-z="gcodeLayerZ"
					:gcode-single-layer="gcodeSingleLayer"
					:render-mode="renderMode"
					:exporting="exporting"
					:can-save-export="canSaveExport"
					:download-off="downloadOff"
					:exportUp="exportUp"
					:is-mobile="isMobile"
					:cache-stats="cacheStats"
					:custom-palette="customPalette"
					:transform-gizmo-active="transformGizmoActive"
					:transform-gizmo-mode="transformGizmoMode"
					:measurement-mode="measurementMode"
					:annotation-mode="annotationMode"
					:comparison-mode="comparisonMode"
					:can-compare-versions="canCompareVersions"
					:print-check-active="printCheckActive"
					:can-record-video="canRecordVideo"
					:ar-path="arPath"
					:ar-state="arState"
					@reset-view="onReset"
					@fit-to-view="onFitToView"
					@toggle-auto-rotate="onToggleAutoRotate"
					@toggle-projection="onToggleProjection"
					@toggleWalk="onToggleWalk"
					@copy-view-link="onCopyViewLink"
					@copy-bookmark-link="onCopyBookmarkLink"
					@copy-public-view-link="onCopyPublicViewLink"
					@copy-embed-code="onCopyEmbedCode"
					@toggle-grid="grid = !grid"
					@toggle-axes="axes = !axes"
					@toggle-wireframe="onToggleWireframe"
					@toggleEdges="onToggleEdges"
					@toggle-measurement="onToggleMeasurement"
					@toggle-annotation="onToggleAnnotation"
					@toggle-comparison="onToggleComparison"
					@compare-version="onCompareVersion"
					@toggle-print-check="onTogglePrintCheck"
					@record-turntable="onRecordTurntable"
					@view-in-ar="onViewInAR"
					@toggle-transform-gizmo="onToggleTransformGizmo"
					@set-transform-mode="onSetTransformMode"
					@reset-transform="onResetTransform"
					@cycle-performance-mode="onCyclePerformanceMode"
					@cycle-theme="onCycleTheme"
					@set-palette-color="onSetPaletteColor"
					@reset-palette="onResetPalette"
					@toggle-stats="onToggleStats"
					@take-screenshot="onTakeScreenshot"
					@export-model="onExportModel"
					@save-export="onSaveExport"
					@send-to-slicer="onSendToSlicer"
					@clear-cache="onClearCache"
					@reindex-files="onReindexFiles"
					@toggle-help="onToggleHelp"
					@toggle-animation-play="onToggleAnimationPlay"
					@toggle-animation-loop="onToggleAnimationLoop"
					@animation-seek="onAnimationSeek"
					@animation-step-forward="onAnimationStepForward"
					@animation-step-backward="onAnimationStepBackward"
					@animation-select-clip="onAnimationSelectClip"
					@toggle-clipping="onToggleClipping"
					@set-clipping-mode="onSetClippingMode"
					@set-clipping-axis="onSetClippingAxis"
					@set-clipping-position="onSetClippingPosition"
					@toggle-clipping-flip="onToggleClippingFlip"
					@set-clipping-box-offset="onSetClippingBoxOffset"
					@reset-clipping-box="onResetClippingBox"
					@apply-lighting-preset="onApplyLightingPreset"
					@toggle-exploded-view="onToggleExplodedView"
					@set-exploded-factor="onSetExplodedFactor"
					@set-gcode-color-mode="setGcodeColorMode"
					@select-plate="$refs.viewer?.selectPlate($event)"
					@select-variant="$refs.viewer?.selectVariant($event)"
					@set-gcode-layer="onSetGcodeLayer"
					@toggle-gcode-single-layer="onToggleGcodeSingleLayer"
					@set-render-mode="onSetRenderMode"
					@load-parts="$refs.viewer?.loadParts?.()"
					@add-bookmark="onAddBookmark"
					@load-bookmark="onLoadBookmark"
					@remove-bookmark="onRemoveBookmark" />

				<!-- 3D Viewer -->
				<ThreeViewer
					v-if="prefsLoaded"
					:key="`three-viewer-${viewerKey}`"
					:pushToast="pushToast"
					ref="viewer"
					:tools-panel-open="toolsPanelOpen"
					:isMobile="isMobile"
					:file-id="currentFileId"
					:filename="currentFilename"
					:dir="currentDir"
					:show-grid="grid"
					:show-axes="axes"
					:wireframe="wireframe"
					:edges="edges"
					:background="background"
					:gcode-color-mode="shownGcodeColorMode"
					:gcode-single-color="gcodeSingleColor"
					:show-controller="showController"
					:persist-controller-position="persistControllerPosition"
					:auto-rotate="autoRotate"
					:auto-rotate-speed="autoRotateSpeed"
					:ambient-light-intensity="ambientLightIntensity"
					:directional-light-intensity="directionalLightIntensity"
					:zoom-speed="zoomSpeed"
					:pan-speed="panSpeed"
					:enable-damping="enableDamping"
					:enable-antialiasing="enableAntialiasing"
					:enable-thumbnails="enableThumbnails"
					:performance-mode="performanceMode"
					@vue:mounted="onViewerMounted"
					@measurement-active="measurementMode = $event"
					@walkChanged="walk = $event"
					@annotation-active="annotationMode = $event"
					@comparison-active="comparisonMode = $event"
					@print-check-active="printCheckActive = $event"
					@model-loaded="onModelLoaded"
					@cache-stats-changed="cacheStats = $event"
					@view-applied="onViewApplied"
					@edgesFitChanged="edgesFit = $event"
					@point-cloud-changed="onPointCloudChanged"
					@variant-changed="variants = $event"
					@design-changed="scadDesign = $event"
					@splat-changed="onSplatChanged"
					@parts-ready="partsApi = $event"
					@ar-path-changed="arPath = $event"
					@export-save-changed="canSaveExport = $event"
					@download-allowed-changed="downloadOff = !$event"
					@exportUpChanged="exportUp = $event"
					@ar-state-changed="arState = $event"
					@vrStateChanged="webxrActive = $event"
					@vrSupportChanged="webxrSupported = $event"
					@loading-state-changed="onLoadingStateChanged"
					@fps-updated="onFpsUpdated"
					@animations-initialized="onAnimationsInitialized"
					@push-toast="onPushToast"
					@cycle-performance-mode="onCyclePerformanceMode"
					@error="onError" />
			</div>
		</NcAppContent>
	</NcContent>
</template>

<script>
import { defineAsyncComponent, markRaw } from 'vue'
import ToastContainer from './components/ToastContainer.vue'
import ThreeViewer from './components/ThreeViewer.vue'
import MinimalTopBar from './components/MinimalTopBar.vue'
import SlideOutToolPanel from './components/SlideOutToolPanel.vue'
import SlicerModal from './components/SlicerModal.vue'
import FileNavigation from './components/FileNavigation.vue'
import FileBrowser from './components/FileBrowser.vue'
import { NcContent, NcAppContent } from '@nextcloud/vue'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'
import { VIEWER_CONFIG, SLICER_SETTINGS, usableSettings } from './config/viewer-config.js'
import { applyCacheConfig } from './utils/dependencyCache.js'
import { refreshPlace } from './utils/browserPlace.js'
import { edgesKind, readEdgesChoice, saveEdgesChoice } from './edges/edgesChoice.js'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { getCurrentUser } from '@nextcloud/auth'
import { isPublicShare } from './composables/usePublicShare.js'
import { savedThemeMode } from './composables/useTheme.js'
import { canRecordVideo } from './utils/turntable.js'
import { copyText } from './utils/clipboard.js'
import { buildViewUrl, publicView } from './utils/viewLink.js'
import { bookmarkParts } from './composables/useBookmarks.js'
import { offToolsFor } from './utils/offTools.js'
import { sheetsNote } from './drawings/sheetsNote.js'
import { listLinkShares, modelPath, pickableShares } from './utils/linkShares.js'
import { readInitialState } from './utils/initialState.js'
import { toastMessage } from './utils/error-handler.js'

// At this width the tools panel is a sheet along the bottom, and the cards fill the width
function isPhoneWidth() {
	return window.innerWidth <= 768
}

export default {
	name: 'App',
	components: {
		NcContent,
		NcAppContent,
		FileNavigation,
		FileBrowser,
		ToastContainer,
		ThreeViewer,
		MinimalTopBar,
		SlideOutToolPanel,
		// Opened with Help or ?, so it loads the first time it is
		HelpPanel: defineAsyncComponent(() => import('./components/HelpPanel.vue')),
		SlicerModal,
		ViewerNudges: defineAsyncComponent(() => import('./components/ViewerNudges.vue')),
	},
	props: {
		fileId: { type: [Number, String], default: null },
		filename: { type: String, default: null },
		dir: { type: String, default: null },
	},
	data() {
		// Prefer props if provided (from main.js), otherwise parse from DOM/query params
		const initialFileId = this.fileId || this.parseFileId() || null
		const initialFilename = this.filename || this.parseFilename()
		const initialDir = this.dir || this.parseDir()
		return {
			// Use local data copies to avoid prop mutations
			currentFileId: initialFileId,
			currentFilename: initialFilename,
			currentDir: initialDir,
			// Another one puts a new viewer on the page, as coming from the file browser does
			viewerKey: 0,
			defaultSort: 'viewer', // Always start in viewer mode regardless of prior preference
			// File browser state
			showFileBrowser: false, // Default to viewer, show browser only when navigating to folders/types/dates
			browserFiles: [],
			browserFolders: null,
			browserTypes: null,
			browserDates: null,
			browserLoading: false,
			browserPath: null,
			browserType: null,
			browserDate: null,
			browserSort: null,
			lastBrowserStates: {
				folders: null,
				type: null,
				date: null,
				favorites: null,
			},
			grid: true,
			axes: true,
			wireframe: false,
			// The wireframe this user chose, which is what gets saved: a view link can show
			// the model in wireframe without making it their preference
			ownWireframe: false,
			// Whether CAD files and other files open with their edges drawn (edges/edgesChoice.js),
			// and what a view link or a bookmark shows instead, for the file open now
			edgesChoice: readEdgesChoice(),
			viewEdges: null,
			// False for a model too large for them
			edgesFit: true,
			background: '#f5f5f5',
			autoRotate: false,
			autoRotateSpeed: 2.0,
			cameraType: 'perspective',
			// Whether Walk is offered for what is open, and on (useWalk)
			walk: { offered: false, active: false },
			// Lighting
			ambientLightIntensity: VIEWER_CONFIG.lighting.ambient.intensity,
			directionalLightIntensity: VIEWER_CONFIG.lighting.directional.intensity,
			// Interaction
			zoomSpeed: VIEWER_CONFIG.interaction.zoomSpeed,
			panSpeed: VIEWER_CONFIG.interaction.panSpeed,
			enableDamping: VIEWER_CONFIG.interaction.enableDamping,
			// Performance
			enableAntialiasing: VIEWER_CONFIG.performance.enableAntialiasing,
			// Thumbnails
			enableThumbnails: true,
			animationPresets: [],
			currentPreset: '',
			showController: true,
			persistControllerPosition: true,
			lastError: null,
			modelMeta: null,
			// A scan's summary, and what it is coloured by and how big its points are; null for a mesh
			pointCloud: null,
			// A splat's summary, or null (ThreeViewer's model-loaded splat)
			splat: null,
			// Whether it is a flat drawing (ThreeViewer's model-loaded drawing)
			drawing: false,
			// The keys of the tools that are off for what is open (utils/offTools.js)
			offTools: [],
			pointColourBy: 'height',
			pointSize: 2,
			// Which way is up for it (useFileUp's state), once the server has answered
			pointUpState: null,
			modelLoaded: false,
			hasMultipleSourceFiles: false,
			// Advanced features
			// Whether the tools panel is showing. It owns the right edge at 320px, so the
			// panels opened from it move clear of it rather than under it.
			toolsPanelOpen: false,
			// The model's link shares this user manages, read when the tools panel first
			// opens for it, and the path they were read for
			publicShares: [],
			publicSharesPath: null,
			// Whether the admin lets public links be shown on other sites
			embedEnabled: readInitialState('embed')?.enabled === true,
			measurementMode: false,
			annotationMode: false,
			comparisonMode: false,
			printCheckActive: false,
			transformGizmoActive: false,
			transformGizmoMode: 'translate',
			performanceMode: 'auto',
			themeMode: 'auto',
			// Custom color palette mirrors useTheme.customPalette so the panel
			// shows the active overrides. Kept in sync via onThemePaletteUpdate.
			customPalette: {
				background: null,
				gridColor: null,
			},
			toasts: [],
			lastSortState: null,
			prefsLoaded: false,
			// UI state
			isLoading: false,
			// Models opened, and samples asked for from the navigation (ViewerNudges)
			modelOpens: 0,
			sampleRequests: 0,
			fps: 0,
			showPerformance: true,
			showHelp: false,
			// Known from the start, as the tools panel asks when it is mounted, before this is
			isMobile: isPhoneWidth(),
			showSlicerModal: false,
			slicerPassthroughFormats: [...SLICER_SETTINGS.passthroughFormats],
			slicerExportFormat: SLICER_SETTINGS.exportFormat,
			// Animation state (updated from viewer)
			hasAnimations: false,
			isAnimationPlaying: false,
			isAnimationLooping: false,
			// Cache stats (updated from viewer)
			cacheStats: { enabled: false, count: 0, sizeMB: 0, hits: 0, misses: 0, hitRate: 0 },
			// G-code toolpath color state for topbar controls
			gcodeColorMode: 'gradient',
			gcodeSingleColor: '#ff5722',
			// For a toolpath: its kinds of move, and the plates of a sliced 3MF
			toolpath: null,
			// The looks a glTF file comes in, and the one showing
			variants: null,
			// The settings of an OpenSCAD design (useScadDesign's state)
			scadDesign: null,
			// Clipping plane state
			clippingActive: false,
			clippingMode: 'plane', // 'plane' | 'box'
			clippingAxis: 'y',
			clippingPosition: 0,
			clippingFlipped: false,
			// Box-mode offsets, each 0..1. Synced from the composable after
			// every setBoxOffset call so the slider bindings stay correct.
			clippingBoxOffsets: { xMin: 0, xMax: 0, yMin: 0, yMax: 0, zMin: 0, zMax: 0 },
			// Lighting presets
			lightingPreset: 'default',
			lightingPresetsList: [],
			// Bookmarks
			bookmarksList: [],
			// Animation timeline
			animationCurrentTime: 0,
			animationDuration: 0,
			animationClipNames: [],
			animationActiveClipIndex: 0,
			// The Parts panel's state (usePartsTree's API), once the viewer has loaded it
			partsApi: null,
			// Whether Send to Slicer was asked for only the parts showing
			slicerShownOnly: false,
			// The parts chosen in Parts that Send to Slicer sends, or null for every part
			slicerChosen: null,
			// Exploded view
			explodedViewActive: false,
			explodedViewAvailable: false,
			explodedViewFactor: 0,
			// G-code layer slider
			gcodeLayerCount: 0,
			gcodeLayer: 0,
			gcodeLayerZ: null,
			gcodeSingleLayer: false,
			// Inspection shading: standard, clay, normals, xray
			renderMode: 'standard',
			// An export is running; the panel's format menu waits for it
			exporting: false,
			// Whether an export can be saved into the model's folder (ThreeViewer asks the server)
			canSaveExport: false,
			// Whether whoever shared the model turned downloading off (useDownloadAllowed)
			downloadOff: false,
			// Which way is up in files made for printing, as chosen in Print check
			exportUp: 'y',
			// WebXR
			webxrSupported: false,
			webxrActive: false,
			// View in AR: the way this device has ('quick-look', 'webxr', or 'needs-safari' in an iPhone browser that isn't Safari) or null, and its state
			// ('idle', 'preparing', 'ready', 'active'); both from the viewer
			arPath: null,
			arState: 'idle',
		}
	},
	computed: {
		// How many panels stand side by side at the end of the window, where messages come up:
		// the tools panel, and the card of a tool beside it. On a phone they are sheets.
		panelsAtTheEnd() {
			if (this.isMobile) {
				return 0
			}
			const card = this.measurementMode || this.annotationMode || this.comparisonMode
			return (this.toolsPanelOpen ? 1 : 0) + (card ? 1 : 0)
		},

		// The file open now, which the props name only until another one is picked
		openFileId() {
			return Number(this.currentFileId) || null
		},

		// Its name; a file picked in the app comes with its path
		openFilename() {
			return this.currentFilename?.split('/').pop() || null
		},

		isGcodeModel() {
			return this.toolpath !== null
		},

		edges() {
			return this.viewEdges ?? this.edgesChoice[edgesKind(this.currentFilename)]
		},
		// "By type" stays chosen for the next file, but shows the gradient in one that names no types
		shownGcodeColorMode() {
			return this.gcodeColorMode === 'feature' && !this.toolpath?.features.length ? 'gradient' : this.gcodeColorMode
		},
		canRecordVideo() {
			return canRecordVideo()
		},
		// Someone signed in, looking at their own files rather than a public link
		signedIn() {
			return !isPublicShare() && !!getCurrentUser()
		},

		// Versions are a logged-in user's: Nextcloud lists none to a public link
		canCompareVersions() {
			return !isPublicShare() && !!getCurrentUser()
		},

		// While the admin lists a site, to someone signed in who opened their own files, not
		// a share: only they may have a link to embed. The control checks they may share it.
		embedOffered() {
			return this.embedEnabled && !isPublicShare() && !!getCurrentUser()
		},

		// Computed properties that return data properties (for reactivity)
		hasAnimationsComputed() {
			return this.hasAnimations
		},
		isAnimationPlayingComputed() {
			return this.isAnimationPlaying
		},
		isAnimationLoopingComputed() {
			return this.isAnimationLooping
		},
	},
	watch: {
		toolsPanelOpen(open) {
			this.loadPublicShares()
			// The panel shows how much the companion cache holds
			if (open) {
				this.$refs.viewer?.updateCacheStats?.()
			}
		},
		measurementMode(on) { this.makeRoomForTool(on) },
		annotationMode(on) { this.makeRoomForTool(on) },
		comparisonMode(on) { this.makeRoomForTool(on) },
		printCheckActive(on) { this.makeRoomForTool(on) },
		'walk.active': function(on) { this.makeRoomForTool(on) },
		grid() { this.savePrefs() },
		axes() { this.savePrefs() },
		wireframe() { this.savePrefs() },
		background() { this.savePrefs() },
		// Watch modelLoaded to update animation state
		modelLoaded(newVal) {
			if (newVal) {
				// Update animation state when model loads
				this.$nextTick(() => {
					this.updateAnimationState()
				})
			} else {
				// Reset animation state when model unloads
				this.hasAnimations = false
				this.isAnimationPlaying = false
				this.isAnimationLooping = false
			}
		},
		// Watch G-code color settings and reapply to viewer
		gcodeColorMode(newVal) {
			this.$refs.viewer?.setGcodeColorScheme?.(newVal, this.gcodeSingleColor)
		},
		gcodeSingleColor(newVal) {
			this.$refs.viewer?.setGcodeColorScheme?.(this.gcodeColorMode, newVal)
		},
	},
	created() {
		this.loadPrefs()
	},
	mounted() {
		// If fileId wasn't provided via props, try parsing from DOM/query params now that DOM is ready
		if (!this.currentFileId) {
			const parsedFileId = this.parseFileId()
			if (parsedFileId) {
				this.currentFileId = parsedFileId
			}
		}

		// If filename wasn't provided via props, try parsing now
		if (!this.currentFilename) {
			const parsedFilename = this.parseFilename()
			if (parsedFilename) {
				this.currentFilename = parsedFilename
			}
		}

		// If dir wasn't provided via props, try parsing now
		if (!this.currentDir) {
			const parsedDir = this.parseDir()
			if (parsedDir) {
				this.currentDir = parsedDir
			}
		}

		// Test harness fallback: if no fileId parsed but a global test file id is present inject it.
		if (!this.currentFileId && typeof window !== 'undefined' && window.__TEST_FILE_ID) {
			this.currentFileId = Number(window.__TEST_FILE_ID)
		}

		// Back and Forward go between the files opened here, the first one too
		window.history.replaceState({ ...window.history.state, ...this.openFile() }, '')
		window.addEventListener('popstate', this.onHistoryMove)

		// Detect mobile device
		this.detectMobile()
		if (this.isMobile) {
			this.showController = false
		}
		window.addEventListener('resize', this.detectMobile)

		// Initialize persisted G-code color preferences
		try {
			const savedMode = localStorage.getItem('threedviewer.gcodeColorMode')
			if (savedMode === 'gradient' || savedMode === 'feature') {
				this.gcodeColorMode = savedMode
			} else if (savedMode === 'single') {
				// Migrate old single-color default to gradient for better contrast
				this.gcodeColorMode = 'gradient'
				localStorage.setItem('threedviewer.gcodeColorMode', 'gradient')
			} else {
				// No prior preference: keep gradient default
				localStorage.setItem('threedviewer.gcodeColorMode', 'gradient')
			}
			const savedColor = localStorage.getItem('threedviewer.gcodeSingleColor')
			if (savedColor && /^#([0-9a-fA-F]{3}){1,2}$/.test(savedColor)) {
				this.gcodeSingleColor = savedColor
			}
		} catch (_) { /* ignore */ }
	},
	beforeUnmount() {
		window.removeEventListener('resize', this.detectMobile)
		window.removeEventListener('popstate', this.onHistoryMove)
	},
	methods: {
		parseFileId() {
			// First try data attribute from template (RESTful route: /apps/threedviewer/f/{fileId})
			const appRoot = document.getElementById('threedviewer')
			if (appRoot && appRoot.dataset.fileId) {
				return Number(appRoot.dataset.fileId)
			}

			// Fallback: Try query params (index page: /apps/threedviewer/?fileId=123)
			const params = new URLSearchParams(window.location.search)
			const id = params.get('fileId')
			return id ? Number(id) : null
		},
		parseFilename() {
			const params = new URLSearchParams(window.location.search)
			return params.get('filename') || null
		},
		parseDir() {
			// First try data attribute from template
			const appRoot = document.getElementById('threedviewer')
			if (appRoot && appRoot.dataset.dir) {
				return appRoot.dataset.dir || null
			}

			// Fallback: Try query params
			const params = new URLSearchParams(window.location.search)
			return params.get('dir') || null
		},
		async loadPrefs() {
			let timeoutId
			// Set a timeout to ensure viewer loads even if API hangs
			const timeoutPromise = new Promise(resolve => {
				timeoutId = setTimeout(() => {
					resolve(null)
				}, 5000)
			})

			try {
				const responsePromise = axios.get(generateUrl('/apps/threedviewer/settings'))

				// Race between API call and timeout
				const response = await Promise.race([responsePromise, timeoutPromise])

				// Clear timeout if request succeeded to prevent false warning
				clearTimeout(timeoutId)

				if (response && response.data) {
					const settings = usableSettings(response.data.settings || {})
					// Set by every fit of the camera. The page offered them once: a saved pair would
					// cut what is shown before the first fit, with no way left to change it
					if (settings.camera) {
						delete settings.camera.near
						delete settings.camera.far
					}

					// Deep merge settings into VIEWER_CONFIG
					this.deepMerge(VIEWER_CONFIG, settings)

					// Apply cache config from merged settings
					applyCacheConfig()

					// Update App state props that control the viewer
					if (settings.grid && typeof settings.grid.visible === 'boolean') this.grid = settings.grid.visible
					if (settings.axes && typeof settings.axes.visible === 'boolean') this.axes = settings.axes.visible
					if (settings.controller) {
						if (typeof settings.controller.defaultVisible === 'boolean') this.showController = settings.controller.defaultVisible
						if (typeof settings.controller.persistPosition === 'boolean') this.persistControllerPosition = settings.controller.persistPosition
					}
					if (settings.animation && settings.animation.autoRotate) {
						if (typeof settings.animation.autoRotate.enabled === 'boolean') this.autoRotate = settings.animation.autoRotate.enabled
						if (typeof settings.animation.autoRotate.speed === 'number') this.autoRotateSpeed = settings.animation.autoRotate.speed
					}
					// Lighting
					if (settings.lighting) {
						if (settings.lighting.ambient && typeof settings.lighting.ambient.intensity === 'number') {
							this.ambientLightIntensity = settings.lighting.ambient.intensity
						}
						if (settings.lighting.directional && typeof settings.lighting.directional.intensity === 'number') {
							this.directionalLightIntensity = settings.lighting.directional.intensity
						}
					}
					if (settings.interaction) {
						if (typeof settings.interaction.zoomSpeed === 'number') this.zoomSpeed = settings.interaction.zoomSpeed
						if (typeof settings.interaction.panSpeed === 'number') this.panSpeed = settings.interaction.panSpeed
						if (typeof settings.interaction.enableDamping === 'boolean') this.enableDamping = settings.interaction.enableDamping
					}
					if (settings.performance) {
						if (typeof settings.performance.enableAntialiasing === 'boolean') this.enableAntialiasing = settings.performance.enableAntialiasing
					}
					if (settings.thumbnails) {
						if (typeof settings.thumbnails.enabled === 'boolean') this.enableThumbnails = settings.thumbnails.enabled
					}
					if (settings.slicer) {
						if (Array.isArray(settings.slicer.passthroughFormats)) {
							this.slicerPassthroughFormats = settings.slicer.passthroughFormats
						}
						if (typeof settings.slicer.exportFormat === 'string') {
							this.slicerExportFormat = settings.slicer.exportFormat
						}
					}
				}
			} catch (e) {
				console.error('App: Failed to load settings', e)
			} finally {
				// What the viewer opens in, which may not be the setting's
				this.themeMode = savedThemeMode()
				this.prefsLoaded = true
			}
		},
		deepMerge(target, source) {
			for (const key in source) {
				// Guard against prototype pollution by blocking dangerous property names
				if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
					continue
				}

				// Only process own properties
				if (!Object.prototype.hasOwnProperty.call(source, key)) {
					continue
				}

				if (source[key] instanceof Object && !Array.isArray(source[key]) && key in target) {
					Object.assign(target[key], this.deepMerge(target[key], source[key]))
				} else {
					target[key] = source[key]
				}
			}
			return target
		},
		savePrefs() {
			// Avoid saving before initial load to prevent overwriting valid existing settings prematurely
			if (!this.prefsLoaded) return
			try {
				const data = {
					grid: this.grid,
					axes: this.axes,
					wireframe: this.ownWireframe,
					background: this.background,
					v: 1,
				}
				localStorage.setItem('threedviewer:prefs', JSON.stringify(data))
			} catch (_) { /* storage may be disabled */ }
		},
		onReset() {
			this.$refs.viewer?.resetView?.()
		},
		onPointCloudChanged(state) {
			if (state) {
				this.pointColourBy = state.colourBy
				this.pointSize = state.pointSize
			}
			this.pointUpState = state?.upState ?? null
		},
		onSplatChanged(state) {
			// A splat shares the panel's Which way is up with a scan
			this.pointUpState = state?.upState ?? null
		},

		/**
		 * @param {string} key - A key of utils/offTools.js
		 * @return {boolean} Whether that tool is off for what is open
		 */
		isOff(key) {
			return this.offTools.includes(key) || (key === 'export' && this.downloadOff)
		},

		/**
		 * A tool left on from the previous model is closed when it is off for this one: its
		 * switch is gated now, so it could not be turned off, and a measurement or a note
		 * would go on picking points on a splat's renderer. The viewer is asked what is on, as
		 * these only toggle: a copy of it left behind would switch a tool on. Shading is left as
		 * it is: it changes nothing on a scan or a splat, and is the person's own for the next mesh.
		 */
		closeOffTools() {
			const viewer = this.$refs.viewer
			if (!viewer) {
				return
			}
			if (this.isOff('measure') && viewer.measurementActive) {
				viewer.toggleMeasurementMode?.()
			}
			if (this.isOff('notes') && viewer.annotationActive) {
				viewer.toggleAnnotationMode?.()
			}
			if (this.isOff('compare') && viewer.isComparisonMode) {
				viewer.toggleComparisonMode?.()
			}
			if (this.isOff('printCheck') && viewer.printCheckActive) {
				viewer.togglePrintCheck?.()
			}
			if (this.isOff('crossSection') && viewer.clippingPlane?.isActive.value) {
				viewer.clippingPlane.toggle()
				this.clippingActive = false
			}
			if (this.isOff('transform') && viewer.transformGizmo?.isActive.value) {
				viewer.toggleTransformGizmo()
				this.transformGizmoActive = false
			}
			if (this.isOff('exploded') && viewer.explodedView?.isActive.value) {
				viewer.explodedView.toggle()
				this.updateAnimationState()
			}
		},

		onToggleWireframe() {
			// Colour by takes the place of shading for a scan; a splat has none
			if (this.isOff('shading')) return
			this.wireframe = !this.wireframe
			this.ownWireframe = this.wireframe
		},

		onToggleEdges() {
			if (this.isOff('shading')) {
				return
			}
			if (!this.edgesFit) {
				this.pushToast({ type: 'info', title: this.t('threedviewer', 'Edges'), message: this.t('threedviewer', 'This model is too large for its edges to be drawn.') })
				return
			}
			this.edgesChoice = { ...this.edgesChoice, [edgesKind(this.currentFilename)]: !this.edges }
			this.viewEdges = null
			saveEdgesChoice(this.edgesChoice)
		},
		/**
		 * A view link has been applied to the viewer: copy what it set into the state the
		 * tools panel reads. None of it is saved as this user's preference.
		 *
		 * @param {{wireframe: (boolean|undefined), edges: (boolean|undefined), projection: string}} applied - what only the app can set
		 */
		onViewApplied({ wireframe, edges, projection }) {
			if (!this.$refs.viewer) {
				return
			}
			if (wireframe !== undefined) this.wireframe = wireframe
			if (edges !== undefined) {
				this.viewEdges = edges
			}
			this.cameraType = projection
			this.copyTools()
		},

		/**
		 * A viewer has come on the page, with no model in it yet and its tools as they start:
		 * another file has a new one. What the tools panel shows of the last one goes with it.
		 */
		onViewerMounted() {
			const viewer = this.$refs.viewer
			Object.assign(this, {
				modelLoaded: false,
				pointCloud: null,
				splat: null,
				drawing: false,
				toolpath: null,
				variants: null,
				scadDesign: null,
				viewEdges: null,
				edgesFit: true,
				partsApi: null,
				arPath: null,
				arState: 'idle',
				offTools: [],
				measurementMode: viewer.measurementActive,
				annotationMode: viewer.annotationActive,
				comparisonMode: viewer.isComparisonMode,
				printCheckActive: viewer.printCheckActive,
				cameraType: viewer.cameraType,
			})
			this.copyTools()
		},

		/** Copy how the viewer's tools are set into the state the tools panel reads. */
		copyTools() {
			const viewer = this.$refs.viewer
			this.renderMode = viewer.renderMode.mode.value
			this.lightingPreset = viewer.lightingPresets.currentPreset.value
			const clip = viewer.clippingPlane
			this.clippingActive = clip.isActive.value
			this.clippingMode = clip.mode.value
			this.clippingAxis = clip.axis.value
			this.clippingPosition = clip.position.value
			this.clippingFlipped = clip.flipped.value
			this.clippingBoxOffsets = { ...clip.boxOffsets.value }
			this.updateAnimationState()
		},
		onFitToView() {
			this.$refs.viewer?.fitToView?.()
		},
		onToggleAutoRotate() {
			this.autoRotate = !this.autoRotate
			this.$refs.viewer?.toggleAutoRotate?.()
		},
		onToggleProjection() {
			this.$refs.viewer?.toggleCameraProjection?.()
			// Update camera type from viewer
			if (this.$refs.viewer?.cameraType) {
				this.cameraType = this.$refs.viewer.cameraType
			}
		},

		/** Walk needs the camera to itself, in perspective: what else uses it is turned off first. */
		onToggleWalk() {
			if (!this.walk.active) {
				if (this.autoRotate) {
					this.onToggleAutoRotate()
				}
				if (this.cameraType === 'orthographic') {
					this.onToggleProjection()
				}
				if (this.transformGizmoActive) {
					this.onToggleTransformGizmo()
				}
			}
			this.$refs.viewer?.toggleWalk?.()
		},
		/**
		 * Copy a link that reopens this file as it is shown now (utils/viewLink.js).
		 */
		async onCopyViewLink() {
			await this.copyLink(this.$refs.viewer?.getShareableViewLink?.())
		},
		/**
		 * Copy a link to this file showing a bookmark's camera and the parts it was saved
		 * with, with everything else as it is shown now.
		 *
		 * @param {number} index - the bookmark's position in the list
		 */
		async onCopyBookmarkLink(index) {
			const viewer = this.$refs.viewer
			const bookmark = this.bookmarksList[index]
			// A bookmark holds the camera in the viewer's scene; the viewer turns it into
			// the model-relative camera a link holds
			const view = bookmark && viewer?.getViewState?.({
				position: [bookmark.camera.x, bookmark.camera.y, bookmark.camera.z],
				target: [bookmark.target.x, bookmark.target.y, bookmark.target.z],
				zoom: bookmark.zoom,
				projection: bookmark.projection,
			})
			// And its parts, when it was saved on this file
			const parts = bookmark && bookmarkParts(bookmark, this.currentFileId)
			if (view && parts !== undefined) {
				delete view.parts
				if (parts) view.parts = parts
			}
			// A bookmark keeps no choice and no comparison: its link shows its view, not what is chosen or compared now
			if (view) {
				delete view.chosen
				delete view.comparison
			}
			await this.copyLink(view ? viewer.viewLinkFor(view) : null)
		},
		/**
		 * Copy a public link of this model that opens it from the current angle, with the
		 * parts hidden now hidden. A public page shows the camera and the parts and nothing
		 * else of a view, so the link carries only those.
		 *
		 * @param {string} shareId - one of publicShares
		 */
		async onCopyPublicViewLink(shareId) {
			const share = this.publicShares.find((s) => s.id === shareId)
			const view = this.$refs.viewer?.getViewState?.()
			await this.copyLink(share && view ? buildViewUrl(share.url, publicView(view)) : null,
				view?.parts
					? this.t('threedviewer', 'Anyone with the public link will see the model from this angle, with the same parts hidden.')
					: this.t('threedviewer', 'Anyone with the public link will see the model from this angle.'))
		},
		/**
		 * Read the model's link shares the first time the tools panel opens for it. Public
		 * pages have no user to ask for, and nothing is asked while the panel is closed.
		 */
		async loadPublicShares() {
			if (isPublicShare() || !this.modelLoaded || !this.toolsPanelOpen) return
			const path = modelPath(this.currentDir, this.currentFilename)
			if (!path || path === this.publicSharesPath) return
			this.publicSharesPath = path
			const shares = pickableShares(await listLinkShares(path))
			// Another model may have opened while this was asked for
			if (this.publicSharesPath === path) this.publicShares = shares
		},
		/**
		 * Copy the code that shows this model on another site, through one of its public
		 * links (EmbedCodeControl). The code's helpers load only when it is copied.
		 *
		 * @param {{token: string, width: number, height: number, includeView: boolean}} options - The frame
		 */
		async onCopyEmbedCode({ token, width, height, includeView }) {
			const { buildEmbedCode, embedUrl } = await import('./utils/embedCode.js')
			const view = includeView ? this.$refs.viewer?.getViewState?.() : null
			const title = String(this.currentFilename || '').split('/').pop()
			await this.copyLink(view || !includeView ? buildEmbedCode({ url: embedUrl(window.location.origin, token, view), width, height, title }) : null,
				this.t('threedviewer', 'Paste it into the page that shows the model.'), this.t('threedviewer', 'Embed code copied'))
		},
		/**
		 * Copy a view link and say how that went.
		 *
		 * @param {string|null} link - null when there is no model to link to
		 * @param {string} [message] - what the copy does for whoever receives it
		 * @param {string} [title] - the toast's title
		 */
		async copyLink(link, message = this.t('threedviewer', 'Anyone who can open this file will see it as you do.'), title = this.t('threedviewer', 'Link copied')) {
			if (!link) {
				this.pushToast({
					type: 'error',
					title: this.t('threedviewer', 'Copy failed'),
					message: this.t('threedviewer', 'Load a model before sharing its view.'),
				})
				return
			}
			try {
				await copyText(link)
				this.pushToast({
					type: 'success',
					title,
					message,
					timeout: 4000,
				})
			} catch (error) {
				this.pushToast({
					type: 'error',
					title: this.t('threedviewer', 'Copy failed'),
					message: error?.message || this.t('threedviewer', 'Could not access clipboard.'),
				})
			}
		},
		onChangePreset(presetName) {
			if (presetName) {
				this.currentPreset = presetName
				this.$refs.viewer?.animateToPreset?.(presetName)
			}
		},
		onToggleController() {
			this.showController = !this.showController
			this.$refs.viewer?.toggleController?.()
		},

		// Advanced features event handlers
		/*
		 * These three ask the viewer to switch a mode; they do not decide what the mode
		 * then is. The viewer owns that — it turns the others off as it goes, and turns
		 * them off again from its own panels and from the transform gizmo — and it says so
		 * through `measurement-active` and its two siblings. Setting the flags here as well
		 * meant guessing at an outcome that had already happened, and guessing wrong
		 * whenever the viewer disagreed.
		 */
		onToggleMeasurement() {
			if (this.isOff('measure')) return
			this.$refs.viewer?.toggleMeasurementMode?.()
		},

		onToggleAnnotation() {
			if (this.isOff('notes')) return
			this.$refs.viewer?.toggleAnnotationMode?.()
		},

		onToggleComparison() {
			// Comparing splats isn't available: their points are packed on the GPU
			if (this.isOff('compare')) return
			this.transformGizmoActive = false
			this.$refs.viewer?.toggleComparisonMode?.()
		},

		onTogglePrintCheck() {
			if (this.isOff('printCheck')) return
			this.$refs.viewer?.togglePrintCheck?.()
		},

		onRecordTurntable() {
			// A video as large as the window is of all of it, not of the part above the tools panel
			this.makeRoomForTool(true)
			this.$refs.viewer?.openTurntable?.()
		},

		onCompareVersion() {
			if (this.isOff('compare')) return
			this.transformGizmoActive = false
			this.$refs.viewer?.startVersionComparison?.()
		},

		onToggleTransformGizmo() {
			if (this.isOff('transform')) return
			if (this.$refs.viewer?.transformGizmo) {
				this.$refs.viewer.toggleTransformGizmo()
				this.transformGizmoActive = this.$refs.viewer.transformGizmo.isActive.value ?? this.$refs.viewer.transformGizmo.isActive
			}
			if (this.transformGizmoActive) {
				this.measurementMode = false
				this.annotationMode = false
			}
		},

		onSetTransformMode(mode) {
			this.transformGizmoMode = mode
			this.$refs.viewer?.setTransformMode?.(mode)
		},

		onResetTransform() {
			this.$refs.viewer?.resetTransform?.()
		},

		onTogglePerformance() {
		// Toggle the performance stats overlay visibility (for MinimalTopBar button)
			this.$refs.viewer?.togglePerformanceStats?.()
		},

		onCyclePerformanceMode(mode) {
		// Set the new performance mode
			this.performanceMode = mode
			this.$refs.viewer?.setPerformanceMode?.(mode)
		},

		onCycleTheme(mode) {
		// Set the new theme mode
			this.themeMode = mode
			this.$refs.viewer?.setTheme?.(mode)
		},

		onSetPaletteColor({ key, hex }) {
			this.$refs.viewer?.setPaletteColor?.(key, hex)
			this.customPalette = { ...this.customPalette, [key]: hex }
		},

		onResetPalette() {
			this.$refs.viewer?.resetPalette?.()
			this.customPalette = { background: null, gridColor: null }
		},

		// G-code color controls (topbar)
		onToggleGcodeColorMode() {
			const modes = this.toolpath?.features.length ? ['gradient', 'feature', 'single'] : ['gradient', 'single']
			this.setGcodeColorMode(modes[(modes.indexOf(this.shownGcodeColorMode) + 1) % modes.length])
		},
		setGcodeColorMode(mode) {
			this.gcodeColorMode = mode
			try { localStorage.setItem('threedviewer.gcodeColorMode', this.gcodeColorMode) } catch (_) {}
			this.$refs.viewer?.setGcodeColorScheme?.(this.gcodeColorMode, this.gcodeSingleColor)
		},
		onChangeGcodeColor(color) {
			this.gcodeSingleColor = color
			try { localStorage.setItem('threedviewer.gcodeSingleColor', this.gcodeSingleColor) } catch (_) {}
			this.$refs.viewer?.setGcodeColorScheme?.(this.gcodeColorMode, this.gcodeSingleColor)
		},

		onToggleStats() {
		// Toggle the model statistics panel
			this.$refs.viewer?.toggleModelStats?.()
			this.makeRoomForTool(this.$refs.viewer?.showModelStats)
		},

		// A tool that started has a card or buttons of its own, over the model. On a phone the
		// tools panel takes the room for them, so it goes; beside them, it stays.
		makeRoomForTool(started) {
			if (started && this.isMobile) {
				// The row that was pressed goes with the panel. Before the card is there, as Print
				// check gives focus back to what had it then
				if (document.activeElement?.closest('.slide-out-panel')) {
					document.querySelector('.tools-btn')?.focus()
				}
				this.$refs.toolsPanel?.closePanel()
			}
		},

		async onExportModel(format, { save = false, shownOnly = false, chosenOnly = false, eachFile = false } = {}) {
			// Trigger export on the viewer. The format menu is disabled until it is done, so a
			// second export cannot start under the first. With shownOnly, only the parts
			// showing are written (the panel asks only while the Parts panel hides some); with
			// chosenOnly, only the parts chosen in it; with eachFile, each to a file of its own.
			if (this.exporting) return
			if (save && !this.canSaveExport) return
			this.exporting = true
			try {
				await this.$refs.viewer?.handleExport?.(format, { save, shownOnly, chosenOnly, eachFile })
			} finally {
				this.exporting = false
			}
		},
		onSaveExport(format, { shownOnly = false, chosenOnly = false, eachFile = false } = {}) {
			return this.onExportModel(format, { save: true, shownOnly, chosenOnly, eachFile })
		},

		onSendToSlicer({ shownOnly = false, chosenOnly = false } = {}) {
			if (this.isOff('export')) return
			// Open the slicer modal, for only the parts showing when the panel asks
			if (this.modelLoaded) {
				this.slicerShownOnly = shownOnly
				// The parts chosen as the dialog opens, which it sends whatever is chosen later.
				// Kept raw: data is made reactive, and proxies of the nodes would match none of
				// the model's own when the export walks it
				this.slicerChosen = chosenOnly ? markRaw(this.partsApi?.chosenNodes?.() ?? []) : null
				this.showSlicerModal = true
			} else {
				this.pushToast({
					message: this.t('threedviewer', 'No model loaded'),
					type: 'error',
					duration: 3000,
				})
			}
		},

		getModelObject() {
			// Get the model object from the viewer
			return this.$refs.viewer?.getModelObject?.() || null
		},

		/**
		 * @param {object} [options] - For the viewer's holdModelForSlicer
		 * @return {Function} Puts what the viewer set aside back
		 */
		holdModelForSlicer(options) {
			return this.$refs.viewer?.holdModelForSlicer?.(options) ?? (() => {})
		},

		getModelMillimetresPerUnit() {
			return this.$refs.viewer?.modelMillimetresPerUnit ?? 1
		},

		getModelUnitChosen() {
			return Boolean(this.$refs.viewer?.fileUnitChosen)
		},

		getModelName() {
			// Return filename without extension for export
			if (!this.currentFilename) return 'model'

			// Extract just the filename (remove path)
			const parts = this.currentFilename.split('/')
			const filenameOnly = parts[parts.length - 1]

			// Remove extension
			const lastDot = filenameOnly.lastIndexOf('.')
			return lastDot > 0 ? filenameOnly.substring(0, lastDot) : filenameOnly
		},

		onSlicerSuccess({ slicerId, method }) {
			// Show success toast
			this.pushToast({
				message: method === 'url-scheme'
					? this.t('threedviewer', 'Model sent to the slicer')
					: this.t('threedviewer', 'File downloaded'),
				type: 'success',
				duration: 3000,
			})
			this.showSlicerModal = false
		},

		onSlicerError(error) {
			// Show error toast
			this.pushToast({
				message: this.t('threedviewer', 'Failed to send to slicer: {error}', { error: error.message }, undefined, { escape: false, sanitize: false }),
				type: 'error',
				duration: 5000,
			})
		},

		onClearCache() {
		// Clear dependency cache
			this.$refs.viewer?.handleClearCache?.()
		},

		async onReindexFiles() {
			try {
				this.pushToast({
					type: 'info',
					message: this.t('threedviewer', 'Indexing files...'),
					timeout: 2000,
				})

				const url = generateUrl('/apps/threedviewer/api/files/index')
				await axios.post(url)

				this.pushToast({
					type: 'success',
					message: this.t('threedviewer', 'Files indexed successfully'),
				})

				// Reload file navigation if available
				if (this.$refs.fileNavigation) {
					// Force reload of files
					await this.$refs.fileNavigation.loadFiles()
					// If we are currently browsing files, we should also refresh the current view
					// by re-emitting the navigation event if needed, but loadFiles updates the data
					// which should reactively update the view if bound correctly.
					// However, FileNavigation emits 'navigate-all' after loading.
					// We might want to trigger a refresh of the current view in App.vue too.

					// If browser is open, refresh the view
					if (this.showFileBrowser && this.browserSort) {
						// Trigger changeSort with forceReload=true to refresh the main content
						this.$refs.fileNavigation.changeSort(this.browserSort, null, true)
					}
				}
			} catch (error) {
				console.error('Failed to re-index files:', error)
				this.pushToast({
					type: 'error',
					message: this.t('threedviewer', 'Failed to re-index files'),
				})
			}
		},

		onTakeScreenshot() {
			// Trigger screenshot on the viewer
			this.$refs.viewer?.handleScreenshot?.()
		},
		async onToggleVR() {
			if (this.isOff('vr')) return
			if (this.$refs.viewer?.toggleVR) {
				await this.$refs.viewer.toggleVR()
				// Sync state after the session settles
				const viewer = this.$refs.viewer
				this.webxrActive = viewer.webxrActive?.value ?? viewer.webxrActive ?? false
			}
		},
		onViewInAR() {
			if (this.isOff('ar')) return
			this.$refs.viewer?.startViewInAR?.()
		},
		onToggleHelp() {
			// Toggle help panel visibility
			this.showHelp = !this.showHelp
		},
		focusViewer() {
			// Handler for the skip-to-viewer link. If the user is currently in the
			// file browser view, switch to the viewer first so the wrapper exists,
			// then move focus to it on the next tick.
			if (this.showFileBrowser) {
				this.onNavigateViewer()
			}
			this.$nextTick(() => {
				const wrapper = this.$refs.viewerWrapper
				if (wrapper && typeof wrapper.focus === 'function') {
					wrapper.focus()
					wrapper.scrollIntoView({ block: 'start', behavior: 'auto' })
				}
			})
		},
		onToggleTools() {
			// Toggle the tools panel
			if (this.$refs.toolsPanel) {
				this.$refs.toolsPanel.togglePanel()
			}
		},
		onLoadingStateChanged(loading) {
			this.isLoading = loading
		},
		onFpsUpdated(fps) {
			this.fps = fps
			// Update animation timeline position (throttled to FPS updates)
			if (this.hasAnimations && this.$refs.viewer) {
				const viewer = this.$refs.viewer
				this.animationCurrentTime = viewer.animationCurrentTime?.value ?? viewer.animationCurrentTime ?? 0
			}
		},
		onModelLoaded(meta) {
			this.modelMeta = meta
			this.pointCloud = meta.pointCloud ?? null
			this.splat = meta.splat ?? null
			this.drawing = Boolean(meta.drawing)
			this.offTools = offToolsFor(meta)
			this.closeOffTools()
			this.onPointCloudChanged(meta.pointCloud)
			if (meta.splat) this.onSplatChanged(meta.splat)
			this.lastError = null
			this.isLoading = false
			this.modelLoaded = true
			// The demo scene shown with no file open is not a model they opened
			if (meta.fileId && meta.fileId !== 'demo') {
				this.modelOpens++
			}
			this.hasMultipleSourceFiles = this.$refs.viewer?.hasMultipleSourceFiles ?? false
			// A new model has its own shares, read now if the panel is already open
			this.publicShares = []
			this.publicSharesPath = null
			this.loadPublicShares()

			// A toolpath has its own tools; a sliced 3MF is one too, so it is not the name that tells
			this.toolpath = meta.toolpath ?? null
			this.variants = meta.variants ?? null

			// Sync animation presets from viewer
			if (this.$refs.viewer?.animationPresets) {
				this.animationPresets = this.$refs.viewer.animationPresets
			}
			// Update animation state from viewer
			// Primary synchronization happens via @animations-initialized event
			// This is a fallback in case the event doesn't fire
			this.$nextTick(() => {
				this.updateAnimationState()
			})
			if (meta.fileId !== 'demo') {
				// Said here as well: the tools panel may be closed. Longer up, as there is more to read
				const sheets = sheetsNote(meta.sheets)
				const loaded = this.tLoadedMessage(meta.filename)
				this.pushToast({ type: 'success', title: this.tSuccessTitle(), message: sheets ? `${loaded}\n${sheets}` : loaded, timeout: sheets ? 8000 : null })
			}
		},
		onAnimationsInitialized(data) {
			this.hasAnimations = data.hasAnimations || false
			this.isAnimationPlaying = data.isPlaying || false
			this.isAnimationLooping = data.isLooping ?? true
			this.animationClipNames = data.clipNames || []
			this.animationActiveClipIndex = data.activeClipIndex ?? 0
		},
		onPushToast(toastData) {
			// Handle toast events from ThreeViewer
			this.pushToast({
				type: toastData.type || 'info',
				title: toastData.title,
				message: toastData.message,
				timeout: toastData.timeout,
			})
		},
		/**
		 * @param {Error|string} error - What failed
		 * @param {object} [options] - What ThreeViewer already did with it
		 * @param {boolean} [options.shown] - Its error box shows this failure, with what to try
		 */
		onError(error, { shown = false } = {}) {
			// A typed error says why in the viewer's language; anything else is worded from its English
			const message = toastMessage(error)
			this.lastError = error?.message || error || 'Unknown error occurred'

			// Log error for debugging
			console.error('App: Model loading error:', error)

			// Show error in toast with longer timeout for reading, unless the error box says it
			if (!shown) {
				this.pushToast({
					type: 'error',
					title: this.tErrorTitle(),
					message,
					timeout: 10000, // 10 seconds for error messages
				})
			}

			// Reset loading state
			this.isLoading = false
			this.modelLoaded = false
		},
		/**
		 * @return {{fileId: ?(number|string), filename: ?string, dir: ?string}} The file open now, or
		 *   none, as its place in the history holds it
		 */
		openFile() {
			return { fileId: this.currentFileId, filename: this.currentFilename, dir: this.currentDir }
		},

		/**
		 * @param {{fileId: ?(number|string), filename: ?string, dir: ?string}} file - What the viewer shows from now on
		 */
		showFile({ fileId, filename, dir }) {
			this.currentFileId = fileId
			this.currentFilename = filename
			this.currentDir = dir
			// Switch to viewer mode
			this.showFileBrowser = false
			this.$refs.fileNavigation?.setActiveSort('viewer')
		},

		/**
		 * Back or Forward was pressed: the address is that place's already, and its file is shown.
		 *
		 * @param {PopStateEvent} event - With what was kept for the place
		 */
		onHistoryMove({ state }) {
			// A place just made by a link within the page, such as Nextcloud's "Skip to main
			// content", holds nothing: Back to it later has to find the file open now
			if (!state || !('fileId' in state)) {
				window.history.replaceState({ ...state, ...this.openFile() }, '')
				return
			}
			if (this.showFileBrowser || String(state.fileId) !== String(this.currentFileId)) {
				this.viewerKey++
				this.showFile(state)
			}
		},

		onSelectFile(file) {
			// Load file in the same viewer area (no page reload)
			if (file && file.id) {
				// Remember current browser state so we can restore it later
				if (this.showFileBrowser) {
					this.saveBrowserStateSnapshot()
				}

				const isAnother = String(file.id) !== String(this.currentFileId)
				// Use path from backend response (formatFileIndex returns 'path' and 'folder_path')
				this.showFile({ fileId: file.id, filename: file.path || file.name || null, dir: file.folder_path || null })

				// Update URL without page reload using history API
				if (isAnother) {
					window.history.pushState(this.openFile(), '', generateUrl(`/apps/threedviewer/f/${file.id}`))
				}

				// Save selected file ID to config
				this.saveSelectedFileId(file.id)
			}
		},
		onNavigateFolder(folder) {
			this.showFileBrowser = true
			this.browserSort = 'folders'
			this.browserPath = folder.path || folder.name
			this.browserType = null
			this.browserDate = null
			// Ensure files is always an array
			this.browserFiles = Array.isArray(folder.files) ? folder.files : []
			// If subfolders are provided, show them in the browser
			if (folder.subfolders && folder.subfolders.length > 0) {
				// Set folders to show subfolders alongside files
				this.browserFolders = folder.subfolders
			} else {
				this.browserFolders = null
			}
			this.saveBrowserStateSnapshot()
		},
		onNavigateType(type) {
			this.showFileBrowser = true
			this.browserSort = 'type'
			this.browserPath = null
			this.browserType = type.extension
			this.browserDate = null
			// Ensure files is always an array
			this.browserFiles = Array.isArray(type.files) ? type.files : []
			this.browserFolders = null
			this.browserDates = null
			this.browserTypes = null
			this.saveBrowserStateSnapshot()
		},
		onNavigateDate(date) {
			this.showFileBrowser = true
			this.browserSort = 'date'
			this.browserPath = null
			this.browserType = null
			this.browserDate = {
				year: date.year,
				month: date.month,
			}
			// Ensure files is always an array
			this.browserFiles = Array.isArray(date.files) ? date.files : []
			this.browserFolders = null
			this.browserTypes = null
			this.saveBrowserStateSnapshot()
		},
		// Asked for from the navigation, where the file browser shows: the viewer, and the
		// cards with it, come back, and they open it
		onRequestSample() {
			this.showFileBrowser = false
			this.sampleRequests++
		},
		onOpenSample(file) {
			this.onSelectFile(file)
			// Opening it keeps the list on screen to return to, read before the sample
			// was there: drop it, so going back reads the list again
			this.lastSortState = null
		},
		onNavigateViewer() {
			// Hide the file browser; the viewer shows the file that is open, as it did before, or none
			this.showFileBrowser = false
		},
		onNavigateAll(data) {
			if (data.resetState) {
				this.lastSortState = null
			}
			this.showFileBrowser = true
			this.browserPath = null
			this.browserType = null
			this.browserDate = null
			this.browserSort = data.sort
			// For folders/type/date modes, show the structure first, not files
			// Only show files directly for favorites mode
			if (data.sort === 'favorites') {
				// Ensure files is always an array
				this.browserFiles = Array.isArray(data.files) ? data.files : []
				this.browserFolders = null
				this.browserTypes = null
				this.browserDates = null
			} else {
				// Show folders/types/dates structure, and the files in no folder: the home's own
				this.browserFiles = Array.isArray(data.files) ? data.files : []
				// If folders/types/dates are not provided OR this is from a breadcrumb click,
				// trigger FileNavigation to reload
				// This happens when navigating from breadcrumb click in FileBrowser
				if ((!data.folders && !data.types && !data.dates) || data.fromBreadcrumb) {
					// Trigger FileNavigation to reload and emit navigate-all with the structure
					// Pass forceReload=true to reload even if already in this sort mode
					if (this.$refs.fileNavigation) {
						this.$refs.fileNavigation.changeSort(data.sort, null, true).catch(err => {
							console.error('Error in changeSort:', err)
						})
					}
				} else {
					this.browserFolders = data.folders || null
					this.browserTypes = data.types || null
					this.browserDates = data.dates || null
				}
			}
			this.saveBrowserStateSnapshot()
		},
		// The server found changes others made: the same place, with what is in it now. While
		// a model is open, only what going back to the browser will show
		onListRefreshed(list) {
			if (this.lastSortState?.sort !== list.sort) {
				return
			}
			const place = refreshPlace(this.lastSortState, list)
			this.lastSortState = place
			if (this.showFileBrowser && this.browserSort === list.sort) {
				this.browserPath = place.browserPath
				this.browserType = place.browserType
				// Left alone where it stays: the browser clears its search for another one
				if (!place.browserDate) {
					this.browserDate = null
				}
				this.browserFolders = place.browserFolders
				this.browserFiles = place.browserFiles
				this.browserTypes = place.browserTypes
				this.browserDates = place.browserDates
			}
		},
		saveBrowserStateSnapshot() {
			if (!this.showFileBrowser || !this.browserSort) {
				return
			}
			this.lastSortState = {
				sort: this.browserSort,
				browserPath: this.browserPath,
				browserType: this.browserType,
				browserDate: this.cloneData(this.browserDate),
				browserFolders: this.cloneData(this.browserFolders),
				browserFiles: this.cloneData(this.browserFiles),
				browserTypes: this.cloneData(this.browserTypes),
				browserDates: this.cloneData(this.browserDates),
			}
		},
		handleRestoreSortState(sort) {
			if (!this.lastSortState || this.lastSortState.sort !== sort) {
				return false
			}
			const state = this.lastSortState
			this.browserSort = state.sort
			this.browserPath = state.browserPath || null
			this.browserType = state.browserType || null
			this.browserDate = this.cloneData(state.browserDate) || null
			this.browserFolders = this.cloneData(state.browserFolders) || null
			this.browserFiles = this.cloneData(state.browserFiles) || []
			this.browserTypes = this.cloneData(state.browserTypes) || null
			this.browserDates = this.cloneData(state.browserDates) || null
			this.showFileBrowser = true
			return true
		},
		cloneData(value) {
			if (value === null || value === undefined) {
				return value
			}
			try {
				if (typeof structuredClone === 'function') {
					return structuredClone(value)
				}
				return JSON.parse(JSON.stringify(value))
			} catch (error) {
				return Array.isArray(value) ? value.slice() : value
			}
		},
		saveSelectedFileId(fileId) {
			// Save to user config via API
			const url = generateUrl('/apps/threedviewer/config')
			axios.put(url, {
				values: {
					selected_file_id: String(fileId),
				},
			}).catch(error => {
				console.error('Failed to save selected file ID:', error)
			})
		},
		pushToast({ type = 'info', title, message, timeout = null }) {
			const id = Date.now() + Math.random()

			// Set different default timeouts based on toast type
			let defaultTimeout
			switch (type) {
			case 'success':
				defaultTimeout = 4000 // 4 seconds for success messages
				break
			case 'error':
				defaultTimeout = 8000 // 8 seconds for error messages (longer for reading)
				break
			case 'info':
			default:
				defaultTimeout = 5000 // 5 seconds for info messages
				break
			}

			this.toasts.push({
				id,
				type,
				title,
				message,
				timeout: timeout !== null ? timeout : defaultTimeout,
				progress: 0,
				paused: false,
			})
		},
		dismissToast(id) {
			this.toasts = this.toasts.filter(t => t.id !== id)
		},
		detectMobile() {
			const wasMobile = this.isMobile
			this.isMobile = isPhoneWidth()
			if (this.isMobile && !wasMobile) {
				this.showController = false
			}
		},
		tSuccessTitle() { return this.t('threedviewer', 'Model loaded') },
		tLoadedMessage(name) { return this.t('threedviewer', 'Loaded {file}', { file: name }) },
		tErrorTitle() { return this.t('threedviewer', 'Error loading model') },
		onToggleAnimationPlay() {
			if (this.$refs.viewer?.animation) {
				this.$refs.viewer.animation.togglePlay()
				// Update state after toggle
				this.updateAnimationState()
			}
		},
		onToggleAnimationLoop() {
			if (this.$refs.viewer?.animation) {
				this.$refs.viewer.animation.toggleLoop()
				// Update state after toggle
				this.updateAnimationState()
			}
		},
		updateAnimationState() {
			// Update animation state from viewer (called when model loads or state changes)
			if (this.$refs.viewer) {
				// Access computed properties from setup()
				// Vue 3 may auto-unwrap computed refs when accessed via $refs, so handle both cases:
				// 1. If already unwrapped (primitive boolean), use directly
				// 2. If still a ref (object with .value), unwrap it
				const hasAnimationsRef = this.$refs.viewer.hasAnimations
				const isPlayingRef = this.$refs.viewer.isAnimationPlaying
				const isLoopingRef = this.$refs.viewer.isAnimationLooping

				// Helper to safely unwrap: if it's a primitive, use it; if it's a ref, unwrap it
				const unwrap = (val) => {
					if (val == null) return false
					// If it's already a primitive (boolean, number, string), use it directly
					if (typeof val !== 'object') return Boolean(val)
					// If it's an object with .value (ref), unwrap it
					if ('value' in val) return Boolean(val.value)
					// Otherwise, convert to boolean
					return Boolean(val)
				}

				this.hasAnimations = unwrap(hasAnimationsRef)
				this.isAnimationPlaying = unwrap(isPlayingRef)
				this.isAnimationLooping = unwrap(isLoopingRef)

				// Update animation timeline state
				const viewer = this.$refs.viewer
				this.animationCurrentTime = viewer.animationCurrentTime?.value ?? viewer.animationCurrentTime ?? 0
				this.animationDuration = viewer.animationDuration?.value ?? viewer.animationDuration ?? 0
				this.animationClipNames = viewer.animationClipNames?.value ?? viewer.animationClipNames ?? []
				this.animationActiveClipIndex = viewer.animationActiveClipIndex?.value ?? viewer.animationActiveClipIndex ?? 0

				// WebXR support flag (set asynchronously after the renderer is ready)
				this.webxrSupported = viewer.webxrSupported?.value ?? viewer.webxrSupported ?? false
				this.webxrActive = viewer.webxrActive?.value ?? viewer.webxrActive ?? false

				// Update lighting presets list (only once)
				if (this.lightingPresetsList.length === 0 && viewer.lightingPresets) {
					this.lightingPresetsList = viewer.lightingPresets.getPresets()
				}

				// Update bookmarks list
				if (viewer.bookmarksComposable) {
					const bm = viewer.bookmarksComposable.bookmarks
					this.bookmarksList = bm?.value ?? bm ?? []
				}

				// Update exploded view state
				if (viewer.explodedView) {
					const ev = viewer.explodedView
					this.explodedViewAvailable = ev.hasMeshes?.value ?? ev.hasMeshes ?? false
					this.explodedViewActive = ev.isActive?.value ?? ev.isActive ?? false
					this.explodedViewFactor = ev.factor?.value ?? ev.factor ?? 0
				}
				if (viewer.gcodeLayers) {
					this.syncGcodeLayers()
				}
				// Transform gizmo state (synced from composable, same pattern as clipping)
				if (viewer.transformGizmo) {
					this.transformGizmoActive = viewer.transformGizmo.isActive?.value ?? viewer.transformGizmo.isActive ?? false
					this.transformGizmoMode = viewer.transformGizmo.mode?.value ?? viewer.transformGizmo.mode ?? 'translate'
				}
			}
		},
		// Animation timeline
		onAnimationSeek(time) {
			if (this.$refs.viewer?.animation) {
				this.$refs.viewer.animation.seek(time)
				this.updateAnimationState()
			}
		},
		onAnimationStepForward() {
			if (this.$refs.viewer?.animation) {
				this.$refs.viewer.animation.stepForward()
				this.updateAnimationState()
			}
		},
		onAnimationStepBackward() {
			if (this.$refs.viewer?.animation) {
				this.$refs.viewer.animation.stepBackward()
				this.updateAnimationState()
			}
		},
		onAnimationSelectClip(index) {
			if (this.$refs.viewer?.animation) {
				this.$refs.viewer.animation.playClip(index)
				this.updateAnimationState()
			}
		},
		// Clipping plane
		onToggleClipping() {
			if (this.isOff('crossSection')) return
			if (this.$refs.viewer?.clippingPlane) {
				this.$refs.viewer.clippingPlane.toggle()
				this.clippingActive = this.$refs.viewer.clippingPlane.isActive.value ?? this.$refs.viewer.clippingPlane.isActive
			}
		},
		onSetClippingAxis(axis) {
			if (this.$refs.viewer?.clippingPlane) {
				this.$refs.viewer.clippingPlane.setAxis(axis)
				this.clippingAxis = axis
			}
		},
		onSetClippingPosition(pos) {
			if (this.$refs.viewer?.clippingPlane) {
				this.$refs.viewer.clippingPlane.setPosition(pos)
				this.clippingPosition = pos
			}
		},
		onToggleClippingFlip() {
			if (this.$refs.viewer?.clippingPlane) {
				this.$refs.viewer.clippingPlane.toggleFlip()
				this.clippingFlipped = this.$refs.viewer.clippingPlane.flipped.value ?? this.$refs.viewer.clippingPlane.flipped
			}
		},
		onSetClippingMode(newMode) {
			if (this.$refs.viewer?.clippingPlane) {
				this.$refs.viewer.clippingPlane.setMode(newMode)
				this.clippingMode = newMode
			}
		},
		onSetClippingBoxOffset({ face, value }) {
			if (this.$refs.viewer?.clippingPlane) {
				this.$refs.viewer.clippingPlane.setBoxOffset(face, value)
				// Mirror the composable state back into our reactive data so
				// the slider v-bind values stay accurate.
				const src = this.$refs.viewer.clippingPlane.boxOffsets.value
					?? this.$refs.viewer.clippingPlane.boxOffsets
				this.clippingBoxOffsets = { ...src }
			}
		},
		onResetClippingBox() {
			if (this.$refs.viewer?.clippingPlane) {
				this.$refs.viewer.clippingPlane.resetBoxOffsets()
				const src = this.$refs.viewer.clippingPlane.boxOffsets.value
					?? this.$refs.viewer.clippingPlane.boxOffsets
				this.clippingBoxOffsets = { ...src }
			}
		},
		// Lighting presets
		onApplyLightingPreset(presetName) {
			if (this.$refs.viewer?.lightingPresets) {
				this.$refs.viewer.lightingPresets.applyPreset(presetName)
				this.lightingPreset = presetName
			}
		},
		// Exploded view
		onToggleExplodedView() {
			if (this.isOff('exploded')) return
			if (this.$refs.viewer?.explodedView) {
				this.$refs.viewer.explodedView.toggle()
				this.updateAnimationState()
			}
		},
		onSetExplodedFactor(factor) {
			if (this.$refs.viewer?.explodedView) {
				this.$refs.viewer.explodedView.setFactor(factor)
				this.explodedViewFactor = factor
			}
		},
		onSetRenderMode(mode) {
			if (this.isOff('shading')) return
			const viewer = this.$refs.viewer
			if (!viewer?.setRenderMode) return
			viewer.setRenderMode(mode)
			this.renderMode = viewer.renderMode.mode.value
		},
		// G-code layer slider
		syncGcodeLayers() {
			const gl = this.$refs.viewer?.gcodeLayers
			if (!gl) return
			this.gcodeLayerCount = gl.layerCount.value
			this.gcodeLayer = gl.currentLayer.value
			this.gcodeLayerZ = gl.currentZ.value
			this.gcodeSingleLayer = gl.singleLayer.value
		},
		onSetGcodeLayer(layer) {
			this.$refs.viewer?.gcodeLayers?.setLayer(layer)
			this.syncGcodeLayers()
		},
		onToggleGcodeSingleLayer() {
			const gl = this.$refs.viewer?.gcodeLayers
			if (!gl) return
			gl.setSingleLayer(!gl.singleLayer.value)
			this.syncGcodeLayers()
		},
		// Bookmarks
		onAddBookmark() {
			if (this.$refs.viewer?.bookmarksComposable) {
				this.$refs.viewer.bookmarksComposable.addBookmark(null, {
					grid: this.grid,
					axes: this.axes,
					wireframe: this.wireframe,
					edges: this.edges,
					backgroundColor: this.background,
				}, {
					fileId: this.currentFileId,
					parts: this.partsApi?.captureParts?.() ?? null,
				})
				const bm = this.$refs.viewer.bookmarksComposable.bookmarks
				this.bookmarksList = [...(bm?.value ?? bm ?? [])]
			}
		},
		onLoadBookmark(index) {
			if (this.$refs.viewer?.bookmarksComposable) {
				// The parts it was saved with, on the file it was saved on
				const parts = bookmarkParts(this.bookmarksList[index], this.currentFileId)
				if (parts) {
					this.$refs.viewer.applyLinkedParts?.(parts)
				} else if (parts === null) {
					this.partsApi?.showAll()
				}
				const display = this.$refs.viewer.bookmarksComposable.loadBookmark(index)
				this.cameraType = this.$refs.viewer.cameraType
				if (display) {
					if (display.grid !== undefined) this.grid = display.grid
					if (display.axes !== undefined) this.axes = display.axes
					if (display.wireframe !== undefined) {
						this.wireframe = display.wireframe
						this.ownWireframe = display.wireframe
					}
					// Shown, and not chosen: a bookmark is kept for every file, CAD or not
					if (display.edges !== undefined) {
						this.viewEdges = display.edges
					}
					if (display.backgroundColor) this.background = display.backgroundColor
				}
			}
		},
		onRemoveBookmark(index) {
			if (this.$refs.viewer?.bookmarksComposable) {
				this.$refs.viewer.bookmarksComposable.removeBookmark(index)
				const bm = this.$refs.viewer.bookmarksComposable.bookmarks
				this.bookmarksList = [...(bm?.value ?? bm ?? [])]
			}
		},
	},
}
</script>

<style scoped lang="scss">
// Ensure content takes full width and removes gap
:deep(.app-content) {
	// Allow content to fill available space (whether flex or grid)
	flex: 1 1 auto;
	width: 100%;
	min-width: 0; // Prevent flex/grid item from overflowing
	margin-top: 0 !important;
	padding-top: 0 !important;
}

:deep(.app-content-list) {
	margin-top: 0 !important;
	padding-top: 0 !important;
}

:deep(.app-content-wrapper) {
	margin-top: 0 !important;
	padding-top: 0 !important;
}

.content {
	// Do not force display:flex as it breaks Nextcloud's grid layout
	margin-top: 0 !important;
}

/*
 * Nextcloud's navigation toggle, while the viewer is what the app content holds.
 *
 * Asked of the DOM with `:has()` rather than tracked in a class this component sets: the
 * toggle belongs to the navigation, which is a sibling of the app content, so the nearest
 * element that can carry the answer is NcContent's own root — and a class bound onto that
 * from here is applied at mount and never updated again, so it says "viewer" while the
 * file browser is on screen. `:has(#viewer-wrapper)` asks the same question of the element
 * that actually answers it, and the browser keeps it current.
 *
 * The toggle is drawn over the top-left of the app content, which is inside the viewer's
 * top bar — the bar reserves 45px of start padding for it rather than put Reset underneath
 * it. Reserving the space is only half of hosting it: the bar paints the canvas chrome
 * behind the button, and the button is coloured for Nextcloud's own light surface.
 *
 * Left alone it arrives as `--color-main-text` on near-black. At rest it hides that by
 * painting an opaque `--color-main-background` square behind itself — a white box punched
 * into the bar — and on hover that square drops to 8% of the primary, leaving #222 on
 * #171717 at 1.07:1. Which is exactly what a disabled control looks like, and is how it
 * was read.
 *
 * `!important` rather than stacked classes: what is being overridden is
 * `.button-vue--tertiary[data-v-…]:not(.button-vue--legacy34):hover:not(:disabled)` and a
 * focus ring that is itself `!important`. There is one class here to name, so nothing
 * built out of it reaches (0,5,0) — and a stack counted against today's vendor selector
 * would stop winning, silently, the next time that selector gains a `:not()`.
 */
.content:has(#viewer-wrapper) {
	:deep(.app-navigation-toggle) {
		background-color: transparent !important;
		color: var(--tdv-hud-text) !important;
	}

	:deep(.app-navigation-toggle:hover) {
		background-color: var(--tdv-hud-hover-bg) !important;
	}

	// The vendor's ring is `--color-main-text` inside a `--color-main-background` halo.
	// Both are the page's colours, and neither is visible on the chrome.
	:deep(.app-navigation-toggle:focus-visible) {
		background-color: var(--tdv-hud-hover-bg) !important;
		outline: 2px solid var(--tdv-hud-text) !important;
		box-shadow: none !important;
	}
}

#viewer-wrapper {
	// Establishes the containing block for the viewer's absolutely-positioned
	// overlays — the top bar, panels and toasts. Without it they resolve against a
	// far wider ancestor and stretch out under Nextcloud's docked navigation, which
	// sits at a higher z-index and swallows their clicks.
	position: relative;
	width: 100%;
	height: 100%;
	padding: 0;
	margin: 0;
}

#viewer-wrapper:focus {
	// Don't draw a thick focus ring inside the 3D canvas area; the skip link
	// already provides a visible focus state on the link itself, and users who
	// arrive here via the skip link are about to interact with canvas controls.
	outline: none;
}

// Skip link: visually hidden off-screen by default, slides into view when
// focused via keyboard. Uses high z-index to sit above the Nextcloud chrome.
.skip-to-viewer {
	position: absolute;
	inset-inline-start: 8px;
	top: -40px;
	z-index: 10001;
	padding: 8px 16px;
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
	border-radius: 0 0 6px 6px;
	font-weight: 600;
	text-decoration: none;
	transition: top 0.15s ease;

	&:focus,
	&:focus-visible {
		top: 0;
		outline: 2px solid var(--tdv-color-surface);
		outline-offset: 2px;
	}
}
</style>
