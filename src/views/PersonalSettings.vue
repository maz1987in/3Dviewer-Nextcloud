<template>
	<NcSettingsSection
		:name="t('threedviewer', '3D Viewer Configuration')"
		:description="t('threedviewer', 'Customize your 3D viewing experience. These settings apply only to you.')"
		:doc-url="docUrl">
		<div v-if="loading" class="loading-spinner">
			<span class="icon-loading-small" /> {{ t('threedviewer', 'Loading settings...') }}
		</div>

		<!-- Not the form: it would show the defaults as if they were the user's own -->
		<div v-else-if="loadFailed" class="load-failed" role="alert">
			<p>{{ t('threedviewer', 'Could not load settings') }}</p>
			<NcButton variant="primary" @click="fetchSettings">
				{{ t('threedviewer', 'Retry') }}
			</NcButton>
		</div>

		<div v-else class="threedviewer-settings">
			<!-- Header with Logo -->
			<div class="settings-header">
				<div class="app-logo">
					<img :src="logoUrl" alt="3D Viewer Logo">
				</div>
				<div class="header-content">
					<p>{{ t('threedviewer', 'The preview that opens from Files uses your theme, field of view, texture quality, zoom and pan speed, smooth movement and lighting. The grid, the camera controller, auto rotation and the other viewing settings apply only in the full 3D Viewer.') }}</p>
				</div>
			</div>

			<!-- Config Sections -->
			<div v-for="(section, key) in configSections" :key="key" class="settings-group">
				<h3>{{ section.title }}</h3>
				<p v-if="section.description" class="section-description">
					{{ section.description }}
				</p>

				<div v-for="(field, fieldKey) in section.fields" :key="fieldKey" class="setting-field">
					<!-- Boolean Toggle -->
					<div v-if="field.type === 'boolean'" class="setting-row">
						<div class="setting-label">
							<NcCheckboxRadioSwitch
								:model-value="getValue(key, fieldKey, field.default)"
								@update:model-value="val => updateValue(key, fieldKey, val)">
								{{ field.label }}
							</NcCheckboxRadioSwitch>
							<span v-if="field.description" class="setting-description">{{ field.description }}</span>
						</div>
					</div>

					<!-- Color Picker -->
					<div v-else-if="field.type === 'color'" class="setting-row">
						<div class="setting-label">
							<label>{{ field.label }}</label>
							<span v-if="field.description" class="setting-description">{{ field.description }}</span>
						</div>
						<input
							type="color"
							:value="getValue(key, fieldKey, field.default)"
							@input="e => updateValue(key, fieldKey, e.target.value)">
					</div>

					<!-- Number Input -->
					<div v-else-if="field.type === 'number'" class="setting-row">
						<div class="setting-label">
							<label :for="`setting-${key}-${fieldKey}`">{{ field.label }}</label>
							<span v-if="field.description" class="setting-description">{{ field.description }}</span>
						</div>
						<NcTextField
							:id="`setting-${key}-${fieldKey}`"
							class="setting-input-number"
							:model-value="emptied === fieldKey ? '' : getValue(key, fieldKey, field.default)"
							type="number"
							:label="field.label"
							:hide-label="true"
							:step="field.step || 1"
							:min="rangeOf(fieldKey).min"
							:max="rangeOf(fieldKey).max"
							@update:model-value="val => typeNumber(key, fieldKey, val)"
							@change="leaveNumber(key, fieldKey)" />
					</div>

					<!-- Select Input -->
					<div v-else-if="field.type === 'select'" class="setting-row">
						<div class="setting-label">
							<label>{{ field.label }}</label>
							<span v-if="field.description" class="setting-description">{{ field.description }}</span>
						</div>
						<NcSelect
							:model-value="{ label: field.options.find(o => o.value === getValue(key, fieldKey, field.default))?.label || getValue(key, fieldKey, field.default), value: getValue(key, fieldKey, field.default) }"
							:options="field.options"
							@update:model-value="val => updateValue(key, fieldKey, val.value)" />
					</div>

					<!-- Slider Input -->
					<div v-else-if="field.type === 'slider'" class="setting-row">
						<div class="setting-label">
							<label :for="`setting-${key}-${fieldKey}`">
								{{ field.label }}
								<span class="slider-value">
									({{ getValue(key, fieldKey, field.default) }}%)
								</span>
							</label>
							<span v-if="field.description" class="setting-description">
								{{ field.description }}
							</span>
						</div>
						<input
							:id="`setting-${key}-${fieldKey}`"
							type="range"
							class="setting-slider"
							:min="rangeOf(fieldKey).min"
							:max="rangeOf(fieldKey).max"
							:step="field.step || 0.1"
							:value="getValue(key, fieldKey, field.default)"
							@input="e => updateValue(key, fieldKey, Number(e.target.value))">
					</div>

					<!-- Select Group Input -->
					<div v-else-if="field.type === 'select-group'" class="setting-row select-group-row">
						<div class="setting-label">
							<label>{{ field.label }}</label>
							<span v-if="field.description" class="setting-description">{{ field.description }}</span>
						</div>
						<NcSettingsSelectGroup
							:model-value="[getValue(key, fieldKey, field.default)]"
							:options="field.options"
							@update:model-value="val => updateValue(key, fieldKey, Array.isArray(val) ? val[0] : val)" />
					</div>

					<!-- Multi-select Input -->
					<div v-else-if="field.type === 'multiselect'" class="setting-row select-group-row">
						<div class="setting-label">
							<label>{{ field.label }}</label>
							<span v-if="field.description" class="setting-description">{{ field.description }}</span>
						</div>
						<NcSelect
							:model-value="formatMultiValue(field.options, getValue(key, fieldKey, field.default))"
							:options="field.options"
							:multiple="true"
							@update:model-value="val => updateValue(key, fieldKey, Array.isArray(val) ? val.map(v => v.value || v) : [])" />
					</div>

					<!-- Custom Re-index Field -->
					<div v-else-if="field.type === 'custom-reindex'" class="setting-row">
						<div class="setting-label">
							<label>{{ field.label }}</label>
							<span v-if="field.description" class="setting-description">{{ field.description }}</span>
							<span class="setting-description occ-hint">
								{{ t('threedviewer', 'Alternatively, use the command line:') }}
								<code>occ threedviewer:index-files [user_id]</code>
							</span>
						</div>
						<NcButton
							variant="secondary"
							:disabled="reindexing"
							@click="reindexFiles">
							<template #icon>
								<Loading v-if="reindexing" :size="20" class="spin" />
								<Sync v-else :size="20" />
							</template>
							{{ t('threedviewer', 'Re-index now') }}
						</NcButton>
					</div>

					<!-- Custom Clear Cache Field -->
					<div v-else-if="field.type === 'custom-clear-cache'" class="setting-row">
						<div class="setting-label">
							<label>{{ field.label }}</label>
							<span v-if="field.description" class="setting-description">{{ field.description }}</span>
							<span v-if="cacheInfo" class="setting-description cache-info-text">
								{{ t('threedviewer', '{count} files, {size} MB', { count: cacheInfo.count, size: displayNumber(cacheInfo.sizeMB) }) }}
							</span>
						</div>
						<NcButton
							variant="secondary"
							:disabled="clearingCache"
							@click="clearCache">
							<template #icon>
								<Loading v-if="clearingCache" :size="20" class="spin" />
								<Delete v-else :size="20" />
							</template>
							{{ t('threedviewer', 'Clear cache') }}
						</NcButton>
					</div>

					<!-- Custom Retry Skipped Files Field -->
					<div v-else-if="field.type === 'custom-retry-skipped'" class="setting-row">
						<div class="setting-label">
							<label>{{ field.label }}</label>
							<span v-if="field.description" class="setting-description">{{ field.description }}</span>
						</div>
						<NcButton
							variant="secondary"
							@click="retrySkipped">
							<template #icon>
								<Sync :size="20" />
							</template>
							{{ t('threedviewer', 'Retry skipped files') }}
						</NcButton>
					</div>

					<!-- Otherwise the list shows a theme the viewer does not open in, with no way to choose it -->
					<div v-if="fieldKey === 'theme.mode' && viewerThemeLabel" class="theme-note">
						<span class="setting-description">
							{{ t('threedviewer', 'In this browser, the full 3D Viewer uses another theme, chosen in its tools: {theme}.', { theme: viewerThemeLabel }) }}
						</span>
						<NcButton variant="secondary" @click="forgetThemeChoice">
							{{ t('threedviewer', 'Apply the theme from these settings') }}
						</NcButton>
					</div>

					<!-- How far the re-indexing is. Last: a v-if among the rows above ends their chain -->
					<div v-if="indexProgress && field.type === 'custom-reindex'" class="index-progress-row">
						<NcProgressBar :value="indexProgress.percent" :max="100" size="medium" />
						<span class="index-progress-text">
							<template v-if="indexProgress.total > 0">
								{{ indexProgress.processed }} / {{ indexProgress.total }}
								({{ indexProgress.percent }}%)
							</template>
							<template v-else>
								{{ t('threedviewer', 'Scanning…') }}
							</template>
						</span>
					</div>
				</div>
			</div>

			<!-- Actions -->
			<div class="settings-actions">
				<NcButton
					variant="primary"
					:disabled="saving"
					@click="saveSettings">
					<template #icon>
						<Loading v-if="saving" :size="20" class="spin" />
						<ContentSave v-else :size="20" />
					</template>
					{{ t('threedviewer', 'Save settings') }}
				</NcButton>

				<NcButton
					variant="tertiary"
					:disabled="saving"
					@click="resetSettings">
					<template #icon>
						<History :size="20" />
					</template>
					{{ t('threedviewer', 'Reset to defaults') }}
				</NcButton>
			</div>
		</div>
	</NcSettingsSection>
