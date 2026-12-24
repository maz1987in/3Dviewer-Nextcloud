<template>
	<!--
		Teleported for the same reason as the modals: `#content-vue` carries a
		backdrop-filter, so a fixed overlay inside it is fixed to the app content rather
		than to the page. These offsets are written to clear Nextcloud's header and the
		viewer's bar, and inside that box the header was counted twice — the panel opened
		66px below the bar where the rule asks for 16.
	-->
	<Teleport to="body">
		<div class="slide-out-panel-wrapper">
			<!-- Slide-Out Panel -->
			<transition name="slide-panel">
				<div v-if="isOpen"
					class="slide-out-panel"
					:class="{ 'mobile': isMobile }"
					role="complementary"
					:aria-label="t('threedviewer', 'Tools panel')">
					<!-- Panel Header -->
					<div class="panel-header">
						<h2 class="panel-title">
							{{ t('threedviewer', 'Tools') }}
						</h2>
						<button class="close-btn"
							:aria-label="t('threedviewer', 'Close panel')"
							:title="t('threedviewer', 'Close (T or Esc)')"
							@click="closePanel">
							<ViewerIcon name="close" :size="16" />
						</button>
					</div>

					<!-- Panel Content -->
					<div class="panel-content">
						<!-- What an OpenSCAD design offers to change: first, as it is what the design is opened for -->
						<section v-if="scadDesign" class="panel-section">
							<button class="section-header"
								:aria-expanded="sections.customize"
								aria-controls="panel-section-customize"
								@click="toggleSection('customize')">
								<span class="section-title">{{ t('threedviewer', 'Customize') }}</span>
								<ViewerIcon class="expand-icon"
									:class="{ collapsed: !sections.customize }"
									name="chevron"
									:size="15" />
							</button>
							<div v-show="sections.customize" id="panel-section-customize" class="section-content">
								<ScadControls class="design-settings"
									:design="scadDesign"
									:can-download="!drawing && !downloadOff"
									@set="(name, value) => emit('set-design-value', { name, value })"
									@reset="emit('reset-design')"
									@use-set="(name) => emit('use-design-set', name)"
									@save-set="(name) => emit('save-design-set', name)"
									@download="emit('download-design')" />
							</div>
						</section>

						<!-- VIEW Section -->
						<section class="panel-section">
							<button class="section-header"
								:aria-expanded="sections.view"
								aria-controls="panel-section-view"
								@click="toggleSection('view')">
								<span class="section-title">{{ t('threedviewer', 'View') }}</span>
								<ViewerIcon class="expand-icon"
									:class="{ collapsed: !sections.view }"
									name="chevron"
									:size="15" />
							</button>
							<div v-show="sections.view" id="panel-section-view" class="section-content">
								<button class="tool-btn" @click="emit('reset-view')">
									<ViewerIcon class="tool-icon" name="resetView" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Reset View') }}</span>
									<span class="tool-hint">{{ shortcutKey('reset-view') }}</span>
								</button>
								<button class="tool-btn" @click="emit('fit-to-view')">
									<ViewerIcon class="tool-icon" name="fitToView" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Fit to View') }}</span>
									<span class="tool-hint">{{ shortcutKey('fit-to-view') }}</span>
								</button>
								<button class="tool-btn"
									:class="{ 'active': autoRotate }"
									@click="emit('toggle-auto-rotate')">
									<ViewerIcon class="tool-icon" name="autoRotate" :size="17" />
									<span class="tool-label">{{ autoRotate ? t('threedviewer', 'Auto-Rotate On') : t('threedviewer', 'Auto-Rotate Off') }}</span>
								</button>
								<button class="tool-btn"
									:class="{ 'active': cameraType === 'orthographic' }"
									@click="emit('toggle-projection')">
									<ViewerIcon class="tool-icon" name="projection" :size="17" />
									<span class="tool-label">{{ cameraType === 'perspective' ? t('threedviewer', 'Perspective') : t('threedviewer', 'Orthographic') }}</span>
								</button>
								<button v-if="walk.offered"
									class="tool-btn"
									:class="{ active: walk.active }"
									:aria-pressed="walk.active ? 'true' : 'false'"
									:title="t('threedviewer', 'Look around from inside, and move through the model')"
									@click="emit('toggleWalk')">
									<ViewerIcon class="tool-icon" name="walk" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Walk') }}</span>
									<span v-if="walk.active" class="active-badge">{{ t('threedviewer', 'Active') }}</span>
								</button>
								<!-- Copies a link that reopens the model as it is shown now: camera,
								     shading, lighting, cut and exploded view (utils/viewLink.js).
								     Feedback is surfaced via a toast, not inline. -->
								<button class="tool-btn"
									:disabled="!modelLoaded"
									:title="t('threedviewer', 'Copy a link that opens the model as you see it now')"
									@click="emit('copy-view-link')">
									<ViewerIcon class="tool-icon" name="copyLink" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Copy link to this view') }}</span>
									<span class="tool-hint">{{ shortcutKey('copy-view-link') }}</span>
								</button>
								<!-- The same view on a public link this user manages: the camera only,
								     which is all a public page applies. With several, they choose. -->
								<template v-if="modelLoaded && publicShares.length > 0">
									<button ref="publicLinkOpener"
										class="tool-btn"
										:aria-expanded="publicShares.length > 1 ? String(showShareChoices) : undefined"
										:aria-controls="publicShares.length > 1 ? 'public-link-choices' : undefined"
										:title="t('threedviewer', 'Copy the public link, opening the model from this angle with the same parts hidden')"
										@click="onCopyPublicLink">
										<ViewerIcon class="tool-icon" name="copyLink" :size="17" />
										<span class="tool-label">{{ t('threedviewer', 'Copy public link to this view') }}</span>
									</button>
									<!-- Escape closes the list only, not the whole panel -->
									<div v-if="showShareChoices && publicShares.length > 1"
										id="public-link-choices"
										class="bookmark-list public-link-choices"
										@keydown.esc.stop="closeShareChoices">
										<button v-for="share in publicShares"
											:key="share.id"
											class="bookmark-name"
											@click="chooseShare(share.id)">
											{{ share.label || t('threedviewer', 'Public link') }} · {{ formatShareDate(share.created) }}
										</button>
									</div>
								</template>
								<!-- An iframe of a public link, for another site the admin lists -->
								<EmbedCodeControl v-if="modelLoaded && embedOffered && modelPath"
									:shares="publicShares"
									:model-path="modelPath"
									:file-id="fileId"
									@copy="emit('copy-embed-code', $event)" />
								<!-- Bookmarks -->
								<div class="tool-group">
									<label class="tool-label-small">{{ t('threedviewer', 'Bookmarks') }}</label>
									<button class="tool-btn"
										:disabled="!modelLoaded"
										@click="emit('add-bookmark')">
										<ViewerIcon class="tool-icon" name="saveView" :size="17" />
										<span class="tool-label">{{ t('threedviewer', 'Save View') }}</span>
									</button>
									<div v-if="bookmarks.length > 0" class="bookmark-list">
										<div v-for="(bm, i) in bookmarks" :key="i" class="bookmark-item">
											<button class="bookmark-name" @click="emit('load-bookmark', i)">
												{{ bm.name }}
											</button>
											<button class="bookmark-link"
												:title="t('threedviewer', 'Copy link')"
												:aria-label="`${t('threedviewer', 'Copy link')}: ${bm.name}`"
												@click="emit('copy-bookmark-link', i)">
												<ViewerIcon name="copyLink" :size="14" />
											</button>
											<button class="bookmark-delete"
												:title="t('threedviewer', 'Remove')"
												:aria-label="`${t('threedviewer', 'Remove')}: ${bm.name}`"
												@click="emit('remove-bookmark', i)">
												×
											</button>
										</div>
									</div>
								</div>
							</div>
						</section>

						<!-- SCAN Section: a scan's own controls, and the tools that are off for it -->
						<section v-if="pointCloud" class="panel-section">
							<button class="section-header"
								:aria-expanded="sections.scan"
								aria-controls="panel-section-scan"
								@click="toggleSection('scan')">
								<span class="section-title">{{ t('threedviewer', 'Scan') }}</span>
								<ViewerIcon class="expand-icon"
									:class="{ collapsed: !sections.scan }"
									name="chevron"
									:size="15" />
							</button>
							<!-- v-show: the gated controls are described by lines inside, open or not -->
							<div v-show="sections.scan" id="panel-section-scan" class="section-content">
								<PointCloudControls :meta="pointCloud"
									:colour-by="colourBy"
									:point-size="pointSize"
									:up-state="upState"
									@set-up="emit('set-up', $event)"
									@set-colour-by="emit('set-colour-by', $event)"
									@set-point-size="emit('set-point-size', $event)" />
							</div>
						</section>

						<!-- SPLAT Section: a splat's own controls, and the tools that are off for it -->
						<section v-if="splat" class="panel-section">
							<button class="section-header"
								:aria-expanded="sections.splat"
								aria-controls="panel-section-splat"
								@click="toggleSection('splat')">
								<span class="section-title">{{ t('threedviewer', 'Splat') }}</span>
								<ViewerIcon class="expand-icon"
									:class="{ collapsed: !sections.splat }"
									name="chevron"
									:size="15" />
							</button>
							<!-- v-show: the gated controls are described by lines inside, open or not -->
							<div v-show="sections.splat" id="panel-section-splat" class="section-content">
								<SplatControls :meta="splat"
									:up-state="upState"
									@set-up="emit('set-up', $event)" />
							</div>
						</section>

						<!-- DRAWING Section: a flat drawing's sheets, and the tools that are off for it -->
						<section v-if="drawing" class="panel-section">
							<button class="section-header"
								:aria-expanded="sections.drawing"
								aria-controls="panel-section-drawing"
								@click="toggleSection('drawing')">
								<span class="section-title">{{ t('threedviewer', 'Drawing') }}</span>
								<ViewerIcon class="expand-icon"
									:class="{ collapsed: !sections.drawing }"
									name="chevron"
									:size="15" />
							</button>
							<!-- v-show: the gated controls are described by lines inside, open or not -->
							<div v-show="sections.drawing" id="panel-section-drawing" class="section-content">
								<DrawingControls :sheets="sheets" />
							</div>
						</section>

						<!-- SCENE Section (was Display) -->
						<section class="panel-section">
							<button class="section-header"
								:aria-expanded="sections.scene"
								aria-controls="panel-section-scene"
								@click="toggleSection('scene')">
								<span class="section-title">{{ t('threedviewer', 'Scene') }}</span>
								<ViewerIcon class="expand-icon"
									:class="{ collapsed: !sections.scene }"
									name="chevron"
									:size="15" />
							</button>
							<div v-show="sections.scene" id="panel-section-scene" class="section-content">
								<!-- The looks the file itself offers, such as a product's colours -->
								<div v-if="variants" class="clip-selector variant-choice">
									<label class="clip-label" for="variant-select">{{ t('threedviewer', 'Variant') }}</label>
									<VariantSelect id="variant-select"
										class="clip-dropdown"
										:variants="variants"
										@choose="emit('select-variant', $event)" />
								</div>
								<ToggleSwitchRow :checked="grid"
									:label="t('threedviewer', 'Grid')"
									@toggle="emit('toggle-grid')" />
								<ToggleSwitchRow :checked="axes"
									:label="t('threedviewer', 'Axes')"
									@toggle="emit('toggle-axes')" />
								<ToggleSwitchRow :checked="wireframe"
									:label="t('threedviewer', 'Wireframe')"
									v-bind="unavailable('shading')"
									@toggle="off('shading') || emit('toggle-wireframe')" />
								<ToggleSwitchRow :checked="edges"
									:label="t('threedviewer', 'Edges')"
									v-bind="unavailable('shading')"
									@toggle="off('shading') || emit('toggleEdges')" />
								<!-- Render mode: inspection shading in place of the model's materials -->
								<div class="tool-group">
									<!-- A heading for the group, not a <label>: there is no one control it names -->
									<span id="render-mode-label" class="tool-label-small">{{ t('threedviewer', 'Shading') }}</span>
									<div class="preset-buttons" role="group" aria-labelledby="render-mode-label">
										<button v-for="option in renderModeOptions"
											:key="option.value"
											class="preset-btn"
											:class="{ 'active': renderMode === option.value }"
											:aria-pressed="renderMode === option.value ? 'true' : 'false'"
											:title="option.title"
											:disabled="!modelLoaded"
											v-bind="unavailable('shading')"
											@click="off('shading') || emit('set-render-mode', option.value)">
											{{ option.label }}
										</button>
									</div>
								</div>
								<!-- Lighting Presets -->
								<div v-if="lightingPresets.length > 0" class="tool-group">
									<label class="tool-label-small">{{ t('threedviewer', 'Lighting') }}</label>
									<div class="preset-buttons">
										<button v-for="preset in lightingPresets"
											:key="preset.name"
											class="preset-btn"
											:class="{ 'active': lightingPreset === preset.name }"
											:aria-pressed="lightingPreset === preset.name ? 'true' : 'false'"
											@click="emit('apply-lighting-preset', preset.name)">
											{{ preset.label }}
										</button>
									</div>
								</div>
							</div>
						</section>

						<!-- ANALYZE Section (was Tools) -->
						<section class="panel-section">
							<button class="section-header"
								:aria-expanded="sections.analyze"
								aria-controls="panel-section-analyze"
								@click="toggleSection('analyze')">
								<span class="section-title">{{ t('threedviewer', 'Analyze') }}</span>
								<ViewerIcon class="expand-icon"
									:class="{ collapsed: !sections.analyze }"
									name="chevron"
									:size="15" />
							</button>
							<div v-show="sections.analyze" id="panel-section-analyze" class="section-content">
								<button class="tool-btn feature-btn"
									:class="{ 'active': measurementMode }"
									v-bind="unavailable('measure')"
									@click="off('measure') || emit('toggle-measurement')">
									<ViewerIcon class="tool-icon" name="measurement" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Measurement') }}</span>
									<span v-if="measurementMode" class="active-badge">{{ t('threedviewer', 'Active') }}</span>
									<span class="tool-hint">{{ shortcutKey('toggle-measurement') }}</span>
								</button>
								<button class="tool-btn feature-btn"
									:class="{ 'active': annotationMode }"
									v-bind="unavailable('notes')"
									@click="off('notes') || emit('toggle-annotation')">
									<ViewerIcon class="tool-icon" name="annotation" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Annotation') }}</span>
									<span v-if="annotationMode" class="active-badge">{{ t('threedviewer', 'Active') }}</span>
								</button>
								<button class="tool-btn feature-btn"
									:class="{ 'active': comparisonMode }"
									v-bind="unavailable('compare')"
									@click="off('compare') || emit('toggle-comparison')">
									<ViewerIcon class="tool-icon" name="comparison" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Comparison') }}</span>
									<span v-if="comparisonMode" class="active-badge">{{ t('threedviewer', 'Active') }}</span>
								</button>
								<button v-if="canCompareVersions"
									type="button"
									class="tool-btn feature-btn"
									:disabled="!modelLoaded || comparisonMode"
									v-bind="unavailable('compare')"
									@click="off('compare') || emit('compare-version')">
									<ViewerIcon class="tool-icon" name="history" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Compare with earlier version') }}</span>
								</button>
								<!-- Clipping Plane / Cross-Section -->
								<button class="tool-btn feature-btn"
									:class="{ 'active': clippingActive }"
									:disabled="!modelLoaded"
									v-bind="unavailable('crossSection')"
									@click="off('crossSection') || emit('toggle-clipping')">
									<ViewerIcon class="tool-icon" name="crossSection" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Cross-Section') }}</span>
									<span v-if="clippingActive" class="active-badge">{{ t('threedviewer', 'Active') }}</span>
								</button>
								<button type="button"
									class="tool-btn feature-btn"
									:class="{ 'active': printCheckActive }"
									:aria-pressed="printCheckActive ? 'true' : 'false'"
									:disabled="!modelLoaded || comparisonMode"
									v-bind="unavailable('printCheck')"
									@click="off('printCheck') || emit('toggle-print-check')">
									<ViewerIcon class="tool-icon" name="printer3d" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Print check') }}</span>
									<span v-if="printCheckActive" class="active-badge">{{ t('threedviewer', 'Active') }}</span>
								</button>
								<div v-if="clippingActive" class="clipping-controls">
									<!-- Mode switch: single plane vs 6-plane box -->
									<div class="axis-buttons clipping-mode-switch">
										<button class="axis-btn"
											:class="{ 'active': clippingMode === 'plane' }"
											:aria-pressed="clippingMode === 'plane' ? 'true' : 'false'"
											:title="t('threedviewer', 'Single cross-section plane')"
											@click="emit('set-clipping-mode', 'plane')">
											{{ t('threedviewer', 'Plane') }}
										</button>
										<button class="axis-btn"
											:class="{ 'active': clippingMode === 'box' }"
											:aria-pressed="clippingMode === 'box' ? 'true' : 'false'"
											:title="t('threedviewer', '6-plane clipping box')"
											@click="emit('set-clipping-mode', 'box')">
											{{ t('threedviewer', 'Box') }}
										</button>
									</div>

									<!-- Plane mode: single axis + position slider -->
									<template v-if="clippingMode === 'plane'">
										<div class="axis-buttons">
											<button v-for="a in ['x','y','z']"
												:key="a"
												class="axis-btn"
												:class="{ 'active': clippingAxis === a }"
												:aria-pressed="clippingAxis === a ? 'true' : 'false'"
												@click="emit('set-clipping-axis', a)">
												{{ a.toUpperCase() }}
											</button>
											<button class="axis-btn"
												:class="{ 'active': clippingFlipped }"
												:aria-pressed="clippingFlipped ? 'true' : 'false'"
												:title="t('threedviewer', 'Flip direction')"
												@click="emit('toggle-clipping-flip')">
												<ViewerIcon name="flipDirection" :size="16" />
											</button>
										</div>
										<input type="range"
											class="clipping-slider"
											min="-1"
											max="1"
											step="0.01"
											:aria-label="t('threedviewer', 'Position')"
											:value="clippingPosition"
											@input="emit('set-clipping-position', parseFloat($event.target.value))">
									</template>

									<!-- Box mode: three axis rows, each with a −/+ pair of sliders
									     representing the offset inward from the min/max face. -->
									<template v-else>
										<div class="clipping-box-grid">
											<div v-for="axis in ['x', 'y', 'z']" :key="axis" class="clipping-box-row">
												<div class="clipping-box-label">
													{{ axis.toUpperCase() }}
												</div>
												<div class="clipping-box-pair">
													<span class="clipping-box-sublabel">−</span>
													<input type="range"
														class="clipping-slider clipping-slider-box"
														min="0"
														max="1"
														step="0.01"
														:value="clippingBoxOffsets[axis + 'Min']"
														:aria-label="t('threedviewer', '{axis} min face offset', { axis: axis.toUpperCase() })"
														@input="emit('set-clipping-box-offset', { face: axis + 'Min', value: parseFloat($event.target.value) })">
												</div>
												<div class="clipping-box-pair">
													<span class="clipping-box-sublabel">+</span>
													<input type="range"
														class="clipping-slider clipping-slider-box"
														min="0"
														max="1"
														step="0.01"
														:value="clippingBoxOffsets[axis + 'Max']"
														:aria-label="t('threedviewer', '{axis} max face offset', { axis: axis.toUpperCase() })"
														@input="emit('set-clipping-box-offset', { face: axis + 'Max', value: parseFloat($event.target.value) })">
												</div>
											</div>
										</div>
										<button class="axis-btn clipping-box-reset"
											:title="t('threedviewer', 'Reset all 6 box faces')"
											@click="emit('reset-clipping-box')">
											{{ t('threedviewer', 'Reset box') }}
										</button>
									</template>
								</div>
								<!-- Exploded View -->
								<button v-if="explodedViewAvailable"
									class="tool-btn feature-btn"
									:class="{ 'active': explodedViewActive }"
									@click="emit('toggle-exploded-view')">
									<ViewerIcon class="tool-icon" name="explode" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Exploded View') }}</span>
									<span v-if="explodedViewActive" class="active-badge">{{ t('threedviewer', 'Active') }}</span>
								</button>
								<div v-if="explodedViewActive" class="tool-group">
									<label class="tool-label-small" for="exploded-factor-slider">{{ t('threedviewer', 'Explosion') }}</label>
									<input id="exploded-factor-slider"
										type="range"
										class="clipping-slider"
										min="0"
										max="1"
										step="0.01"
										:value="explodedViewFactor"
										@input="emit('set-exploded-factor', parseFloat($event.target.value))">
								</div>
								<!-- A sliced 3MF's plates, each a print of its own -->
								<div v-if="toolpath && toolpath.plates.length > 1" class="clip-selector gcode-choice">
									<label class="clip-label" for="gcode-plate-select">{{ t('threedviewer', 'Plate') }}</label>
									<select id="gcode-plate-select"
										class="clip-dropdown"
										:value="toolpath.plate"
										@change="emit('select-plate', parseInt($event.target.value, 10))">
										<option v-for="plate in toolpath.plates" :key="plate" :value="plate">
											{{ t('threedviewer', 'Plate {plate}', { plate }) }}
										</option>
									</select>
								</div>
								<!-- What the toolpath's colours mean, as a slicer's preview shows them -->
								<div v-if="toolpath" class="tool-group gcode-colors">
									<div class="clip-selector gcode-choice">
										<label class="clip-label" for="gcode-color-select">{{ t('threedviewer', 'Toolpath colors') }}</label>
										<select id="gcode-color-select"
											class="clip-dropdown"
											:value="gcodeColorMode"
											@change="emit('set-gcode-color-mode', $event.target.value)">
											<option value="gradient">
												{{ t('threedviewer', 'Gradient') }}
											</option>
											<option v-if="toolpath.features.length" value="feature">
												{{ t('threedviewer', 'By type') }}
											</option>
											<option value="single">
												{{ t('threedviewer', 'Single colour') }}
											</option>
										</select>
									</div>
									<ul v-if="gcodeColorMode === 'feature'" class="gcode-legend">
										<li v-for="feature in toolpath.features" :key="feature.id">
											<span class="gcode-swatch" :style="{ backgroundColor: feature.color }" aria-hidden="true" />
											{{ featureLabel(feature.id) }}
										</li>
									</ul>
								</div>
								<!-- G-code layers: step through a print the way a slicer preview does -->
								<div v-if="gcodeLayerCount > 1" class="tool-group gcode-layers">
									<label class="tool-label-small" for="gcode-layer-slider">
										{{ t('threedviewer', 'Layer {current} of {total}', { current: gcodeLayer, total: gcodeLayerCount }) }}
										<span v-if="gcodeLayerZ !== null" class="gcode-layer-z">{{ gcodeLayerHeight }}</span>
									</label>
									<input id="gcode-layer-slider"
										type="range"
										class="clipping-slider"
										min="1"
										:max="gcodeLayerCount"
										step="1"
										:value="gcodeLayer"
										:aria-valuetext="gcodeLayerValueText"
										@input="emit('set-gcode-layer', parseInt($event.target.value, 10))">
									<ToggleSwitchRow :checked="gcodeSingleLayer"
										:label="t('threedviewer', 'Only this layer')"
										@toggle="emit('toggle-gcode-single-layer')" />
								</div>
								<!-- Transform Gizmo -->
								<button class="tool-btn feature-btn"
									:class="{ 'active': transformGizmoActive }"
									:disabled="!modelLoaded"
									v-bind="unavailable('transform')"
									@click="off('transform') || emit('toggle-transform-gizmo')">
									<ViewerIcon class="tool-icon" name="transform" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Transform') }}</span>
									<span v-if="transformGizmoActive" class="active-badge">{{ t('threedviewer', 'Active') }}</span>
								</button>
								<div v-if="transformGizmoActive" class="clipping-controls">
									<div class="axis-buttons">
										<button class="axis-btn"
											:class="{ 'active': transformGizmoMode === 'translate' }"
											:aria-pressed="transformGizmoMode === 'translate' ? 'true' : 'false'"
											:title="t('threedviewer', 'Move')"
											@click="emit('set-transform-mode', 'translate')">
											{{ t('threedviewer', 'Move') }}
										</button>
										<button class="axis-btn"
											:class="{ 'active': transformGizmoMode === 'rotate' }"
											:aria-pressed="transformGizmoMode === 'rotate' ? 'true' : 'false'"
											:title="t('threedviewer', 'Rotate')"
											@click="emit('set-transform-mode', 'rotate')">
											{{ t('threedviewer', 'Rotate') }}
										</button>
										<button class="axis-btn"
											:class="{ 'active': transformGizmoMode === 'scale' }"
											:aria-pressed="transformGizmoMode === 'scale' ? 'true' : 'false'"
											:title="t('threedviewer', 'Scale')"
											@click="emit('set-transform-mode', 'scale')">
											{{ t('threedviewer', 'Scale') }}
										</button>
										<button class="axis-btn"
											:title="t('threedviewer', 'Reset transform')"
											@click="emit('reset-transform')">
											{{ t('threedviewer', 'Reset') }}
										</button>
									</div>
								</div>
								<!-- Model Statistics -->
								<button class="tool-btn"
									:disabled="!modelLoaded"
									@click="emit('toggle-stats')">
									<ViewerIcon class="tool-icon" name="statistics" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Model Statistics') }}</span>
									<span class="tool-hint">{{ shortcutKey('toggle-stats') }}</span>
								</button>
							</div>
						</section>

						<!-- PARTS Section: the model's parts, to hide, show alone, find and read about.
						     Not for a toolpath, which has the layer slider. -->
						<section v-if="partsAvailable" class="panel-section">
							<button class="section-header"
								:aria-expanded="sections.parts"
								aria-controls="panel-section-parts"
								@click="toggleSection('parts')">
								<span class="section-title">{{ t('threedviewer', 'Parts') }}</span>
								<ViewerIcon class="expand-icon"
									:class="{ collapsed: !sections.parts }"
									name="chevron"
									:size="15" />
							</button>
							<div v-show="sections.parts" id="panel-section-parts" class="section-content">
								<!-- A scan or splat has no parts; the line saying why is in its own section -->
								<button v-if="off('parts')"
									type="button"
									class="tool-btn feature-btn"
									v-bind="unavailable('parts')">
									<span class="tool-label">{{ t('threedviewer', 'Part list') }}</span>
								</button>
								<!-- v-if: the tree and its chunk load the first time the section is opened -->
								<PartsTree v-else-if="sections.parts"
									:parts="parts"
									:is-mobile="isMobile" />
							</div>
						</section>

						<!-- ANIMATION Section (conditional) -->
						<section v-if="hasAnimations" class="panel-section">
							<button class="section-header"
								:aria-expanded="sections.animation"
								aria-controls="panel-section-animation"
								@click="toggleSection('animation')">
								<span class="section-title">{{ t('threedviewer', 'Animation') }}</span>
								<ViewerIcon class="expand-icon"
									:class="{ collapsed: !sections.animation }"
									name="chevron"
									:size="15" />
							</button>
							<div v-show="sections.animation" id="panel-section-animation" class="section-content">
								<!-- Clip selector -->
								<div v-if="animationClipNames.length > 1" class="clip-selector">
									<label class="clip-label" for="animation-clip-select">{{ t('threedviewer', 'Clip') }}</label>
									<select id="animation-clip-select"
										class="clip-dropdown"
										:value="animationActiveClipIndex"
										@change="emit('animation-select-clip', parseInt($event.target.value))">
										<option v-for="(name, idx) in animationClipNames"
											:key="idx"
											:value="idx">
											{{ name }}
										</option>
									</select>
								</div>
								<div class="animation-controls">
									<button class="tool-btn"
										:class="{ 'active': isAnimationPlaying }"
										@click="emit('toggle-animation-play')">
										<ViewerIcon class="tool-icon" :name="isAnimationPlaying ? 'animationPause' : 'animationPlay'" :size="17" />
										<span class="tool-label">{{ isAnimationPlaying ? t('threedviewer', 'Pause') : t('threedviewer', 'Play') }}</span>
									</button>
									<ToggleSwitchRow compact
										:checked="isAnimationLooping"
										:label="t('threedviewer', 'Loop')"
										@toggle="emit('toggle-animation-loop')" />
								</div>
								<!-- Timeline scrubber -->
								<div v-if="animationDuration > 0" class="timeline-scrubber">
									<div class="timeline-row">
										<button class="step-btn"
											:title="t('threedviewer', 'Step back')"
											:aria-label="t('threedviewer', 'Step back')"
											@click="emit('animation-step-backward')">
											⏮
										</button>
										<input type="range"
											class="timeline-slider"
											:aria-label="t('threedviewer', 'Animation')"
											:min="0"
											:max="animationDuration"
											:step="animationDuration / 100"
											:value="animationCurrentTime"
											@input="emit('animation-seek', parseFloat($event.target.value))">
										<button class="step-btn"
											:title="t('threedviewer', 'Step forward')"
											:aria-label="t('threedviewer', 'Step forward')"
											@click="emit('animation-step-forward')">
											⏭
										</button>
									</div>
									<div class="timeline-time">
										{{ displayNumber(animationCurrentTime.toFixed(2)) }}s / {{ displayNumber(animationDuration.toFixed(2)) }}s
									</div>
								</div>
							</div>
						</section>

						<!-- EXPORT Section (extracted from Settings) -->
						<section class="panel-section">
							<button class="section-header"
								:aria-expanded="sections.export"
								aria-controls="panel-section-export"
								@click="toggleSection('export')">
								<span class="section-title">{{ t('threedviewer', 'Export') }}</span>
								<ViewerIcon class="expand-icon"
									:class="{ collapsed: !sections.export }"
									name="chevron"
									:size="15" />
							</button>
							<div v-show="sections.export" id="panel-section-export" class="section-content">
								<button class="tool-btn" @click="emit('take-screenshot')">
									<ViewerIcon class="tool-icon" name="camera" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Screenshot') }}</span>
									<span class="tool-hint">{{ shortcutKey('take-screenshot') }}</span>
								</button>
								<button type="button"
									class="tool-btn"
									:disabled="!modelLoaded || !canRecordVideo"
									:title="canRecordVideo ? undefined : t('threedviewer', 'This browser can\'t record video')"
									@click="emit('record-turntable')">
									<ViewerIcon class="tool-icon" name="videoRecord" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Record turntable') }}</span>
								</button>
								<!--
									Only where the device can show a model in the room (a phone or tablet), and
									there as aria-disabled while it works, so the keyboard user who pressed it
									keeps their place. A scan or splat has none to show, and says why.
								-->
								<button v-if="arPath"
									type="button"
									class="tool-btn"
									:disabled="!modelLoaded"
									:aria-busy="arState === 'preparing' ? 'true' : 'false'"
									v-bind="arAttributes()"
									@click="startViewInAr">
									<ViewerIcon class="tool-icon" name="ar" :size="17" />
									<span class="tool-label">{{ arLabel }}</span>
								</button>
								<!-- A scan, splat or drawing says why itself (the controls that list what is off) -->
								<p v-if="downloadOff && !offTools.includes('export')" id="tdv-unavailable-export" class="tool-label-small">
									{{ t('threedviewer', 'Whoever shared this model with you turned downloading off, so it can\'t be exported, saved or sent to a slicer.') }}
								</p>
								<!--
									Choosing a format does not start an export: a change of setting must not
									have an effect the user was not told of (WCAG 3.2.2). Arrowing through the
									list in a closed select fires `change` on every step in Chrome and Firefox
									on Windows and Linux, so the first ArrowDown used to start a GLB download.
									The select only chooses; the button exports. The row is a group named
									"Export Model", which is the context the two controls share.
								-->
								<div class="tool-row" role="group" :aria-label="t('threedviewer', 'Export Model')">
									<ViewerIcon class="tool-icon" name="exportModel" :size="17" />
									<select v-model="exportFormat"
										:disabled="!modelLoaded || exporting"
										:aria-busy="exporting ? 'true' : 'false'"
										class="export-select"
										:aria-label="t('threedviewer', 'Export model format')">
										<option value="glb">
											{{ t('threedviewer', 'GLB (Recommended)') }}
										</option>
										<option value="stl">
											{{ t('threedviewer', 'STL (3D Printing)') }}
										</option>
										<option value="obj">
											{{ t('threedviewer', 'OBJ (Universal)') }}
										</option>
										<option value="3mf">
											{{ t('threedviewer', '3MF (Slicers)') }}
										</option>
										<option value="ply">
											{{ t('threedviewer', 'PLY (Scans, vertex colors)') }}
										</option>
										<option value="usdz">
											{{ t('threedviewer', 'USDZ (Apple AR)') }}
										</option>
										<option v-if="hasMultipleSourceFiles" value="zip">
											{{ t('threedviewer', 'ZIP (All Files)') }}
										</option>
									</select>
									<!--
										while an export runs the button is aria-disabled rather than disabled: a
										disabled button drops focus, and the keyboard user who pressed it would
										be put back at the top of the page.
									-->
									<button type="button"
										class="export-btn"
										:disabled="!modelLoaded"
										:aria-disabled="exporting || off('export') ? 'true' : null"
										:aria-describedby="off('export') ? 'tdv-unavailable-export' : null"
										:aria-busy="exporting ? 'true' : 'false'"
										@click="startExport">
										{{ t('threedviewer', 'Export') }}
									</button>
								</div>
								<!--
									Offered while the Parts panel hides or isolates something: Export, Save
									and Send to Slicer then write what is on screen, not the whole model.
									Off unless turned on, so a hidden part does not go missing from a file
									by accident.
								-->
								<ToggleSwitchRow v-if="shownOnlyOffered"
									:checked="exportShownOnly"
									:label="t('threedviewer', 'Only the parts showing')"
									@toggle="exportShownOnly = !exportShownOnly" />
								<!--
									Offered while Parts has parts chosen: Export, Save and Send to Slicer
									then write those, with all inside them. With the switch above on too,
									those of them that are showing.
								-->
								<ToggleSwitchRow v-if="chosenOnlyOffered"
									:checked="exportChosenOnly"
									:label="t('threedviewer', 'Only the parts chosen')"
									@toggle="exportChosenOnly = !exportChosenOnly" />
								<!--
									Offered with the switch above on and two or more parts chosen: Export
									downloads one ZIP of a file per part, Save writes each next to the model.
								-->
								<ToggleSwitchRow v-if="eachFileOffered"
									:checked="exportEachFile"
									:label="t('threedviewer', 'Each to its own file')"
									@toggle="exportEachFile = !exportEachFile" />
								<!--
									The chosen format, saved into the model's own folder under a name nothing
									there has, for someone who may add files to it. aria-disabled while an
									export runs, as Export is, so focus stays.
								-->
								<button v-if="canSaveExport"
									type="button"
									class="tool-btn"
									:disabled="!modelLoaded"
									:aria-disabled="exporting || off('export') ? 'true' : null"
									:aria-describedby="off('export') ? 'tdv-unavailable-export' : null"
									:aria-busy="exporting ? 'true' : 'false'"
									@click="saveExport">
									<ViewerIcon class="tool-icon" name="saveToFolder" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Save {format} next to the model', { format: exportFormat.toUpperCase() }) }}</span>
								</button>
								<button class="tool-btn"
									:disabled="!modelLoaded"
									v-bind="unavailable('export')"
									@click="off('export') || emit('send-to-slicer', partsWritten())">
									<ViewerIcon class="tool-icon" name="sendToSlicer" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Send to Slicer') }}</span>
								</button>
								<p v-if="exportUp === 'z' && !off('export')" class="tdv-secondary export-note">
									{{ t('threedviewer', 'STL, PLY and 3MF files, and Send to Slicer, have Z up, as chosen in Print check.') }}
								</p>
							</div>
						</section>

						<!-- SETTINGS Section (slimmed) -->
						<section class="panel-section">
							<button class="section-header"
								:aria-expanded="sections.settings"
								aria-controls="panel-section-settings"
								@click="toggleSection('settings')">
								<span class="section-title">{{ t('threedviewer', 'Settings') }}</span>
								<ViewerIcon class="expand-icon"
									:class="{ collapsed: !sections.settings }"
									name="chevron"
									:size="15" />
							</button>
							<div v-show="sections.settings" id="panel-section-settings" class="section-content">
								<button class="tool-btn" @click="cyclePerformanceMode">
									<ViewerIcon class="tool-icon" name="performance" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Performance') }}: {{ getPerformanceModeText() }}</span>
								</button>
								<button class="tool-btn" @click="cycleTheme">
									<ViewerIcon class="tool-icon" :name="getThemeIcon()" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Theme') }}: {{ getThemeText() }}</span>
								</button>
								<div class="tool-group palette-group">
									<label class="tool-label-small">{{ t('threedviewer', 'Custom palette') }}</label>
									<div class="palette-row">
										<span class="palette-key">{{ t('threedviewer', 'Background') }}</span>
										<input type="color"
											class="palette-swatch"
											:value="paletteValueFor('background')"
											:aria-label="t('threedviewer', 'Background color')"
											@input="onPaletteInput('background', $event.target.value)">
										<button v-if="customPalette.background"
											class="palette-clear"
											:title="t('threedviewer', 'Reset to theme default')"
											:aria-label="t('threedviewer', 'Reset to theme default')"
											@click="emit('set-palette-color', { key: 'background', hex: null })">
											×
										</button>
									</div>
									<div class="palette-row">
										<span class="palette-key">{{ t('threedviewer', 'Grid') }}</span>
										<input type="color"
											class="palette-swatch"
											:value="paletteValueFor('gridColor')"
											:aria-label="t('threedviewer', 'Grid color')"
											@input="onPaletteInput('gridColor', $event.target.value)">
										<button v-if="customPalette.gridColor"
											class="palette-clear"
											:title="t('threedviewer', 'Reset to theme default')"
											:aria-label="t('threedviewer', 'Reset to theme default')"
											@click="emit('set-palette-color', { key: 'gridColor', hex: null })">
											×
										</button>
									</div>
									<button v-if="hasAnyPaletteOverride"
										class="tool-btn palette-reset"
										@click="emit('reset-palette')">
										<ViewerIcon class="tool-icon" name="resetView" :size="18" />
										<span class="tool-label">{{ t('threedviewer', 'Reset all palette colors') }}</span>
									</button>
								</div>
								<!-- Cache Management -->
								<div v-if="cacheStats.enabled" class="tool-group cache-group">
									<label class="tool-label-small">{{ t('threedviewer', 'Dependency Cache') }}</label>
									<div class="cache-info">
										<div class="cache-stat-row">
											<span class="cache-stat-label">{{ t('threedviewer', 'Size') }}:</span>
											<span class="cache-stat-value">{{ displayNumber(cacheStats.sizeMB.toFixed(1)) }} MB</span>
										</div>
										<div class="cache-stat-row">
											<span class="cache-stat-label">{{ t('threedviewer', 'Files') }}:</span>
											<span class="cache-stat-value">{{ cacheStats.count }}</span>
										</div>
										<div v-if="cacheStats.hits + cacheStats.misses > 0" class="cache-stat-row">
											<span class="cache-stat-label">{{ t('threedviewer', 'Hit Rate') }}:</span>
											<span class="cache-stat-value" :class="{ 'good': cacheStats.hitRate >= 70, 'warning': cacheStats.hitRate >= 50 && cacheStats.hitRate < 70, 'poor': cacheStats.hitRate < 50 }">
												{{ displayNumber(cacheStats.hitRate.toFixed(1)) }}%
											</span>
										</div>
									</div>
									<button class="tool-btn cache-clear-btn" @click="emit('clear-cache')">
										<ViewerIcon class="tool-icon" name="delete" :size="17" />
										<span class="tool-label">{{ t('threedviewer', 'Clear Cache') }}</span>
									</button>
								</div>
								<button v-else class="tool-btn" @click="emit('clear-cache')">
									<ViewerIcon class="tool-icon" name="delete" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Clear Cache') }}</span>
								</button>
								<button class="tool-btn" @click="emit('toggle-help')">
									<ViewerIcon class="tool-icon" name="help" :size="17" />
									<span class="tool-label">{{ t('threedviewer', 'Help') }}</span>
									<span class="tool-hint">{{ shortcutKey('toggle-help') }}</span>
								</button>
							</div>
						</section>
					</div>

					<!-- Panel Footer -->
					<div class="panel-footer">
						<span class="keyboard-hint">{{ t('threedviewer', 'Press T to toggle') }}</span>
					</div>
				</div>
			</transition>
		</div>
	</Teleport>
