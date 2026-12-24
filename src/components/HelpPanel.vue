<template>
	<!--
		Teleported: Nextcloud gives `#content-vue` a backdrop-filter, which makes it the
		containing block for every fixed-position descendant — so a backdrop written
		`position: fixed; inset: 0` inside the app covered the app content and left the
		navigation and the page header lit, with the dialog centred on what was left. No
		z-index reaches that; the element has to be outside the box to be fixed to the page.
	-->
	<Teleport to="body">
		<div class="help-panel-backdrop" @click="close">
			<div ref="panelRef"
				class="help-panel"
				role="dialog"
				aria-modal="true"
				data-shortcut="toggle-help"
				aria-labelledby="help-title"
				tabindex="-1"
				@click.stop>
				<!-- Header -->
				<div class="help-header">
					<h2 id="help-title">
						{{ t('threedviewer', '3D Viewer Help') }}
					</h2>
					<button class="close-btn" :aria-label="t('threedviewer', 'Close help')" @click="close">
						×
					</button>
				</div>

				<!-- Content -->
				<div class="help-content">
					<!-- 3D CONTROLLER Section -->
					<section class="help-section">
						<h3>{{ t('threedviewer', '3D Controller') }}</h3>
						<div class="help-grid">
							<div class="help-item">
								<ViewerIcon class="help-icon" name="controller" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Toggle Controller') }}</h4>
									<p>{{ t('threedviewer', 'Show or hide the 3D navigation controller from the top toolbar. The controller is draggable and can be positioned anywhere on screen.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="rotateMode" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Rotation Mode') }}</h4>
									<p>{{ t('threedviewer', 'Click or drag on the circular ring to rotate the model. Click farther from center for faster rotation.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="panMode" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Panning Mode') }}</h4>
									<p>{{ t('threedviewer', 'Click the panning mode button to switch from rotation to panning. Click or drag to move the camera horizontally or vertically.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="zoomIn" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Zoom Controls') }}</h4>
									<p>{{ t('threedviewer', 'Use the + and - buttons on the controller to zoom in or out. Hold to zoom continuously.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="recenter" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Reset Position') }}</h4>
									<p>{{ t('threedviewer', 'In panning mode, click the reset button to return the camera to the centered position.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="dragHandle" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Drag to Move') }}</h4>
									<p>{{ t('threedviewer', 'Drag the controller by its edge to reposition it anywhere on the screen. Position is saved automatically.') }}</p>
								</div>
							</div>
						</div>
					</section>

					<!-- VIEW Section -->
					<section class="help-section">
						<h3>{{ t('threedviewer', 'VIEW Controls') }}</h3>
						<div class="help-grid">
							<div class="help-item">
								<ViewerIcon class="help-icon" name="resetView" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Reset View') }}</h4>
									<p>{{ t('threedviewer', 'Reset camera to initial position and zoom level.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="fitToView" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Fit to View') }}</h4>
									<p>{{ t('threedviewer', 'Automatically adjust camera to fit the entire model on screen.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="copyLink" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Copy link to this view') }}</h4>
									<p>{{ t('threedviewer', 'Copy a link (L) that reopens the model as you see it: the same camera, shading, lighting, cross-section, exploded view and hidden parts. Only people who can open the file can use it.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="autoRotate" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Auto-Rotate') }}</h4>
									<p>{{ t('threedviewer', 'Automatically rotate the model continuously. You can still zoom while rotating.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="projection" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Camera Projection') }}</h4>
									<p>{{ t('threedviewer', 'Toggle between Perspective (realistic depth) and Orthographic (parallel lines) camera modes.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="walk" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Walk') }}</h4>
									<p>{{ t('threedviewer', 'For buildings, scans and splats: look around from inside. Drag to look around, and move with W A S D or the arrow keys, Q and E for down and up, and Shift for faster. On a touch screen, one finger looks around and two fingers move. Esc stops.') }}</p>
								</div>
							</div>
						</div>
					</section>

					<!-- DISPLAY Section -->
					<section class="help-section">
						<h3>{{ t('threedviewer', 'DISPLAY Options') }}</h3>
						<div class="help-grid">
							<div class="help-item">
								<ViewerIcon class="help-icon" name="grid" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Grid') }}</h4>
									<p>{{ t('threedviewer', 'Show or hide the ground grid. Helps visualize model orientation and scale.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="axes" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Axes') }}</h4>
									<p>{{ t('threedviewer', 'Show or hide coordinate axes (Red=X, Green=Y, Blue=Z).') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="wireframe" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Wireframe') }}</h4>
									<p>{{ t('threedviewer', 'Toggle wireframe mode to see the model\'s edge structure.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="edges" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Edges') }}</h4>
									<p>{{ t('threedviewer', 'Draw the outlines of each part over its shading. CAD files (STEP, IGES, BREP and FreeCAD) open with them.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="palette" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Background Color') }}</h4>
									<p>{{ t('threedviewer', 'Change the scene background color using the color picker.') }}</p>
								</div>
							</div>
						</div>
					</section>

					<!-- TOOLS Section -->
					<section class="help-section">
						<h3>{{ t('threedviewer', 'TOOLS') }}</h3>
						<div class="help-grid">
							<div class="help-item">
								<ViewerIcon class="help-icon" name="measurement" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Measurement') }}</h4>
									<!-- The first sentence is the one translations already have; angles are a second -->
									<p>{{ t('threedviewer', 'Click on two points to measure distance. Switch units between mm, cm, m, inches, and feet.') }} {{ t('threedviewer', 'To measure an angle, switch to Angle and click three points; the second is the corner.') }} {{ t('threedviewer', 'To read the size of a round hole or shaft, switch to Diameter and click its wall or its rim. You can then measure from its centre.') }} {{ t('threedviewer', 'Points snap to corners and edges. Hold Shift to place a point freely.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="annotation" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Annotation') }}</h4>
									<p>{{ t('threedviewer', 'Click on the model to add a note. Notes and measurements are saved with the model and shown to everyone who can open it. When someone adds a note, the model\'s owner and earlier note authors are notified, and the Activity stream records it. Mark a note Resolved when it is dealt with (its marker hides until you tick Show resolved notes in the scene), answer it with Reply, and type @ to mention a colleague, who is notified.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="comparison" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Comparison') }}</h4>
									<p>{{ t('threedviewer', 'Compare two 3D models side-by-side. Select a second model to compare with the current one.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="crossSection" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Cross-Section') }}</h4>
									<p>{{ t('threedviewer', 'Slice through the model along X, Y, or Z axes. Adjust position with the slider and flip direction to view either side.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="printer3d" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Print check') }}</h4>
									<p>{{ t('threedviewer', 'See whether the model fits your printer, which surfaces overhang past an angle you choose, roughly how much filament it needs and which walls are too thin. It also lists what is wrong with the mesh (holes, faces that point the wrong way, parts that are inside out, duplicate or empty faces) and, when something can be mended, Repair fixes it. The repaired model is saved next to the model or downloaded; the model on screen and its file stay as they were. For G-code, the print time and filament the slicer worked out.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="explode" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Exploded View') }}</h4>
									<p>{{ t('threedviewer', 'For multi-mesh models, spread parts outward from center. Adjust the explosion factor with the slider. Only available when the model has 2 or more meshes.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="isolate" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Parts') }}</h4>
									<p>{{ t('threedviewer', 'Open the Parts section to list a model\'s parts. Hide a part, show only one with Isolate, or zoom to it, and click a part in the model to find it in the list. For IFC files, a chosen element shows its type, storey and properties. In the list, arrow keys move, Enter chooses, and H, I and Z hide, isolate and zoom.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="visibility" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'G-code Layers') }}</h4>
									<p>{{ t('threedviewer', 'For G-code files, drag the layer slider to show the print up to a layer, or turn on Only this layer to see it alone.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="palette" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Shading') }}</h4>
									<p>{{ t('threedviewer', 'Clay shows surface form, Normals shows surface direction as color, and X-ray makes parts see-through. Exports always keep the model\'s own materials.') }}</p>
								</div>
							</div>
						</div>
					</section>

					<!-- SLICER & EXPORT Section -->
					<section class="help-section">
						<h3>{{ t('threedviewer', 'SLICER & EXPORT') }}</h3>
						<div class="help-grid">
							<div class="help-item">
								<ViewerIcon class="help-icon" name="sendToSlicer" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Send to Slicer') }}</h4>
									<p>{{ t('threedviewer', 'Export and send the model to a desktop slicer app (PrusaSlicer, Cura, BambuStudio, etc.). Choose STL, OBJ, or PLY format before sending. A temporary share link is created automatically.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="exportModel" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Export Model') }}</h4>
									<p>{{ t('threedviewer', 'Download the model as GLB (with textures), STL or 3MF (for 3D printing), OBJ (universal format), PLY (scans with vertex colors), or USDZ (AR on iPhone and iPad), or save it next to the model in its folder. Large models show a triangle count warning before export.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="ar" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'View in AR') }}</h4>
									<p>{{ t('threedviewer', 'Show the model in your room at its real size, on an iPhone or iPad in Safari or an Android phone with Chrome: the AR button in the toolbar, or View in AR under Export in the tools panel. On Android, tap the floor to place it and tap again to move it. Not for scans or splats.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="videoRecord" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Record turntable') }}</h4>
									<p>{{ t('threedviewer', 'Record one full turn around the model (4 to 15 seconds) and download it as a video, or save it next to the model in your Nextcloud.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="embedCode" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Copy embed code') }}</h4>
									<p>{{ t('threedviewer', 'Once an admin lists the sites allowed, copy a frame that shows a public link\'s model on another website.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="camera" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Screenshot') }}</h4>
									<p>{{ t('threedviewer', 'Capture a PNG screenshot of the current view. Also available in the modal file preview.') }}</p>
								</div>
							</div>
						</div>
					</section>

					<!-- SETTINGS Section -->
					<section class="help-section">
						<h3>{{ t('threedviewer', 'SETTINGS') }}</h3>
						<div class="help-grid">
							<div class="help-item">
								<ViewerIcon class="help-icon" name="performance" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Performance') }}</h4>
									<p>{{ t('threedviewer', 'Cycle through quality modes: Auto (detects your device), Low, Balanced, High, Ultra. Affects rendering quality and frame rate.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="statistics" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'File unit') }}</h4>
									<p>{{ t('threedviewer', 'A file that records no unit (STL, OBJ, PLY, OFF, 3DS) can be marked as millimetres, centimetres, metres, inches or feet in Model Statistics or Print check. It is saved for everyone who can open the file.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="recenter" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Which way is up') }}</h4>
									<p>{{ t('threedviewer', 'Scans and splats can be turned the right way up, saved with the file for everyone who can open it.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="openExternal" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Link previews') }}</h4>
									<p>{{ t('threedviewer', 'A link to a model in Talk, Text, Collectives or Deck shows as a card with its thumbnail, for people who can open the file. In the Smart Picker, choose 3D models to insert one.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="statistics" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', '3D tab in Files') }}</h4>
									<p>{{ t('threedviewer', 'In the Files app, open a model\'s details (right sidebar) and choose the 3D tab: its size in the file\'s unit, triangles, parts, materials, textures and notes, and an Open in 3D Viewer button. A model nobody has measured is measured in your browser, within the size and time limits in Personal Settings, and, if you can edit the file, the numbers are kept for everyone who can open it.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="themeAuto" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Theme') }}</h4>
									<p>{{ t('threedviewer', 'Choose theme: Auto (follows system), Light, or Dark mode.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="hint" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Lighting Presets') }}</h4>
									<p>{{ t('threedviewer', 'Change the light on the model: Default suits any model, Studio is soft light from the front, Outdoor is a high sun, Dramatic is strong light from the side that brings out relief, and Flat lights every face about the same, to compare colours.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="bookmark" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Bookmarks') }}</h4>
									<p>{{ t('threedviewer', 'Save camera positions with display state (grid, axes, wireframe). Click a bookmark to restore the view. Bookmarks persist in your browser.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="statistics" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Model Statistics') }}</h4>
									<p>{{ t('threedviewer', 'View detailed information: vertices, faces, materials, textures, and dimensions.') }}</p>
								</div>
							</div>
							<div class="help-item">
								<ViewerIcon class="help-icon" name="database" :size="18" />
								<div class="help-text">
									<h4>{{ t('threedviewer', 'Dependency Cache') }}</h4>
									<p>{{ t('threedviewer', 'Textures and materials are cached locally in your browser for faster reloads. Configure max size, expiration, or clear the cache in Personal Settings.') }}</p>
								</div>
							</div>
						</div>
					</section>

					<!-- KEYBOARD SHORTCUTS Section -->
					<section class="help-section">
						<h3>{{ t('threedviewer', 'Keyboard Shortcuts') }}</h3>
						<div class="shortcuts-table">
							<div class="shortcut-row">
								<kbd>T</kbd>
								<span>{{ t('threedviewer', 'Toggle tools panel') }}</span>
							</div>
							<div class="shortcut-row">
								<kbd>Escape</kbd>
								<span>{{ t('threedviewer', 'Close open panels and dialogs') }}</span>
							</div>
							<!--
								From the same table the tools panel prints its row hints from, so this
								list cannot fall behind the shortcuts that exist — which it had, listing
								two of them while the panel offered none.
							-->
							<div v-for="shortcut in toolShortcuts" :key="shortcut.key" class="shortcut-row">
								<kbd>{{ shortcut.key.toUpperCase() }}</kbd>
								<span>{{ shortcutLabels[shortcut.event] }}</span>
							</div>
							<div class="shortcut-row">
								<kbd>{{ t('threedviewer', 'Mouse Drag') }}</kbd>
								<span>{{ t('threedviewer', 'Rotate camera around model') }}</span>
							</div>
							<div class="shortcut-row">
								<kbd>{{ t('threedviewer', 'Mouse Wheel') }}</kbd>
								<span>{{ t('threedviewer', 'Zoom in/out') }}</span>
							</div>
							<div class="shortcut-row">
								<kbd>{{ t('threedviewer', 'Right-Click Drag') }}</kbd>
								<span>{{ t('threedviewer', 'Pan camera') }}</span>
							</div>
							<div class="shortcut-row">
								<kbd>{{ t('threedviewer', 'Double-Click') }}</kbd>
								<span>{{ t('threedviewer', 'Focus on clicked point') }}</span>
							</div>
						</div>
					</section>

					<!-- TIPS Section -->
					<section class="help-section">
						<h3>{{ t('threedviewer', 'Tips & Tricks') }}</h3>
						<ul class="tips-list">
							<li>{{ t('threedviewer', 'Models load instantly! Textures appear progressively in the background.') }}</li>
							<li>{{ t('threedviewer', 'Textures in subdirectories (like "Texture/" folder) are automatically found.') }}</li>
							<li>{{ t('threedviewer', 'Dependencies (MTL files, textures) are cached locally for faster reloads. Configure in Personal Settings.') }}</li>
							<li>{{ t('threedviewer', 'Auto mode detects your device capabilities for optimal performance.') }}</li>
							<li>{{ t('threedviewer', 'All formats supported: {formats}', { formats: supportedFormats }) }}</li>
							<li>{{ t('threedviewer', 'Send to Slicer creates a temporary 24-hour share link — the file is auto-cleaned after use.') }}</li>
						</ul>
					</section>

					<!-- SUPPORT Section -->
					<section class="help-section">
						<h3>{{ t('threedviewer', 'Like 3D Viewer?') }}</h3>
						<p class="help-support-text">
							{{ t('threedviewer', '3D Viewer is free and open source. A rating or a star helps others find it, and a report helps make it better.') }}
						</p>
						<div class="help-support-links">
							<a class="tdv-btn tdv-btn--secondary"
								:href="appStoreUrl"
								target="_blank"
								rel="noopener noreferrer">
								{{ t('threedviewer', 'Rate it on the App Store') }}
							</a>
							<a class="tdv-btn tdv-btn--tertiary"
								:href="githubUrl"
								target="_blank"
								rel="noopener noreferrer">
								{{ t('threedviewer', 'Star it on GitHub') }}
							</a>
							<a class="tdv-btn tdv-btn--tertiary"
								:href="issuesUrl"
								target="_blank"
								rel="noopener noreferrer">
								{{ t('threedviewer', 'Report a problem or suggest an idea') }}
							</a>
						</div>
					</section>
				</div>
			</div>
		</div>
	</Teleport>
</template>

<script>
import { ref, onMounted, onBeforeUnmount, nextTick } from 'vue'
import ViewerIcon from './ViewerIcon.vue'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { FORMATS_DISPLAY_LIST } from '../config/viewer-config.js'
import { useFocusTrap } from '../composables/useFocusTrap.js'
import { TOOL_SHORTCUTS } from '../utils/toolShortcuts.js'
import { APP_STORE_URL, GITHUB_URL, ISSUES_URL } from '../utils/appLinks.js'

export default {
	name: 'HelpPanel',

	components: {
		ViewerIcon,
	},

	emits: ['close'],

	setup(props, { emit }) {
		const panelRef = ref(null)
		const focusTrap = useFocusTrap(panelRef)

		const close = () => {
			emit('close')
		}

		// Handle Escape key to close
		const handleKeydown = (event) => {
			if (event.key === 'Escape') {
				close()
			}
		}

		onMounted(() => {
			if (typeof window !== 'undefined') {
				window.addEventListener('keydown', handleKeydown)
			}
			// Panel is only mounted when open; activate trap once template is ready.
			nextTick(() => focusTrap.activate())
		})

		onBeforeUnmount(() => {
			if (typeof window !== 'undefined') {
				window.removeEventListener('keydown', handleKeydown)
			}
			focusTrap.deactivate()
		})

		return {
			t,
			panelRef,
			close,
			supportedFormats: FORMATS_DISPLAY_LIST,
			toolShortcuts: TOOL_SHORTCUTS,
			appStoreUrl: APP_STORE_URL,
			githubUrl: GITHUB_URL,
			issuesUrl: ISSUES_URL,
			// What each shortcut does, in this panel's words. Keyed by the event so a key
			// that moves in the table moves here with it.
			shortcutLabels: {
				'reset-view': t('threedviewer', 'Reset the view'),
				'fit-to-view': t('threedviewer', 'Fit the model to the view'),
				'toggle-measurement': t('threedviewer', 'Toggle measurement mode'),
				'toggle-stats': t('threedviewer', 'Toggle model statistics'),
				'take-screenshot': t('threedviewer', 'Take a screenshot'),
				'copy-view-link': t('threedviewer', 'Copy a link to this view'),
				'toggle-help': t('threedviewer', 'Open this help'),
			},
		}
	},
}
</script>

<style scoped>
/* Backdrop */
.help-panel-backdrop {
	position: fixed;
	top: 0;
	inset-inline: 0;
	bottom: 0;
	background: rgb(0 0 0 / 70%);
	backdrop-filter: blur(4px);
	z-index: 9999;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 20px;
	overflow: auto;
}

/* Panel Container */
.help-panel {
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
	border-radius: 12px;
	max-width: 900px;
	width: 100%;
	max-height: 90vh;
	display: flex;
	flex-direction: column;
	box-shadow: 0 8px 32px rgb(0 0 0 / 30%);
	animation: slide-in 0.3s ease;
}

@keyframes slide-in {
	from {
		opacity: 0;
		transform: scale(0.95) translateY(-20px);
	}

	to {
		opacity: 1;
		transform: scale(1) translateY(0);
	}
}

/* Header */
.help-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 20px 24px;
	border-bottom: 1px solid var(--tdv-color-border);
	background: var(--tdv-color-surface);
	border-radius: 12px 12px 0 0;
}

.help-header h2 {
	margin: 0;
	font-size: 22px;
	font-weight: 600;
	color: var(--tdv-color-text);
}

.close-btn.close-btn {
	background: transparent;
	border: none;
	color: var(--tdv-color-text);
	font-size: 32px;
	line-height: 1;
	cursor: pointer;
	padding: 4px 8px;
	border-radius: 6px;
	transition: background 0.2s ease;
}

.close-btn.close-btn:hover {
	background: var(--tdv-color-hover-bg);
}

.close-btn.close-btn:focus-visible {
	outline: 2px solid var(--tdv-color-primary);
	outline-offset: 2px;
}

/* Content Area */
.help-content {
	padding: 24px;
	overflow-y: auto;
	flex: 1;
}

/* Sections */
.help-section {
	margin-bottom: 32px;
}

.help-section:last-child {
	margin-bottom: 0;
}

.help-section h3 {
	font-size: 18px;
	font-weight: 600;
	color: var(--tdv-color-primary-text);
	margin: 0 0 16px;
	padding-bottom: 8px;
	border-bottom: 2px solid var(--tdv-color-primary);
}

/* Help Grid */
.help-grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
	gap: 16px;
}

.help-item {
	display: flex;
	gap: 12px;
	padding: 16px;
	background: var(--tdv-color-hover-bg);
	border-radius: 8px;
	transition: transform 0.2s ease, box-shadow 0.2s ease;
}

.help-item:hover {
	transform: translateY(-2px);
	box-shadow: 0 4px 12px rgb(0 0 0 / 10%);
}

.help-icon {
	flex-shrink: 0;
	width: 40px;
	height: 40px;
	display: flex;
	align-items: center;
	justify-content: center;
	background: var(--tdv-color-primary-light);
	border-radius: 8px;
}

.help-text {
	flex: 1;
}

.help-text h4 {
	margin: 0 0 6px;
	font-size: 15px;
	font-weight: 600;
	color: var(--tdv-color-text);
}

.help-text p {
	margin: 0;
	font-size: 13px;
	line-height: 1.5;
	color: var(--tdv-color-text-secondary);
}

/* Keyboard Shortcuts Table */
.shortcuts-table {
	display: flex;
	flex-direction: column;
	gap: 12px;
}

.shortcut-row {
	display: flex;
	align-items: center;
	gap: 16px;
	padding: 12px 16px;
	background: var(--tdv-color-hover-bg);
	border-radius: 8px;
}

.shortcut-row kbd {
	display: inline-block;
	padding: 6px 12px;
	background: var(--tdv-color-surface-sunken);
	border: 1px solid var(--tdv-color-border);
	border-radius: 6px;
	font-family: monospace;
	font-size: 13px;
	font-weight: 600;
	color: var(--tdv-color-text);
	min-width: 80px;
	text-align: center;
	box-shadow: 0 2px 4px rgb(0 0 0 / 10%);
}

/* The mouse "keys" are words. In Arabic script a monospace font sets each letter in its
   own cell, so the word comes apart: the panel's own font keeps it joined. */
:is(:lang(ar), :lang(fa), :lang(ur), :lang(ps), :lang(ug), :lang(ckb), :lang(sd)) .shortcut-row kbd {
	font-family: inherit;
}

.shortcut-row span {
	flex: 1;
	font-size: 14px;
	color: var(--tdv-color-text);
}

/* Tips List */
.help-support-text {
	margin: 0 0 12px;
	font-size: 14px;
	line-height: 1.6;
	color: var(--tdv-color-text);
}

.help-support-links {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}

/* Nextcloud's margin on buttons would set them off the links beside them */
.help-support-links > .tdv-btn {
	margin: 0;
}

.help-support-links a.tdv-btn {
	text-decoration: none;
}

.tips-list {
	margin: 0;
	padding: 0;
	padding-inline-start: 24px;
	list-style: none;
}

.tips-list li {
	margin-bottom: 12px;
	font-size: 14px;
	line-height: 1.6;
	color: var(--tdv-color-text);
	position: relative;
	padding-inline-start: 8px;
}

.tips-list li::before {
	content: '';
	position: absolute;
	inset-inline-start: -16px;
	top: 8px;
	width: 5px;
	height: 5px;
	border-radius: 50%;
	background: var(--tdv-color-primary);
}

.tips-list li:last-child {
	margin-bottom: 0;
}

/* Mobile Responsive */
@media (width <= 768px) {
	.help-panel-backdrop {
		padding: 0;
		align-items: stretch;
		justify-content: stretch;
		top: 50px;
		height: calc(100vh - 50px);
		bottom: auto;
	}

	.help-panel {
		max-width: 100%;
		width: 100%;
		max-height: 100%;
		height: 100%;
		border-radius: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
	}

	.help-header {
		border-radius: 0;
		padding: 10px 12px;
		position: relative;
		background: var(--tdv-color-surface);
		border-bottom: 1px solid var(--tdv-color-border);
		flex-shrink: 0;
		min-height: 44px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.help-header h2 {
		font-size: 16px;
		margin: 0;
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 600;
	}

	.close-btn.close-btn {
		font-size: 22px;
		padding: 6px;
		min-width: 32px;
		min-height: 32px;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		border-radius: 4px;
	}

	.help-content {
		padding: 12px;
		overflow-y: auto;
		flex: 1;
		-webkit-overflow-scrolling: touch;
	}

	.help-section {
		margin-bottom: 16px;
	}

	.help-section:last-child {
		margin-bottom: 0;
	}

	.help-section h3 {
		font-size: 14px;
		margin: 0 0 8px;
		padding-bottom: 4px;
		font-weight: 600;
	}

	.help-grid {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.help-item {
		padding: 8px;
		gap: 8px;
		flex-direction: row;
		align-items: flex-start;
	}

	.help-icon {
		width: 28px;
		height: 28px;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 4px;
	}

	.help-text {
		flex: 1;
		min-width: 0;
	}

	.help-text h4 {
		font-size: 13px;
		margin: 0 0 2px;
		font-weight: 600;
		line-height: 1.3;
	}

	.help-text p {
		font-size: 11px;
		line-height: 1.3;
		margin: 0;
	}

	.shortcuts-table {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.shortcut-row {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 8px;
		padding: 6px 8px;
	}

	.shortcut-row kbd {
		min-width: 50px;
		padding: 2px 6px;
		font-size: 10px;
		flex-shrink: 0;
	}

	.shortcut-row span {
		font-size: 11px;
		flex: 1;
		min-width: 0;
	}

	.tips-list {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.tips-list li {
		margin-bottom: 6px;
		font-size: 11px;
		line-height: 1.3;
		padding-block: 4px;
		padding-inline: 20px 0;
		position: relative;
	}

	.tips-list li::before {
		content: '';
		position: absolute;
		inset-inline-start: 0;
		top: 8px;
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--tdv-color-primary);
	}

	.tips-list li:last-child {
		margin-bottom: 0;
	}
}

/* Very small screens */
@media (width <= 400px) {
	.help-header {
		padding: 8px 10px;
		min-height: 40px;
	}

	.help-header h2 {
		font-size: 14px;
	}

	.close-btn.close-btn {
		font-size: 18px;
		min-width: 28px;
		min-height: 28px;
		padding: 4px;
	}

	.help-content {
		padding: 10px;
	}

	.help-section {
		margin-bottom: 12px;
	}

	.help-section h3 {
		font-size: 13px;
	}

	.help-item {
		padding: 6px;
		gap: 6px;
	}

	.help-icon {
		width: 24px;
		height: 24px;
	}

	.help-text h4 {
		font-size: 12px;
	}

	.help-text p {
		font-size: 10px;
	}

	.shortcut-row {
		padding: 4px 6px;
		gap: 6px;
	}

	.shortcut-row kbd {
		min-width: 40px;
		padding: 2px 4px;
		font-size: 9px;
	}

	.shortcut-row span {
		font-size: 10px;
	}

	.tips-list li {
		font-size: 10px;
		padding-block: 3px;
		padding-inline: 18px 0;
	}

	.tips-list li::before {
		font-size: 9px;
		top: 3px;
	}
}

/* Theme-aware colors */
.theme--dark .help-icon {
	/* `--color-primary-element-rgb` is not a variable Nextcloud publishes — it appears
	   nowhere among the 267 primary-variable references in @nextcloud/vue — and an
	   unresolvable var() takes the whole declaration with it, so this icon has had no
	   tint at all. color-mix asks for the same 20% of the primary without needing the
	   colour pre-split into components. */
	background: color-mix(in srgb, var(--tdv-color-primary) 20%, transparent);
}

.theme--dark .help-item:hover {
	box-shadow: 0 4px 12px rgb(0 0 0 / 30%);
}

/* Accessibility */
@media (prefers-reduced-motion: reduce) {
	.help-panel {
		animation: none;
	}

	.help-item {
		transition: none;
	}
}

/* Scrollbar styling */
.help-content::-webkit-scrollbar {
	width: 8px;
}

.help-content::-webkit-scrollbar-track {
	background: var(--tdv-color-surface-sunken);
	border-radius: 4px;
}

.help-content::-webkit-scrollbar-thumb {
	background: var(--tdv-color-primary);
	border-radius: 4px;
}

.help-content::-webkit-scrollbar-thumb:hover {
	background: var(--tdv-color-primary-hover);
}
</style>