</template>

<script>
import { NcSettingsSection, NcButton, NcCheckboxRadioSwitch, NcTextField, NcSelect, NcSettingsSelectGroup, NcProgressBar } from '@nextcloud/vue'
import { generateUrl, imagePath } from '@nextcloud/router'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import axios from '@nextcloud/axios'
import { showSuccess, showError } from '@nextcloud/dialogs'
import ContentSave from 'vue-material-design-icons/ContentSave.vue'
import Sync from 'vue-material-design-icons/Sync.vue'
import History from 'vue-material-design-icons/History.vue'
import Loading from 'vue-material-design-icons/Loading.vue'
import Delete from 'vue-material-design-icons/Delete.vue'

// Import default config to use as reference and defaults
import {
	CAMERA_SETTINGS,
	GRID_SETTINGS,
	PERFORMANCE_SETTINGS,
	CONTROLLER_SETTINGS,
	THEME_SETTINGS,
	THEME_CHOICE_KEY,
	LIGHTING_SETTINGS,
	ANIMATION_SETTINGS,
	INTERACTION_SETTINGS,
	VISUAL_SIZING_SETTINGS,
	SLICER_SETTINGS,
	THUMBNAIL_SETTINGS,
	CACHE_SETTINGS,
	SETTING_RANGES,
	usableSettings,
	withinRange,
} from '../config/viewer-config.js'
import { initCache, clearAll, getCacheStats } from '../utils/dependencyCache.js'
import { clearSkips } from '../thumbnails/skipList.js'
import { displayNumber } from '../utils/displayNumber.js'