</template>

<script>
import { ref, computed, watch, onMounted, onBeforeUnmount, defineAsyncComponent } from 'vue'
import ViewerIcon from './ViewerIcon.vue'
import ToggleSwitchRow from './ToggleSwitchRow.vue'
import VariantSelect from './VariantSelect.vue'
import { isShortcutBlocked, shortcutFor, shortcutKey, hasOpenModal } from '../utils/toolShortcuts.js'
import { VIEWER_CONFIG } from '../config/viewer-config.js'
import { displayDate, displayNumber } from '../utils/displayNumber.js'
import { arButtonLabel, isArBusy } from '../utils/viewInAr.js'
import { offersChosenOnly, offersEachFile, offersShownOnly } from '../utils/shownOnlyOffer.js'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'

// Loaded only while embedding is on: most viewers never show it
const EmbedCodeControl = defineAsyncComponent(() => import('./EmbedCodeControl.vue'))
// Only a scan needs these, so they load with the first one
const PointCloudControls = defineAsyncComponent(() => import('./PointCloudControls.vue'))
const SplatControls = defineAsyncComponent(() => import('./SplatControls.vue'))
const DrawingControls = defineAsyncComponent(() => import('./DrawingControls.vue'))
const ScadControls = defineAsyncComponent(() => import('./ScadControls.vue'))
// The part tree loads when the Parts section is first opened
const PartsTree = defineAsyncComponent(() => import('./PartsTree.vue'))

export default {
	name: 'SlideOutToolPanel',

	components: {
		ScadControls,
		ViewerIcon,
		ToggleSwitchRow,
		VariantSelect,
		EmbedCodeControl,
		PointCloudControls,
		SplatControls,
		DrawingControls,
		PartsTree,
	},

	props: {
		// View props
		autoRotate: { type: Boolean, default: false },
		cameraType: { type: String, default: 'perspective' },
		// Whether Walk is offered for the model, and whether it is on (useWalk)
		walk: { type: Object, default: () => ({ offered: false, active: false }) },

		// Scene props
		grid: { type: Boolean, default: true },
		axes: { type: Boolean, default: true },
		wireframe: { type: Boolean, default: false },
		edges: { type: Boolean, default: false },

		// Tool states
		measurementMode: { type: Boolean, default: false },
		annotationMode: { type: Boolean, default: false },
		comparisonMode: { type: Boolean, default: false },
		// False on a public link, where Nextcloud lists no versions
		canCompareVersions: { type: Boolean, default: false },
		printCheckActive: { type: Boolean, default: false },
		// False where MediaRecorder or canvas streams are missing
		canRecordVideo: { type: Boolean, default: false },
		// How this device can show the model in the room ('quick-look', 'webxr', or 'needs-safari' in an iPhone browser that isn't Safari), or null
		// where it cannot, and where that stands ('idle', 'preparing', 'ready', 'active')
		arPath: { type: String, default: null },
		arState: { type: String, default: 'idle' },
		transformGizmoActive: { type: Boolean, default: false },
		transformGizmoMode: { type: String, default: 'translate' },
		modelLoaded: { type: Boolean, default: false },
		hasMultipleSourceFiles: { type: Boolean, default: false },
		performanceMode: { type: String, default: 'auto' },
		themeMode: { type: String, default: 'auto' },

		// Animation props
		hasAnimations: { type: Boolean, default: false },
		isAnimationPlaying: { type: Boolean, default: false },
		isAnimationLooping: { type: Boolean, default: false },
		animationCurrentTime: { type: Number, default: 0 },
		animationDuration: { type: Number, default: 0 },
		animationClipNames: { type: Array, default: () => [] },
		animationActiveClipIndex: { type: Number, default: 0 },

		// Clipping plane props
		clippingActive: { type: Boolean, default: false },
		clippingMode: { type: String, default: 'plane' }, // 'plane' | 'box'
		clippingAxis: { type: String, default: 'y' },
		clippingPosition: { type: Number, default: 0 },
		clippingFlipped: { type: Boolean, default: false },
		// Box-mode offsets (0..1 per face). Keys match useClippingPlane.
		clippingBoxOffsets: {
			type: Object,
			default: () => ({ xMin: 0, xMax: 0, yMin: 0, yMax: 0, zMin: 0, zMax: 0 }),
		},

		// Lighting preset
		lightingPreset: { type: String, default: 'default' },
		lightingPresets: { type: Array, default: () => [] },

		// Bookmarks
		bookmarks: { type: Array, default: () => [] },
		// Link shares of the model this user manages (utils/linkShares.js), newest first
		publicShares: { type: Array, default: () => [] },
		// "Copy embed code": offered while embedding is on and someone is signed in; the
		// control itself asks whether they may share the model at modelPath
		embedOffered: { type: Boolean, default: false },
		// A scan's summary (ThreeViewer's model-loaded pointCloud), or null for a mesh
		pointCloud: { type: Object, default: null },
		colourBy: { type: String, default: 'height' },
		pointSize: { type: Number, default: 2 },
		// A splat's summary (ThreeViewer's model-loaded splat), or null
		splat: { type: Object, default: null },
		// Whether it is a flat drawing (ThreeViewer's model-loaded drawing)
		drawing: { type: Boolean, default: false },
		// How many of its sheets aren't shown (ThreeViewer's model-loaded sheets)
		sheets: { type: Number, default: 0 },
		// Whether the model is one with parts to list: not a toolpath, which has layers
		partsAvailable: { type: Boolean, default: false },
		// usePartsTree's API, or null until the viewer has loaded it
		parts: { type: Object, default: null },
		// The keys of the tools that are off for what is open (utils/offTools.js)
		offTools: { type: Array, default: () => [] },
		// Which way is up for the scan or splat (useFileUp's state), or null
		upState: { type: Object, default: null },
		modelPath: { type: String, default: null },
		// The model's file id, for the link to its Sharing sidebar
		fileId: { type: [Number, String], default: null },

		// Exploded view
		explodedViewActive: { type: Boolean, default: false },
		explodedViewAvailable: { type: Boolean, default: false },
		explodedViewFactor: { type: Number, default: 0 },
		// The looks the model comes in (utils/materialVariants.js), null when it has one only
		variants: { type: Object, default: null },
		// The settings of an OpenSCAD design (useScadDesign's state), null for any other model
		scadDesign: { type: Object, default: null },
		// A toolpath's kinds of move and plates, null for any other model
		toolpath: { type: Object, default: null },
		gcodeColorMode: { type: String, default: 'gradient' }, // 'single' | 'feature' | 'gradient'
		// G-code layer slider
		gcodeLayerCount: { type: Number, default: 0 },
		gcodeLayer: { type: Number, default: 0 },
		gcodeLayerZ: { type: Number, default: null },
		gcodeSingleLayer: { type: Boolean, default: false },
		// Render mode
		renderMode: { type: String, default: 'standard' },
		// An export is running
		exporting: { type: Boolean, default: false },
		// Whether the logged-in user may add files to the model's folder, for "Save next to the model"
		canSaveExport: { type: Boolean, default: false },
		// Whether whoever shared the model turned downloading off, which turns Export off
		downloadOff: { type: Boolean, default: false },
		// Which way is up in the files made for printing, as chosen in Print check: 'y' or 'z'
		exportUp: { type: String, default: 'y' },

		// Mobile detection
		isMobile: { type: Boolean, default: false },

		// Cache stats
		cacheStats: {
			type: Object,
			default: () => ({ enabled: false, count: 0, sizeMB: 0, hits: 0, misses: 0, hitRate: 0 }),
		},

		// Custom color palette — null per-key means "use base theme color"
		customPalette: {
			type: Object,
			default: () => ({ background: null, gridColor: null }),
		},
	},

	emits: [
		'set-up',
		'set-colour-by',
		'set-point-size',
		'panel-opened',
		'panel-closed',
		'reset-view',
		'fit-to-view',
		'toggle-auto-rotate',
		'toggle-projection',
		'toggleWalk',
		'copy-view-link',
		'copy-bookmark-link',
		'copy-public-view-link',
		'copy-embed-code',
		'toggle-grid',
		'toggle-axes',
		'toggle-wireframe',
		'toggleEdges',
		'toggle-measurement',
		'toggle-annotation',
		'toggle-comparison',
		'compare-version',
		'toggle-print-check',
		'toggle-transform-gizmo',
		'set-transform-mode',
		'reset-transform',
		'cycle-performance-mode',
		'cycle-theme',
		'set-palette-color',
		'reset-palette',
		'toggle-stats',
		'take-screenshot',
		'record-turntable',
		'view-in-ar',
		'export-model',
		'save-export',
		'send-to-slicer',
		'clear-cache',
		'toggle-help',
		'toggle-animation-play',
		'toggle-animation-loop',
		'animation-seek',
		'animation-step-forward',
		'animation-step-backward',
		'animation-select-clip',
		'toggle-clipping',
		'set-clipping-mode',
		'set-clipping-axis',
		'set-clipping-position',
		'toggle-clipping-flip',
		'set-clipping-box-offset',
		'reset-clipping-box',
		'apply-lighting-preset',
		'add-bookmark',
		'load-bookmark',
		'remove-bookmark',
		'toggle-exploded-view',
		'set-exploded-factor',
		'set-gcode-color-mode',
		'select-plate',
		'select-variant',
		'set-design-value',
		'reset-design',
		'use-design-set',
		'save-design-set',
		'download-design',
		'set-gcode-layer',
		'toggle-gcode-single-layer',
		'set-render-mode',
		'load-parts',
	],

	setup(props, { emit }) {
		const isOpen = ref(false)
		// The format the Export button writes. Kept while the panel is mounted, not saved.
		const exportFormat = ref('glb')

		// Section collapse states
		const sections = ref({
			scan: true,
			splat: true,
			drawing: true,
			customize: true,
			view: true,
			scene: true,
			analyze: true,
			parts: false,
			animation: true,
			export: false,
			settings: false,
		})

		/*
		 * One announcement of the panel's state, from the state itself.
		 *
		 * Each call site used to emit its own, and the one that restores the panel from
		 * localStorage on mount had none — so anything positioning itself around an open
		 * panel was told the panel was closed on every load where the user had left it
		 * open, which is the load where it matters. A watcher cannot be forgotten at a new
		 * call site the way a paired emit can.
		 */
		watch(isOpen, (open) => {
			emit(open ? 'panel-opened' : 'panel-closed')
			// Kept for a desktop window only: on a phone the panel takes half the screen, and
			// the next model should open in all of it
			if (props.isMobile) {
				return
			}
			try { localStorage.setItem('3dviewer-panel-open', String(open)) } catch { /* ignore */ }
		})

		// The Parts chunk is asked for when its section is on screen, not before
		const partsShown = computed(() => isOpen.value && sections.value.parts && props.partsAvailable
			&& props.modelLoaded && !props.offTools.includes('parts'))
		watch(partsShown, (shown) => {
			if (shown) emit('load-parts')
		}, { immediate: true })

		const togglePanel = () => {
			isOpen.value = !isOpen.value
		}

		const closePanel = () => {
			isOpen.value = false
		}

		const toggleSection = (sectionName) => {
			sections.value[sectionName] = !sections.value[sectionName]
			try { localStorage.setItem('3dviewer-panel-sections', JSON.stringify(sections.value)) } catch { /* ignore */ }
		}

		const handleKeyPress = (event) => {
			if (event.key === 't' || event.key === 'T') {
				// The same test the other shortcuts pass: not a key typed into a field, not
				// one held with a modifier
				if (isShortcutBlocked(event)) return
				togglePanel()
				return
			}
			if (event.key === 'Escape' && isOpen.value && !hasOpenModal()) {
				closePanel()
				return
			}

			/*
			 * The rest come from the table the row hints are printed from, so a key beside a
			 * row and the key that does the thing cannot become different keys. It resolves
			 * to null for anything typed into a field or held with a modifier.
			 */
			const shortcut = shortcutFor(event)
			if (shortcut) {
				event.preventDefault()
				emit(shortcut)
			}
		}

		onMounted(() => {
			try {
				const savedState = props.isMobile ? null : localStorage.getItem('3dviewer-panel-open')
				if (savedState !== null) isOpen.value = savedState === 'true'

				const savedSections = localStorage.getItem('3dviewer-panel-sections')
				if (savedSections) {
					const parsed = JSON.parse(savedSections)
					// Migrate old section keys
					if ('display' in parsed) { parsed.scene = parsed.display; delete parsed.display }
					if ('tools' in parsed) { parsed.analyze = parsed.tools; delete parsed.tools }
					sections.value = { ...sections.value, ...parsed }
				}
			} catch { /* ignore */ }

			window.addEventListener('keydown', handleKeyPress)
		})

		onBeforeUnmount(() => {
			window.removeEventListener('keydown', handleKeyPress)
		})

		/**
		 * @param {string} key - A key of utils/offTools.js
		 * @return {boolean} Whether that tool is off for what is open
		 */
		const off = (key) => props.offTools.includes(key) || (key === 'export' && props.downloadOff)

		/**
		 * What a control a scan, splat or drawing has turned off carries: it stays in its place, says
		 * it is unavailable, and is described by the line saying why (PointCloudControls,
		 * SplatControls, DrawingControls).
		 *
		 * @param {string} key - A key of utils/offTools.js
		 * @return {object} Its attributes, or none when the tool is on
		 */
		const unavailable = (key) => (off(key) ? { 'aria-disabled': 'true', 'aria-describedby': `tdv-unavailable-${key}` } : {})

		// aria-disabled does not stop a click, so a press while it works, or for a model it
		// is off for (utils/offTools.js), does nothing
		const arAttributes = () => {
			if (off('ar')) return unavailable('ar')
			return isArBusy(props.arState) ? { 'aria-disabled': 'true' } : {}
		}
		const arLabel = computed(() => arButtonLabel(props.arState))
		const startViewInAr = () => {
			if (!props.modelLoaded || off('ar') || isArBusy(props.arState)) return
			emit('view-in-ar')
		}

		// Export only the parts showing: offered while the Parts panel hides or isolates
		// something, and asked for only while offered and on
		const exportShownOnly = ref(false)
		const shownOnlyOffered = computed(() => offersShownOnly(props.parts?.summary, exportFormat.value))
		const shownOnly = () => shownOnlyOffered.value && exportShownOnly.value
		// Export only the parts chosen: offered while Parts has some chosen
		const exportChosenOnly = ref(false)
		const chosenOnlyOffered = computed(() => offersChosenOnly(props.parts?.chosen, exportFormat.value))
		const chosenOnly = () => chosenOnlyOffered.value && exportChosenOnly.value
		// Each chosen part to a file of its own: offered while only they are written
		const exportEachFile = ref(false)
		const eachFileOffered = computed(() => offersEachFile(props.parts?.chosen, exportFormat.value, chosenOnly()))
		const eachFile = () => eachFileOffered.value && exportEachFile.value
		// Which parts Export, Save and Send to Slicer write, and whether each to its own
		// file (Send to Slicer sends one file, so it does not ask)
		const partsWritten = () => ({ shownOnly: shownOnly(), chosenOnly: chosenOnly(), eachFile: eachFile() })

		const startExport = () => {
			// aria-disabled does not stop a click, so an export already running does
			// A scan or splat has nothing to export (utils/offTools.js)
			if (props.exporting || !props.modelLoaded || off('export')) return
			emit('export-model', exportFormat.value, partsWritten())
		}

		// The same export, written into the model's folder instead of downloaded
		const saveExport = () => {
			if (props.exporting || !props.modelLoaded || off('export') || !props.canSaveExport) return
			emit('save-export', exportFormat.value, partsWritten())
		}

		// The ZIP entry is there only while the model has more than one source file
		watch(() => props.hasMultipleSourceFiles, (multiple) => {
			if (!multiple && exportFormat.value === 'zip') exportFormat.value = 'glb'
		})

		const cyclePerformanceMode = () => {
			const modes = ['auto', 'low', 'balanced', 'high', 'ultra']
			const currentIndex = modes.indexOf(props.performanceMode)
			emit('cycle-performance-mode', modes[(currentIndex + 1) % modes.length])
		}

		const getPerformanceModeText = () => {
			switch (props.performanceMode) {
			case 'low': return t('threedviewer', 'Low')
			case 'balanced': return t('threedviewer', 'Balanced')
			case 'high': return t('threedviewer', 'High')
			case 'ultra': return t('threedviewer', 'Ultra')
			case 'auto':
			default: return t('threedviewer', 'Auto')
			}
		}

		const cycleTheme = () => {
			const modes = ['auto', 'light', 'dark']
			const currentIndex = modes.indexOf(props.themeMode)
			emit('cycle-theme', modes[(currentIndex + 1) % modes.length])
		}

		const getThemeText = () => {
			switch (props.themeMode) {
			case 'light': return t('threedviewer', 'Light')
			case 'dark': return t('threedviewer', 'Dark')
			case 'auto':
			default: return t('threedviewer', 'Auto')
			}
		}

		const getThemeIcon = () => {
			switch (props.themeMode) {
			case 'light': return 'themeLight'
			case 'dark': return 'themeDark'
			case 'auto':
			default: return 'themeAuto'
			}
		}

		// Palette helpers ----------------------------------------------------
		/*
		 * What the swatch shows when the user has not overridden a key: the value the
		 * scene is actually using. This used to be a defaults map of its own, which said
		 * the grid was #888888 while the scene drew it in #00ff00 — a control describing
		 * the colour of something, showing a colour that thing had never been.
		 */
		const themeDefaults = computed(() => {
			const resolved = props.themeMode === 'auto'
				? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
				: props.themeMode
			return VIEWER_CONFIG.theme[resolved] || VIEWER_CONFIG.theme.light
		})
		const paletteValueFor = (key) => {
			return (props.customPalette && props.customPalette[key]) || themeDefaults.value[key]
		}
		const onPaletteInput = (key, hex) => {
			emit('set-palette-color', { key, hex })
		}
		const hasAnyPaletteOverride = computed(() => {
			const p = props.customPalette || {}
			return !!(p.background || p.gridColor)
		})

		// G-code heights are printer coordinates, in millimetres
		// The kinds of move, as slicers name them (gcode/features.js)
		const featureLabel = (id) => ({
			outerWall: t('threedviewer', 'Outer wall'),
			innerWall: t('threedviewer', 'Inner wall'),
			overhang: t('threedviewer', 'Overhang'),
			infill: t('threedviewer', 'Infill'),
			solidInfill: t('threedviewer', 'Solid infill'),
			topSurface: t('threedviewer', 'Top surface'),
			bridge: t('threedviewer', 'Bridge'),
			support: t('threedviewer', 'Support material'),
			supportInterface: t('threedviewer', 'Support interface'),
			adhesion: t('threedviewer', 'Skirt, brim and prime tower'),
		}[id] ?? t('threedviewer', 'Other'))

		const gcodeLayerHeight = computed(() => (props.gcodeLayerZ === null
			? ''
			: t('threedviewer', 'Height {height} mm', { height: displayNumber(Number(props.gcodeLayerZ).toFixed(2)) })))

		// What a screen reader says for the slider: the layer and its height, not "3"
		const gcodeLayerValueText = computed(() => {
			const layer = t('threedviewer', 'Layer {current} of {total}', { current: props.gcodeLayer, total: props.gcodeLayerCount })
			return props.gcodeLayerZ === null ? layer : `${layer}, ${gcodeLayerHeight.value}`
		})

		const renderModeOptions = [
			{ value: 'standard', label: t('threedviewer', 'Standard'), title: t('threedviewer', 'The model\'s own materials') },
			{ value: 'clay', label: t('threedviewer', 'Clay'), title: t('threedviewer', 'Even clay shading that shows surface form') },
			{ value: 'normals', label: t('threedviewer', 'Normals'), title: t('threedviewer', 'Surface direction as color, to spot dents and flipped faces') },
			{ value: 'xray', label: t('threedviewer', 'X-ray'), title: t('threedviewer', 'See-through parts, to look inside assemblies') },
		]

		const showShareChoices = ref(false)
		watch(() => props.publicShares, () => { showShareChoices.value = false })

		// One share is copied at once; several are listed to choose from
		const onCopyPublicLink = () => {
			if (props.publicShares.length === 1) {
				emit('copy-public-view-link', props.publicShares[0].id)
			} else {
				showShareChoices.value = !showShareChoices.value
			}
		}

		const publicLinkOpener = ref(null)
		const closeShareChoices = () => {
			showShareChoices.value = false
			publicLinkOpener.value?.focus()
		}

		const chooseShare = (id) => {
			showShareChoices.value = false
			emit('copy-public-view-link', id)
		}

		const formatShareDate = (seconds) => displayDate(seconds * 1000)

		return {
			displayNumber,
			t,
			unavailable,
			off,
			showShareChoices,
			publicLinkOpener,
			closeShareChoices,
			onCopyPublicLink,
			chooseShare,
			formatShareDate,
			renderModeOptions,
			gcodeLayerValueText,
			gcodeLayerHeight,
			featureLabel,
			// The rows print their hints from the shared table, so the template needs it.
			shortcutKey,
			isOpen,
			sections,
			exportFormat,
			togglePanel,
			closePanel,
			toggleSection,
			startExport,
			saveExport,
			exportShownOnly,
			shownOnlyOffered,
			shownOnly,
			exportChosenOnly,
			eachFileOffered,
			exportEachFile,
			eachFile,
			chosenOnlyOffered,
			chosenOnly,
			partsWritten,
			arAttributes,
			arLabel,
			startViewInAr,
			cyclePerformanceMode,
			getPerformanceModeText,
			cycleTheme,
			getThemeText,
			getThemeIcon,
			paletteValueFor,
			onPaletteInput,
			hasAnyPaletteOverride,
			emit,
		}
	},

	expose: ['togglePanel', 'closePanel'],
}
</script>