export default {
	name: 'PersonalSettings',
	components: {
		NcSettingsSection,
		NcButton,
		NcCheckboxRadioSwitch,
		NcTextField,
		NcSelect,
		NcSettingsSelectGroup,
		NcProgressBar,
		ContentSave,
		Sync,
		History,
		Loading,
		Delete,
	},
	data() {
		return {
			docUrl: 'https://github.com/maz1987in/3Dviewer-Nextcloud',
			logoUrl: imagePath('threedviewer', 'app-dark.svg'),
			loading: true,
			loadFailed: false,
			saving: false,
			reindexing: false,
			// Live indexing progress polled from /api/files/index-status while reindexing
			indexProgress: null,
			clearingCache: false,
			cacheInfo: null,
			userSettings: {}, // Holds the user's overrides
			// The number box standing empty while something else is typed in it
			emptied: null,
			changedKeys: [], // Settings changed here since the last save
			viewerTheme: null, // The theme chosen in the viewer's tools, in this browser

			// Define structure for the UI form
			configSections: {
				appearance: {
					title: this.t('threedviewer', 'Appearance'),
					description: this.t('threedviewer', 'Customize the look and feel of the viewer.'),
					fields: {
						'theme.mode': {
							label: this.t('threedviewer', 'Theme'),
							description: this.t('threedviewer', 'Choose between Light, Dark, or Auto (System) theme.'),
							type: 'select',
							default: THEME_SETTINGS.mode,
							options: [
								{ value: 'auto', label: this.t('threedviewer', 'Auto (System)') },
								{ value: 'light', label: this.t('threedviewer', 'Light') },
								{ value: 'dark', label: this.t('threedviewer', 'Dark') },
							],
						},
					},
				},
				thumbnails: {
					title: this.t('threedviewer', 'Thumbnails'),
					description: this.t('threedviewer', 'Configure automatic thumbnail generation for 3D files.'),
					fields: {
						'thumbnails.enabled': {
							label: this.t('threedviewer', 'Enable Thumbnail Generation'),
							description: this.t('threedviewer', 'Automatically generate preview thumbnails when viewing 3D models. Thumbnails appear in file lists.'),
							type: 'boolean',
							default: THUMBNAIL_SETTINGS.enabled,
						},
						'thumbnails.background': {
							label: this.t('threedviewer', 'Create thumbnails while browsing Files'),
							description: this.t('threedviewer', 'Make thumbnails for models in the folder you are viewing, one at a time while the browser is idle.'),
							type: 'boolean',
							default: THUMBNAIL_SETTINGS.background,
						},
						'thumbnails.maxFileSizeMB': {
							label: this.t('threedviewer', 'Skip files larger than'),
							description: this.t('threedviewer', 'In MB. Larger files get a thumbnail when opened in the viewer.'),
							type: 'number',
							default: THUMBNAIL_SETTINGS.maxFileSizeMB,
						},
						'thumbnails.timeoutSeconds': {
							label: this.t('threedviewer', 'Give up on a file after'),
							description: this.t('threedviewer', 'In seconds, for downloading and rendering one file.'),
							type: 'number',
							default: THUMBNAIL_SETTINGS.timeoutSeconds,
						},
						'thumbnails.folderBudgetMB': {
							label: this.t('threedviewer', 'Download at most, per folder visit'),
							description: this.t('threedviewer', 'In MB. Background work stops for that visit once this much has been downloaded.'),
							type: 'number',
							default: THUMBNAIL_SETTINGS.folderBudgetMB,
						},
						'thumbnails.retrySkipped': {
							type: 'custom-retry-skipped',
							label: this.t('threedviewer', 'Retry skipped files'),
							description: this.t('threedviewer', 'Try again the files this browser gave up on.'),
						},
					},
				},
				camera: {
					title: this.t('threedviewer', 'Camera'),
					description: this.t('threedviewer', 'Configure default camera behavior and properties.'),
					fields: {
						'camera.fov': {
							label: this.t('threedviewer', 'Field of View'),
							description: this.t('threedviewer', 'Vertical field of view in degrees. Higher values show more of the scene.'),
							type: 'number',
							default: CAMERA_SETTINGS.fov,
						},
					},
				},
				grid: {
					title: this.t('threedviewer', 'Grid'),
					description: this.t('threedviewer', 'Customize the reference grid appearance.'),
					fields: {
						'grid.visible': {
							label: this.t('threedviewer', 'Show Grid'),
							description: this.t('threedviewer', 'Display the reference grid by default.'),
							type: 'boolean',
							default: GRID_SETTINGS.visible,
						},
						'axes.visible': {
							label: this.t('threedviewer', 'Show Axes'),
							description: this.t('threedviewer', 'Display the XYZ axes helper by default.'),
							type: 'boolean',
							default: true,
						},
						'grid.defaultSize': {
							label: this.t('threedviewer', 'Grid Size'),
							description: this.t('threedviewer', 'Default size of the grid in units.'),
							type: 'number',
							default: GRID_SETTINGS.defaultSize,
						},
						'grid.opacity': {
							label: this.t('threedviewer', 'Grid Opacity'),
							description: this.t('threedviewer', 'Transparency of the grid lines (0.0 to 1.0).'),
							type: 'number',
							default: GRID_SETTINGS.opacity,
							step: 0.1,
						},
					},
				},
				performance: {
					title: this.t('threedviewer', 'Performance'),
					description: this.t('threedviewer', 'Settings to optimize rendering performance.'),
					fields: {
						'performance.maxFrameRate': {
							label: this.t('threedviewer', 'Max Frame Rate'),
							description: this.t('threedviewer', 'Limit FPS to save battery or reduce load (15-120 FPS).'),
							type: 'number',
							default: PERFORMANCE_SETTINGS.maxFrameRate,
						},
						'performance.enableShadows': {
							label: this.t('threedviewer', 'Enable Shadows'),
							description: this.t('threedviewer', 'Only Rhino (.3dm) models have shadows. Without them, large ones draw faster.'),
							type: 'boolean',
							default: PERFORMANCE_SETTINGS.enableShadows,
						},
						'performance.enableAntialiasing': {
							label: this.t('threedviewer', 'Anti-aliasing'),
							description: this.t('threedviewer', 'Smooth jagged edges (disabling improves performance).'),
							type: 'boolean',
							default: PERFORMANCE_SETTINGS.enableAntialiasing,
						},
						'textureOptimization.quality': {
							label: this.t('threedviewer', 'Texture Quality'),
							description: this.t('threedviewer', 'Downscale large textures to save memory. Lower quality improves performance on older devices.'),
							type: 'select',
							default: 'original',
							options: [
								{ value: 'original', label: this.t('threedviewer', 'Original (no limit)') },
								{ value: 'high', label: this.t('threedviewer', 'High (4096px)') },
								{ value: 'medium', label: this.t('threedviewer', 'Medium (2048px)') },
								{ value: 'low', label: this.t('threedviewer', 'Low (1024px)') },
							],
						},
					},
				},
				navigation: {
					title: this.t('threedviewer', 'Navigation'),
					description: this.t('threedviewer', 'Configure camera movement and auto-rotation.'),
					fields: {
						'interaction.zoomSpeed': {
							label: this.t('threedviewer', 'Zoom Speed'),
							description: this.t('threedviewer', 'Adjust the zoom sensitivity for mouse wheel and touch gestures.'),
							type: 'number',
							default: INTERACTION_SETTINGS.zoomSpeed,
							step: 0.1,
						},
						'interaction.panSpeed': {
							label: this.t('threedviewer', 'Pan Speed'),
							description: this.t('threedviewer', 'Adjust the panning sensitivity.'),
							type: 'number',
							default: INTERACTION_SETTINGS.panSpeed,
							step: 0.1,
						},
						'interaction.enableDamping': {
							label: this.t('threedviewer', 'Smooth Movement'),
							description: this.t('threedviewer', 'Enable momentum and smooth stopping for camera movement.'),
							type: 'boolean',
							default: INTERACTION_SETTINGS.enableDamping,
						},
						'animation.autoRotate.enabled': {
							label: this.t('threedviewer', 'Auto Rotate'),
							description: this.t('threedviewer', 'Automatically rotate the model when idle.'),
							type: 'boolean',
							default: ANIMATION_SETTINGS.autoRotate.enabled,
						},
						'animation.autoRotate.speed': {
							label: this.t('threedviewer', 'Rotation Speed'),
							description: this.t('threedviewer', 'Speed of auto-rotation.'),
							type: 'number',
							default: ANIMATION_SETTINGS.autoRotate.speed,
							step: 0.1,
						},
					},
				},
				fileBrowser: {
					title: this.t('threedviewer', 'File Browser'),
					description: this.t('threedviewer', 'Configure the file browser display preferences.'),
					fields: {
						'fileBrowser.defaultView': {
							label: this.t('threedviewer', 'Default View'),
							description: this.t('threedviewer', 'Choose the default view mode for the file browser (Grid or List).'),
							type: 'select',
							default: 'grid',
							options: [
								{ value: 'grid', label: this.t('threedviewer', 'Grid View') },
								{ value: 'list', label: this.t('threedviewer', 'List View') },
							],
						},
					},
				},
				cache: {
					title: this.t('threedviewer', 'Dependency Cache'),
					description: this.t('threedviewer', 'Model textures and dependencies are cached locally in your browser using IndexedDB. This data never leaves your device.'),
					fields: {
						'cache.enabled': {
							label: this.t('threedviewer', 'Enable Cache'),
							description: this.t('threedviewer', 'Cache model dependencies (textures, materials) in your browser for faster loading.'),
							type: 'boolean',
							default: CACHE_SETTINGS.enabled,
						},
						'cache.maxSizeMB': {
							label: this.t('threedviewer', 'Maximum Cache Size (MB)'),
							description: this.t('threedviewer', 'When the cache exceeds this size, the oldest entries are automatically removed.'),
							type: 'number',
							default: CACHE_SETTINGS.maxSizeMB,
							step: 10,
						},
						'cache.maxFileSizeMB': {
							label: this.t('threedviewer', 'Maximum File Size (MB)'),
							description: this.t('threedviewer', 'Individual files larger than this will not be cached.'),
							type: 'number',
							default: CACHE_SETTINGS.maxFileSizeMB,
							step: 1,
						},
						'cache.expirationDays': {
							label: this.t('threedviewer', 'Cache Expiration (days)'),
							description: this.t('threedviewer', 'Cached entries older than this are automatically removed.'),
							type: 'number',
							default: CACHE_SETTINGS.expirationDays,
							step: 1,
						},
						'cache.clear': {
							type: 'custom-clear-cache',
							label: this.t('threedviewer', 'Clear Dependency Cache'),
							description: this.t('threedviewer', 'Delete all cached textures and materials from your browser. They will be re-downloaded when needed.'),
						},
					},
				},
				slicer: {
					title: this.t('threedviewer', 'Slicer & export'),
					description: this.t('threedviewer', 'Choose which formats to send directly. All others convert to STL.'),
					fields: {
						'slicer.passthroughFormats': {
							label: this.t('threedviewer', 'Send these formats without conversion'),
							description: this.t('threedviewer', 'Selected extensions are sent as-is to the slicer; all others are converted to STL.'),
							type: 'multiselect',
							default: SLICER_SETTINGS.passthroughFormats,
							options: [
								{ value: 'gcode', label: 'gcode' },
								{ value: 'bgcode', label: 'bgcode' },
								{ value: 'gco', label: 'gco' },
								{ value: 'nc', label: 'nc' },
								{ value: 'g', label: 'g' },
								{ value: 'gx', label: 'gx' },
								{ value: '3mf', label: '3mf' },
								{ value: 'amf', label: 'amf' },
								{ value: 'stl', label: 'stl' },
								{ value: 'obj', label: 'obj' },
								{ value: 'ply', label: 'ply' },
							],
						},
					},
				},
				controller: {
					title: this.t('threedviewer', 'Camera Controller'),
					description: this.t('threedviewer', 'Settings for the on-screen navigation controller.'),
					fields: {
						'controller.defaultVisible': {
							label: this.t('threedviewer', 'Show Controller by Default'),
							description: this.t('threedviewer', 'Whether the circular navigation controller is visible when opening a model.'),
							type: 'boolean',
							default: CONTROLLER_SETTINGS.defaultVisible,
						},
						'controller.persistPosition': {
							label: this.t('threedviewer', 'Save Controller Position'),
							description: this.t('threedviewer', 'Remember where you moved the controller on the screen.'),
							type: 'boolean',
							default: CONTROLLER_SETTINGS.persistPosition,
						},
					},
				},
				lighting: {
					title: this.t('threedviewer', 'Lighting'),
					description: this.t('threedviewer', 'Adjust default lighting conditions.'),
					fields: {
						'lighting.ambient.intensity': {
							label: this.t('threedviewer', 'Ambient Light Intensity'),
							description: this.t('threedviewer', 'Brightness of the global ambient light.'),
							type: 'number',
							default: LIGHTING_SETTINGS.ambient.intensity,
							step: 0.1,
						},
						'lighting.directional.intensity': {
							label: this.t('threedviewer', 'Directional Light Intensity'),
							description: this.t('threedviewer', 'Brightness of the main directional light source.'),
							type: 'number',
							default: LIGHTING_SETTINGS.directional.intensity,
							step: 0.1,
						},
					},
				},
				visualSizing: {
					title: this.t('threedviewer', '3D Measurements & Annotations'),
					description: this.t('threedviewer', 'Control the relative size of measurement and annotation visuals. Values are percentages of the model size.'),
					fields: {
						'visualSizing.measurement.pointSizePercent': {
							label: this.t('threedviewer', 'Measurement point size'),
							description: this.t('threedviewer', 'Radius of measurement points as a percentage of model size.'),
							type: 'slider',
							default: VISUAL_SIZING_SETTINGS.measurement.pointSizePercent,
							step: 0.1,
						},
						'visualSizing.measurement.lineThicknessPercent': {
							label: this.t('threedviewer', 'Measurement line thickness'),
							description: this.t('threedviewer', 'Thickness of measurement lines as a percentage of model size.'),
							type: 'slider',
							default: VISUAL_SIZING_SETTINGS.measurement.lineThicknessPercent,
							step: 0.1,
						},
						'visualSizing.measurement.labelHeightPercent': {
							label: this.t('threedviewer', 'Measurement label height'),
							description: this.t('threedviewer', 'Height of measurement labels as a percentage of model size.'),
							type: 'slider',
							default: VISUAL_SIZING_SETTINGS.measurement.labelHeightPercent,
							step: 0.5,
						},
						'visualSizing.annotation.pointSizePercent': {
							label: this.t('threedviewer', 'Annotation point size'),
							description: this.t('threedviewer', 'Radius of annotation points as a percentage of model size.'),
							type: 'slider',
							default: VISUAL_SIZING_SETTINGS.annotation.pointSizePercent,
							step: 0.1,
						},
						'visualSizing.annotation.labelHeightPercent': {
							label: this.t('threedviewer', 'Annotation label height'),
							description: this.t('threedviewer', 'Height of annotation labels as a percentage of model size.'),
							type: 'slider',
							default: VISUAL_SIZING_SETTINGS.annotation.labelHeightPercent,
							step: 0.5,
						},
					},
				},
				maintenance: {
					title: this.t('threedviewer', 'Maintenance'),
					description: this.t('threedviewer', 'Manage file indexing and database operations.'),
					fields: {
						// Custom field for re-indexing
						'maintenance.reindex': {
							type: 'custom-reindex',
							label: this.t('threedviewer', 'Re-index Files'),
							description: this.t('threedviewer', 'Manually trigger a re-scan of your 3D files if they are not showing up correctly.'),
						},
					},
				},
			}, // End of configSections
		}
	},

	computed: {
		/** The name of the theme the viewer opens in here, when it is not the one in the list. */
		viewerThemeLabel() {
			const { options, default: fallback } = this.configSections.appearance.fields['theme.mode']
			const chosen = options.find((option) => option.value === this.viewerTheme)
			return chosen && chosen.value !== this.getValue('appearance', 'theme.mode', fallback) ? chosen.label : null
		},
	},
	mounted() {
		this.readThemeChoice()
		this.fetchSettings()
		this.loadCacheInfo()
	},
	methods: {
		displayNumber,
		t(app, text, vars) {
			return OC.L10N.translate(app, text, vars)
		},

		async fetchSettings() {
			this.loading = true
			this.loadFailed = false
			try {
				const response = await axios.get(generateUrl('/apps/threedviewer/settings'))
				// An object also when PHP sends its empty array
				this.userSettings = usableSettings(response.data.settings || {})
			} catch (e) {
				console.error('Error loading settings', e)
				this.loadFailed = true
			} finally {
				this.loading = false
			}
		},

		getValue(section, key, defaultValue) {
			// Check if we have a user override
			const value = this.getNestedValue(this.userSettings, key)

			if (value !== undefined) {
				return value
			}
			return defaultValue
		},

		getNestedValue(obj, path) {
			return path.split('.').reduce((prev, curr) => prev ? prev[curr] : undefined, obj)
		},

		setNestedValue(obj, path, value) {
			const keys = path.split('.')
			const lastKey = keys.pop()
			const deepObj = keys.reduce((prev, curr) => {
				// An empty group comes back from PHP as a list, which would lose the setting
				if (!prev[curr] || Array.isArray(prev[curr])) prev[curr] = {}
				return prev[curr]
			}, obj)
			deepObj[lastKey] = value
		},

		formatMultiValue(options, value) {
			const selected = Array.isArray(value) ? value : []
			const optionMap = new Map(options.map(o => [o.value, o]))
			return selected.map(val => optionMap.get(val) || { value: val, label: val })
		},

		updateValue(section, key, value) {
			// Create a copy to avoid reactivity issues with deep objects if needed
			const newSettings = JSON.parse(JSON.stringify(this.userSettings))
			this.setNestedValue(newSettings, key, value)
			this.userSettings = newSettings
			if (!this.changedKeys.includes(key)) {
				this.changedKeys.push(key)
			}
			if (key === 'theme.mode') {
				// Save takes the viewer's own choice away
				this.viewerTheme = null
			}
		},

		/**
		 * What is saved now, with the changes made here over it. The record is saved whole, and
		 * Print check or another tab may have changed the rest of it since this page read it.
		 *
		 * @return {Promise<object>} The settings to save
		 */
		async latestWithChanges() {
			const response = await axios.get(generateUrl('/apps/threedviewer/settings'))
			const stored = response.data.settings
			const latest = stored && !Array.isArray(stored) ? stored : {}
			for (const key of this.changedKeys) {
				this.setNestedValue(latest, key, this.getNestedValue(this.userSettings, key))
			}
			return latest
		},

		/**
		 * @param {string} key - A setting's path
		 * @return {{min: (number|undefined), max: (number|undefined)}} From where to where it goes
		 */
		rangeOf(key) {
			const [min, max] = SETTING_RANGES[key] ?? []
			return { min, max }
		},

		/**
		 * A number is being typed. An emptied box takes the setting away, so the default holds
		 * again; one out of its range is left until the box is, as 45 is typed by way of 4.
		 *
		 * @param {string} section - The section it is in
		 * @param {string} key - The setting's path
		 * @param {string|number} typed - What the box holds
		 */
		typeNumber(section, key, typed) {
			const number = typed === '' || typed === null ? NaN : Number(typed)
			this.emptied = Number.isNaN(number) ? key : null
			this.updateValue(section, key, Number.isNaN(number) ? undefined : number)
		},

		/**
		 * The number box was left: an empty one shows the default, another the number as kept.
		 *
		 * @param {string} section - The section it is in
		 * @param {string} key - The setting's path
		 */
		leaveNumber(section, key) {
			this.emptied = null
			const value = this.getValue(section, key)
			if (value !== undefined) {
				this.updateValue(section, key, withinRange(key, value))
			}
		},

		async saveSettings() {
			this.saving = true
			let changed = []
			try {
				this.userSettings = usableSettings(await this.latestWithChanges())
				changed = this.changedKeys
				this.changedKeys = []
				await axios.put(generateUrl('/apps/threedviewer/settings'), {
					settings: this.userSettings,
				})
				if (changed.includes('theme.mode')) {
					this.forgetThemeChoice()
				}
				showSuccess(this.t('threedviewer', 'Settings saved'))
			} catch (e) {
				console.error('Error saving settings', e)
				this.changedKeys = [...new Set([...this.changedKeys, ...changed])]
				showError(this.t('threedviewer', 'Could not save settings'))
			} finally {
				this.saving = false
			}
		},

		readThemeChoice() {
			try {
				this.viewerTheme = localStorage.getItem(THEME_CHOICE_KEY)
			} catch (e) {
				// Storage is blocked, for the viewer too
			}
		},

		/** A theme chosen earlier in the viewer's tools would win over the one saved here. */
		forgetThemeChoice() {
			this.viewerTheme = null
			try {
				localStorage.removeItem(THEME_CHOICE_KEY)
			} catch (e) {
				// Storage is blocked, so there was no choice to keep
			}
		},

		async reindexFiles() {
			this.reindexing = true
			this.indexProgress = { active: true, processed: 0, total: 0, percent: 0 }
			// Poll /api/files/index-status in parallel with the blocking POST
			// so we can surface a live progress bar. Clean up on finish or error.
			const statusUrl = generateUrl('/apps/threedviewer/api/files/index-status')
			const poll = async () => {
				try {
					const res = await axios.get(statusUrl)
					const data = res.data?.data
					if (data) this.indexProgress = data
				} catch (_) {
					// swallow poll failures — the main POST will surface the real error
				}
			}
			const pollTimer = setInterval(poll, 750)
			try {
				const url = generateUrl('/apps/threedviewer/api/files/index')
				await axios.post(url)
				await poll() // final snapshot
				showSuccess(this.t('threedviewer', 'Files indexed successfully'))
			} catch (e) {
				console.error('Error reindexing files', e)
				showError(this.t('threedviewer', 'Could not re-index files'))
			} finally {
				clearInterval(pollTimer)
				this.reindexing = false
				// Keep the last progress visible for a second so users see 100 %
				setTimeout(() => { this.indexProgress = null }, 1500)
			}
		},

		retrySkipped() {
			clearSkips()
			showSuccess(this.t('threedviewer', 'Skipped files will be tried again'))
		},

		async loadCacheInfo() {
			try {
				await initCache()
				const stats = await getCacheStats()
				if (stats.enabled) {
					this.cacheInfo = {
						count: stats.count,
						sizeMB: stats.sizeMB.toFixed(1),
					}
				}
			} catch (e) {
				// Cache not available — ignore
			}
		},

		async clearCache() {
			if (!confirm(this.t('threedviewer', 'Are you sure you want to clear the dependency cache?'))) {
				return
			}

			this.clearingCache = true
			try {
				await initCache()
				await clearAll()
				this.cacheInfo = { count: 0, sizeMB: '0.0' }
				showSuccess(this.t('threedviewer', 'Cache cleared'))
			} catch (e) {
				console.error('Error clearing cache', e)
				showError(this.t('threedviewer', 'Could not clear cache'))
			} finally {
				this.clearingCache = false
			}
		},

		async resetSettings() {
			if (!confirm(this.t('threedviewer', 'Are you sure you want to reset all settings to defaults?'))) {
				return
			}

			this.saving = true
			try {
				await axios.delete(generateUrl('/apps/threedviewer/settings'))
				this.userSettings = {}
				this.changedKeys = []
				this.forgetThemeChoice()
				showSuccess(this.t('threedviewer', 'Settings reset to defaults'))
			} catch (e) {
				console.error('Error resetting settings', e)
				showError(this.t('threedviewer', 'Could not reset settings'))
			} finally {
				this.saving = false
			}
		},
	},
}
</script>

<style scoped>
.loading-spinner {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 20px;
}

.load-failed {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: 12px;
	margin-top: 16px;
}

.threedviewer-settings {
	display: flex;
	flex-direction: column;
	gap: 24px;
	margin-top: 16px;
	max-width: 800px;
}

.settings-header {
	display: flex;
	align-items: center;
	gap: 20px;
	margin-bottom: 10px;
	padding: 20px;
	background: var(--tdv-color-surface);
	border: 1px solid var(--tdv-color-border);
	border-radius: var(--border-radius-large);
}

.app-logo img {
	width: 64px;
	height: 64px;

	/* Handle dark mode for the dark icon if necessary, though app-dark is usually for light mode */

	/* filter: invert(1) in dark mode if needed, but usually we trust the theme */
}

.header-content p {
	margin: 0;
	color: var(--tdv-color-text-secondary);
	font-size: 16px;
}

.settings-group {
	border: 1px solid var(--tdv-color-border);
	border-radius: var(--border-radius-large);
	padding: 20px;
	background-color: var(--tdv-color-surface);
}

.settings-group h3 {
	margin-top: 0;
	margin-bottom: 8px;
	font-size: 18px;
	font-weight: 600;
	color: var(--tdv-color-text);
}

.section-description {
	color: var(--tdv-color-text-secondary);
	margin-bottom: 20px;
	font-size: 14px;
	line-height: 1.5;
}