<style scoped>
/*
 * The mockup floats this as a card inset from the viewer's edges rather than filling the
 * right side to the corners.
 */
.slide-out-panel {
	position: fixed;

	/* Below Nextcloud's header *and* the viewer's own bar. Clearing only the first left
	   the card sitting over the right end of the bar — including the Tools button that
	   opens it, so the button that toggled the panel was underneath the panel. */
	top: calc(var(--tdv-nc-header-height) + var(--tdv-topbar-height) + 16px);
	inset-inline-end: 16px;
	bottom: 16px;
	z-index: 1002;
	display: flex;
	flex-direction: column;
	overflow: hidden;
	width: 320px;
	border: 1px solid var(--tdv-color-border);
	border-radius: var(--tdv-radius-dialog);
	background: var(--tdv-color-surface);
	box-shadow: var(--tdv-shadow-floating);
	color: var(--tdv-color-text);
}

/* Panel Header */
.panel-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 12px 20px;
	background: var(--tdv-color-surface-sunken);
	border-bottom: 1px solid var(--tdv-color-border);
}

.panel-title {
	font-size: 18px;
	font-weight: 600;
	margin: 0;
	color: var(--tdv-color-text);
}

.close-btn.close-btn {
	background: transparent;
	border: none;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 36px;
	height: 36px;
	padding: 0;
	border-radius: 18px;
	color: var(--tdv-color-text-secondary);
	cursor: pointer;
	transition: background 0.2s ease;
}

.close-btn.close-btn:hover {
	background: var(--tdv-color-hover-bg);
}

/* Panel Content */
.panel-content {
	flex: 1;
	overflow: hidden auto;
	padding: 8px;
}

.panel-content::-webkit-scrollbar { width: 8px; }
.panel-content::-webkit-scrollbar-track { background: var(--tdv-color-surface-sunken); }
.panel-content::-webkit-scrollbar-thumb { background: var(--tdv-color-border); border-radius: 4px; }
.panel-content::-webkit-scrollbar-thumb:hover { background: var(--tdv-color-border-strong); }

/*
 * Panel sections, per "Viewer Options.dc.html" 2a/2b.
 *
 * The sheet separates sections with a hairline and nothing else. They were cards — each
 * section a filled, rounded box, each row inside it another one — which reads as three
 * levels of container for what is a list of actions, and puts a border between every row
 * and its neighbour on a panel 320px wide.
 */
.panel-section + .panel-section {
	border-top: 1px solid var(--tdv-color-border);
	margin-top: 6px;
	padding-top: 6px;
}

.section-header.section-header {
	width: 100%;
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 10px 10px 4px;
	background: transparent;
	border: none;
	color: var(--tdv-color-text-secondary);
	font-size: 13px;
	font-weight: var(--tdv-font-weight-bold);
	cursor: pointer;
	text-align: start;
}