.setting-field {
	margin-bottom: 20px;
	padding-bottom: 20px;
	border-bottom: 1px solid var(--tdv-color-border);
}

.setting-field:last-child {
	margin-bottom: 0;
	padding-bottom: 0;
	border-bottom: none;
}

.setting-row {
	display: flex;
	justify-content: space-between;
	align-items: center;
	gap: 32px;
	min-height: 44px;
}

.select-group-row {
	flex-direction: column;
	align-items: stretch;
	gap: 16px;
}

.setting-label {
	display: flex;
	flex-direction: column;
	gap: 4px;
	flex: 1;

	/* Ensure label takes up most space but leaves room for input */
	min-width: 60%;
}

.setting-label label {
	font-weight: 600;
	color: var(--tdv-color-text);
}

.setting-description {
	color: var(--tdv-color-text-secondary);
	font-size: 13px;
}

.setting-slider {
	width: 220px;
	margin-left: 10px;
}

.slider-value {
	font-weight: normal;
	font-size: 0.9em;
	margin-left: 4px;
}

.setting-input-number {
	max-width: 100px;
}

/* Adjustments for specific inputs */
input[type="color"] {
	cursor: pointer;
	height: 34px;
	width: 60px;
	padding: 2px;
	border: 1px solid var(--tdv-color-border);
	border-radius: var(--border-radius);
	background: var(--tdv-color-surface);
}

.settings-actions {
	display: flex;
	gap: 12px;
	margin-top: 24px;
	padding-top: 20px;
	border-top: 1px solid var(--tdv-color-border);
	position: sticky;
	bottom: 0;
	background: var(--tdv-color-surface);
	z-index: 100;
	padding-bottom: 20px; /* Add padding at bottom since it's sticky */
}

.spin {
	animation: spin 1s linear infinite;
}

@keyframes spin {
	from { transform: rotate(0deg); }
	to { transform: rotate(360deg); }
}

.occ-hint {
	display: block;
	margin-top: 4px;
	font-style: italic;
}

.cache-info-text {
	font-weight: 600;
	color: var(--tdv-color-text-secondary);
}

.occ-hint code {
	background: var(--tdv-color-surface-sunken);
	padding: 2px 4px;
	border-radius: 4px;
	font-family: monospace;
	font-style: normal;
}

.index-progress-row {
	grid-column: 1 / -1;
	display: flex;
	align-items: center;
	gap: 12px;
	margin-top: 8px;
}

.theme-note {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px 32px;
	margin-top: 8px;
}

.index-progress-text {
	font-size: 12px;
	color: var(--tdv-color-text-secondary);
	white-space: nowrap;
}
</style>