/*
 * Claimed, not left to Nextcloud. A section header is a `<button>`, and Nextcloud paints
 * every button's hover in the instance's pale primary tint — which under this panel's
 * secondary-grey label measured 1.9:1 on the dark theme, a header that turns into a pale
 * blue pill with grey writing on it the moment the pointer crosses it. Its rest state was
 * already ours; only the states were not.
 */
.section-header.section-header:hover,
.section-header.section-header:focus,
.section-header.section-header:focus-visible {
	background: var(--tdv-color-hover-bg);
	color: var(--tdv-color-text);
}

.section-header.section-header:active {
	background: var(--tdv-color-hover-bg) !important;
	color: var(--tdv-color-text) !important;
}

.section-title { flex: 1; }

/* The chevron points down when open and right when collapsed, rotated rather than
   swapped so the change reads as the same object moving. */
.expand-icon {
	color: var(--tdv-color-text-secondary);
	transition: transform 0.15s ease;
}

.expand-icon.collapsed {
	transform: rotate(-90deg);
}

.section-content { padding: 0; }

/*
 * A row, not a card. Doubled class for the reason the design system's button primitive is:
 * Nextcloud's server stylesheet reaches every button on the page at (0,1,1) and brings its
 * own padding, margin, border and radius with it.
 */
.tool-btn.tool-btn {
	width: 100%;
	display: flex;
	align-items: center;
	gap: 10px;
	margin: 0;
	padding: 8px 10px;
	background: transparent;
	border: none;
	border-radius: var(--tdv-radius-row);
	color: var(--tdv-color-text);
	font-size: 14px;

	/* Nextcloud's own button rule sets `font-weight: bold`; the sheet's rows are regular,
	   and a list where every line is bold has no emphasis left for the one that matters. */
	font-weight: 400;
	font-family: inherit;
	cursor: pointer;
	transition: background 0.15s ease-out;
	text-align: start;
}

.tool-btn.tool-btn:hover:not(:disabled, [aria-disabled="true"]) {
	background: var(--tdv-color-hover-bg);
}

/*
 * The sheet marks an active row by colouring it rather than filling it: accent text on the
 * accent's own tint. A filled row at this width reads as a selected list item in a menu,
 * which is not what a mode being on means — and the tint is the accent at 15% on the dark
 * palette rather than Nextcloud's pale light tint, which is a light chip on a dark panel.
 */
.tool-btn.tool-btn.active {
	background: var(--tdv-color-primary-light);
	color: var(--tdv-color-primary-text);
	font-weight: var(--tdv-font-weight-medium);
}

.tool-btn.tool-btn.active .tool-icon {
	color: var(--tdv-color-primary-text);
}

/* The key that does what the row does, on the trailing edge. Rendered from the shortcut
   table, so a row without one prints nothing rather than an empty box. */
.tool-hint {
	margin-inline-start: auto;
	font-family: var(--tdv-font-mono);
	font-size: 11px;
	color: var(--tdv-color-text-secondary);
}

.tool-btn.tool-btn.active .tool-hint {
	color: inherit;
}

.tool-btn:disabled,
.tool-btn[aria-disabled="true"] { opacity: 0.5; cursor: not-allowed; }
.tool-icon { color: var(--tdv-color-text-secondary); }
.tool-label { flex: 1; }

.active-badge {
	padding: 2px 8px;
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
	font-size: 11px;
	font-weight: 600;
	border-radius: 10px;
	text-transform: uppercase;
}

/* Tool Groups */

/* A labelled group of rows — "Bookmarks", "Lighting". The sheet gives it a quiet caption
   and no container of its own: the rows below it are already rows. */
.tool-group {
	padding: 0;
	background: transparent;
	border: none;
}

.tool-label-small {
	display: block;
	padding: 8px 10px 2px;
	font-size: 12px;
	font-weight: 400;
	color: var(--tdv-color-text-secondary);
}

/* The layer number on the left, its height on the right */
.gcode-layers .tool-label-small {
	display: flex;
	justify-content: space-between;
}

.gcode-layer-z {
	font-family: var(--tdv-font-mono);
}

.gcode-choice,
.variant-choice {
	padding-inline: 10px;
}

.gcode-legend {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
	gap: 4px 12px;
	margin: 0;
	padding: 0 10px 8px;
	list-style: none;
	font-size: 12px;
	color: var(--tdv-color-text-secondary);
}

.gcode-legend li {
	display: flex;
	align-items: center;
	gap: 6px;
}

.gcode-swatch {
	flex: none;
	width: 12px;
	height: 12px;
	border-radius: 3px;
}

/* In line with the section's name */
.design-settings {
	padding: 0 10px 8px;
}

/* Clip selector */
.clip-selector {
	display: flex;
	align-items: center;
	gap: 8px;
	margin-bottom: 8px;
}

.clip-label {
	font-size: 12px;
	color: var(--tdv-color-text-secondary);
	white-space: nowrap;
}

.clip-dropdown {
	flex: 1;
	padding: 4px 8px;
	border: 1px solid var(--tdv-color-border);
	border-radius: 4px;

	/* Not `background`, which would take Nextcloud's arrow away */
	background-color: var(--tdv-color-surface);
	color: var(--tdv-color-text);
	font-size: 12px;
	cursor: pointer;
	min-width: 0;
}

.clip-dropdown:hover {
	border-color: var(--tdv-color-primary);
}

/* Animation Controls */
.animation-controls {
	display: flex;
	gap: 6px;
	align-items: center;
}

.animation-controls .tool-btn {
	flex: 1;
	margin-bottom: 0;
}

/* Timeline scrubber */
.timeline-scrubber { margin-top: 8px; }

.timeline-row {
	display: flex;
	align-items: center;
	gap: 4px;
}

.step-btn.step-btn {
	background: transparent;
	border: 1px solid var(--tdv-color-border);
	border-radius: 4px;
	color: var(--tdv-color-text);
	cursor: pointer;
	padding: 2px 6px;
	font-size: 12px;
	line-height: 1;
}

.step-btn.step-btn:hover { background: var(--tdv-color-hover-bg); }

.timeline-slider {
	flex: 1;
	height: 4px;
	accent-color: var(--tdv-color-primary);
	cursor: pointer;
}

.timeline-time {
	font-size: 11px;
	color: var(--tdv-color-text-secondary);
	text-align: center;
	margin-top: 4px;
}

/* Clipping controls */
.clipping-controls {
	padding: 8px 16px 0;
}

.axis-buttons {
	display: flex;
	gap: 4px;
	margin-bottom: 8px;
}

.axis-btn.axis-btn {
	flex: 1;
	padding: 4px 8px;
	border: 1px solid var(--tdv-color-border);
	border-radius: 4px;
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
	cursor: pointer;
	font-size: 12px;
	font-weight: 600;
	text-align: center;
	transition: all 0.15s ease;
}

.axis-btn.axis-btn:hover { background: var(--tdv-color-hover-bg); }

.axis-btn.axis-btn.active {
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
	border-color: var(--tdv-color-primary);
}

.clipping-slider {
	width: 100%;
	accent-color: var(--tdv-color-primary);
	cursor: pointer;
}

.clipping-mode-switch {
	margin-bottom: 4px;
}

.clipping-box-grid {
	display: flex;
	flex-direction: column;
	gap: 6px;
	margin-top: 2px;
}

.clipping-box-row {
	display: grid;
	grid-template-columns: 16px 1fr 1fr;
	align-items: center;
	gap: 6px;
}

.clipping-box-label {
	font-size: 11px;
	font-weight: 600;
	text-align: center;
	color: var(--tdv-color-text-secondary);
}

.clipping-box-pair {
	display: flex;
	align-items: center;
	gap: 4px;
	min-width: 0;
}

.clipping-box-sublabel {
	font-size: 10px;
	color: var(--tdv-color-text-secondary);
	width: 10px;
	text-align: center;
	font-weight: 700;
}

.clipping-slider-box {
	flex: 1;
	min-width: 0;
}

.clipping-box-reset {
	margin-top: 4px;
	font-size: 11px !important;
}

/* Lighting preset buttons */
.preset-buttons {
	display: flex;
	flex-wrap: wrap;
	gap: 4px;
}

/* Chips, per the sheet: pill-shaped, outlined until chosen, filled when chosen. */
.preset-btn.preset-btn {
	margin: 0;
	padding: 5px 12px;
	border: 1px solid var(--tdv-color-border-strong);
	border-radius: 14px;
	background: transparent;
	color: var(--tdv-color-text-secondary);
	cursor: pointer;
	font-size: 12px;
	font-weight: var(--tdv-font-weight-medium);
	transition: background 0.15s ease-out;
}

.preset-btn.preset-btn:hover { background: var(--tdv-color-hover-bg); }

.preset-btn.preset-btn.active {
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
	border-color: var(--tdv-color-primary);
}

/* Bookmark list */
.bookmark-list {
	display: flex;
	flex-direction: column;
	gap: 4px;
	margin-top: 6px;
}

.bookmark-item {
	display: flex;
	align-items: center;
	gap: 4px;
}

.bookmark-name.bookmark-name {
	flex: 1;
	padding: 4px 8px;
	border: 1px solid var(--tdv-color-border);
	border-radius: 4px;
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
	cursor: pointer;
	font-size: 12px;
	text-align: start;
	text-overflow: ellipsis;
	overflow: hidden;
	white-space: nowrap;
	transition: background 0.15s ease;
}

.bookmark-name.bookmark-name:hover { background: var(--tdv-color-hover-bg); }

/* Copy link sits beside Remove and must not look like it: no red on hover */
.bookmark-link.bookmark-link {
	display: inline-flex;
	align-items: center;
	padding: 2px 6px;
	border: none;
	border-radius: 4px;
	background: transparent;
	color: var(--tdv-color-text-secondary);
	cursor: pointer;
}

.bookmark-link.bookmark-link:hover,
.bookmark-link.bookmark-link:focus-visible {
	background: var(--tdv-color-hover-bg);
	color: var(--tdv-color-text);
}

.bookmark-delete.bookmark-delete {
	background: transparent;
	border: none;
	color: var(--tdv-color-text-secondary);
	cursor: pointer;
	font-size: 16px;
	padding: 2px 6px;
	border-radius: 4px;
}

.bookmark-delete.bookmark-delete:hover {
	color: var(--tdv-color-error);
	background: var(--tdv-color-error);
}

/*
 * A tool row that ends in a control rather than being one: same metrics as `.tool-btn`, so
 * the export row lines up with the buttons above and below it instead of being a
 * double-height block in the middle of them.
 */
.tool-row {
	display: flex;
	align-items: center;
	gap: 12px;

	/* A row that is a div (Export's) is otherwise its padding wider than the panel */
	box-sizing: border-box;
	width: 100%;
	padding: 12px 16px;
	margin-bottom: 6px;
	background: var(--tdv-color-surface);
	border: 1px solid var(--tdv-color-border);
	border-radius: 6px;
	color: var(--tdv-color-text);
	font-size: 14px;
}

.export-note {
	margin: 0;
	padding: 0 8px;
	font-size: 12px;
}

.export-select {
	flex: 1;
	min-width: 0;
	padding: 4px 8px;
	background: var(--tdv-color-surface-sunken);
	border: 1px solid var(--tdv-color-border);
	border-radius: 8px;
	color: var(--tdv-color-text);
	font-size: 13px;
	cursor: pointer;
	transition: all 0.2s ease;
}

.export-select:hover:not(:disabled) {
	background: var(--tdv-color-hover-bg);
	border-color: var(--tdv-color-primary);
}

.export-select:focus {
	outline: none;
	border-color: var(--tdv-color-primary);
	box-shadow: 0 0 0 2px var(--tdv-color-primary-light);
}

.export-select:disabled {
	opacity: 0.5;
	cursor: not-allowed;
}

.export-select option {
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
}

/*
 * The button that writes the file. Doubled class, for the reason every button here is:
 * Nextcloud's rules for a button score (0,1,1), its hover and focus (0,2,1) and its pressed
 * state (0,4,1), which only `!important` outranks (buttonSpecificity.test.js).
 */
.export-btn.export-btn {
	flex-shrink: 0;
	margin: 0;
	padding: 4px 14px;
	border: 1px solid var(--tdv-color-primary);
	border-radius: 8px;
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
	font-family: inherit;
	font-size: 13px;
	font-weight: var(--tdv-font-weight-medium);
	cursor: pointer;
	transition: background 0.15s ease-out;
}

.export-btn.export-btn:hover:not(:disabled, [aria-disabled="true"]) {
	background: var(--tdv-color-primary-hover);
	color: var(--tdv-color-on-primary);
}

.export-btn.export-btn:focus-visible {
	outline: 2px solid var(--tdv-color-primary);
	outline-offset: 2px;
}

.export-btn.export-btn:active:not([aria-disabled="true"]) {
	background: var(--tdv-color-primary-hover) !important;
	color: var(--tdv-color-on-primary) !important;
}

/* Running: a press shows nothing, and Nextcloud's pressed look does not take over */
.export-btn.export-btn[aria-disabled="true"]:active {
	background: var(--tdv-color-primary) !important;
	color: var(--tdv-color-on-primary) !important;
}

.export-btn.export-btn:disabled,
.export-btn.export-btn[aria-disabled="true"] {
	opacity: 0.5;
	cursor: not-allowed;
}

/* Color Picker */
.color-picker-wrapper {
	display: flex;
	gap: 8px;
	align-items: center;
}

.color-input {
	flex: 1;
	height: 36px;
	border: 1px solid var(--tdv-color-border);
	border-radius: 4px;
	cursor: pointer;
	background: transparent;
}

.reset-color-btn {
	padding: 8px 12px;
	background: var(--tdv-color-hover-bg);
	border: 1px solid var(--tdv-color-border);
	border-radius: 4px;
	color: var(--tdv-color-text);
	font-size: 12px;
	cursor: pointer;
	transition: all 0.2s ease;
}

.reset-color-btn:hover {
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
}

/* Cache Management */
.cache-group {
	margin-top: 0;
}

.palette-group {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 8px;
	background: var(--tdv-color-surface-sunken);
	border: 1px solid var(--tdv-color-border);
	border-radius: 4px;
}

.palette-row {
	display: flex;
	align-items: center;
	gap: 8px;
}

.palette-key {
	flex: 1;
	font-size: 12px;
	color: var(--tdv-color-text-secondary);
}

.palette-swatch {
	width: 36px;
	height: 24px;
	border: 1px solid var(--tdv-color-border);
	border-radius: 4px;
	background: transparent;
	cursor: pointer;
	padding: 0;
}

.palette-clear.palette-clear {
	width: 22px;
	height: 22px;
	border: none;
	background: var(--tdv-color-hover-bg);
	color: var(--tdv-color-text-secondary);
	border-radius: 3px;
	cursor: pointer;
	font-size: 14px;
	line-height: 22px;
	padding: 0;
}

.palette-clear.palette-clear:hover {
	background: var(--tdv-color-surface-recessed);
}

.palette-reset {
	margin-top: 4px;
}

.cache-info {
	background: var(--tdv-color-surface-sunken);
	border: 1px solid var(--tdv-color-border);
	border-radius: 4px;
	padding: 10px;
	margin-bottom: 8px;
}

.cache-stat-row {
	display: flex;
	justify-content: space-between;
	align-items: center;
	padding: 4px 0;
	font-size: 12px;
}

.cache-stat-row:not(:last-child) {
	border-bottom: 1px solid var(--tdv-color-border);
	padding-bottom: 6px;
	margin-bottom: 4px;
}

.cache-stat-label {
	color: var(--tdv-color-text-secondary);
	font-weight: 500;
}

.cache-stat-value {
	color: var(--tdv-color-text);
	font-weight: 600;
}

.cache-stat-value.good { color: var(--tdv-color-success); }
.cache-stat-value.warning { color: var(--tdv-color-warning); }
.cache-stat-value.poor { color: var(--tdv-color-error); }

/* `width` is the base's own `100%`, restated where it could never have applied. */
.cache-clear-btn {
	margin-top: 8px;
}

/* Panel Footer */
.panel-footer {
	padding: 12px 20px;
	background: var(--tdv-color-surface-sunken);
	border-top: 1px solid var(--tdv-color-border);
	text-align: center;
}

.keyboard-hint {
	font-size: 12px;
	color: var(--tdv-color-text-secondary);
	font-style: italic;
}

/* Animations */
.slide-panel-enter-active,
.slide-panel-leave-active {
	transition: transform 0.3s ease;
}

.slide-panel-enter-from,
.slide-panel-leave-to {
	transform: translateX(100%);
}

/*
 * On a phone, a sheet along the bottom: over the lower half at most, and with no dimming
 * behind it. Its controls change the model, so the model stays in sight and in reach above
 * them (.three-viewer's `tools-sheet-open` in ThreeViewer.vue).
 */
.slide-out-panel.mobile {
	top: auto;
	inset-inline: 0;
	bottom: 0;
	width: 100%;
	height: var(--tdv-tools-sheet-height);
	border: none;
	border-radius: var(--tdv-radius-dialog) var(--tdv-radius-dialog) 0 0;
}

/* No keyboard to press T on, and the room is the rows' */
.slide-out-panel.mobile .panel-footer {
	display: none;
}

.slide-out-panel.mobile .panel-header {
	padding: 6px 12px 6px 20px;
}

.slide-out-panel.mobile .close-btn {
	width: 44px;
	height: 44px;
	margin: 0;
	border-radius: 22px;
}

/* A phone held sideways: the card or the sheet keeps its place, and its height goes to the rows */
@media (height <= 500px) {
	.panel-header,
	.slide-out-panel.mobile .panel-header {
		padding-block: 0;
	}

	.panel-footer {
		display: none;
	}
}

.slide-panel-enter-from.mobile,
.slide-panel-leave-to.mobile {
	transform: translateY(100%);
}

/* Accessibility */
@media (prefers-reduced-motion: reduce) {
	.slide-panel-enter-active,
	.slide-panel-leave-active,
	.tool-btn {
		transition: none;
	}
}

/* Right to left the card sits at the left edge (inset-inline-end), so it slides in from there */
[dir="rtl"] .slide-panel-enter-from:not(.mobile),
[dir="rtl"] .slide-panel-leave-to:not(.mobile) {
	transform: translateX(-100%);
}

[dir="rtl"] .expand-icon {
	transform: scaleX(-1);
}
</style>
