<template>
	<div ref="container"
		class="three-viewer"
		:aria-label="t('threedviewer','3D viewer canvas container')"
		:class="{ 'mobile': isMobile, 'tools-sheet-open': isMobile && toolsPanelOpen }">
		<!-- Loading state -->
		<div v-if="isLoading"
			class="loading"
			:class="{ 'mobile': isMobile }">
			<div class="loading-content">
				<!-- Announced step by step: the bar below says how far, and each percent read out would drown it all -->
				<div class="loading-text" aria-live="polite">
					<div class="loading-stage">
						{{ getStageText(progress.stage) }}
					</div>
					<div class="loading-details">
						<span v-if="progress.message">{{ progress.message }}</span>
						<span v-else-if="progress.total > 0" aria-hidden="true">{{ formatFileSize(progress.loaded) }} / {{ formatFileSize(progress.total) }}</span>
						<span v-else-if="progress.loaded > 0" aria-hidden="true">{{ formatFileSize(progress.loaded) }}</span>
						<span v-else>{{ t('threedviewer', 'Loading 3D scene…') }}</span>
					</div>
					<!-- Show percentage when available -->
					<div v-if="progressPercentage > 0" class="loading-percentage" aria-hidden="true">
						{{ progressPercentage }}%
					</div>
				</div>
				<!-- Nextcloud-style progress bar -->
				<NcProgressBar
					:value="progressPercentage"
					:max="100"
					size="medium"
					:aria-label="t('threedviewer','Model load progress')" />
				<div class="loading-actions" :class="{ 'mobile': isMobile }">
					<NcButton
						v-if="progress.stage !== 'error'"
						variant="error"
						:disabled="aborting"
						@click="cancelLoad">
						{{ aborting ? t('threedviewer','Canceling…') : t('threedviewer','Cancel loading') }}
					</NcButton>
					<NcButton
						v-if="progress.stage === 'error'"
						variant="primary"
						@click="retryLoad">
						{{ t('threedviewer','Retry') }}
					</NcButton>
				</div>
			</div>
		</div>

		<!-- Export progress overlay -->
		<div v-if="isExporting || eachPartStep"
			class="export-progress-overlay"
			:class="{ 'mobile': isMobile }">
			<div class="export-progress-content">
				<div class="export-icon">
					<ViewerIcon name="package" :size="32" />
				</div>
				<div class="export-stage">
					{{ exportProgressShown.stage || t('threedviewer', 'Preparing export...') }}
				</div>
				<div class="export-percentage">
					{{ exportProgressShown.percentage }}%
				</div>
				<NcProgressBar
					:value="exportProgressShown.percentage"
					:max="100"
					size="medium"
					:aria-label="t('threedviewer','Export progress')" />
			</div>
		</div>

		<!-- Model Statistics Panel -->
		<div v-if="showModelStats && modelStats" class="tdv-panel tdv-panel--floating tdv-panel--hud model-stats-overlay" :class="{ 'mobile': isMobile }">
			<div class="tdv-panel-header stats-panel-header">
				<div class="stats-title-group">
					<span v-if="modelStats.format" class="format-icon-text">
						{{ modelStats.format.toUpperCase() }}
					</span>
					<h3>{{ t('threedviewer', 'Model Statistics') }}</h3>
				</div>
				<button class="tdv-btn tdv-btn--icon close-stats-btn"
					:aria-label="t('threedviewer', 'Close')"
					:title="t('threedviewer', 'Close')"
					@click="toggleModelStats">
					<ViewerIcon name="close" :size="16" />
				</button>
			</div>

			<div class="stats-panel-content">
				<!-- Geometry Section -->
				<div class="stats-section">
					<h4>{{ t('threedviewer', 'Geometry') }}</h4>
					<PointCloudStats v-if="modelStats.isPointCloud" :stats="modelStats" />
					<SplatStats v-else-if="modelStats.isSplat" :stats="modelStats" />
					<DrawingStats v-else-if="modelStats.drawing" :stats="modelStats" />
					<template v-else>
						<div class="stat-row">
							<span>{{ t('threedviewer', 'Vertices') }}:</span>
							<span class="tdv-value stat-value">{{ displayCount(modelStats.vertices) }}</span>
						</div>
						<div class="stat-row">
							<span>{{ t('threedviewer', 'Faces') }}:</span>
							<span class="tdv-value stat-value">{{ displayCount(modelStats.faces) }}</span>
						</div>
						<div class="stat-row">
							<span>{{ t('threedviewer', 'Meshes') }}:</span>
							<span class="tdv-value stat-value">{{ modelStats.meshes }}</span>
						</div>
					</template>
					<UndrawnStats v-if="modelStats.undrawn" :undrawn="modelStats.undrawn" />
				</div>

				<!-- Materials Section -->
				<div class="stats-section">
					<h4>{{ t('threedviewer', 'Materials') }} ({{ modelStats.materialCount }})</h4>
					<div v-if="modelStats.materials.length > 0" class="material-list">
						<div v-for="mat in modelStats.materials" :key="mat.uuid" class="material-item">
							<span class="material-name">{{ mat.name }}</span>
							<span class="material-type">{{ mat.type }}</span>
						</div>
						<div v-if="modelStats.materialCount > 10" class="more-items">
							{{ t('threedviewer', '+ {count} more', { count: modelStats.materialCount - 10 }) }}
						</div>
					</div>
					<div v-else class="no-items">
						{{ t('threedviewer', 'No materials') }}
					</div>
				</div>

				<!-- Textures Section -->
				<div class="stats-section">
					<h4>{{ t('threedviewer', 'Textures') }} ({{ modelStats.textureCount }})</h4>
					<div v-if="modelStats.textureCount > 0" class="stat-row">
						<span>{{ t('threedviewer', 'Memory') }}:</span>
						<span class="tdv-value stat-value">
							<template v-if="modelStats.textureMissingCount === modelStats.textureCount">
								{{ t('threedviewer', 'missing') }}
							</template>
							<template v-else-if="modelStats.texturePendingCount === modelStats.textureCount">
								{{ t('threedviewer', 'loading…') }}
							</template>
							<template v-else>
								{{ displayNumber(modelStats.textureMemoryMB.toFixed(2)) }} MB<template v-if="modelStats.texturePendingCount > 0 || modelStats.textureMissingCount > 0">
									<span class="stat-hint">
										(<template v-if="modelStats.texturePendingCount > 0">+{{ modelStats.texturePendingCount }} {{ t('threedviewer', 'loading') }}<template v-if="modelStats.textureMissingCount > 0">, </template></template><template v-if="modelStats.textureMissingCount > 0">{{ modelStats.textureMissingCount }} {{ t('threedviewer', 'missing') }}</template>)
									</span>
								</template>
							</template>
						</span>
					</div>
					<div v-else class="no-items">
						{{ t('threedviewer', 'No textures') }}
					</div>
				</div>

				<!-- Dimensions Section -->
				<div class="stats-section">
					<div class="stats-section-header">
						<h4>{{ t('threedviewer', 'Measurements') }}</h4>
						<select
							class="stats-unit-select"
							:value="statsCurrentUnit"
							:aria-label="t('threedviewer', 'Display unit')"
							@change="setStatsUnit($event.target.value)">
							<option v-for="u in statsAvailableUnits" :key="u.value" :value="u.value">
								{{ u.label }} ({{ u.suffix }})
							</option>
						</select>
					</div>
					<FileUnitControl v-if="fileUnitState"
						class="stats-file-unit"
						:unit="fileUnitState"
						control-id="stats-file-unit"
						select-class="stats-unit-select"
						@set="onSetFileUnit" />
					<!-- Watertightness badge; a scan has no surface -->
					<div v-if="isSurfaceModel" class="stats-watertight-row">
						<span v-if="modelStats.allWatertight === true" class="stats-badge stats-badge-ok">
							{{ t('threedviewer', 'Watertight — volume is reliable') }}
						</span>
						<span v-else-if="modelStats.allWatertight === false" class="stats-badge stats-badge-warn" :title="t('threedviewer', 'Open edges detected — computed volume treats the mesh as if closed and may not match the real enclosed volume.')">
							{{ t('threedviewer', 'Not watertight — volume may be unreliable') }}
						</span>
						<span v-else class="stats-badge stats-badge-unknown" :title="t('threedviewer', 'Watertightness check skipped for non-indexed or very large meshes.')">
							? {{ t('threedviewer', 'Watertightness unknown') }}
						</span>
					</div>
					<!-- Selected mesh header (if any) -->
					<div v-if="activeMeshStats" class="stats-selected-row">
						<span class="stats-selected-label">
							{{ t('threedviewer', 'Focused:') }} <strong>{{ activeMeshStats.name }}</strong>
						</span>
						<button class="stats-link-btn" type="button" @click="clearStatsMeshSelection">
							{{ t('threedviewer', 'Show all') }}
						</button>
					</div>
					<div class="stat-row">
						<span>{{ t('threedviewer', 'Width (X)') }}:</span>
						<span class="tdv-value stat-value">{{ formatStatNumber(modelStats.boundingBox.x * statsLengthScale) }} {{ statsUnitSuffix }}</span>
					</div>
					<div class="stat-row">
						<span>{{ t('threedviewer', 'Height (Y)') }}:</span>
						<span class="tdv-value stat-value">{{ formatStatNumber(modelStats.boundingBox.y * statsLengthScale) }} {{ statsUnitSuffix }}</span>
					</div>
					<div v-if="!modelStats.drawing" class="stat-row">
						<span>{{ t('threedviewer', 'Depth (Z)') }}:</span>
						<span class="tdv-value stat-value">{{ formatStatNumber(modelStats.boundingBox.z * statsLengthScale) }} {{ statsUnitSuffix }}</span>
					</div>
					<div v-if="isSurfaceModel" class="stat-row">
						<span>{{ t('threedviewer', 'Surface Area') }}:</span>
						<span class="tdv-value stat-value">{{ formatStatNumber(activeSurfaceArea * statsAreaScale) }} {{ statsUnitSuffix }}²</span>
					</div>
					<div v-if="isSurfaceModel" class="stat-row">
						<span>{{ t('threedviewer', 'Mesh Volume') }}:</span>
						<span class="tdv-value stat-value">{{ formatStatNumber(activeVolume * statsVolumeScale) }} {{ statsUnitSuffix }}³</span>
					</div>
					<div v-if="!activeMeshStats && !modelStats.drawing" class="stat-row">
						<span>{{ t('threedviewer', 'Bounding Box Vol.') }}:</span>
						<span class="tdv-value stat-value">{{ formatStatNumber(modelStats.volume * statsVolumeScale) }} {{ statsUnitSuffix }}³</span>
					</div>
					<!-- Per-mesh breakdown (only when >1 mesh) -->
					<div v-if="!modelStats.drawing && modelStats.perMesh && modelStats.perMesh.length > 1" class="per-mesh-panel">
						<div class="per-mesh-header">
							<span>{{ t('threedviewer', 'Per mesh') }} ({{ modelStats.perMesh.length }})</span>
						</div>
						<ul class="per-mesh-list">
							<li v-for="mesh in modelStats.perMesh" :key="mesh.uuid">
								<button
									type="button"
									class="per-mesh-item"
									:class="{ 'is-selected': statsSelectedMeshUuid === mesh.uuid }"
									:aria-pressed="statsSelectedMeshUuid === mesh.uuid ? 'true' : 'false'"
									:title="t('threedviewer', 'Click to focus this mesh')"
									@click="selectStatsMesh(mesh.uuid)">
									<span class="per-mesh-name">{{ mesh.name }}</span>
									<span class="per-mesh-meta">
										{{ formatStatNumber(mesh.surfaceArea * statsAreaScale) }} {{ statsUnitSuffix }}² ·
										{{ formatStatNumber(mesh.volume * statsVolumeScale) }} {{ statsUnitSuffix }}³
									</span>
									<span v-if="mesh.watertight === false" class="per-mesh-flag" :title="t('threedviewer', 'Open mesh — volume is approximate')"><ViewerIcon name="alert" :size="13" /></span>
									<span v-else-if="mesh.watertight === true" class="per-mesh-flag per-mesh-flag-ok" :title="t('threedviewer', 'Watertight')"><ViewerIcon name="check" :size="13" /></span>
								</button>
							</li>
						</ul>
					</div>
					<!-- Action bar: viewport pick + copy -->
					<div class="stats-actions">
						<button v-if="isSurfaceModel"
							class="stats-action-btn"
							type="button"
							:class="{ 'is-active': statsIsPickingMesh }"
							:title="t('threedviewer', 'Click a mesh in the viewport to focus it')"
							@click="toggleStatsMeshPick">
							{{ statsIsPickingMesh ? t('threedviewer', 'Click a mesh…') : t('threedviewer', 'Pick mesh in viewport') }}
						</button>
						<button
							class="stats-action-btn"
							type="button"
							:title="t('threedviewer', 'Copy measurements to clipboard')"
							@click="copyMeasurementReport">
							{{ t('threedviewer', 'Copy measurements') }}
						</button>
					</div>
				</div>

				<!-- File Section -->
				<div class="stats-section">
					<h4>{{ t('threedviewer', 'File') }}</h4>
					<div class="stat-row">
						<span>{{ t('threedviewer', 'Size') }}:</span>
						<span class="tdv-value stat-value">{{ displayNumber(modelStats.fileSizeMB.toFixed(2)) }} MB</span>
					</div>
					<div class="stat-row">
						<span>{{ t('threedviewer', 'Format') }}:</span>
						<span class="tdv-value stat-value">{{ modelStats.format.toUpperCase() }}</span>
					</div>
				</div>
			</div>
		</div>

		<!-- Error display -->
		<div v-if="hasError && errorState"
			role="alert"
			class="error-display"
			:class="{ 'mobile': isMobile, 'is-offset': toolsPanelOpen && !isMobile }">
			<div class="error-content">
				<div class="error-icon">
					<ViewerIcon name="alert" :size="32" />
				</div>
				<div class="error-message">
					{{ errorState?.message || t('threedviewer', 'An error occurred') }}
				</div>
				<div v-if="errorState?.details" class="error-details">
					{{ errorState.details }}
				</div>
				<div v-if="errorState?.suggestions && errorState.suggestions.length > 0" class="error-suggestions">
					<div class="suggestions-title">
						{{ t('threedviewer', 'Suggestions:') }}
					</div>
					<ul class="suggestions-list">
						<li v-for="suggestion in errorState.suggestions" :key="suggestion" class="suggestion-item">
							{{ suggestion }}
						</li>
					</ul>
				</div>
				<div class="error-actions">
					<NcButton v-if="canRetry"
						variant="primary"
						@click="retryLoad">
						{{ t('threedviewer','Retry') }}
					</NcButton>
					<NcButton
						variant="secondary"
						@click="clearError">
						{{ t('threedviewer','Dismiss') }}
					</NcButton>
				</div>
			</div>
		</div>

		<!-- A large file takes a while to download and read: what is happening, and a way out -->
		<div v-if="isComparisonMode && isComparisonLoading"
			class="comparison-controls comparison-loading tdv-panel--hud"
			:class="{ mobile: isMobile, 'is-offset': toolsPanelOpen && !isMobile }"
			role="status">
			<span>{{ t('threedviewer', 'Loading…') }}</span>
			<span v-if="comparisonFilenameRef" class="comparison-loading-name">{{ comparisonFilenameRef }}</span>
			<button type="button" class="comparison-btn" @click="toggleComparisonMode">
				<span class="btn-text">{{ t('threedviewer', 'Cancel') }}</span>
			</button>
		</div>

		<!-- Comparison controls -->
		<div v-if="isComparisonMode && hasComparisonModel"
			ref="comparisonBar"
			class="comparison-controls tdv-panel--hud"
			:class="{ 'mobile': isMobile, 'is-offset': toolsPanelOpen && !isMobile }">
			<div class="comparison-buttons">
				<button type="button"
					class="comparison-btn"
					:aria-pressed="originalShown ? 'true' : 'false'"
					:title="t('threedviewer', 'Toggle original model')"
					@click="toggleOriginalModel">
					<ViewerIcon class="btn-icon" :name="originalShown ? 'visibility' : 'visibilityOff'" :size="18" />
					<span class="btn-text">{{ t('threedviewer', 'Original') }}</span>
				</button>
				<button type="button"
					class="comparison-btn"
					:aria-pressed="comparisonShown ? 'true' : 'false'"
					:title="t('threedviewer', 'Toggle comparison model')"
					@click="toggleComparisonModel">
					<ViewerIcon class="btn-icon" :name="comparisonShown ? 'visibility' : 'visibilityOff'" :size="18" />
					<span class="btn-text">{{ t('threedviewer', 'Comparison') }}</span>
				</button>
				<!-- Only once Compare has laid the two out: diffStats is filled in after that. Align
					finds where the compared model fits this one, by turning and moving it -->
				<button v-if="diffStats"
					type="button"
					class="comparison-btn"
					:class="{ active: aligned }"
					:aria-pressed="aligned ? 'true' : 'false'"
					:title="alignProgress !== null ? t('threedviewer', 'Stop aligning') : (aligned ? t('threedviewer', 'Take the alignment away') : t('threedviewer', 'Find where the compared model fits this one'))"
					@click="toggleAlign">
					<ViewerIcon class="btn-icon" name="transform" :size="18" />
					<span class="btn-text">{{ alignProgress !== null ? t('threedviewer', 'Align {percent}%', { percent: Math.round(alignProgress * 100) }) : t('threedviewer', 'Align') }}</span>
				</button>
				<!-- An earlier version shares the open file's coordinates; another file is laid on
					it once aligned -->
				<button v-if="(comparisonSource === 'version' || aligned) && diffStats"
					type="button"
					class="comparison-btn"
					:class="{ 'active': overlayActive }"
					:aria-pressed="overlayActive ? 'true' : 'false'"
					:title="comparisonSource === 'version' ? t('threedviewer', 'Show the earlier version on top of this one') : t('threedviewer', 'Show the compared model on top of this one')"
					@click="toggleOverlay">
					<ViewerIcon class="btn-icon" name="comparison" :size="18" />
					<span class="btn-text">{{ t('threedviewer', 'Overlay') }}</span>
				</button>
				<!-- Colours where the two differ: two meshes, two scans, or a scan against a mesh
					(compare/changesOffered.js) -->
				<button v-if="changesAvailable"
					type="button"
					class="comparison-btn"
					:class="{ 'active': changesState.state === 'done' }"
					:aria-pressed="changesState.state === 'done' ? 'true' : 'false'"
					:title="changesState.state === 'running' ? t('threedviewer', 'Stop measuring what changed') : (comparisonSource === 'version' ? t('threedviewer', 'Colour what changed since the earlier version') : t('threedviewer', 'Colour where this model differs from the compared one'))"
					@click="toggleChanges">
					<ViewerIcon class="btn-icon" name="palette" :size="18" />
					<span class="btn-text">{{ changesState.state === 'running' ? t('threedviewer', 'Changes {percent}%', { percent: Math.round(changesState.progress * 100) }) : t('threedviewer', 'Changes') }}</span>
				</button>
				<button class="comparison-btn" :title="t('threedviewer', 'Fit both models to view')" @click="fitBothModelsToView">
					<ViewerIcon class="btn-icon" name="measurement" :size="18" />
					<span class="btn-text">{{ t('threedviewer', 'Fit Both') }}</span>
				</button>
				<button
					v-if="diffStats && !showDiffOverlay"
					class="comparison-btn"
					:title="t('threedviewer', 'Show diff overlay')"
					@click="showDiffOverlayPanel">
					<ViewerIcon class="btn-icon" name="statistics" :size="18" />
					<span class="btn-text">{{ t('threedviewer', 'Diff') }}</span>
				</button>
			</div>
		</div>

		<!-- Comparison diff overlay (vertex/face/bbox deltas) -->
		<PrintCheckCard v-if="printCheckActive"
			:state="printCheckState"
			:class="{ mobile: isMobile, 'beside-stats': showModelStats && !!modelStats, 'above-performance': performancePanelHeight > 0 }"
			:style="{ '--performance-panel-height': `${performancePanelHeight}px` }"
			@close="printCheck.close()"
			@set-unit="onSetFileUnit"
			@set-printer="printCheck.setPrinter"
			@set-custom="printCheck.setCustom"
			@set-up="printCheck.setUp"
			@set-overhang-angle="printCheck.setOverhangAngle"
			@set-infill="printCheck.setInfill"
			@set-material="printCheck.setMaterial"
			@set-min-thickness="printCheck.setMinThickness"
			@run-thickness="printCheck.runThickness"
			@cancel-thickness="printCheck.cancelThickness"
			@repair="printCheck.repairAction"
			@layFace="printCheck.setLaying"
			@undoLay="printCheck.undoLay()"
			@layBestSide="printCheck.layBestSide()" />

		<VersionPickerDialog v-if="versionPicker.open"
			:versions="versionPicker.versions"
			:loading="versionPicker.loading"
			:error="versionPicker.error"
			:multi-file="versionPicker.multiFile"
			@pick="onVersionPicked"
			@cancel="onVersionPickerCancel" />

		<TurntableDialog v-if="turntableOpen"
			:recorder="turntable"
			:model-name="turntableModelName"
			:user-id="turntableUserId"
			:dir-path="turntableFolder"
			:public-share="turntablePublicShare"
			@close="turntableOpen = false"
			@saved="onTurntableSaved"
			@save-failed="onTurntableSaveFailed"
			@record-failed="onTurntableRecordFailed" />

		<div
			v-if="isComparisonMode && hasComparisonModel && diffStats && showDiffOverlay"
			class="comparison-diff-overlay tdv-panel--hud"
			:class="{ 'mobile': isMobile, 'is-offset': toolsPanelOpen && !isMobile }"
			:style="{ '--comparison-bar-height': `${comparisonBarHeight}px` }">
			<div class="diff-header">
				<span class="diff-title">{{ t('threedviewer', 'Scene Diff') }}</span>
				<button
					class="diff-close-btn"
					:title="t('threedviewer', 'Hide diff overlay')"
					@click="dismissDiffOverlay">
					×
				</button>
			</div>
			<div class="diff-labels">
				<span class="diff-label diff-label-orig" :title="diffStats.originalLabel">{{ truncateLabel(diffStats.originalLabel) }}</span>
				<span class="diff-label-vs">{{ t('threedviewer', 'vs') }}</span>
				<span class="diff-label diff-label-comp" :title="diffStats.comparisonLabel">{{ truncateLabel(diffStats.comparisonLabel) }}</span>
			</div>
			<table class="diff-table">
				<thead>
					<tr>
						<th />
						<th class="diff-col-orig">
							{{ t('threedviewer', 'Original') }}
						</th>
						<th class="diff-col-comp">
							{{ t('threedviewer', 'Compare') }}
						</th>
						<th class="diff-col-delta">
							{{ t('threedviewer', 'Δ') }}
						</th>
					</tr>
				</thead>
				<tbody>
					<!-- A scan is counted by the points in its file; a mesh by its vertices, faces and meshes -->
					<tr v-if="diffStats.original.points || diffStats.comparison.points">
						<td>{{ t('threedviewer', 'Points') }}</td>
						<td class="diff-col-orig">
							{{ displayCount(diffStats.original.points) }}
						</td>
						<td class="diff-col-comp">
							{{ displayCount(diffStats.comparison.points) }}
						</td>
						<td class="diff-col-delta" :class="diffDeltaClass(diffStats.delta.points)">
							{{ formatDeltaInt(diffStats.delta.points) }}
						</td>
					</tr>
					<template v-if="diffStats.original.meshes || diffStats.comparison.meshes">
						<tr>
							<td>{{ t('threedviewer', 'Vertices') }}</td>
							<td class="diff-col-orig">
								{{ displayCount(diffStats.original.vertices) }}
							</td>
							<td class="diff-col-comp">
								{{ displayCount(diffStats.comparison.vertices) }}
							</td>
							<td class="diff-col-delta" :class="diffDeltaClass(diffStats.delta.vertices)">
								{{ formatDeltaInt(diffStats.delta.vertices) }}
							</td>
						</tr>
						<tr>
							<td>{{ t('threedviewer', 'Faces') }}</td>
							<td class="diff-col-orig">
								{{ displayCount(diffStats.original.faces) }}
							</td>
							<td class="diff-col-comp">
								{{ displayCount(diffStats.comparison.faces) }}
							</td>
							<td class="diff-col-delta" :class="diffDeltaClass(diffStats.delta.faces)">
								{{ formatDeltaInt(diffStats.delta.faces) }}
							</td>
						</tr>
						<tr>
							<td>{{ t('threedviewer', 'Meshes') }}</td>
							<td class="diff-col-orig">
								{{ diffStats.original.meshes }}
							</td>
							<td class="diff-col-comp">
								{{ diffStats.comparison.meshes }}
							</td>
							<td class="diff-col-delta" :class="diffDeltaClass(diffStats.delta.meshes)">
								{{ formatDeltaInt(diffStats.delta.meshes) }}
							</td>
						</tr>
					</template>
					<tr>
						<td>{{ t('threedviewer', 'BBox X') }}</td>
						<td class="diff-col-orig">
							{{ displayNumber(diffLength(diffStats.original.bbox.x).toFixed(2)) }} {{ statsUnitSuffix }}
						</td>
						<td class="diff-col-comp">
							{{ displayNumber(diffLength(diffStats.comparison.bbox.x).toFixed(2)) }} {{ statsUnitSuffix }}
						</td>
						<td class="diff-col-delta" :class="diffDeltaClass(diffStats.delta.bbox.x)">
							{{ formatDeltaFloat(diffLength(diffStats.delta.bbox.x)) }} {{ statsUnitSuffix }}
						</td>
					</tr>
					<tr>
						<td>{{ t('threedviewer', 'BBox Y') }}</td>
						<td class="diff-col-orig">
							{{ displayNumber(diffLength(diffStats.original.bbox.y).toFixed(2)) }} {{ statsUnitSuffix }}
						</td>
						<td class="diff-col-comp">
							{{ displayNumber(diffLength(diffStats.comparison.bbox.y).toFixed(2)) }} {{ statsUnitSuffix }}
						</td>
						<td class="diff-col-delta" :class="diffDeltaClass(diffStats.delta.bbox.y)">
							{{ formatDeltaFloat(diffLength(diffStats.delta.bbox.y)) }} {{ statsUnitSuffix }}
						</td>
					</tr>
					<tr>
						<td>{{ t('threedviewer', 'BBox Z') }}</td>
						<td class="diff-col-orig">
							{{ displayNumber(diffLength(diffStats.original.bbox.z).toFixed(2)) }} {{ statsUnitSuffix }}
						</td>
						<td class="diff-col-comp">
							{{ displayNumber(diffLength(diffStats.comparison.bbox.z).toFixed(2)) }} {{ statsUnitSuffix }}
						</td>
						<td class="diff-col-delta" :class="diffDeltaClass(diffStats.delta.bbox.z)">
							{{ formatDeltaFloat(diffLength(diffStats.delta.bbox.z)) }} {{ statsUnitSuffix }}
						</td>
					</tr>
					<tr>
						<td>{{ t('threedviewer', 'Diagonal') }}</td>
						<td class="diff-col-orig">
							{{ displayNumber(diffLength(diffStats.original.bboxDiagonal).toFixed(2)) }} {{ statsUnitSuffix }}
						</td>
						<td class="diff-col-comp">
							{{ displayNumber(diffLength(diffStats.comparison.bboxDiagonal).toFixed(2)) }} {{ statsUnitSuffix }}
						</td>
						<td class="diff-col-delta" :class="diffDeltaClass(diffStats.delta.bboxDiagonal)">
							{{ formatDeltaFloat(diffLength(diffStats.delta.bboxDiagonal)) }} {{ statsUnitSuffix }}
						</td>
					</tr>
				</tbody>
			</table>
			<!-- How closely Align fitted the compared model -->
			<p v-if="aligned && alignMedianMm !== null" class="diff-aligned">
				{{ alignmentSaved
					? t('threedviewer', 'Aligned as saved: half the points within {size}', { size: changeLength(alignMedianMm) })
					: (alignMostMm !== null
						? t('threedviewer', 'Aligned: half the points within {size}, 95% within {most}', { size: changeLength(alignMedianMm), most: changeLength(alignMostMm) })
						: t('threedviewer', 'Aligned: half the points within {size}', { size: changeLength(alignMedianMm) })) }}
				<button v-if="alignmentCanSave"
					type="button"
					class="diff-aligned-action"
					:disabled="alignmentBusy"
					@click="saveAlignmentOfPair">
					{{ t('threedviewer', 'Save alignment') }}
				</button>
				<button v-if="alignmentSaved && alignmentCanEdit"
					type="button"
					class="diff-aligned-action"
					:disabled="alignmentBusy"
					@click="forgetAlignmentOfPair">
					{{ t('threedviewer', 'Forget') }}
				</button>
			</p>
			<!-- What Changes found: a key to its colours, and the change under the pointer -->
			<VersionChangesKey v-if="changesState.state !== 'idle'"
				:state="changesState"
				:hover-mm="changesHoverMm"
				:format="changeLength"
				:chosenMm="changesToleranceMm"
				:perMillimetre="changesPerMillimetre"
				:unitSuffix="statsUnitSuffix"
				:farMm="changesFarMm"
				@setTolerance="setChangesTolerance"
				@setFar="setChangesFar" />
		</div>

		<!-- Texture Loading Indicator (Bottom-Right) -->
		<div v-if="loadingTextures && textureProgress.total > 0" class="texture-progress-indicator">
			<ViewerIcon class="texture-icon" name="texture" :size="16" />
			<span class="texture-status">
				{{ t('threedviewer', 'Loading textures') }}... {{ textureProgress.loaded }}/{{ textureProgress.total }}
			</span>
			<div class="mini-progress-bar">
				<div class="progress-fill" :style="{ width: (textureProgress.loaded / textureProgress.total * 100) + '%' }" />
			</div>
		</div>

		<!-- Performance Stats Overlay (Dev/Debug) -->
		<div v-if="showPerformanceStats && performance && currentFPS > 0" ref="performancePanel" class="tdv-hud performance-stats">
			<div class="stats-header">
				<span class="stats-title">{{ t('threedviewer', 'Performance') }}</span>
				<button
					class="tdv-hud-chip stats-mode clickable"
					:title="t('threedviewer', 'Click to cycle performance mode')"
					@click="cyclePerformanceModeFromStats">
					{{ performanceModeLabel }}
				</button>
			</div>
			<div class="stats-grid">
				<div class="tdv-hud-row stat-item">
					<span class="tdv-hud-label">{{ t('threedviewer', 'FPS') }}</span>
					<span class="tdv-hud-value stat-value" :class="{ 'good': currentFPS >= 60, 'warning': currentFPS >= 30 && currentFPS < 60, 'poor': currentFPS < 30 }">
						{{ currentFPS }}
					</span>
				</div>
				<div class="tdv-hud-row stat-item">
					<!-- TRANSLATORS: Time taken to draw one frame of the 3D view, in milliseconds -->
					<span class="tdv-hud-label">{{ t('threedviewer', 'Frame time') }}</span>
					<span class="tdv-hud-value stat-value">{{ displayNumber(currentFrameTime?.toFixed(1) ?? '') }}ms</span>
				</div>
				<div class="tdv-hud-row stat-item">
					<span class="tdv-hud-label">{{ t('threedviewer', 'Memory') }}</span>
					<span class="tdv-hud-value stat-value">{{ displayNumber(currentMemoryUsage?.toFixed(1) ?? '') }}MB</span>
				</div>
				<div class="tdv-hud-row stat-item">
					<!-- TRANSLATORS: Render resolution, shown as a multiple of the screen's pixels such as 1.50x -->
					<span class="tdv-hud-label">{{ t('threedviewer', 'Quality') }}</span>
					<span class="tdv-hud-value stat-value">{{ displayNumber(currentPixelRatio?.toFixed(2) ?? '') }}x</span>
				</div>
				<div class="tdv-hud-row stat-item">
					<!-- TRANSLATORS: Number of draw calls the graphics card makes per frame -->
					<span class="tdv-hud-label">{{ t('threedviewer', 'Draw calls') }}</span>
					<span class="tdv-hud-value stat-value">{{ currentDrawCalls }}</span>
				</div>
				<div class="tdv-hud-row stat-item">
					<span class="tdv-hud-label">{{ t('threedviewer', 'Triangles') }}</span>
					<span class="tdv-hud-value stat-value">{{ displayNumber((currentTriangles / 1000).toFixed(1)) }}K</span>
				</div>
				<div v-if="cacheStats.enabled" class="tdv-hud-row stat-item cache-stats">
					<span class="tdv-hud-label">{{ t('threedviewer', 'Cache') }}</span>
					<span class="tdv-hud-value stat-value">{{ displayNumber(cacheStats.sizeMB.toFixed(1)) }}MB</span>
				</div>
				<div v-if="cacheStats.enabled && cacheStats.hits + cacheStats.misses > 0" class="tdv-hud-row stat-item cache-stats">
					<!-- TRANSLATORS: Models loaded from the browser cache -->
					<span class="tdv-hud-label">{{ t('threedviewer', 'Cache hits') }}</span>
					<span class="stat-value good">{{ cacheStats.hits }}</span>
				</div>
				<div v-if="cacheStats.enabled && cacheStats.hits + cacheStats.misses > 0" class="tdv-hud-row stat-item cache-stats">
					<!-- TRANSLATORS: Models that were not in the browser cache and had to be downloaded -->
					<span class="tdv-hud-label">{{ t('threedviewer', 'Cache misses') }}</span>
					<span class="stat-value poor">{{ cacheStats.misses }}</span>
				</div>
				<div v-if="cacheStats.enabled && cacheStats.hits + cacheStats.misses > 0" class="tdv-hud-row stat-item cache-stats">
					<span class="tdv-hud-label">{{ t('threedviewer', 'Hit Rate') }}</span>
					<span class="tdv-hud-value stat-value" :class="{ 'good': cacheStats.hitRate >= 70, 'warning': cacheStats.hitRate >= 50 && cacheStats.hitRate < 70, 'poor': cacheStats.hitRate < 50 }">
						{{ displayNumber(cacheStats.hitRate.toFixed(1)) }}%
					</span>
				</div>
			</div>
		</div>

		<!--
			Measurement overlay.

			Shown for as long as the mode is on, not only once there is something to list:
			taking a measurement needs two clicks on the model, and the panel is where the
			instruction for that lives. Rendering it only when `measurements.length > 0`
			meant switching the mode on produced no visible change at all.
		-->
		<div v-if="measurementActive"
			class="tdv-panel tdv-panel--floating tdv-panel--hud canvas-panel measurement-overlay"
			:class="{ 'mobile': isMobile, 'is-offset': toolsPanelOpen }">
			<div class="tdv-panel-header canvas-panel-header">
				<h3>{{ t('threedviewer', 'Measurements') }}</h3>
				<button class="tdv-btn tdv-btn--icon canvas-panel-close"
					:aria-label="t('threedviewer', 'Close measurements')"
					:title="t('threedviewer', 'Close')"
					@click="closeMeasurementPanel">
					<ViewerIcon name="close" :size="16" />
				</button>
			</div>
			<div class="canvas-panel-content">
				<div class="tdv-segmented measurement-mode"
					role="group"
					:aria-label="t('threedviewer', 'Measurement type')">
					<button type="button"
						:aria-pressed="measurementMode === 'distance' ? 'true' : 'false'"
						@click="measurement.setMode('distance')">
						{{ t('threedviewer', 'Distance') }}
					</button>
					<button type="button"
						:aria-pressed="measurementMode === 'angle' ? 'true' : 'false'"
						@click="measurement.setMode('angle')">
						{{ t('threedviewer', 'Angle') }}
					</button>
					<!-- A scan has no walls to follow; one opened with the mode on can still leave it -->
					<button v-if="!isScan || measurementMode === 'diameter'"
						type="button"
						:aria-pressed="measurementMode === 'diameter' ? 'true' : 'false'"
						@click="measurement.setMode('diameter')">
						{{ t('threedviewer', 'Diameter') }}
					</button>
				</div>
				<div class="canvas-panel-actions">
					<select v-model="currentUnitModel"
						class="canvas-panel-select"
						:aria-label="t('threedviewer', 'Display unit')"
						@change="handleUnitChange">
						<option v-for="unit in availableUnits"
							:key="unit.value"
							:value="unit.value">
							{{ unit.label }}
						</option>
					</select>
					<button v-if="notesCanEdit"
						type="button"
						class="canvas-panel-danger"
						:disabled="measurements.length === 0"
						@click="clearAllMeasurements">
						{{ t('threedviewer', 'Clear all') }}
					</button>
				</div>
				<!-- Only where there is a touch screen: a mouse has Shift, and what is marked under it -->
				<label v-if="isSurfaceModel && measurementMode !== 'diameter' && !notePlacementHeld" class="measurement-snap">
					<input type="checkbox"
						:checked="measurementSnapping"
						@change="measurement.setSnapping($event.target.checked)">
					{{ t('threedviewer', 'Snap to corners and edges') }}
				</label>
				<!-- Opened by a note link: for reading, until the user asks to measure -->
				<button v-if="notePlacementHeld"
					type="button"
					class="canvas-panel-outline"
					@click="notePlacementHeld = false">
					{{ t('threedviewer', 'Add measurements') }}
				</button>
				<!-- As a tip: a line more here covers more of the model. A drawing and a scan pick
					what was drawn or scanned, with nothing to hold -->
				<p v-else-if="measurementMode === 'diameter'"
					class="canvas-panel-hint"
					role="status">
					{{ measurementRoundMissed
						? t('threedviewer', 'No round hole or shaft found there. Click its wall or its rim.')
						: t('threedviewer', 'Click the wall or the rim of a round hole or shaft.') }}
				</p>
				<p v-else
					class="canvas-panel-hint"
					:title="isSurfaceModel ? t('threedviewer', 'Points snap to corners and edges. Hold Shift to place a point freely.') : null">
					{{ measurementMode === 'angle'
						? t('threedviewer', 'Click three points on the model; the second is the corner.')
						: t('threedviewer', 'Click two points on the model to measure.') }}
				</p>
				<p v-if="notesReadOnly" class="canvas-panel-hint">
					{{ t('threedviewer', 'Measurements you take here aren’t saved.') }}
				</p>
				<NoteReviewBar v-if="measurementCounts.all > 0"
					:model-value="noteFilter"
					@update:model-value="noteFilter = $event"
					:counts="measurementCounts"
					:show-resolved="sharedNotes.showResolved.value"
					@update:show-resolved="sharedNotes.setShowResolved" />
				<div class="measurement-list">
					<div v-for="m in measurements"
						v-show="noteMatches(m)"
						:key="m.id"
						:data-note-id="m.meta?.noteId ?? null"
						:data-item-id="m.id"
						:class="{ 'is-highlighted': isHighlightedNote(m) }"
						class="canvas-panel-card measurement-item"
						tabindex="-1"
						@click="onNoteCardClick(m)">
						<div class="canvas-panel-card-header">
							<!-- Distances, angles and diameters are numbered separately -->
							<span class="canvas-panel-card-title">{{ measurementTitle(m) }}</span>
							<button type="button"
								class="tdv-btn tdv-btn--icon canvas-panel-link"
								:aria-label="t('threedviewer', 'Show on the model: {name}', { name: measurementTitle(m) })"
								:title="t('threedviewer', 'Show on the model')"
								@click.stop="showNoteOnModel(m)">
								<ViewerIcon name="recenter" :size="16" />
							</button>
							<button v-if="canChangeNote(m)"
								type="button"
								class="tdv-btn tdv-btn--icon canvas-panel-delete"
								:aria-label="m.type === 'angle'
									? t('threedviewer', 'Delete angle {number}', { number: measurementNumber.get(m.id) })
									: m.type === 'diameter'
										? t('threedviewer', 'Delete diameter {number}', { number: measurementNumber.get(m.id) })
										: t('threedviewer', 'Delete measurement {number}', { number: measurementNumber.get(m.id) })"
								:title="t('threedviewer', 'Delete')"
								@click="deleteMeasurement(m)">
								<ViewerIcon name="delete" :size="16" />
							</button>
						</div>
						<p v-if="m.meta?.author || noteStateLabel(m)" class="canvas-panel-hint">
							<span v-if="m.meta?.author">{{ m.meta.author.displayName }}</span>
							<span v-if="m.meta?.author && noteStateLabel(m)"> · </span>
							<span v-if="noteStateLabel(m)">{{ noteStateLabel(m) }}</span>
						</p>
						<div v-if="m.meta?.saveState === 'failed'" class="canvas-panel-actions">
							<button type="button" class="tdv-btn" @click="sharedNotes.retry('measurement', m)">
								{{ t('threedviewer', 'Retry') }}
							</button>
							<button v-if="m.meta.noteId === null"
								type="button"
								class="canvas-panel-danger"
								@click="sharedNotes.discard('measurement', m)">
								{{ t('threedviewer', 'Discard') }}
							</button>
						</div>
						<div class="measurement-distance">
							{{ m.formatted }}
						</div>
						<div v-if="m.type === 'diameter'" class="canvas-panel-row">
							<span>{{ t('threedviewer', 'Centre') }}</span>
							<span class="point-coords">{{ displayPoint(m.midpoint) }}</span>
						</div>
						<div v-if="m.type !== 'diameter'" class="canvas-panel-row">
							<span>{{ t('threedviewer', 'Point 1') }}</span>
							<span class="point-coords">{{ displayPoint(m.point1) }}</span>
						</div>
						<div v-if="m.vertex" class="canvas-panel-row">
							<span>{{ t('threedviewer', 'Corner') }}</span>
							<span class="point-coords">{{ displayPoint(m.vertex) }}</span>
						</div>
						<div v-if="m.type !== 'diameter'" class="canvas-panel-row">
							<span>{{ t('threedviewer', 'Point 2') }}</span>
							<span class="point-coords">{{ displayPoint(m.point2) }}</span>
						</div>
						<NoteThread v-if="hasThread(m)"
							:item="m"
							kind="measurement"
							:can-review="notesCanEdit && isSharedNote(m)"
							:review="sharedNotes" />
					</div>
				</div>
			</div>
		</div>

		<!-- Annotation overlay -->
		<div v-if="annotationActive"
			class="tdv-panel tdv-panel--floating tdv-panel--hud canvas-panel annotation-overlay"
			:class="{ 'mobile': isMobile, 'is-offset': toolsPanelOpen }">
			<div class="tdv-panel-header canvas-panel-header">
				<h3>
					{{ t('threedviewer', 'Annotations') }}
					<span
						v-if="annotationPersistenceStatus !== 'idle'"
						class="annotation-sync-pill"
						:class="`sync-${annotationPersistenceStatus}`"
						:title="annotationSyncTooltip">
						{{ annotationSyncLabel }}
					</span>
				</h3>
				<button class="tdv-btn tdv-btn--icon canvas-panel-close"
					:aria-label="t('threedviewer', 'Close annotations')"
					:title="t('threedviewer', 'Close')"
					@click="closeAnnotationPanel">
					<ViewerIcon name="close" :size="16" />
				</button>
			</div>
			<input ref="annotationImportInput"
				type="file"
				accept=".json,application/json"
				style="display: none;"
				@change="onAnnotationImportFile">
			<div class="canvas-panel-content">
				<div class="canvas-panel-actions">
					<button v-if="notesCanEdit"
						type="button"
						class="canvas-panel-outline"
						:title="t('threedviewer', 'Import annotations from JSON')"
						@click="triggerAnnotationImport">
						{{ t('threedviewer', 'Import') }}
					</button>
					<button type="button"
						class="canvas-panel-outline"
						:disabled="annotations.length === 0 && measurements.length === 0"
						:title="t('threedviewer', 'Export annotations as JSON')"
						@click="exportAnnotationsJSON">
						{{ t('threedviewer', 'Export') }}
					</button>
					<button v-if="notesCanEdit"
						type="button"
						class="canvas-panel-danger"
						:disabled="annotations.length === 0"
						@click="clearAllAnnotations">
						{{ t('threedviewer', 'Clear all') }}
					</button>
				</div>
				<p v-if="notesReadOnly" class="canvas-panel-hint">
					{{ t('threedviewer', 'This model is view-only for you, so you can’t add annotations.') }}
				</p>
				<!-- Opened by a note link: for reading, until the user asks to add notes -->
				<button v-if="notePlacementHeld && notesCanEdit"
					type="button"
					class="canvas-panel-outline"
					@click="notePlacementHeld = false">
					{{ t('threedviewer', 'Add notes') }}
				</button>
				<p v-else-if="!notePlacementHeld" class="canvas-panel-hint">
					{{ t('threedviewer', 'Click the model to place a note at that point.') }}
				</p>
				<NoteReviewBar v-if="annotationCounts.all > 0"
					:model-value="noteFilter"
					@update:model-value="noteFilter = $event"
					:counts="annotationCounts"
					:show-resolved="sharedNotes.showResolved.value"
					@update:show-resolved="sharedNotes.setShowResolved" />
				<div class="annotation-list">
					<div v-for="(annotation, index) in annotations"
						v-show="noteMatches(annotation)"
						:key="annotation.id"
						:data-note-id="annotation.meta?.noteId ?? null"
						:data-item-id="annotation.id"
						:class="{ 'is-highlighted': isHighlightedNote(annotation) }"
						class="canvas-panel-card annotation-item"
						tabindex="-1"
						@click="onNoteCardClick(annotation)">
						<div class="canvas-panel-card-header">
							<span class="canvas-panel-card-title">{{ t('threedviewer', 'Annotation') }} {{ index + 1 }}</span>
							<button type="button"
								class="tdv-btn tdv-btn--icon canvas-panel-link"
								:aria-label="t('threedviewer', 'Show on the model: {name}', { name: `${t('threedviewer', 'Annotation')} ${index + 1}` })"
								:title="t('threedviewer', 'Show on the model')"
								@click.stop="showNoteOnModel(annotation)">
								<ViewerIcon name="recenter" :size="16" />
							</button>
							<button v-if="isSharedNote(annotation)"
								type="button"
								class="tdv-btn tdv-btn--icon canvas-panel-link"
								:aria-label="t('threedviewer', 'Copy link to this note: annotation {number}', { number: index + 1 })"
								:title="t('threedviewer', 'Copy link to this note')"
								@click.stop="copyNoteLink(annotation)">
								<ViewerIcon name="copyLink" :size="16" />
							</button>
							<button v-if="canChangeNote(annotation)"
								type="button"
								class="tdv-btn tdv-btn--icon canvas-panel-delete"
								:aria-label="t('threedviewer', 'Delete annotation {number}', { number: index + 1 })"
								:title="t('threedviewer', 'Delete')"
								@click="deleteAnnotation(annotation)">
								<ViewerIcon name="delete" :size="16" />
							</button>
						</div>
						<p v-if="annotation.meta?.author || noteStateLabel(annotation)" class="canvas-panel-hint">
							<span v-if="annotation.meta?.author">{{ annotation.meta.author.displayName }}</span>
							<span v-if="annotation.meta?.author && noteStateLabel(annotation)"> · </span>
							<span v-if="noteStateLabel(annotation)">{{ noteStateLabel(annotation) }}</span>
						</p>
						<div v-if="annotation.meta?.saveState === 'failed'" class="canvas-panel-actions">
							<button type="button" class="tdv-btn" @click="sharedNotes.retry('annotation', annotation)">
								{{ t('threedviewer', 'Retry') }}
							</button>
							<button v-if="annotation.meta.noteId === null"
								type="button"
								class="canvas-panel-danger"
								@click="sharedNotes.discard('annotation', annotation)">
								{{ t('threedviewer', 'Discard') }}
							</button>
						</div>
						<!-- The text typed into it stays in the field below until this is answered -->
						<template v-if="annotation.meta?.saveState === 'gone'">
							<p class="canvas-panel-hint">
								{{ t('threedviewer', 'This note has been deleted, so your change was not saved.') }}
							</p>
							<div class="canvas-panel-actions">
								<button type="button" class="canvas-panel-outline" @click="sharedNotes.saveAsNew('annotation', annotation)">
									{{ t('threedviewer', 'Save as a new note') }}
								</button>
								<button type="button" class="canvas-panel-danger" @click="sharedNotes.discard('annotation', annotation)">
									{{ t('threedviewer', 'Discard') }}
								</button>
							</div>
						</template>
						<template v-if="annotation.meta?.saveState === 'conflict'">
							<p class="canvas-panel-hint">
								{{ t('threedviewer', 'Somebody else has changed this note, so your change was not saved.') }}
							</p>
							<p class="note-theirs">
								{{ expandMentions(annotation.meta.theirs.text, annotation.meta.theirs.mentions) }}
							</p>
							<div class="canvas-panel-actions">
								<button type="button" class="canvas-panel-outline" @click="sharedNotes.keepMine(annotation)">
									{{ t('threedviewer', 'Keep mine') }}
								</button>
								<button type="button" class="canvas-panel-outline" @click="sharedNotes.useTheirs(annotation)">
									{{ t('threedviewer', 'Use theirs') }}
								</button>
							</div>
						</template>
						<!--
							`:value` and an event, not `v-model`: `annotations` is exposed by the
							composable through `readonly()`, and a `v-model` writes into a proxy
							that ignores it — a warning in a development build, silence in a
							production one, and a field that reverts either way.

							The event is `input`, not `change`. `:value` leaves the DOM holding
							text the component does not know about, and Vue writes `el.value` back
							to the bound string whenever it patches this subtree. Committing on
							`change` leaves that window open for as long as the field has focus,
							and the panel does re-render mid-note: typing "Left bracket" a key at
							a time left the field reading "Annotation 1t". Committing per
							keystroke keeps the two in step, so a patch rewrites the same string.
						-->
						<!--
							Someone who may edit the note types in a field that offers the people who can
							open this model when they type an @. Everyone else, and a note nobody can
							change, gets the plain field, with the people it mentions shown by name.
						-->
						<NoteMentionField v-if="notesCanEdit"
							:model-value="annotation.text"
							:names="annotation.meta?.mentions"
							:find-people="(search) => sharedNotes.findPeople(annotation, search)"
							:remember-people="(found) => sharedNotes.learnMentions(annotation, found)"
							input-class="annotation-text-input"
							:label="t('threedviewer', 'Annotation text')"
							:placeholder="t('threedviewer', 'Enter annotation text...')"
							@update:model-value="updateAnnotationText(annotation.id, $event)" />
						<input v-else
							:value="annotationFieldValue(annotation)"
							class="annotation-text-input"
							maxlength="2000"
							:readonly="!canChangeNote(annotation)"
							:placeholder="t('threedviewer', 'Enter annotation text...')"
							@input="updateAnnotationText(annotation.id, $event.target.value)">
						<div class="canvas-panel-row">
							<span>{{ t('threedviewer', 'Position') }}</span>
							<span class="point-coords">{{ displayPoint(annotation.point) }}</span>
						</div>
						<NoteThread v-if="hasThread(annotation)"
							:item="annotation"
							kind="annotation"
							:can-review="notesCanEdit && isSharedNote(annotation)"
							:review="sharedNotes" />
					</div>
				</div>
			</div>
		</div>

		<WalkCard v-if="walker"
			:walker="walker"
			:isOffset="toolsPanelOpen && !isMobile"
			@close="toggleWalk" />

		<!-- Circular 3D Controller: not while walking, as its ring turns the model -->
		<CircularController
			:main-camera="camera.camera.value"
			:main-controls="camera.controls.value"
			:visible="showController && !walker"
			:persist-position="persistControllerPosition"
			:is-mobile="isMobile"
			:panOnly="slidesOnly"
			@recentre="camera.recentreDrawing"
			@camera-rotate="handleControllerRotate"
			@camera-zoom="handleControllerZoom"
			@cameraPan="handleControllerPan"
			@testPan="handleTestPan"
			@snap-to-view="handleSnapToView"
			@nudge-camera="handleNudgeCamera"
			@position-changed="handleControllerPositionChange" />
	</div>
</template>

<script>
import { ref, shallowRef, reactive, markRaw, toRaw, onMounted, onBeforeUnmount, watch, computed, nextTick, defineAsyncComponent } from 'vue'
import { disposeSplat } from '../splats/disposeSplat.js'
import { isFlatDrawing, sheetsNotShown } from '../drawings/drawing.js'
import { disposeObject } from '../utils/three-utils.js'
import ViewerIcon from './ViewerIcon.vue'
import * as THREE from 'three'
import { NcProgressBar, NcButton } from '@nextcloud/vue'
import { generateUrl, imagePath } from '@nextcloud/router'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import axios from '@nextcloud/axios'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translatePlural as n } from '@nextcloud/l10n'
import { skippedFilesToast } from '../utils/skippedFilesToast.js'
import { missingFilesToast } from '../utils/missingFilesToast.js'
import { leftOutToast } from '../utils/leftOutToast.js'
import CircularController from './CircularController.vue'
import { useCamera } from '../composables/useCamera.js'
import { useModelLoading } from '../composables/useModelLoading.js'
import { graphicsError, isModelError } from '../utils/error-handler.js'
import { useElementHeight } from '../composables/useElementHeight.js'
import { useComparison, MULTI_FILE_FORMATS } from '../composables/useComparison.js'
import { useTurntable } from '../composables/useTurntable.js'
import { useWalk } from '../composables/useWalk.js'
import { saveFolder } from '../utils/turntable.js'
import { ExportSaveError, exportSaveErrorMessage } from '../utils/exportErrors.js'
import { listVersions, formatVersionDate } from '../utils/fileVersions.js'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { getCurrentUser } from '@nextcloud/auth'
import { measurementNumbers, useMeasurement } from '../composables/useMeasurement.js'
import { useAnnotation } from '../composables/useAnnotation.js'
import { useSharedNotes } from '../composables/useSharedNotes.js'
import { useNoteFocus } from '../composables/useNoteFocus.js'
import { countByState, expandMentions, isResolved, matchesFilter } from '../utils/noteReview.js'
import { createNotesApi } from '../utils/notesApi.js'
import { guardUnsavedNotes } from '../utils/unsavedNotesGuard.js'
import { createCanvasPress } from '../utils/canvasPress.js'
import { readyMarkers } from '../utils/markerScale.js'
import { createSnapHover } from '../utils/snapHover.js'
import { deletionQuestion } from '../utils/noteDeletion.js'
import { createFileSettingsApi } from '../utils/fileSettingsApi.js'
import { useDownloadAllowed } from '../composables/useDownloadAllowed.js'
import { useFileUnit } from '../composables/useFileUnit.js'
import { useFileUp } from '../composables/useFileUp.js'
import { applyUp } from '../pointclouds/upAxis.js'
import { UPS } from '../pointclouds/upValues.js'
import FileUnitControl from './FileUnitControl.vue'
import { getPublicShareContext } from '../composables/usePublicShare.js'
import { changesPairName, changesSizesKey, readChangesSizes, writeChangesSizes } from '../utils/changesSizes.js'
import { awaitStatusBeforeDownload, scheduleCapture } from '../thumbnails/captureFromViewer.js'
import { measurementsFromJson, measurementsToJson } from '../utils/measurementJson.js'
import { notesFileInModelSpace, notesFileInSceneSpace } from '../utils/notesFileSpace.js'
import { millimetresPerUnit, millimetresPerFileUnit, defaultDisplayUnit, changeDigits } from '../utils/sourceUnits.js'
import { unitText } from '../utils/shownNames.js'
import { displayCount, displayLength, displayNumber, displayPoint } from '../utils/displayNumber.js'
import { usePerformance } from '../composables/usePerformance.js'
import { useSlowModel } from '../composables/useSlowModel.js'
import { useExport, getGeometryStats } from '../composables/useExport.js'
import { useModelStats } from '../composables/useModelStats.js'
import { useProgressiveTextures } from '../composables/useProgressiveTextures.js'
import { useTheme } from '../composables/useTheme.js'
import { useFaceLabels } from '../composables/useFaceLabels.js'
import { useController } from '../composables/useController.js'
import { useScreenshot } from '../composables/useScreenshot.js'
import { useAnimation } from '../composables/useAnimation.js'
import { useClippingPlane } from '../composables/useClippingPlane.js'
import { applyCameraState } from '../utils/cameraUrlState.js'
import { copyText } from '../utils/clipboard.js'
import { useScadDesign } from '../composables/useScadDesign.js'
import { reportOf } from '../openscad/designs.js'
import { problemsToast } from '../openscad/problemsToast.js'
import { showVariant, variantsOf } from '../utils/materialVariants.js'
import { createMetalReflections } from '../utils/metalReflections.js'
import { createViewerLights, setAmbientIntensity, setDirectionalIntensity } from '../utils/viewerLights.js'
import { buildViewUrl, captureViewState, cameraToScene, isUsableCamera, takeViewFromUrl } from '../utils/viewLink.js'
import { comparisonFailed } from '../compare/comparisonFailed.js'
import { cameraMoved, framePair, rememberClipping } from '../compare/pairCamera.js'
import { linkedComparison, comparedPath, applyLinkedComparison } from '../utils/linkedComparison.js'
import { firstDrawn } from '../utils/modelScaleUtils.js'
import { useLightingPresets } from '../composables/useLightingPresets.js'
import { useBookmarks } from '../composables/useBookmarks.js'
import { useExplodedView } from '../composables/useExplodedView.js'
import { useGcodeLayers } from '../composables/useGcodeLayers.js'
import { useRenderMode } from '../composables/useRenderMode.js'
import { useModelEdges } from '../composables/useModelEdges.js'
import { outlinedMeshes, withinEdgeLimits } from '../edges/outlinedMeshes.js'
import { useTransformGizmo } from '../composables/useTransformGizmo.js'
import { useWebXR } from '../composables/useWebXR.js'
import { useViewInAR } from '../composables/useViewInAR.js'
import { logger } from '../utils/logger.js'
import { setViewerWireframe } from '../utils/viewerMaterialProps.js'
import { featuresIn } from '../gcode/features.js'
import { applyGcodeColorScheme } from '../utils/gcodeColorScheme.js'
import { VIEWER_CONFIG } from '../config/viewer-config.js'
import { POINT_SIZE } from '../pointclouds/limits.js'
import { changesOffered } from '../compare/changesOffered.js'
import { initCache, clearExpired, clearAll, getCacheStats } from '../utils/dependencyCache.js'
import { createFrameStep } from '../utils/frameStep.js'
import { createIdleDrawing } from '../utils/idleDrawing.js'

// How long a set of files, each part to its own, shows itself complete before the overlay
// closes, as a single export does
const SET_DONE_MS = 500

export default {
	name: 'ThreeViewer',
	components: {
		ViewerIcon,
		FileUnitControl,
		NcProgressBar,
		NcButton,
		CircularController,
		// Loaded the first time someone compares with an earlier version
		VersionPickerDialog: defineAsyncComponent(() => import('./VersionPickerDialog.vue')),
		VersionChangesKey: defineAsyncComponent(() => import('./VersionChangesKey.vue')),
		// Loaded the first time someone opens Print check
		PrintCheckCard: defineAsyncComponent(() => import('./PrintCheckCard.vue')),
		// A scan's geometry rows, only when one opens
		PointCloudStats: defineAsyncComponent(() => import('./PointCloudStats.vue')),
		SplatStats: defineAsyncComponent(() => import('./SplatStats.vue')),
		DrawingStats: defineAsyncComponent(() => import('./DrawingStats.vue')),
		UndrawnStats: defineAsyncComponent(() => import('./UndrawnStats.vue')),
		// Loaded the first time someone records a turntable
		TurntableDialog: defineAsyncComponent(() => import('./TurntableDialog.vue')),
		// Loaded the first time someone walks through a building or a scan
		WalkCard: defineAsyncComponent(() => import('./WalkCard.vue')),
		// Review of a note — its filter, its thread, and the field that offers people to
		// mention — loads when a notes panel opens
		NoteReviewBar: defineAsyncComponent(() => import('./NoteReviewBar.vue')),
		NoteThread: defineAsyncComponent(() => import('./NoteThread.vue')),
		NoteMentionField: defineAsyncComponent(() => import('./NoteMentionField.vue')),
	},
	props: {
		fileId: { type: [Number, String], default: null },
		filename: { type: String, default: null },
		dir: { type: String, default: null },
		showGrid: { type: Boolean, default: true },
		showAxes: { type: Boolean, default: true },
		showFaceLabels: { type: Boolean, default: false },
		wireframe: { type: Boolean, default: false },
		// The model's edges drawn over its shading (edges/modelEdges.js)
		edges: { type: Boolean, default: false },
		background: { type: String, default: null },
		performanceMode: { type: String, default: 'auto' },
		themeMode: { type: String, default: 'auto' },
		showController: { type: Boolean, default: true },
		persistControllerPosition: { type: Boolean, default: true },
		autoRotate: { type: Boolean, default: false },
		autoRotateSpeed: { type: Number, default: 2.0 },
		zoomSpeed: { type: Number, default: 1.0 },
		panSpeed: { type: Number, default: 1.0 },
		enableDamping: { type: Boolean, default: true },
		enableAntialiasing: { type: Boolean, default: true },
		ambientLightIntensity: { type: Number, default: 2.0 },
		directionalLightIntensity: { type: Number, default: 1.0 },
		// G-code toolpath color props (from App topbar)
		gcodeColorMode: { type: String, default: 'gradient' }, // 'single' | 'feature' | 'gradient'
		gcodeSingleColor: { type: String, default: '#ff5722' },
		// Thumbnail generation
		enableThumbnails: { type: Boolean, default: true },
		// The tools panel owns the right edge at 320px while it is open. The panels it
		// opens move clear of it rather than under it — they are lower in the stacking
		// order, so a panel drawn at the same edge is simply not there as far as the user
		// can tell.
		toolsPanelOpen: { type: Boolean, default: false },
		// Shows a toast once this viewer has gone, as another file's took its place: a change to
		// a note may be refused after that
		pushToast: { type: Function, default: null },
		// A phone's width: the cards take the width, and the tools panel is a sheet along the
		// bottom. For the layout only; the camera is the same everywhere.
		isMobile: { type: Boolean, default: false },
	},
	// Declared and never sent is as misleading as sent and never declared: nine of these
	// named toolbar actions the viewer stopped emitting long ago, and among them sat the
	// three mode toggles it did send and nothing received.
	emits: ['model-loaded', 'error', 'measurement-active', 'annotation-active', 'comparison-active', 'print-check-active', 'cycle-performance-mode', 'push-toast', 'loading-state-changed', 'fps-updated', 'animations-initialized', 'view-applied', 'edgesFitChanged', 'point-cloud-changed', 'splat-changed', 'variant-changed', 'design-changed', 'parts-ready', 'ar-path-changed', 'ar-state-changed', 'cache-stats-changed', 'vrStateChanged', 'vrSupportChanged', 'export-save-changed', 'download-allowed-changed', 'exportUpChanged', 'walkChanged'],
	setup(props, { emit }) {
		// Refs
		const container = ref(null)
		// A scan's colour by and point size; null for a mesh (pointclouds/buildPointCloud.js)
		const pointCloud = ref(null)
		// Loads by number, for Cancel loading (cancelLoad): the latest, the one in progress,
		// and the one a cancel was pressed for
		let loadSerial = 0
		// Why the viewer could not start, such as a browser that can't draw: every model meets it
		let startFailure = null
		let activeLoad = null
		let cancelledLoad = null
		// A splat's state for the panel ({ upState }), or null; and Spark's renderer for it
		const splat = ref(null)
		let splatHost = null
		let metalReflections = null
		// Ambient, main and fill (utils/viewerLights.js); null until the scene is there
		let viewerLights = null
		let unmounted = false
		const dropSplatHost = () => {
			splatHost?.dispose()
			splatHost = null
		}
		const scene = shallowRef(null)
		const renderer = shallowRef(null)
		const renderPaused = ref(false)
		const grid = shallowRef(null)
		const axes = shallowRef(null)
		const modelRoot = shallowRef(null)
		// Millimetres per scene unit of the open model, from its format (utils/sourceUnits.js),
		// and per unit of its file (differs only when the loader rescaled the model)
		const modelMillimetresPerUnit = ref(1)
		const modelMillimetresPerFileUnit = ref(1)
		// The unit the open file is in, and the one its editors chose (useFileUnit)
		const fileUnit = useFileUnit()
		// Which way is up for a scan, saved with the file like its unit
		const fileUp = useFileUp()
		// Whether the model may be exported, or whoever shared it turned downloading off
		const download = useDownloadAllowed()
		watch(download.allowed, (allowed) => emit('download-allowed-changed', allowed), { immediate: true })
		// The file the statistics were last made for, to make them again once a scan turns
		let statsFile = { filename: '', size: 0 }
		let unitsFilename = null
		const modelSourceFiles = shallowRef(null) // File[] for ZIP export
		const aborting = ref(false)
		const initializing = ref(true) // Show loading during initial setup
		const animationFrameId = ref(null) // Track animation frame for cleanup
		// The performance panel, which the frame rate in the top bar shows and hides. It starts
		// hidden where it has no room: on a phone, and in a window too short for it and a card
		// above it, such as a phone held sideways
		const showPerformanceStats = ref(!props.isMobile && window.innerWidth > 768 && window.innerHeight >= 600)
		// What stands under the row of comparison buttons, and above the performance panel,
		// follows their heights: the buttons wrap, and the panel has rows that come and go
		const comparisonBar = ref(null)
		const comparisonBarHeight = useElementHeight(comparisonBar)
		const performancePanel = ref(null)
		const performancePanelHeight = useElementHeight(performancePanel)
		const isInitialized = ref(false) // Guard to prevent multiple initializations
		const cacheStats = ref({ enabled: false, count: 0, sizeMB: 0, hits: 0, misses: 0, hitRate: 0 }) // Cache statistics
		// One-shot viewport mesh-pick mode toggled from the stats panel
		const isPickingMesh = ref(false)

		// Composables
		const camera = useCamera()
		const modelLoading = useModelLoading()
		const comparison = useComparison()
		const measurement = useMeasurement()
		const annotation = useAnnotation()
		/**
		 * Show a toast through the page.
		 *
		 * @param {{type: string, message: string, timeout?: number}} toast - What to show
		 */
		const notify = (toast) => emit('push-toast', toast)
		const sharedNotes = useSharedNotes({
			annotation,
			measurement,
			getModelRoot: () => modelRoot.value,
			// A viewer that has gone sends no events
			notify: (toast) => (unmounted ? props.pushToast?.(toast) : notify(toast)),
			t,
		})
		const stopGuardingNotes = guardUnsavedNotes(sharedNotes)
		// The notes list's filter
		const noteFilter = ref('all')
		// The note a link points at, set when one is opened from a link
		const noteFocus = useNoteFocus({
			annotation,
			measurement,
			sharedNotes,
			filter: noteFilter,
			container: () => container.value,
		})
		const { highlightedNoteId, placementHeld: notePlacementHeld, isHighlighted: isHighlightedNote, onCardClick: onNoteCardClick } = noteFocus
		const performance = usePerformance()
		// The overlay's mode chip, named as the tools panel names the same modes.
		const performanceModeLabel = computed(() => {
			switch (performance.currentPerformanceMode.value) {
			case 'low': return t('threedviewer', 'Low')
			case 'balanced': return t('threedviewer', 'Balanced')
			case 'high': return t('threedviewer', 'High')
			case 'ultra': return t('threedviewer', 'Ultra')
			default: return t('threedviewer', 'Auto')
			}
		})
		const exportComposable = useExport()
		// The step a set of files, one per part, is on, with the set's bar for it; null
		// outside a set. Each part's export turns its own progress on and off, so the
		// overlay is kept up by this, and counts the parts.
		const eachPartStep = ref(null)
		// What the export overlay shows: a single export's own progress, or the set's step
		const exportProgressShown = computed(() => {
			const step = eachPartStep.value
			const single = exportComposable.exportProgress.value
			if (!step) {
				return single
			}
			let stage = t('threedviewer', 'Packing the files into a ZIP')
			if (step.step === 'part') {
				stage = step.label?.trim()
					? t('threedviewer', 'Writing part {n} of {total}: {name}', { n: step.index + 1, total: step.total, name: step.label }, undefined, { escape: false, sanitize: false })
					: t('threedviewer', 'Writing part {n} of {total}', { n: step.index + 1, total: step.total })
			} else if (step.step === 'save') {
				stage = t('threedviewer', 'Saving file {n} of {total}', { n: step.index + 1, total: step.total })
			} else if (step.step === 'done') {
				stage = t('threedviewer', 'Export complete')
			}
			return { stage, percentage: step.bar(exportComposable.exporting.value ? single.percentage : 0) }
		})
		const modelStatsComposable = useModelStats()
		const progressiveTexturesComposable = useProgressiveTextures()
		const themeComposable = useTheme()
		const faceLabels = useFaceLabels()
		const controller = useController()
		const screenshot = useScreenshot()
		const animation = useAnimation()
		const clippingPlane = useClippingPlane()
		const lightingPresets = useLightingPresets()
		const bookmarksComposable = useBookmarks()
		const explodedView = useExplodedView()
		const gcodeLayers = useGcodeLayers()
		const renderMode = useRenderMode()
		const modelEdges = useModelEdges()
		// The Parts panel's state (composables/usePartsTree.js), loaded as its own chunk
		// the first time its section is opened on a model with parts
		const partsApi = shallowRef(null)
		// Print check: fit, overhangs, filament and wall thickness for the open model. Loaded
		// the first time someone opens it, so viewing a model downloads none of it.
		const printCheck = shallowRef(null)
		const transformGizmo = useTransformGizmo()
		const webxr = useWebXR({ notify })
		const slowModel = useSlowModel({
			performance,
			getRenderer: () => renderer.value,
			getMode: () => props.performanceMode,
			isBusy: () => activeLoad !== null
				|| modelStatsComposable.texturesArriving()
				|| exportComposable.exporting.value
				|| !!renderer.value?.xr?.isPresenting,
			notify,
			t,
		})
		// View in AR on a phone (Quick Look on iOS, a WebXR session on Android)
		const viewInAR = useViewInAR()
		watch(viewInAR.path, (path) => emit('ar-path-changed', path))
		watch(viewInAR.state, (state) => emit('ar-state-changed', state))
		// The headset's own menu can end a session too; the button follows it
		watch(webxr.isSessionActive, (active) => emit('vrStateChanged', active))
		// Known only once starting VR has loaded, which can be after the page last read it
		watch(webxr.isSupported, (supported) => emit('vrSupportChanged', supported))

		// Computed properties
		const isLoading = computed(() => initializing.value || modelLoading.isLoading.value)
		const hasError = computed(() => modelLoading.hasError.value)
		const canRetry = computed(() => modelLoading.canRetry.value)
		const progress = computed(() => {
			if (initializing.value && !modelLoading.isLoading.value) {
				return { loaded: 0, total: 0, message: t('threedviewer', 'Initializing viewer…') }
			}
			return modelLoading.progress.value
		})
		const progressPercentage = computed(() => modelLoading.progressPercentage.value)
		const errorState = computed(() => modelLoading.errorState.value)
		const isComparisonMode = computed(() => comparison.comparisonMode.value)
		const hasComparisonModel = computed(() => comparison.comparisonModel.value !== null)
		const availableUnits = computed(() => measurement.getAvailableUnits())
		const currentUnitModel = computed({
			get: () => measurement.currentUnit.value,
			set: (value) => { measurement.currentUnit.value = value },
		})
		// Animation computed properties (unwrapped for Options API access)
		const hasAnimationsComputed = computed(() => animation.hasAnimations.value)
		const isAnimationPlayingComputed = computed(() => animation.isPlaying.value)
		const isAnimationLoopingComputed = computed(() => animation.isLooping.value)

		// Stats "focus" — if a mesh is selected, dimensions/area/volume show its numbers
		// instead of the whole model's. Fall back to totals when no selection.
		const activeMeshStats = computed(() => {
			const uuid = modelStatsComposable.selectedMeshUuid.value
			if (!uuid || !modelStatsComposable.modelStats.value?.perMesh) return null
			return modelStatsComposable.modelStats.value.perMesh.find(m => m.uuid === uuid) || null
		})
		// A scan, a splat and a drawing have no surface to measure or to pick
		const isSurfaceModel = computed(() => {
			const stats = modelStatsComposable.modelStats.value
			return Boolean(stats) && !stats.isPointCloud && !stats.isSplat && !stats.drawing
		})
		const isScan = computed(() => {
			const stats = modelStatsComposable.modelStats.value
			return Boolean(stats?.isPointCloud || stats?.isSplat)
		})
		const activeSurfaceArea = computed(() => {
			const focus = activeMeshStats.value
			if (focus) return focus.surfaceArea
			return modelStatsComposable.modelStats.value?.surfaceArea || 0
		})
		const activeVolume = computed(() => {
			const focus = activeMeshStats.value
			if (focus) return focus.volume
			return modelStatsComposable.modelStats.value?.meshVolume || 0
		})

		/**
		 * Work out once, for the model just opened (or none), how many millimetres a scene
		 * unit is, and give it to everything that shows a real size. The panels start in
		 * the model's own unit unless the user has picked one.
		 * @param {?string} filename - The file the model came from
		 * @param {?THREE.Object3D} root - The loaded model
		 * @param {?string} [chosenUnit] - The unit chosen for the file (useFileUnit), if any
		 */
		const applySourceUnits = (filename, root, chosenUnit = null) => {
			unitsFilename = filename
			const scale = millimetresPerUnit(filename, root, chosenUnit)
			const perFileUnit = millimetresPerFileUnit(filename, root, chosenUnit)
			modelMillimetresPerUnit.value = scale
			modelMillimetresPerFileUnit.value = perFileUnit
			measurement.setModelScale(scale, perFileUnit)
			modelStatsComposable.setModelScale(scale, perFileUnit)
			// With no file, back to the configured default; a unit the user picked stays
			const unit = defaultDisplayUnit(filename, root, chosenUnit)
			measurement.suggestUnit(unit)
			modelStatsComposable.suggestUnit(unit)
			logger.info('ThreeViewer', 'Source units', { filename, millimetresPerUnit: scale })
		}

		/** The unit chosen for the open file changed: everything that shows a size follows. */
		const applyChosenUnit = () => {
			applySourceUnits(unitsFilename, modelRoot.value, fileUnit.chosen.value)
			printCheck.value?.unitChanged()
			// A comparison on screen: its table is measured again in the new unit
			if (comparison.diffStats.value) {
				comparison.setFileUnit(fileUnit.chosen.value)
				layOtherFileInUnit()
				comparison.computeDiffStats(modelRoot.value, props.filename || '', modelMillimetresPerUnit.value, diffLabels())
			}
		}

		/**
		 * Save a unit for the open file, for everyone who can open it.
		 * @param {string} key - A key of FILE_UNITS
		 */
		const onSetFileUnit = async (key) => {
			if (await fileUnit.set(key)) {
				applyChosenUnit()
			}
		}

		// Methods
		const init = async () => {
			try {
				// Initialize decoders
				await modelLoading.initDecoders()

				// Initialize cache and load initial stats
				await initCache()
				await updateCacheStats()

				// Setup Three.js scene
				await setupScene()
				// The viewer can be closed during any of these waits. What it had is disposed by
				// then, and nothing is started for it
				if (unmounted) {
					return
				}

				// Apply initial theme background to scene
				if (themeComposable.resolvedTheme.value) {
					const currentTheme = themeComposable.resolvedTheme.value
					const themeColors = VIEWER_CONFIG.theme[currentTheme] || VIEWER_CONFIG.theme.light
					if (themeColors.background && scene.value) {
						scene.value.background = new THREE.Color(themeColors.background)
						logger.info('ThreeViewer', 'Initial scene theme applied', { theme: currentTheme, background: themeColors.background })
					}
				}

				// Initialize camera
				// Container should already be available from setupScene, but check again
				if (!container.value) {
					await nextTick()
					if (!container.value) {
						throw new Error('Container element not found')
					}
				}
				const width = container.value.clientWidth || container.value.offsetWidth || 800
				const height = container.value.clientHeight || container.value.offsetHeight || 600
				camera.initCamera(width, height)

				// Setup controls
				await camera.setupControls(renderer.value)
				if (unmounted) {
					// Made after the viewer let go of its camera
					camera.dispose()
					return
				}
				camera.setZoomSpeed(props.zoomSpeed)
				camera.setPanSpeed(props.panSpeed)
				camera.setDamping(props.enableDamping)

				// Initialize measurement system
				measurement.init(scene.value)

				// Initialize annotation system
				annotation.init(scene.value)
				// Their markers live under the scene: they move with the model root (follow)
				measurement.followModel(() => toRaw(modelRoot.value))
				annotation.followModel(() => toRaw(modelRoot.value))
				// and with the part they are on as Exploded view moves the parts: each point is
				// matched to its part before the parts move
				explodedView.onBeforeMove(() => {
					annotation.followParts(explodedView.parts)
					measurement.followParts(explodedView.parts)
				})

				// Initialize clipping plane system
				clippingPlane.init(renderer.value, scene.value)

				// Initialize transform gizmo (pass raw objects to avoid Vue proxy issues)
				await transformGizmo.init(toRaw(scene.value), toRaw(camera.camera.value), toRaw(renderer.value), toRaw(camera.controls.value))
				if (unmounted) {
					transformGizmo.dispose()
					return
				}

				// Initialize lighting presets
				lightingPresets.init(viewerLights)

				// Initialize bookmarks
				bookmarksComposable.init(() => camera.camera.value, camera.controls.value, camera.toggleCameraProjection)

				// Register camera + scene with the progressive texture scheduler so
				// any queued textures get re-ordered by frustum visibility before
				// each batch. No-op when nothing is ever queued.
				progressiveTexturesComposable.setStreamingContext(camera.camera.value, scene.value)

				// Initialize performance monitoring
				performance.initPerformance(renderer.value)

				// Set initial performance mode (pass renderer for auto mode detection)
				performance.setPerformanceMode(props.performanceMode, renderer.value)

				// Log performance monitoring status
				logger.info('ThreeViewer', 'Performance monitoring initialized', {
					mode: props.performanceMode,
					monitoring: 'ACTIVE',
					fps: 'Tracking started',
					overlay: 'Visible in bottom-left corner',
				})

				// Load model if fileId provided, otherwise show demo
				if (props.fileId) {
					try {
						await loadModel(props.fileId)
					} catch (error) {
						// Reported by loadModel, and the error box says why. The demo scene behind it
						// would pass for the file
						if (error.name !== 'AbortError' && !unmounted) {
							logger.warn('ThreeViewer', 'Failed to load initial model', error)
						}
					}
				} else {
					// Show demo scene when no file is specified
					await createDemoScene()
				}
				if (unmounted) {
					return
				}
				// A Cancel pressed while getting ready was for this load; with no file, there was none
				if (cancelledLoad > loadSerial) {
					cancelledLoad = null
				}

				// Initialization complete - hide loading indicator
				initializing.value = false

				// Detect WebXR availability for the VR button
				webxr.checkSupport()
				viewInAR.detect()

				// Start animation loop
				animate()

				// Setup event listeners (click for measurement/annotation, resize observer)
				setupEventListeners()
			} catch (error) {
				if (unmounted) {
					return
				}
				initializing.value = false // Hide loading on error too
				logger.error('ThreeViewer', 'Initialization failed', error)
				// One the error box can word, such as a browser that can't draw, goes there
				if (isModelError(error)) {
					startFailure = error
					modelLoading.handleLoadError(error, props.filename)
				}
				emit('error', error, { shown: modelLoading.showsError(error) })
			}
		}

		const setupScene = async () => {
			try {
			// Ensure container is available and ready (should be ready from onMounted, but double-check)
				const isContainerReady = () => {
					if (!container.value) return false
					if (!(container.value instanceof HTMLElement)) return false
					if (!container.value.isConnected) return false
					return true
				}

				if (!isContainerReady()) {
					// Wait a bit more and try again
					await nextTick()
					await new Promise(resolve => setTimeout(resolve, 100))
					if (!isContainerReady()) {
						// Last attempt - wait a bit longer
						await new Promise(resolve => setTimeout(resolve, 200))
						if (!isContainerReady()) {
							// Final check
							await nextTick()
							if (!isContainerReady()) {
								throw new Error('Container element not found or not connected to DOM')
							}
						}
					}
				}

				// Create scene
				scene.value = new THREE.Scene()

				// Background will be set via props or remain null (transparent)
				scene.value.background = props.background ? new THREE.Color(props.background) : null

				// Ensure container has proper dimensions
				const containerWidth = container.value.clientWidth || container.value.offsetWidth || 800
				const containerHeight = container.value.clientHeight || container.value.offsetHeight || 600

				// Create renderer
				try {
					renderer.value = markRaw(new THREE.WebGLRenderer({
						// Only settable when the context is created, so this follows the
						// setting at mount; changing it takes effect on the next load.
						antialias: props.enableAntialiasing,
						alpha: true,
						powerPreference: 'high-performance',
						preserveDrawingBuffer: true, // Required for screenshots
					}))
				} catch (error) {
					throw graphicsError(error)
				}

				metalReflections = createMetalReflections()

				// Set initial size - this will set pixel ratio to window.devicePixelRatio by default
				// but initPerformance() will immediately override it with the detected optimal ratio
				renderer.value.setSize(containerWidth, containerHeight)
				// Note: pixel ratio will be overridden by initPerformance() based on auto-detection
				renderer.value.shadowMap.enabled = true
				// Deprecated in three r184; see the note in useScene.js.
				renderer.value.shadowMap.type = THREE.PCFShadowMap
				// Enable WebXR — required before any session can be started
				renderer.value.xr.enabled = true

				container.value.appendChild(renderer.value.domElement)

				// Initialize label renderer for face labels
				faceLabels.initLabelRenderer(container.value, containerWidth, containerHeight)

				// Setup lighting
				setupLighting()

				// Setup grid and axes
				setupHelpers()

				logger.info('ThreeViewer', 'Scene setup complete')
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to setup scene', error)
				throw error
			}
		}

		const setupLighting = () => {
			const { castShadow, shadowMapSize } = VIEWER_CONFIG.lighting.directional
			viewerLights = createViewerLights({
				ambientIntensity: props.ambientLightIntensity,
				directionalIntensity: props.directionalLightIntensity,
			})
			const [, main] = viewerLights
			main.castShadow = castShadow
			main.shadow.mapSize.set(shadowMapSize, shadowMapSize)
			// Without it a surface shades itself in moiré rings. Not a normalBias, which puts a
			// surface that faces away, as many of Rhino's do, wholly in its own shadow.
			main.shadow.bias = -0.0001
			scene.value.add(...viewerLights)
		}

		/**
		 * Put a grid of this size on the scene, in place of the one there. It is there when
		 * switched off too, only not drawn, so switching it on has one to show.
		 *
		 * @param {number} size - How wide it is
		 * @param {number} divisions - In how many cells
		 */
		const putGrid = (size, divisions) => {
			if (grid.value) {
				scene.value.remove(grid.value)
				grid.value.dispose()
			}
			// Custom palette colour wins over the default so user-chosen grid tint applies
			const palette = themeComposable.getEffectivePalette?.()
			const gridColor = palette?.gridColor || VIEWER_CONFIG.grid.colorGrid
			grid.value = markRaw(new THREE.GridHelper(size, divisions, gridColor, gridColor))
			grid.value.userData.span = [size, divisions]
			grid.value.material.opacity = VIEWER_CONFIG.grid?.opacity || 1.0
			grid.value.material.transparent = VIEWER_CONFIG.grid?.transparent || false
			grid.value.visible = props.showGrid
			scene.value.add(grid.value)
		}

		/**
		 * Put axes of this size on the scene, in place of the ones there, drawn or not as the grid is.
		 *
		 * @param {number} size - How long each is
		 */
		const putAxes = (size) => {
			if (axes.value) {
				scene.value.remove(axes.value)
				axes.value.dispose()
			}
			axes.value = markRaw(new THREE.AxesHelper(size))
			axes.value.visible = props.showAxes
			scene.value.add(axes.value)
		}

		const setupHelpers = () => {
			putGrid(VIEWER_CONFIG.grid?.defaultSize || 10, VIEWER_CONFIG.grid?.defaultDivisions || 10)
			putAxes(VIEWER_CONFIG.axes?.size || 5)
		}

		/**
		 * Rebuild the grid helper in place so a new palette color takes effect
		 * without toggling showGrid. Called by the palette watcher below.
		 */
		const rebuildGridForPalette = () => {
			if (!scene.value || !grid.value) {
				return
			}
			const { position, quaternion, userData } = grid.value
			putGrid(...userData.span)
			grid.value.position.copy(position)
			grid.value.quaternion.copy(quaternion)
		}

		// The plate picked from a sliced 3MF that holds several, for that file only
		let chosenPlate = null

		/**
		 * Load a 3D model from file ID
		 * @param {string|number} fileId - Nextcloud file ID
		 */
		const loadModel = async (fileId) => {
			// A viewer that did not start draws nothing: it says why again, rather than fetch
			// a model it can't show
			if (startFailure) {
				modelLoading.handleLoadError(startFailure, props.filename)
				return
			}
			const serial = ++loadSerial
			activeLoad = serial
			try {
				if (cancelledLoad === serial) {
					throw new DOMException('Aborted', 'AbortError')
				}
				slowModel.reset()

				// Get the filename from props
				// If filename is not provided, fetch file info from backend
				// As Files gives it: the page, the file list and a link's query all hand over the
				// name itself, so a % in it is part of the name
				let fullPath = props.filename || null
				let dirPath = props.dir || null

				// If filename not provided, fetch file info from backend
				if (!fullPath && fileId) {
					// Try to get file info from the file list API
					try {
						const fileListUrl = generateUrl('/apps/threedviewer/api/files/list') + '?sort=list'
						const fileListResponse = await axios.get(fileListUrl)
						if (fileListResponse.data && fileListResponse.data.files) {
							const file = fileListResponse.data.files.find(f => f.id === fileId)
							if (file) {
								fullPath = file.path || file.name
								dirPath = file.folder_path || null
								logger.info('ThreeViewer', 'Retrieved file info from API', { fileId, fullPath, dirPath })
							}
						}
					} catch (apiError) {
						logger.warn('ThreeViewer', 'Failed to fetch file info from API, using defaults', apiError)
					}
				}

				// Fallback to default if still no filename
				if (!fullPath) {
					fullPath = 'model.glb'
					logger.warn('ThreeViewer', 'No filename provided, using default', { fileId })
				}

				// Extract directory and filename
				// fullPath might be like "/3d_test/capsule/capsule.obj" or just "model.obj"
				const pathParts = fullPath.split('/').filter(p => p) // Remove empty strings
				const filename = pathParts.pop() || 'model.glb' // Get the actual filename

				// Reconstruct directory path with leading slash if it was present
				if (!dirPath) {
					if (fullPath.startsWith('/')) {
						dirPath = '/' + pathParts.join('/')
					} else {
						dirPath = pathParts.join('/') || 'Models'
					}
				}

				const extension = filename.split('.').pop()?.toLowerCase() || 'glb'

				// Wait for the thumbnail status before the bytes are downloaded: the etag it
				// reports is what the upload is stored under, so it must not be newer than
				// the model the render is made from, and only a status that has arrived
				// guarantees that. It never fails the load; a failed status only skips the
				// capture.
				const thumbnailStatus = props.enableThumbnails
					? await awaitStatusBeforeDownload({ fileId, extension })
					: null

				logger.info('ThreeViewer', 'Loading model', {
					fileId,
					filename,
					fullPath,
					dirPath,
					extension,
					userId: window.OC?.getCurrentUser?.()?.uid || 'admin',
					propsFilename: props.filename,
					propsDir: props.dir,
				})

				if (cancelledLoad === serial) {
					throw new DOMException('Aborted', 'AbortError')
				}
				// Use the model loading composable which has proper progress tracking
				const loadedModel = await modelLoading.loadModelFromFileId(fileId, fullPath, {
					dirPath, // Pass the directory path explicitly
					fileId,
					filename,
					dir: dirPath,
					THREE,
					// KTX2Loader.detectSupport(renderer) needs the live renderer to
					// query GL extensions for compressed-texture support. Without
					// it, KTX2 init throws "Cannot read properties of undefined
					// (reading 'isWebGPURenderer')" on Three.js r182+.
					renderer: renderer.value,
					// Always the gradient, the toolpath's own colouring and the one a
					// background thumbnail draws; setGcodeColorScheme below shows the
					// viewer's choice over it, through the registry a thumbnail reads
					gcodeOptions: { colorMode: 'gradient' },
					plate: chosenPlate?.fileId === fileId ? chosenPlate.plate : null,
				})

				if (loadedModel && loadedModel.object3D) {
					// Update cache stats immediately after model loads (files may have been cached)
					await updateCacheStats()
					// Cancelled once the file was read: it is never shown
					if (cancelledLoad === serial) {
						modelLoading.clearModel()
						throw new DOMException('Aborted', 'AbortError')
					}

					// Store source files for ZIP export
					modelSourceFiles.value = loadedModel.sourceFiles || null

					// Add the loaded model to the scene first
					// A file made for the previous model is not this one's
					viewInAR.dropReady()
					modelRoot.value = markRaw(loadedModel.object3D)
					// A scan's colour by and point size, before a linked view sets them
					const cloud = modelRoot.value.userData?.tdvPointCloud ?? null
					pointCloud.value = cloud ? { colourBy: cloud.colourBy, pointSize: modelRoot.value.material?.size ?? POINT_SIZE.initial, upState: null } : null
					// Turned to its format's up before it is placed; the file's own, once read, turns it
					// again. A scan or a splat (splats/loadSplat.js) can be turned
					const turnable = cloud ?? modelRoot.value.userData?.tdvSplat ?? null
					if (turnable) {
						applyUp(modelRoot.value, turnable.up)
						fileUp.describe(turnable.defaultUp)
					} else {
						fileUp.reset()
					}
					// A note a link marked belonged to the previous model
					noteFocus.end()
					scene.value.add(modelRoot.value)
					metalReflections.apply(modelRoot.value)
					// A splat is drawn by Spark, with this viewer's renderer (splats/sparkHost.js).
					// Another file may be picked, or the viewer closed, while it attaches: a host
					// for a model no longer shown would draw the next splat a second time
					dropSplatHost()
					const shown = modelRoot.value
					const splatMeta = shown.userData?.tdvSplat ?? null
					splat.value = splatMeta ? { upState: null } : null
					if (splatMeta) {
						const { attachSpark } = await import('../splats/sparkHost.js')
						const host = await attachSpark(scene.value, renderer.value)
						if (unmounted || modelRoot.value !== shown || cancelledLoad === serial) {
							host.dispose()
							// Cancelled while it attached: the splat is taken back out
							if (!unmounted && modelRoot.value === shown) {
								scene.value.remove(shown)
								modelRoot.value = null
								splat.value = null
								modelLoading.clearModel()
							}
							throw new DOMException('Aborted', 'AbortError')
						}
						dropSplatHost()
						splatHost = host
					}

					// Apply current G-code color scheme if applicable
					setGcodeColorScheme(props.gcodeColorMode, props.gcodeSingleColor)

					// Center the model horizontally at the origin, but sit on the grid vertically
					// This ensures the model aligns with the grid and rotation feels natural
					// Update matrix world first to account for any rotations/transformations (especially for DAE files)
					modelRoot.value.updateMatrixWorld(true)

					// Calculate bounding box after adding to scene and updating matrix to ensure accurate measurements
					const box = new THREE.Box3().setFromObject(modelRoot.value)
					if (!box.isEmpty()) {
						const center = box.getCenter(new THREE.Vector3())
						const size = box.getSize(new THREE.Vector3())

						// Log bounding box info for debugging (especially for DAE files)
						logger.info('ThreeViewer', 'Model bounding box before positioning', {
							min: { x: box.min.x, y: box.min.y, z: box.min.z },
							max: { x: box.max.x, y: box.max.y, z: box.max.z },
							center: { x: center.x, y: center.y, z: center.z },
							size: { x: size.x, y: size.y, z: size.z },
							extension: filename.split('.').pop(),
						})

						// Move model so:
						// X, Z are centered at 0
						// Y bottom sits at 0 (on top of grid)
						const yOffset = box.min.y

						// Log positioning calculation for debugging
						logger.info('ThreeViewer', 'Positioning calculation', {
							filename,
							extension: filename.split('.').pop(),
							beforePosition: { x: modelRoot.value.position.x, y: modelRoot.value.position.y, z: modelRoot.value.position.z },
							center: { x: center.x, y: center.y, z: center.z },
							boxMin: { x: box.min.x, y: box.min.y, z: box.min.z },
							yOffset,
						})

						modelRoot.value.position.x -= center.x
						modelRoot.value.position.y -= yOffset
						modelRoot.value.position.z -= center.z

						// Update matrix again after repositioning
						modelRoot.value.updateMatrixWorld(true)

						// Verify the positioning worked correctly
						const verifyBox = new THREE.Box3().setFromObject(modelRoot.value)
						if (!verifyBox.isEmpty()) {
							// If the model is still below the grid, force it up
							if (verifyBox.min.y < -0.01) {
								logger.warn('ThreeViewer', 'Model positioned below grid, correcting', {
									filename,
									extension: filename.split('.').pop(),
									actualBottomY: verifyBox.min.y,
									correction: -verifyBox.min.y,
								})
								modelRoot.value.position.y -= verifyBox.min.y
								modelRoot.value.updateMatrixWorld(true)
								// Recalculate after correction
								const correctedBox = new THREE.Box3().setFromObject(modelRoot.value)
								logger.info('ThreeViewer', 'Model bounding box after positioning (corrected)', {
									min: { x: correctedBox.min.x, y: correctedBox.min.y, z: correctedBox.min.z },
									max: { x: correctedBox.max.x, y: correctedBox.max.y, z: correctedBox.max.z },
									expectedBottomY: 0,
									actualBottomY: correctedBox.min.y,
								})
							} else {
								logger.info('ThreeViewer', 'Model bounding box after positioning', {
									min: { x: verifyBox.min.x, y: verifyBox.min.y, z: verifyBox.min.z },
									max: { x: verifyBox.max.x, y: verifyBox.max.y, z: verifyBox.max.z },
									expectedBottomY: 0,
									actualBottomY: verifyBox.min.y,
								})
							}
						}
					}

					// Where the model now sits is where the gizmo's Reset returns it to
					transformGizmo.rememberTransform(modelRoot.value)

					// Fit camera to object (wait for next tick to ensure scene graph is settled)
					await nextTick()

					// Calculate new center for camera target (it will be at y = height/2)
					const newBox = new THREE.Box3().setFromObject(modelRoot.value)
					const newCenter = newBox.getCenter(new THREE.Vector3())
					camera.fitCameraToObject(modelRoot.value, newCenter)

					// A view link (utils/viewLink.js) applies to the first model this page
					// shows, and only once: a retry or the next file frames as usual. Its
					// camera goes on after fitCameraToObject, which would otherwise undo it;
					// the rest waits until the tools it sets have taken this model.
					const linkedView = takeViewFromUrl()
					const cameraFromUrl = linkedView ? applyLinkedCamera(linkedView, newBox) : false

					// Update grid size
					updateGridSize(modelRoot.value)

					// Update clipping plane bounds from the positioned model
					clippingPlane.updateBounds(newBox)

					// Add face labels if enabled
					if (props.showFaceLabels) {
						faceLabels.addFaceLabels(modelRoot.value, scene.value)
					}

					// Initialize exploded view (collects meshes and computes directions); an
					// exploded view stays on, by the same amount, for a model it can explode
					explodedView.init(modelRoot.value)
					// The camera was fitted to the parts together, and spread they can leave
					// the view: fit it again to what is shown, unless a shared link chose the
					// view. Grid and statistics stay those of the assembled model, as when
					// Exploded view is switched on by hand, and a thumbnail makes a fit of its
					// own.
					if (!cameraFromUrl && explodedView.isActive.value && explodedView.factor.value > 0) {
						modelRoot.value.updateMatrixWorld(true)
						camera.fitCameraToObject(modelRoot.value)
					}
					measureCut()

					// Collect G-code layers for the layer slider (none for other formats)
					gcodeLayers.init(modelRoot.value)

					// Keep the render mode the viewer was in for the new model
					clippingPlane.aroundMaterialSwap(() => renderMode.init(modelRoot.value))

					// The Parts panel's tree of this model, if the panel has loaded it
					syncParts()

					// And Wireframe, which the toggle still shows as on; the watcher only
					// sees a change
					if (props.wireframe) {
						setViewerWireframe(modelRoot.value, true)
					}

					if (linkedView) {
						applyLinkedView(linkedView, cameraFromUrl)
					}

					// Initialize animations if present
					if (loadedModel.animations && loadedModel.animations.length > 0) {
						animation.initAnimations(modelRoot.value, loadedModel.animations)
						logger.info('ThreeViewer', 'Animations initialized', {
							count: loadedModel.animations.length,
							clips: loadedModel.animations.map(clip => clip.name || 'unnamed'),
							hasAnimations: animation.hasAnimations.value,
							isPlaying: animation.isPlaying.value,
							hasAnimationsComputed: hasAnimationsComputed.value,
							isAnimationPlayingComputed: isAnimationPlayingComputed.value,
						})
						// Emit event to notify parent that animations are available
						// This helps App.vue update its state
						emit('animations-initialized', {
							hasAnimations: animation.hasAnimations.value,
							isPlaying: animation.isPlaying.value,
							isLooping: animation.isLooping.value,
							clipNames: animation.clipNames.value,
							activeClipIndex: animation.activeClipIndex.value,
						})
					} else {
						logger.info('ThreeViewer', 'No animations found in model')
					}

					// Calculate model statistics. Prefer the authoritative `.size` of
					// the main source file (multi-file loaders use progress.total as
					// a 0..100 percentage, which would mislabel a 20 MB FBX as 0 MB).
					let fileSize = 0
					if (Array.isArray(modelSourceFiles.value) && modelSourceFiles.value.length > 0) {
						const base = (filename || '').split('/').pop()
						const mainFile = modelSourceFiles.value.find(f => f?.name === base) || modelSourceFiles.value[0]
						fileSize = mainFile?.size || 0
					}
					if (!fileSize) {
						// Fall back to progress.total only when it looks like a real byte count
						const progressTotal = modelLoading.progress.value.total || 0
						if (progressTotal > 1000) fileSize = progressTotal
					}
					scadDesign.describe(modelRoot.value, { dir: dirPath, name: filename })
					if (linkedView?.design) {
						applyLinkedDesign(linkedView).catch((error) => logger.warn('ThreeViewer', 'Could not draw the design with a view link\'s settings', error))
					}
					fileUnit.describe(filename, modelRoot.value)
					applySourceUnits(filename, modelRoot.value)
					statsFile = { filename, size: fileSize }
					const stats = modelStatsComposable.analyzeModel(modelRoot.value, filename, fileSize)
					slowModel.watch(stats?.faces ?? 0)

					modelStatsComposable.followPendingTextures(shown, () => modelRoot.value === shown)

					// Check for loading warnings (missing files/textures)
					const missingFiles = loadedModel.missingFiles || []
					const missingTextures = loadedModel.missingTextures || []
					const totalMissing = missingFiles.length + missingTextures.length
					const warnings = []

					if (totalMissing > 0) {
						const missingList = [...missingFiles, ...missingTextures]

						logger.warn('ThreeViewer', 'Model loaded with warnings', {
							missingCount: totalMissing,
							missingFiles: missingList,
						})

						warnings.push(missingFilesToast(missingFiles, missingTextures))
					}
					const problems = problemsToast(reportOf(modelRoot.value).problems)
					if (problems) {
						warnings.push(problems)
					}
					// Named, but more than the viewer fetches: not looked for, so not called missing
					const skipped = skippedFilesToast(loadedModel.skippedFiles)
					if (skipped) {
						warnings.push(skipped)
					}
					const leftOut = leftOutToast(loadedModel.leftOut)
					if (leftOut) {
						warnings.push(leftOut)
					}
					// A sliced 3MF with several plates shows the first until another is picked
					const slicedPlate = modelRoot.value.userData?.slicedPlate ?? null
					if (slicedPlate?.plates.length > 1 && chosenPlate?.fileId !== fileId) {
						warnings.push({
							type: 'info',
							title: t('threedviewer', 'Plate {plate}', { plate: slicedPlate.plate }),
							message: t('threedviewer', 'This file holds several sliced plates. Choose another one in Tools.'),
							timeout: 8000,
						})
					}
					if (variantsOf(modelRoot.value)) {
						warnings.push({
							type: 'info',
							title: t('threedviewer', 'Variants'),
							message: t('threedviewer', 'This model comes in several variants. Choose one in Tools.'),
							timeout: 8000,
						})
					}
					if (scadDesign.state.value) {
						warnings.push({
							type: 'info',
							title: t('threedviewer', 'Customize'),
							message: t('threedviewer', 'This design has settings you can change. Open Tools to try them.'),
							timeout: 8000,
						})
					}
					for (const warning of warnings) {
						emit('push-toast', warning)
					}

					emit('model-loaded', {
						fileId,
						filename,
						pointCloud: cloud ? { ...pointCloudSummary(cloud), ...pointCloud.value } : null,
						splat: splatMeta ? { ...splatSummary(splatMeta), ...splat.value } : null,
						drawing: isFlatDrawing(modelRoot.value),
						sheets: sheetsNotShown(modelRoot.value),
						variants: variantsOf(modelRoot.value),
						toolpath: modelRoot.value.name === 'GCodeToolpath'
							? { features: featuresIn(modelRoot.value), plate: slicedPlate?.plate ?? null, plates: slicedPlate?.plates ?? [] }
							: null,
					})
					logger.info('ThreeViewer', 'Model loaded successfully')

					// Test harness hook
					if (typeof window !== 'undefined') {
						window.__LOAD_COMPLETE = true
					}

					// Update visual scale for measurements/annotations after model loads
					// This ensures measurement/annotation elements are properly sized for the new model
					measurement.updateVisualScale()
					annotation.updateModelScale()

					// Load the model's shared notes. Skipped for the synthetic 'comparison'
					// fileId: the comparison model shares the scene but isn't annotatable.
					if (fileId && fileId !== 'comparison') {
						const share = getPublicShareContext()
						const linkedNote = linkedView?.note ?? null
						// The unit chosen for a file that records none; an answer for a model
						// since replaced is dropped by useFileUnit
						const settingsApi = createFileSettingsApi({ fileId, shareToken: share?.token ?? null })
						download.load(settingsApi)
						fileUnit.load(settingsApi)
							.then((changed) => { if (changed) applyChosenUnit() })
						// Which way is up for a scan or splat; an answer for a model since replaced
						// is dropped. Its notes are drawn once it has turned, through the model as it
						// is then.
						const turned = (cloud || splatMeta)
							? fileUp.load(settingsApi)
								.then((changed) => (changed ? turnModel(fileUp.state.value.up) : undefined))
								.catch((e) => { logger.warn('ThreeViewer', 'Which way is up not applied', e) })
							: null
						sharedNotes.load(createNotesApi({ fileId, shareToken: share?.token ?? null }), { ready: turned })
							.then(() => { if (linkedNote) noteFocus.focusLinked(linkedNote) })
							.catch((e) => {
								logger.warn('ThreeViewer', 'Loading notes failed', e)
							})
					}

					// Capture a thumbnail once per file version (if enabled). It is rendered
					// off-screen with a fixed look, so the viewer's grid, axes and camera are
					// not part of it and need no hiding.
					// The model and the status both belong to this load; the model is not
					// read back from modelRoot, which another load may have replaced by now.
					const model = loadedModel.object3D
					// The thumbnail is of the first plate, whichever is being looked at
					if (!slicedPlate || slicedPlate.plate === slicedPlate.plates[0]) {
						scheduleCapture({
							fileId: Number(fileId),
							extension,
							object3D: model,
							statuses: thumbnailStatus,
							// The dependency cache tells versions apart by date and size only; a cached
							// companion skips the capture rather than freeze an old texture into it
							sourceFiles: loadedModel.sourceFiles,
							// Skip when another model replaced this one in the meantime
							isCurrent: () => modelRoot.value === model,
						})
					}
				} else {
					// Don't fallback to demo scene - let error state handle it
					throw new Error('Model loaded but no object3D returned')
				}
			} catch (error) {
				// Don't log error if it was a user-initiated cancellation
				if (error.name !== 'AbortError') {
					logger.error('ThreeViewer', 'Failed to load model', error)
					// The error box shows a failure the loading composable caught, so App need not
					// repeat it in a toast
					emit('error', error, { shown: modelLoading.showsError(error) })
					// Test harness hook — capture the error message for Playwright assertions
					if (typeof window !== 'undefined') {
						window.__LOAD_ERROR = error?.message || String(error)
					}
					// Don't show demo scene - let error state handle it so user knows file failed
				}
				// Re-throw error so caller knows it failed
				throw error
			} finally {
				if (activeLoad === serial) {
					activeLoad = null
				}
			}
		}

		// Public method: recolor G-code toolpaths in current scene
		const setGcodeColorScheme = (mode = 'single', color = '#ff5722') => {
			try {
				if (!scene.value) return
				const group = scene.value.getObjectByName('GCodeToolpath')
				if (!group) return
				applyGcodeColorScheme(group, mode, color)
			} catch (_) { /* ignore recolor errors */ }
		}

		const createDemoScene = async (fileId = 'demo') => {
			try {
				const demoGroup = new THREE.Group()

				// Load the app logo texture
				const textureLoader = new THREE.TextureLoader()
				const logoPath = imagePath('threedviewer', 'app-color.svg')
				const logoTexture = textureLoader.load(logoPath, undefined, undefined, (error) => {
					logger.warn('ThreeViewer', 'Failed to load app logo, using fallback', error)
				})

				// 1. Center piece - Logo on a plane with depth
				const logoPlaneGeometry = new THREE.PlaneGeometry(2, 2)
				const logoMaterial = new THREE.MeshBasicMaterial({
					map: logoTexture,
					transparent: true,
					side: THREE.DoubleSide,
				})
				const logoPlane = new THREE.Mesh(logoPlaneGeometry, logoMaterial)
				logoPlane.position.set(0, 0.5, 0)
				demoGroup.add(logoPlane)

				// 2. Logo back panel for depth effect
				const backPanelGeometry = new THREE.PlaneGeometry(2.1, 2.1)
				const backPanelMaterial = new THREE.MeshStandardMaterial({
					color: 0x0082c9,
					metalness: 0.3,
					roughness: 0.7,
				})
				const backPanel = new THREE.Mesh(backPanelGeometry, backPanelMaterial)
				backPanel.position.set(0, 0.5, -0.1)
				demoGroup.add(backPanel)

				// 3. Decorative sphere - left
				const sphereGeometry = new THREE.SphereGeometry(0.3, 32, 32)
				const sphereMaterial = new THREE.MeshStandardMaterial({
					color: 0x0082c9,
					metalness: 0.8,
					roughness: 0.2,
				})
				const sphere1 = new THREE.Mesh(sphereGeometry, sphereMaterial)
				sphere1.position.set(-1.3, -0.5, 0.3)
				demoGroup.add(sphere1)

				// 4. Decorative sphere - right
				const sphere2 = new THREE.Mesh(sphereGeometry, sphereMaterial)
				sphere2.position.set(1.3, -0.5, 0.3)
				demoGroup.add(sphere2)

				// 5. Small decorative cubes
				const cubeGeometry = new THREE.BoxGeometry(0.25, 0.25, 0.25)
				const cubeMaterial = new THREE.MeshStandardMaterial({
					color: 0x4ecdc4,
					metalness: 0.5,
					roughness: 0.5,
				})

				const cube1 = new THREE.Mesh(cubeGeometry, cubeMaterial)
				cube1.position.set(-1.5, 0.8, 0.5)
				cube1.rotation.set(0.5, 0.5, 0)
				demoGroup.add(cube1)

				const cube2 = new THREE.Mesh(cubeGeometry, cubeMaterial)
				cube2.position.set(1.5, 0.8, 0.5)
				cube2.rotation.set(0.3, 0.8, 0.2)
				demoGroup.add(cube2)

				// 6. Add demo lights
				const ambientLight = new THREE.AmbientLight(0xffffff, 0.6)
				demoGroup.add(ambientLight)

				const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8)
				directionalLight.position.set(5, 5, 5)
				demoGroup.add(directionalLight)

				const pointLight = new THREE.PointLight(0xffffff, 0.4)
				pointLight.position.set(-3, 3, 3)
				demoGroup.add(pointLight)

				// Add to scene
				modelRoot.value = demoGroup
				scene.value.add(modelRoot.value)
				metalReflections.apply(modelRoot.value)

				// Apply the same positioning logic as regular models
				// Update matrix world first to ensure accurate measurements
				modelRoot.value.updateMatrixWorld(true)

				// Calculate bounding box and position on grid
				const box = new THREE.Box3().setFromObject(modelRoot.value)
				if (!box.isEmpty()) {
					const center = box.getCenter(new THREE.Vector3())
					const size = box.getSize(new THREE.Vector3())

					// Log bounding box info for debugging
					logger.info('ThreeViewer', 'Demo scene bounding box before positioning', {
						min: { x: box.min.x, y: box.min.y, z: box.min.z },
						max: { x: box.max.x, y: box.max.y, z: box.max.z },
						center: { x: center.x, y: center.y, z: center.z },
						size: { x: size.x, y: size.y, z: size.z },
					})

					// Move model so:
					// X, Z are centered at 0
					// Y bottom sits at 0 (on top of grid)
					const yOffset = box.min.y

					modelRoot.value.position.x -= center.x
					modelRoot.value.position.y -= yOffset
					modelRoot.value.position.z -= center.z

					// Update matrix again after repositioning
					modelRoot.value.updateMatrixWorld(true)

					// Verify positioning
					const verifyBox = new THREE.Box3().setFromObject(modelRoot.value)
					if (!verifyBox.isEmpty()) {
						if (verifyBox.min.y < -0.01) {
							// Correct if still below grid
							logger.warn('ThreeViewer', 'Demo scene positioned below grid, correcting', {
								actualBottomY: verifyBox.min.y,
								correction: -verifyBox.min.y,
							})
							modelRoot.value.position.y -= verifyBox.min.y
							modelRoot.value.updateMatrixWorld(true)
							// Recalculate after correction
							const correctedBox = new THREE.Box3().setFromObject(modelRoot.value)
							logger.info('ThreeViewer', 'Demo scene bounding box after positioning (corrected)', {
								min: { x: correctedBox.min.x, y: correctedBox.min.y, z: correctedBox.min.z },
								max: { x: correctedBox.max.x, y: correctedBox.max.y, z: correctedBox.max.z },
								expectedBottomY: 0,
								actualBottomY: correctedBox.min.y,
							})
						} else {
							logger.info('ThreeViewer', 'Demo scene bounding box after positioning', {
								min: { x: verifyBox.min.x, y: verifyBox.min.y, z: verifyBox.min.z },
								max: { x: verifyBox.max.x, y: verifyBox.max.y, z: verifyBox.max.z },
								expectedBottomY: 0,
								actualBottomY: verifyBox.min.y,
							})
						}
					}
				}

				// Fit camera
				await nextTick()
				const newBox = new THREE.Box3().setFromObject(modelRoot.value)
				const newCenter = newBox.getCenter(new THREE.Vector3())
				camera.fitCameraToObject(modelRoot.value, newCenter)
				updateGridSize(modelRoot.value)

				// Analyze demo model for stats. It has no real size; read as before, a
				// millimetre per unit.
				fileUnit.reset()
				fileUp.reset()
				pointCloud.value = null
				applySourceUnits(null, null)
				modelStatsComposable.analyzeModel(modelRoot.value, 'demo-scene.glb', 0)

				emit('model-loaded', { fileId, filename: 'Demo Scene' })
				logger.info('ThreeViewer', 'Demo scene created with app logo')
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to create demo scene', error)
				emit('error', error)
			}
		}

		/**
		 * Dynamically update grid size based on model dimensions
		 * @param {THREE.Object3D} obj - 3D object to fit grid to
		 */
		const updateGridSize = (obj) => {
			if (!scene.value || !obj) {
				return
			}

			try {
				const box = new THREE.Box3().setFromObject(obj)

				// Validate bounding box
				if (box.isEmpty()) {
					logger.warn('ThreeViewer', 'Cannot update grid: model bounding box is empty')
					return
				}

				const size = box.getSize(new THREE.Vector3())
				const maxDim = Math.max(size.x, size.y, size.z)

				// Dynamic grid sizing based on model size
				// Check if user has customized the grid size (default is 10)
				// If customized, respect the user setting instead of auto-sizing
				const userGridSize = VIEWER_CONFIG.grid?.defaultSize || 10
				const isUserCustomized = userGridSize !== 10

				let gridSize, divisions

				if (isUserCustomized) {
					gridSize = userGridSize
					divisions = userGridSize // 1 unit per cell
					logger.info('ThreeViewer', 'Using custom grid size', { gridSize })
				} else if (maxDim < 5) {
					gridSize = 10
					divisions = 10
				} else if (maxDim < 20) {
					gridSize = 20
					divisions = 20
				} else if (maxDim < 100) {
					gridSize = 100
					divisions = 25
				} else if (maxDim < 500) {
					gridSize = Math.ceil(maxDim * 1.5) // 1.5x model size
					divisions = 50
				} else {
					gridSize = Math.ceil(maxDim * 2) // 2x model size for very large models
					divisions = 100
				}

				// Rebuilt at the model's scale, at the origin
				putGrid(gridSize, divisions)
				if (isFlatDrawing(obj)) {
					// Graph paper behind a drawing: a floor would be seen through its lower half
					grid.value.rotation.x = Math.PI / 2
					grid.value.position.set(0, box.getCenter(new THREE.Vector3()).y, box.min.z - maxDim * 1e-3)
				}

				// Axes a quarter of the model, minimum 5
				const axesSize = Math.max(maxDim * 0.25, 5)
				putAxes(axesSize)

				logger.info('ThreeViewer', 'Grid and axes updated', {
					gridSize,
					divisions,
					maxDim,
					axesSize,
				})
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to update grid size', error)
			}
		}

		/** Markers and labels keep to their size on the screen, and labels face the camera. */
		const updateBillboards = () => {
			if (!scene.value || !camera.camera.value || !renderer.value) return
			readyMarkers(scene.value, { camera: camera.camera.value, controls: camera.controls.value, renderer: renderer.value })
		}

		// Animation loop with FPS throttling
		let lastFrameTime = 0
		const frameStep = createFrameStep()
		const idleDrawing = createIdleDrawing()
		/** Whether something moves that neither the camera nor anyone's hand on the page tells. */
		const somethingMoves = () => renderer.value.xr.isPresenting
			|| isLoading.value
			|| Boolean(animation.mixer.value && animation.isPlaying.value)
			|| Boolean(comparison.comparisonMixer.value)
			|| camera.autoRotate.value
			|| walk.moving()
			|| Boolean(splatHost?.busy)
			// A frame left out on purpose would read as a slow one
			|| slowModel.measuring()
			// The frame rate shown would stay the one from before
			|| performance.counting()
		const animate = (time) => {
			// Asked for by a load or a session that ended after the viewer was closed
			if (unmounted) {
				return
			}

			// In a WebXR session the renderer drives the loop via setAnimationLoop;
			// outside XR we self-schedule with rAF.
			if (!renderer.value?.xr?.isPresenting) {
				animationFrameId.value = requestAnimationFrame(animate)
			}

			// Handle initial call or missing time argument
			if (!time) {
				time = window.performance.now()
			}

			// Only proceed if camera and renderer are properly initialized
			if (!camera.camera.value || !camera.controls.value || !renderer.value || !scene.value) {
				return
			}

			// A picture standing still is drawn a few times a second
			if (idleDrawing.skips(time, somethingMoves())) {
				frameStep(time)
				performance.restartFrameCount()
				return
			}

			// FPS Throttling logic — bypassed in XR (headset enforces its own cadence)
			// Get target FPS from performance settings (respects user "Max Frame Rate")
			const targetFPS = performance.targetFrameRate.value || 60
			const interval = 1000 / targetFPS
			const delta = time - lastFrameTime

			if (!renderer.value.xr.isPresenting && delta < interval) {
				return
			}

			// Adjust for timer drift
			// If delta is huge (e.g. tab switch), just reset
			if (delta > 2000) {
				lastFrameTime = time
			} else {
				lastFrameTime = time - (delta % interval)
			}

			// What the models' animations move on by; taken while paused too, so a pause is not one jump
			const step = frameStep(time)

			// Skip rendering if paused (e.g., during comparison model initialization)
			if (renderPaused.value) {
				return
			}

			walk.frame(step)
			// Update controls
			camera.updateControls()

			// The earlier version's ghost stays on the open model when that is moved
			comparison.syncOverlay(modelRoot.value)
			// Print check's overlays follow their parts, and a moved model is measured again
			printCheck.value?.onFrame()
			// Annotations and measurements stay on the model when it is moved, turned or scaled
			annotation.follow()
			measurement.follow()
			// Compare's change colours are shown only while their part is
			versionChanges.value?.sync()

			// Update animation mixer if animations are active
			if (animation.mixer.value && animation.isPlaying.value) {
				animation.update(step)
			}

			// Update comparison model animations if mixer exists
			// Check mixer directly instead of animations array, as mixer is what needs updating
			if (comparison.comparisonMixer.value) {
				comparison.updateComparisonAnimations(step)
			}

			// Update billboard text labels to face camera
			updateBillboards()

			// Render scene
			camera.render(renderer.value, scene.value)
			idleDrawing.drew(time, camera.camera.value)

			// Render face labels
			faceLabels.renderLabels(scene.value, camera.camera.value)

			// Update performance metrics after rendering (throttled)
			if (performance && typeof performance.updatePerformanceMetrics === 'function') {
				performance.updatePerformanceMetrics(renderer.value, scene.value)
			}
			slowModel.onFrame(time)
		}

		const canvasPress = createCanvasPress()
		// Marks the corner or edge a click would measure from
		let snapHover = null

		// eslint-disable-next-line no-unused-vars -- Kept for potential future use (event listener setup logic)
		const setupEventListeners = () => {
			window.addEventListener('resize', onWindowResize)

			// Setup ResizeObserver to handle container size changes (e.g. sidebar toggle)
			if (container.value && typeof ResizeObserver !== 'undefined') {
				const resizeObserver = new ResizeObserver((entries) => {
					// Debounce resize to prevent excessive updates
					requestAnimationFrame(() => {
						onWindowResize()
					})
				})
				resizeObserver.observe(container.value)

				// Store observer for cleanup
				container.value._resizeObserver = resizeObserver
			}

			// Add click handler for measurement and annotation
			if (renderer.value && renderer.value.domElement) {
				renderer.value.domElement.addEventListener('click', onCanvasClick)
				renderer.value.domElement.addEventListener('pointerdown', onCanvasPointerDown)
				renderer.value.domElement.addEventListener('pointermove', canvasPress.move)
				snapHover = createSnapHover({
					canvas: renderer.value.domElement,
					preview: (event) => measurement.previewSnap(event, camera.camera.value),
					clear: measurement.clearSnapPreview,
					blocked: () => !measurement.isActive.value || noteFocus.placementHeld.value || isPickingMesh.value,
				})
			}
		}

		// A recording sizes the renderer for the video and puts it back when it ends: a resize
		// in between waits for that, then happens once
		let resizeWhileRecording = false
		const onWindowResize = () => {
			if (!container.value) {
				return
			}
			if (turntable.isRecording.value) {
				resizeWhileRecording = true
				return
			}
			const width = container.value.clientWidth
			const height = container.value.clientHeight

			camera.onWindowResize(width, height, props.isMobile)

			// Update renderer size
			// We allow setSize to update the style to keep DOM and internal size in sync
			renderer.value.setSize(width, height)

			// Resize label renderer
			faceLabels.onWindowResize(width, height)

			logger.info('ThreeViewer', 'Window resized', {
				width,
				height,
				pixelRatio: renderer.value.getPixelRatio(),
			})
		}

		const onCanvasClick = (event) => {
			const dragged = canvasPress.endedDrag(event)

			// While Print check asks for a face to lay the model on, the click is for it alone
			if (printCheck.value?.layAt(event, camera.camera.value)) {
				return
			}

			// Turning the model places no note or measuring point, and picks nothing
			if (dragged) {
				return
			}

			// Handle stats mesh-pick mode (one-shot)
			if (isPickingMesh.value) {
				handleMeshPickClick(event)
				return
			}

			// Handle measurement and annotation clicks
			noteFocus.onModelClick(event, camera.camera.value, canvasPress.byTouch())

			// A click on a part chooses it in the Parts panel, while the panel's list is on
			// screen and no tool is using clicks
			if (partsApi.value && partsApi.value.active
				&& !measurement.isActive.value && !annotation.isActive.value
				&& !transformGizmo.isActive.value && !comparison.comparisonMode.value) {
				partsApi.value.handleClick(event, camera.camera.value)
			}
		}

		const onCanvasPointerDown = (event) => {
			canvasPress.down(event)
			partsApi.value?.notePointerDown(event)
			printCheck.value?.notePointerDown(event)
		}

		/**
		 * One-shot pick of a mesh in the viewport to focus the stats panel.
		 * Raycasts against visible model meshes (excludes helpers/gizmos), then
		 * surfaces the hit mesh UUID to the model-stats composable.
		 *
		 * @param {MouseEvent} event - Canvas click event
		 */
		const handleMeshPickClick = (event) => {
			try {
				if (!camera.camera?.value || !renderer.value || !modelRoot.value) {
					isPickingMesh.value = false
					return
				}
				const rect = renderer.value.domElement.getBoundingClientRect()
				const ndc = new THREE.Vector2(
					((event.clientX - rect.left) / rect.width) * 2 - 1,
					-((event.clientY - rect.top) / rect.height) * 2 + 1,
				)
				const raycaster = new THREE.Raycaster()
				raycaster.setFromCamera(ndc, camera.camera.value)
				const targets = []
				modelRoot.value.traverse((child) => {
					if (child.isMesh && child.visible) {
						const n = child.name || ''
						if (n === 'TransformControlsPlane' || n.startsWith('__helper')) return
						targets.push(child)
					}
				})
				// The first part drawn: past what the cross-section cuts away
				const hit = firstDrawn(raycaster.intersectObjects(targets, true))
				if (hit?.object?.uuid) {
					modelStatsComposable.selectMesh(hit.object.uuid)
					logger.info('ThreeViewer', 'Mesh picked for stats focus', { uuid: hit.object.uuid, name: hit.object.name })
				} else {
					logger.info('ThreeViewer', 'No mesh hit under pick click')
				}
			} catch (err) {
				logger.error('ThreeViewer', 'Mesh pick failed', err)
			} finally {
				isPickingMesh.value = false
			}
		}

		const toggleStatsMeshPick = () => {
			isPickingMesh.value = !isPickingMesh.value
		}

		// Its row is a toggle: pressed again, it shows all the meshes
		const selectStatsMesh = (uuid) => {
			modelStatsComposable.selectMesh(modelStatsComposable.selectedMeshUuid.value === uuid ? null : uuid)
		}

		const clearStatsMeshSelection = () => {
			modelStatsComposable.selectMesh(null)
		}

		const setStatsUnit = (unit) => {
			modelStatsComposable.setUnit(unit)
		}

		/**
		 * Copy the current measurement report (bbox, surface area, volume,
		 * watertightness, per-mesh breakdown) to the clipboard.
		 */
		const copyMeasurementReport = async () => {
			const text = modelStatsComposable.buildMeasurementReport()
			// Written as t('threedviewer', …) so scripts/check-i18n.mjs finds the strings
			const t = (app, text) => (typeof window !== 'undefined' && window.t) ? window.t(app, text) : text
			if (!text) {
				emit('push-toast', { type: 'error', title: t('threedviewer', 'No measurements to copy') })
				return
			}
			try {
				await copyText(text)
				emit('push-toast', {
					type: 'success',
					title: t('threedviewer', 'Measurements copied'),
					message: t('threedviewer', 'Report placed on clipboard.'),
				})
			} catch (err) {
				logger.error('ThreeViewer', 'Failed to copy measurement report', err)
				emit('push-toast', { type: 'error', title: t('threedviewer', 'Copy failed') })
			}
		}

		// Comparison methods
		const toggleOriginalModel = () => {
			if (modelRoot.value) {
				comparison.toggleOriginalModel(modelRoot.value)
			}
		}

		const toggleComparisonModel = () => {
			comparison.toggleComparisonModel()
		}

		// Loading methods
		// Cancel shows while the viewer is still getting ready, before a load has a download
		// to abort. Each load has a number, and a cancel is kept for the load it was pressed
		// during, or, while the viewer is getting ready, for the load it is about to start;
		// that load stops where it is, and a load started after it (Retry) is not touched
		const cancelLoad = () => {
			aborting.value = true
			cancelledLoad = activeLoad ?? (initializing.value ? loadSerial + 1 : null)
			modelLoading.cancelLoad()
			// Reset aborting state after a short delay
			setTimeout(() => {
				aborting.value = false
			}, 500)
		}

		const retryLoad = async () => {
			// Retry asks for the model: a cancel still waiting for a load is not for this one
			cancelledLoad = null
			try {
				await modelLoading.retryLoad(() => loadModel(props.fileId))
			} catch (error) {
				logger.error('ThreeViewer', 'Retry failed', error)
			}
		}

		const clearError = () => {
			modelLoading.clearError()
		}

		// Utility methods
		const getStageText = (stage) => {
			return modelLoading.getStageText(stage)
		}

		const formatFileSize = (bytes) => {
			return modelLoading.formatFileSize(bytes)
		}

		// Camera control methods
		const fitToView = () => {
			if (modelRoot.value) {
				camera.fitToView(modelRoot.value)
			}
		}

		const resetView = () => {
			camera.resetView()
		}

		// The model the Parts panel's tree was made for
		let partsRoot = null

		/**
		 * Give the Parts panel the model now open, once. A scan or a splat has no parts, and
		 * a toolpath has its layer slider.
		 */
		const syncParts = () => {
			const api = partsApi.value
			const root = modelRoot.value
			if (!api || !root || partsRoot === root || pointCloud.value || splat.value || root.name === 'GCodeToolpath') {
				return
			}
			partsRoot = root
			api.init(root, scene.value)
		}

		// The panel's chunk on its way, for a view link waiting on it
		let partsLoaded = null
		const loadParts = () => {
			if (!partsLoaded) {
				partsLoaded = importParts().finally(() => { partsLoaded = null })
			}
			return partsLoaded
		}
		const importParts = async () => {
			if (partsApi.value) {
				return
			}
			try {
				const { usePartsTree } = await import('../composables/usePartsTree.js')
				if (unmounted) {
					return
				}
				partsApi.value = usePartsTree({
					// What the panel needs of the viewer: the camera, to move it to a part, and
					// the model's own file, to read an IFC element's properties from
					camera: () => ({ camera: camera.camera.value, controls: camera.controls.value }),
					animateCamera: animateCameraToPosition,
					sourceFile: () => {
						const files = modelSourceFiles.value || []
						return files.find((candidate) => /\.ifc$/i.test(candidate.name)) ?? files[0] ?? null
					},
				})
				emit('parts-ready', partsApi.value)
				syncParts()
			} catch (error) {
				logger.warn('ThreeViewer', 'Could not load the parts panel', error)
			}
		}

		/**
		 * Put the camera where a view link says, in the projection it names. The link holds
		 * it relative to the model (an older `cam=` link, in this viewer's scene). Skipped
		 * when it no longer frames the model, which then keeps the usual framing.
		 *
		 * @param {object} view - a ViewState
		 * @param {object} box - THREE.Box3 of the model as placed
		 * @return {boolean} whether the camera was set
		 */
		const applyLinkedCamera = (view, box) => {
			if (!view.camera || !camera.camera?.value || !camera.controls?.value || !modelRoot.value) return false
			const linked = view.camera
			const { position, target } = view.inScene ? linked : cameraToScene(linked, modelRoot.value)
			if (!isUsableCamera(position, target, box)) return false
			// Projection first: switching it afterwards would recompute the zoom
			if ((linked.projection === 'orthographic') !== !!camera.camera.value.isOrthographicCamera) {
				camera.toggleCameraProjection()
			}
			const [px, py, pz] = position
			const [tx, ty, tz] = target
			const applied = applyCameraState(camera.camera.value, camera.controls.value, {
				position: { x: px, y: py, z: pz },
				target: { x: tx, y: ty, z: tz },
				zoom: linked.zoom,
			})
			if (!applied) return false
			// The fit set the clipping range for its own distance, as fitCameraToObject does
			const distance = camera.camera.value.position.distanceTo(camera.controls.value.target)
			if (distance > 0 && !camera.camera.value.isOrthographicCamera) {
				camera.camera.value.near = distance / 100
				camera.camera.value.far = distance * 100
				camera.camera.value.updateProjectionMatrix()
			}
			logger.info('ThreeViewer', 'Camera set from a view link')
			return true
		}

		/**
		 * Apply the rest of a view link: shading, lighting, the cut and the exploded view.
		 * Wireframe and Edges are the app's to set, so they travel in `view-applied` with the rest; the
		 * app mirrors all of it for the tools panel without saving any as a preference.
		 *
		 * @param {object} view - a ViewState
		 * @param {boolean} cameraFromUrl - whether the link's camera was used
		 */
		const applyLinkedView = (view, cameraFromUrl) => {
			// A link is a view of whatever the file is now: a scan, splat or drawing has no
			// shading or wireframe, and a splat no cut or parts (utils/offTools.js)
			const unshaded = Boolean(pointCloud.value || splat.value) || isFlatDrawing(modelRoot.value)
			if (view.renderMode && !unshaded) setRenderMode(view.renderMode)
			if (view.variant !== undefined) selectVariant(view.variant)
			if (view.lighting) lightingPresets.applyPreset(view.lighting)
			if (view.clipping && !splat.value) {
				clippingPlane.setMode(view.clipping.mode)
				if (view.clipping.mode === 'box') {
					for (const [face, value] of Object.entries(view.clipping.offsets)) clippingPlane.setBoxOffset(face, value)
				} else {
					clippingPlane.setAxis(view.clipping.axis)
					clippingPlane.setPosition(view.clipping.position)
					if (clippingPlane.flipped.value !== view.clipping.flipped) clippingPlane.toggleFlip()
				}
				if (!clippingPlane.isActive.value) clippingPlane.toggle()
			}
			if (view.exploded !== undefined && explodedView.hasMeshes.value && !splat.value) {
				if (!explodedView.isActive.value) explodedView.toggle()
				explodedView.setFactor(view.exploded)
				// Spread parts can leave a view fitted to them together
				if (!cameraFromUrl) camera.fitCameraToObject(modelRoot.value)
			}
			if (view.colourBy && pointCloud.value) setColourBy(view.colourBy)
			if (view.pointSize !== undefined && pointCloud.value) setPointSize(view.pointSize)
			// The parts chosen once the hidden ones are, so no hide covers a choice
			const hiding = view.parts ? applyLinkedParts(view.parts, { announce: true }) : null
			if (view.chosen) {
				Promise.resolve(hiding).then(() => applyLinkedChoice(view.chosen))
					.catch((error) => logger.warn('ThreeViewer', 'Could not choose the parts in a view link', error))
			}
			if (view.comparison) {
				openLinkedComparison(view)?.catch((error) => logger.warn('ThreeViewer', 'Could not open the comparison in a view link', error))
			}
			emit('view-applied', {
				wireframe: unshaded ? undefined : view.wireframe,
				edges: unshaded ? undefined : view.edges,
				projection: camera.camera?.value?.isOrthographicCamera ? 'orthographic' : 'perspective',
			})
		}

		/**
		 * Hide what a view link or a bookmark hides, through the Parts panel, which is
		 * loaded for it: its rows then say what is hidden, and Show all brings it back. A
		 * scan, a splat and a toolpath have no parts.
		 *
		 * @param {{count: number, runs: number[]}} shown - Which parts are drawn (utils/partsInView.js)
		 * @param {object} [options] - How
		 * @param {boolean} [options.announce] - Say so in a toast, for someone who opened a link
		 * @return {Promise<?boolean>} Whether anything was hidden; null when nothing could be
		 */
		const applyLinkedParts = async (shown, { announce = false } = {}) => {
			const root = modelRoot.value
			if (!root || pointCloud.value || splat.value || root.name === 'GCodeToolpath') return null
			await loadParts()
			if (modelRoot.value !== root || !partsApi.value) return null
			const changed = await partsApi.value.applyParts(shown)
			if (changed === null) {
				logger.info('ThreeViewer', 'A view\'s hidden parts were not applied: the model has other parts than it was made for')
			}
			if (changed && announce) {
				emit('push-toast', {
					type: 'info',
					title: t('threedviewer', 'Some parts are hidden in this view'),
					message: t('threedviewer', 'Parts, in the tools panel, lists them and can show them all again.'),
					timeout: 7000,
				})
			}
			return changed
		}

		/**
		 * Choose the parts a view link chose, through the Parts panel, which is loaded for it:
		 * their rows chosen and opened up to, and the parts tinted.
		 *
		 * @param {{count: number, rows: number[][]}} chosen - The rows chosen (utils/partsInView.js)
		 * @return {Promise<?boolean>} Whether anything was chosen; null when nothing could be
		 */
		const applyLinkedChoice = async (chosen) => {
			const root = modelRoot.value
			if (!root || pointCloud.value || splat.value || root.name === 'GCodeToolpath') {
				return null
			}
			await loadParts()
			if (modelRoot.value !== root || !partsApi.value) {
				return null
			}
			return partsApi.value.applyChosen(chosen)
		}

		/**
		 * The view this viewer is showing, as a link records it.
		 *
		 * @param {{position: number[], target: number[], zoom: (number|undefined), projection: (string|undefined)}|null} [at] -
		 *   another camera place, in this viewer's scene (a bookmark's); the current camera's by default
		 * @return {object|null} a ViewState (utils/viewLink.js), null before a model is shown
		 */
		const getViewState = (at = null) => captureViewState({
			camera: at && camera.camera?.value
				? {
					position: new THREE.Vector3(...at.position),
					zoom: at.zoom ?? camera.camera.value.zoom,
					isOrthographicCamera: at.projection ? at.projection === 'orthographic' : camera.camera.value.isOrthographicCamera,
				}
				: camera.camera?.value,
			controls: at ? { target: new THREE.Vector3(...at.target) } : camera.controls?.value,
			model: modelRoot.value,
			renderMode: renderMode.mode.value,
			wireframe: props.wireframe,
			edges: props.edges,
			lightingPreset: lightingPresets.currentPreset.value,
			variant: variantsOf(modelRoot.value)?.shown,
			clipping: {
				isActive: clippingPlane.isActive.value,
				mode: clippingPlane.mode.value,
				axis: clippingPlane.axis.value,
				position: clippingPlane.position.value,
				flipped: clippingPlane.flipped.value,
				boxOffsets: clippingPlane.boxOffsets.value,
			},
			exploded: { isActive: explodedView.isActive.value, factor: explodedView.factor.value },
			highlightedNoteId: highlightedNoteId.value,
			pointCloud: pointCloud.value,
			parts: partsApi.value?.captureParts?.() ?? null,
			chosen: partsApi.value?.captureChosen?.() ?? null,
			comparison: linkedComparisonNow(),
			design: scadDesign.changes(),
		})

		/**
		 * @param {object} meta - A splat's userData.tdvSplat
		 * @return {object} What the tools panel shows of it
		 */
		const splatSummary = (meta) => ({
			format: meta.format,
			count: meta.count,
			total: meta.total,
			defaultUp: meta.defaultUp,
			up: meta.up,
		})

		/**
		 * @param {object} cloud - A scan's userData.tdvPointCloud
		 * @return {object} What the tools panel shows of it: everything but the points
		 */
		const pointCloudSummary = (cloud) => ({
			format: cloud.format,
			count: cloud.count,
			total: cloud.total,
			attributes: { ...cloud.attributes },
			unit: cloud.unit,
			defaultUp: cloud.defaultUp,
			up: cloud.up,
		})

		/**
		 * Colour a scan by one of its attributes (pointclouds/colourBy.js). The cloud's
		 * module came with the scan's loader, so this import costs nothing more.
		 *
		 * @param {string} mode - One of COLOUR_BY
		 * @return {Promise<boolean>} Whether it changed; false for what the scan doesn't record
		 */
		const setColourBy = async (mode) => {
			const root = modelRoot.value
			if (!pointCloud.value || !root?.isPoints) {
				return false
			}
			const { setColourBy: recolour } = await import('../pointclouds/buildPointCloud.js')
			if (!recolour(root, mode)) {
				return false
			}
			pointCloud.value = { ...pointCloud.value, colourBy: mode }
			emit('point-cloud-changed', pointCloud.value)
			return true
		}

		/**
		 * Turn the scan or splat so `up` points up, put it back on the grid, and fit everything that
		 * followed its shape to it again: the gizmo's Reset, the camera, the grid, the cut's
		 * bounds, height colours and the statistics.
		 *
		 * @param {string} up - One of UPS
		 */
		const turnModel = async (up) => {
			const root = modelRoot.value
			const meta = root?.userData?.tdvPointCloud ?? root?.userData?.tdvSplat
			if (!meta || !UPS.includes(up) || meta.up === up) {
				return
			}
			applyUp(root, up)
			meta.up = up
			root.position.set(0, 0, 0)
			root.updateMatrixWorld(true)
			const box = new THREE.Box3().setFromObject(root)
			const centre = box.getCenter(new THREE.Vector3())
			root.position.set(-centre.x, -box.min.y, -centre.z)
			root.updateMatrixWorld(true)
			transformGizmo.rememberTransform(root)
			const placed = new THREE.Box3().setFromObject(root)
			camera.fitCameraToObject(root, placed.getCenter(new THREE.Vector3()))
			updateGridSize(root)
			clippingPlane.updateBounds(placed)
			if (meta.colourBy === 'height') {
				const { setColourBy: recolour } = await import('../pointclouds/buildPointCloud.js')
				recolour(root, 'height')
			}
			modelStatsComposable.analyzeModel(root, statsFile.filename, statsFile.size)
			await turnComparedScan(up)
		}

		/**
		 * Choose which way is up for the file, for everyone: the scan or splat turns at once,
		 * and back if the save is refused.
		 *
		 * @param {string} up - One of UPS
		 */
		const setUp = async (up) => {
			if (!(pointCloud.value || splat.value) || !UPS.includes(up)) {
				return
			}
			await turnModel(up)
			await fileUp.set(up)
			await turnModel(fileUp.state.value?.up ?? up)
		}

		// The panel shows which way is up, and whether it may be changed
		watch(() => fileUp.state.value, (upState) => {
			if (pointCloud.value) {
				pointCloud.value = { ...pointCloud.value, upState }
				emit('point-cloud-changed', pointCloud.value)
			}
			if (splat.value) {
				splat.value = { ...splat.value, upState }
				emit('splat-changed', splat.value)
			}
		})

		/**
		 * @param {number} px - A scan's point size, clamped to POINT_SIZE
		 * @return {Promise<?number>} The size set, or null for a mesh
		 */
		const setPointSize = async (px) => {
			const root = modelRoot.value
			if (!pointCloud.value || !root?.isPoints) {
				return null
			}
			const { setPointSize: resize } = await import('../pointclouds/buildPointCloud.js')
			const size = resize(root, px)
			pointCloud.value = { ...pointCloud.value, pointSize: size }
			emit('point-cloud-changed', pointCloud.value)
			return size
		}

		/**
		 * A link to this file in the full viewer that reopens it as it is shown now. It is
		 * the file's own address, so Nextcloud's access rules decide who can open it.
		 * Null before a model is shown.
		 *
		 * @return {string|null}
		 */
		const getShareableViewLink = () => viewLinkFor(getViewState())

		/**
		 * A link to this file in the full viewer showing `view`.
		 *
		 * @param {object|null} view - a ViewState
		 * @return {string|null} null without a view or a file
		 */
		const viewLinkFor = (view) => {
			if (!view || props.fileId === null || props.fileId === undefined) return null
			const base = window.location.origin + generateUrl('/apps/threedviewer/f/{fileId}', { fileId: props.fileId })
			return buildViewUrl(base, view)
		}

		/**
		 * Whether a note is shared and saved, so a link can name it: a private note's id
		 * is not one anyone else can open, an unsaved one has none yet, and one somebody has
		 * deleted has none any more.
		 *
		 * @param {object} note - an annotation
		 * @return {boolean}
		 */
		const isSharedNote = (note) => Number.isSafeInteger(note?.meta?.noteId) && note.meta.noteId > 0 && note.meta.saveState !== 'gone'

		// Whether a note has a thread to show: a saved note that is resolved or has replies, or
		// any saved note to someone who may reply to it
		const hasThread = (note) => isSharedNote(note) && (notesCanEdit.value || isResolved(note) || (note.meta?.replies?.length ?? 0) > 0)

		// What each choice of the notes list's filter would show, in the list it is over
		const annotationCounts = computed(() => countByState(annotation.annotations.value))
		const measurementCounts = computed(() => countByState(measurement.measurements.value))
		const noteMatches = (note) => matchesFilter(note, noteFilter.value)

		// A note nobody can change shows its text with the people it mentions by name
		const annotationFieldValue = (note) => (canChangeNote(note) ? note.text : expandMentions(note.text, note.meta?.mentions))

		/**
		 * Copy a link to the view as it is now, pointing at one note.
		 *
		 * @param {object} note - an annotation with a shared note behind it
		 */
		const copyNoteLink = async (note) => {
			// Written as t('threedviewer', …) so scripts/check-i18n.mjs finds the strings
			const t = (app, text) => (typeof window !== 'undefined' && window.t) ? window.t(app, text) : text
			const view = getViewState()
			const link = view && viewLinkFor({ ...view, note: note.meta.noteId })
			try {
				if (!link) throw new Error('No view to link to')
				await copyText(link)
				emit('push-toast', { type: 'success', title: t('threedviewer', 'Link copied'), message: t('threedviewer', 'The link opens the model here, with this note highlighted.'), timeout: 4000 })
			} catch (err) {
				logger.error('ThreeViewer', 'Failed to copy a note link', err)
				emit('push-toast', { type: 'error', title: t('threedviewer', 'Copy failed') })
			}
		}

		// Advanced feature methods
		const toggleMeasurementMode = () => {
			// The person's own choice of tool, which a note link's hold on clicks ends with
			noteFocus.end()
			// If turning measurement ON, turn annotation OFF
			if (!measurement.isActive.value) {
				if (annotation.isActive.value) {
					annotation.toggleAnnotation()
				}
			}
			measurement.toggleMeasurement()
		}

		const handleUnitChange = (event) => {
			// Get the selected unit from the event target to ensure we have the correct value
			const selectedUnit = event?.target?.value || currentUnitModel.value
			console.log('[ThreeViewer] handleUnitChange', {
				selectedUnit,
				currentUnitModelValue: currentUnitModel.value,
				eventTargetValue: event?.target?.value,
			})
			measurement.setUnit(selectedUnit)
		}

		const mayDeleteNote = (item) => {
			const question = deletionQuestion(item, getCurrentUser()?.uid)
			return !question || window.confirm(question)
		}

		const deleteMeasurement = (item) => {
			if (mayDeleteNote(item)) measurement.deleteMeasurement(item.id)
		}

		const closeMeasurementPanel = () => toggleMeasurementMode()
		const closeAnnotationPanel = () => toggleAnnotationMode()

		const toggleAnnotationMode = () => {
			noteFocus.end()
		// If turning annotation ON, turn measurement OFF
			if (!annotation.isActive.value) {
				if (measurement.isActive.value) {
					measurement.toggleMeasurement()
				}
			}
			annotation.toggleAnnotation()
		}

		/*
		 * Tell the parent what these modes are, rather than telling it to toggle them.
		 *
		 * The modes live in the composables here; `App.vue` keeps a copy because the tools
		 * panel's rows are drawn from it. Every path that changed a mode had to remember to
		 * announce it — the tools panel, each panel's close button, the transform gizmo,
		 * which turns both off when it claims the pointer, and comparison mode, which turns
		 * itself back off if the file picker is cancelled. What they announced was a request
		 * to toggle, which is a different thing from what had happened: a parent that acted
		 * on it flipped its copy a second time, and one that did not listen at all left the
		 * copy behind. Both happened. One watcher per mode says what is true.
		 */
		watch(() => measurement.isActive.value, (active) => emit('measurement-active', active))
		watch(() => annotation.isActive.value, (active) => emit('annotation-active', active))
		watch(() => comparison.comparisonMode.value, (active) => emit('comparison-active', active))
		// A model compared can bring companions of its own into the cache
		watch(() => comparison.comparisonModel.value, (model) => {
			if (model) {
				updateCacheStats()
			}
		})
		// A drawing slides and is never tilted, but for a model beside it that has to be turned
		watch(() => comparison.comparisonModel.value, (compared) => camera.steerBeside(compared))
		const slidesOnly = computed(() => {
			const compared = comparison.comparisonModel.value
			return isFlatDrawing(modelRoot.value) && (!compared || isFlatDrawing(compared))
		})
		// Leaving Compare puts the open model back where it stood, and the camera with it: Compare
		// moved both to show two models. At once, before a design drawn again replaces the model
		let cameraBeforeCompare = null
		const rememberCamera = () => {
			const view = camera.camera.value
			const controls = camera.controls.value
			cameraBeforeCompare = view && controls
				? { root: toRaw(modelRoot.value), orthographic: Boolean(view.isOrthographicCamera), position: view.position.clone(), target: controls.target.clone(), zoom: view.zoom, putClippingBack: rememberClipping([camera.perspectiveCamera.value, camera.orthographicCamera.value]) }
				: null
		}
		watch(() => comparison.comparisonMode.value, (comparing) => {
			const before = cameraBeforeCompare
			if (comparing || !before) {
				return
			}
			cameraBeforeCompare = null
			const view = camera.camera.value
			if (before.root === toRaw(modelRoot.value) && view) {
				before.putClippingBack()
				// The zoom is the projection's own, which may have been switched meanwhile
				const zoom = before.orthographic === Boolean(view.isOrthographicCamera) ? before.zoom : view.zoom
				applyCameraState(view, camera.controls.value, { ...before, zoom })
			}
		}, { flush: 'sync' })

		const printCheckActive = computed(() => printCheck.value?.active.value ?? false)
		// The wall thickness under the pointer, in mm, once a check has run
		const printCheckHoverMm = ref(null)
		const printCheckState = computed(() => {
			const check = printCheck.value
			return check && {
				kind: check.kind.value,
				fileUnit: fileUnit.state.value,
				settings: check.settings.value,
				up: check.up.value,
				fit: check.fit.value,
				overhang: check.overhang.value,
				closed: check.closed.value,
				openParts: check.openParts.value,
				estimate: check.estimate.value,
				slicerSummary: check.slicerSummary.value,
				measureFailed: check.measureFailed.value,
				thickness: check.thickness.value,
				problems: check.problems.value,
				repair: check.repair.value,
				laying: check.laying.value,
				canUndoLay: check.canUndoLay.value,
				findingBestSide: check.findingBestSide.value,
				alreadyBest: check.alreadyBest.value,
				bestSideFailed: check.bestSideFailed.value,
				hoverMm: printCheckHoverMm.value,
			}
		})
		watch(printCheckActive, (active) => emit('print-check-active', active))
		// Which way is up in the files made for printing: as chosen in Print check for this file
		const exportUp = computed(() => printCheck.value?.chosenUp.value ?? 'y')
		watch(exportUp, (up) => emit('exportUpChanged', up), { immediate: true })
		// On a phone every card is at the same place. The statistics lie over all the others and
		// Print check over the measurements and annotations, so a tool that starts puts away
		// what would hide its own card
		watch([measurement.isActive, annotation.isActive, comparison.comparisonMode, printCheckActive], (now, before) => {
			const starts = now.map((active, tool) => active && !before[tool])
			if (props.isMobile && starts.includes(true) && modelStatsComposable.showStats.value) {
				modelStatsComposable.toggleStatsPanel()
			}
			if (props.isMobile && (starts[0] || starts[1])) {
				printCheck.value?.close()
			}
		})
		// and the comparison's table waits behind its Diff button, so the two models are seen first
		watch(comparison.diffStats, (stats, before) => {
			if (props.isMobile && stats && !before) {
				comparison.dismissDiffOverlay()
			}
		})
		// Comparing and print-checking at once would measure two models as one
		watch(() => comparison.comparisonMode.value, (comparing) => {
			if (comparing) {
				printCheck.value?.close()
			}
		})
		// Turning on a tool that takes clicks stops asking for a face to lay the model on, so a
		// click meant for the tool does not turn the model
		watch(() => measurement.isActive.value || annotation.isActive.value || transformGizmo.isActive.value || isPickingMesh.value, (taken) => {
			if (taken) {
				printCheck.value?.setLaying(false)
			}
		})

		// One load for every click that lands while the code is on its way, and none once the
		// viewer has gone: a second instance would hold overlays the card can't close
		let printCheckLoading = null
		let printCheckGone = false
		const loadPrintCheck = () => {
			printCheckLoading ??= import('../composables/usePrintCheck.js').then(({ usePrintCheck }) => {
				if (!printCheckGone) {
					printCheck.value = markRaw(usePrintCheck({
						scene,
						modelRoot,
						camera: () => camera.camera.value,
						controls: () => camera.controls.value,
						mmPerUnit: modelMillimetresPerUnit,
						filename: () => props.filename,
						fileId: () => props.fileId,
						renderer: () => renderer.value,
						onLaid: () => measureCut(),
						// What a repaired file needs to be saved next to the model, or downloaded
						// as Export does: saved only where Export's save is offered
						repairExport: () => ({
							canSave: canSaveExport.value && download.allowed.value,
							downloadOff: !download.allowed.value,
							userId: turntableUserId.value,
							folder: turntableFolder.value,
							modelName: turntableModelName.value,
							notify: (toast) => emit('push-toast', toast),
							download: exportComposable.downloadFile,
						}),
					}))
				}
				return printCheck.value
			}, (error) => {
				// A failed download is tried again on the next click
				printCheckLoading = null
				throw error
			})
			return printCheckLoading
		}

		// Turntable video: one turn of the camera, recorded from the canvas. The viewer's own
		// loop pauses while it runs, and the dialog covers the tools until it finishes.
		const turntable = markRaw(useTurntable({
			renderer,
			scene,
			camera: () => camera.camera.value,
			controls: () => camera.controls.value,
			renderPaused,
			// The viewer's loop, paused meanwhile, is what turns labels to face the camera
			beforeRender: () => updateBillboards(),
			// A splat is drawn in the order of a sort Spark runs for each view: finished
			// for this frame's camera before the frame is drawn
			prepareFrame: () => splatHost?.prepare(camera.camera.value),
		}))
		watch(turntable.isRecording, (recording) => {
			if (!recording && resizeWhileRecording) {
				resizeWhileRecording = false
				onWindowResize()
			}
		})
		const turntableOpen = ref(false)
		const turntableUserId = computed(() => getCurrentUser()?.uid ?? null)
		const turntablePublicShare = computed(() => !!getPublicShareContext())
		const turntableFolder = computed(() => saveFolder(props.dir, props.filename))
		// The file's name without the folder it came with
		const turntableModelName = computed(() => String(props.filename || 'model').split('/').pop())
		const openTurntable = () => {
			if (modelRoot.value && turntable.isSupported.value) {
				turntableOpen.value = true
			}
		}
		// Walk: looking around from inside. Whatever else needs the camera ends it
		const walk = useWalk({
			camera,
			modelRoot,
			millimetresPerUnit: modelMillimetresPerUnit,
			isComparing: () => comparison.comparisonMode.value,
			isBusy: () => webxr.isSessionActive.value || viewInAR.state.value === 'active' || turntableOpen.value
				|| camera.autoRotate.value || camera.cameraType.value === 'orthographic' || transformGizmo.isActive.value,
			notify,
			t,
		})
		watch([walk.offered, walk.active], ([offered, active]) => emit('walkChanged', { offered, active }), { immediate: true })
		const toggleCameraProjection = () => {
			// How large the other view shows the model comes from the point turned round, which Walk keeps close
			walk.stop()
			camera.toggleCameraProjection()
		}

		// "Save next to the model" for an export: only for someone logged in who may add
		// files to the model's folder, asked once per folder (a read-only share has no C)
		const canSaveExport = ref(false)
		let exportSaveCheck = 0
		watch([turntableUserId, turntableFolder, turntablePublicShare], async ([userId, folder, publicShare]) => {
			const check = ++exportSaveCheck
			canSaveExport.value = false
			if (!userId || folder === null || publicShare) {
				return
			}
			// The WebDAV helpers load here, as the turntable dialog's do: not with the viewer
			const { canCreateIn } = await import('../utils/davFiles.js')
			const allowed = await canCreateIn(userId, folder)
			if (check === exportSaveCheck) {
				canSaveExport.value = allowed
			}
		}, { immediate: true })
		watch(canSaveExport, (allowed) => emit('export-save-changed', allowed), { immediate: true })

		const onTurntableSaved = (name) => {
			emit('push-toast', { type: 'success', message: t('threedviewer', 'Saved {name} next to the model', { name }), timeout: 5000 })
		}
		const onTurntableSaveFailed = (error) => {
			logger.error('ThreeViewer', 'Saving the turntable video failed', error)
			emit('push-toast', { type: 'error', message: t('threedviewer', 'Couldn\'t save the video'), timeout: 5000 })
		}
		const onTurntableRecordFailed = (error) => {
			logger.error('ThreeViewer', 'Recording the turntable video failed', error)
			emit('push-toast', { type: 'error', message: t('threedviewer', 'Couldn\'t record the video'), timeout: 5000 })
		}

		const togglePrintCheck = async () => {
			// A scan or a drawing has no surface to check (utils/offTools.js)
			if (!printCheckActive.value && (comparison.comparisonMode.value || pointCloud.value || isFlatDrawing(modelRoot.value))) {
				return
			}
			const check = printCheck.value ?? await loadPrintCheck()
			check?.toggle()
		}

		// Hovering the model after a thickness check reads the wall thickness there
		const hoverRaycaster = new THREE.Raycaster()
		const hoverPointer = new THREE.Vector2()
		let hoverFrame = 0
		const onPrintCheckHover = (event) => {
			if (printCheck.value?.thickness.value.state !== 'done' || hoverFrame) {
				return
			}
			hoverFrame = requestAnimationFrame(() => {
				hoverFrame = 0
				const canvas = renderer.value?.domElement
				const root = modelRoot.value
				if (!canvas || !root || !camera.camera.value) {
					return
				}
				const rect = canvas.getBoundingClientRect()
				hoverPointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
				hoverRaycaster.setFromCamera(hoverPointer, camera.camera.value)
				// The wall drawn, past what the cross-section cuts away
				const hit = firstDrawn(hoverRaycaster.intersectObject(toRaw(root), true), (candidate) => candidate.object.isMesh)
				printCheckHoverMm.value = hit ? printCheck.value.thicknessAt(hit) : null
			})
		}
		watch(() => printCheck.value?.thickness.value.state === 'done', (listening) => {
			const canvas = renderer.value?.domElement
			if (!canvas) {
				return
			}
			if (listening) {
				canvas.addEventListener('pointermove', onPrintCheckHover)
			} else {
				canvas.removeEventListener('pointermove', onPrintCheckHover)
				printCheckHoverMm.value = null
			}
		})

		// Compare's "Changes": the open model coloured where it differs from the earlier
		// version. Loaded on first use, like Print check; its measuring runs in a worker
		const CHANGES_IDLE = Object.freeze({ state: 'idle', progress: 0, tolerance: 0, largestAdded: 0, largestRemoved: 0, unchanged: false })
		const versionChanges = shallowRef(null)
		let versionChangesLoading = null
		const changesState = computed(() => versionChanges.value?.state.value ?? CHANGES_IDLE)
		const changesAvailable = computed(() => changesOffered(comparison.diffStats.value, { source: comparison.comparisonSource.value, aligned: comparison.aligned.value }))
		const changesHoverMm = computed(() => versionChanges.value?.hoverMm.value ?? null)
		// The smallest change Changes colours, as chosen in its key, in millimetres; null:
		// the automatic size. Kept for the pair compared, in this browser
		const changesToleranceMm = ref(null)
		// For a scan against a mesh, how far a point may be from the mesh before it is left
		// out, in millimetres; null leaves none out. Kept as the size above is
		const changesFarMm = ref(null)
		const changesSizes = () => ({ toleranceMm: changesToleranceMm.value, farMm: changesFarMm.value })
		// The pair the sizes are kept for: the open file and the file compared, or the open
		// file and any of its versions; none on a public share or for a model not saved in
		// Nextcloud
		const changesPairKey = computed(() => {
			if (getPublicShareContext()) {
				return null
			}
			return changesSizesKey(props.fileId, changesPairName({
				source: comparison.comparisonSource.value,
				fileId: comparison.comparisonFileId.value,
				versionId: comparison.comparisonVersion.value?.id ?? null,
			}))
		})
		// The pair whose sizes a view link set: they are its sender's, so typing one size there
		// keeps that size and leaves the other as the reader last kept it
		let linkedSizesKey = null
		const keepChangesSizes = (typed) => {
			const key = changesPairKey.value
			const sizes = key !== null && key === linkedSizesKey ? { ...readChangesSizes(key), [typed]: changesSizes()[typed] } : changesSizes()
			writeChangesSizes(key, sizes)
		}
		const loadVersionChanges = () => {
			versionChangesLoading ??= import('../composables/useVersionChanges.js').then(({ useVersionChanges }) => {
				versionChanges.value = markRaw(useVersionChanges({
					scene,
					camera: () => camera.camera.value,
					renderer: () => renderer.value,
					mmPerUnit: modelMillimetresPerUnit,
				}))
				return versionChanges.value
			}, (error) => {
				// A failed download is tried again on the next click
				versionChangesLoading = null
				throw error
			})
			return versionChangesLoading
		}

		/**
		 * Colour what changed since the earlier version; stop measuring while it runs, and
		 * take the colours away once they are shown.
		 */
		const toggleChanges = async () => {
			let changes = versionChanges.value
			if (!changes) {
				try {
					changes = await loadVersionChanges()
				} catch (error) {
					logger.warn('ThreeViewer', 'Could not load Changes', error)
					emit('push-toast', { type: 'error', message: t('threedviewer', 'Couldn\'t measure what changed'), timeout: 5000 })
					return
				}
			}
			const current = changes.state.value.state
			if (current === 'running') {
				changes.cancel()
			} else if (current === 'done') {
				changes.clear()
			} else if (comparison.comparisonModel.value && modelRoot.value) {
				// The key to the colours is in the diff panel
				comparison.showDiffOverlayPanel()
				// Where Align fitted the compared model, or the files' own coordinates
				await changes.run(modelRoot.value, comparison.comparisonModel.value, comparison.placingOf(modelRoot.value), changesSizes())
			}
		}

		/** Shown or measuring, Changes is measured again with the sizes chosen; off, nothing */
		const measureChangesAgain = () => {
			const changes = versionChanges.value
			if (!changes || changes.state.value.state === 'idle') {
				return
			}
			changes.clear()
			changes.run(modelRoot.value, comparison.comparisonModel.value, comparison.placingOf(modelRoot.value), changesSizes())
		}

		/**
		 * A smallest change chosen in the key (null: automatic). Shown or measuring, Changes
		 * is measured again with it; off, it is used the next time Changes is pressed.
		 *
		 * @param {?number} mm - The size, in millimetres
		 */
		const setChangesTolerance = (mm) => {
			changesToleranceMm.value = mm
			keepChangesSizes('toleranceMm')
			measureChangesAgain()
		}

		/**
		 * For a scan against a mesh, how far a point may be from the mesh before it is left
		 * out (null: none left out), chosen in the key; measured again as the size above is.
		 *
		 * @param {?number} mm - The size, in millimetres
		 */
		const setChangesFar = (mm) => {
			changesFarMm.value = mm
			keepChangesSizes('farMm')
			measureChangesAgain()
		}

		// Another version, another file, or no comparison at all: the colours no longer apply,
		// and the sizes are the new pair's, as last typed for it, or none. The compared file's
		// id is set after its model, so the pair's key is watched too
		watch(() => [comparison.comparisonModel.value, modelRoot.value, changesPairKey.value], () => {
			versionChanges.value?.clear()
			const kept = readChangesSizes(changesPairKey.value)
			changesToleranceMm.value = kept.toleranceMm
			changesFarMm.value = kept.farMm
		})

		const toggleTransformGizmo = () => {
			// Turn off measurement/annotation when enabling gizmo
			if (!transformGizmo.isActive.value) {
				if (measurement.isActive.value) {
					measurement.toggleMeasurement()
				}
				if (annotation.isActive.value) {
					annotation.toggleAnnotation()
				}
			}
			transformGizmo.toggle(toRaw(modelRoot.value))
		}

		/**
		 * Spread Cross-Section's sliders over everything shown, as it is placed now: the parts
		 * moved or taken apart, and a model compared. Measured as the model was opened, a cut at
		 * zero took away what had left that box.
		 */
		function measureCut() {
			const root = toRaw(modelRoot.value)
			if (!root || !clippingPlane.isActive.value) {
				return
			}
			const shown = new THREE.Box3().setFromObject(root)
			const compared = toRaw(comparison.comparisonModel.value)
			if (compared) {
				// Over a model that moved, it follows with the next frame
				comparison.syncOverlay(root)
				shown.union(new THREE.Box3().setFromObject(compared))
			}
			if (!shown.isEmpty()) {
				clippingPlane.updateBounds(shown)
			}
		}
		// The comparison's own moves measure it as they place the models (fitCameraToModels)
		watch(() => [clippingPlane.isActive.value, clippingPlane.mode.value, explodedView.factor.value, comparison.comparisonModel.value], measureCut)
		transformGizmo.onMove(measureCut)

		const setTransformMode = (newMode) => {
			transformGizmo.setMode(newMode)
		}

		const resetTransform = () => {
			transformGizmo.resetTransform()
		}

		const togglePerformanceStats = () => {
			showPerformanceStats.value = !showPerformanceStats.value
			if (showPerformanceStats.value) {
				updateCacheStats()
			}
			logger.info('ThreeViewer', 'Performance stats toggled', { visible: showPerformanceStats.value })
		}

		/**
		 * Toggle model statistics panel
		 */
		const toggleModelStats = () => {
			modelStatsComposable.toggleStatsPanel()
			logger.info('ThreeViewer', 'Model stats toggled', { visible: modelStatsComposable.showStats.value })
		}

		/**
		 * Enter or exit immersive VR. While in VR the headset drives the frames; once the
		 * session ends, from here or from the headset's own menu, the page's rAF loop
		 * starts again, once. A VR start that fails is told in a toast.
		 */
		const toggleVR = async () => {
			if (!renderer.value) return

			if (webxr.isSessionActive.value) {
				// The session's end starts the rAF loop again (onEnd below)
				await webxr.exitVR()
				return
			}

			const ok = await webxr.enterVR(renderer.value, {
				frame: (time) => animate(time),
				camera: camera.camera.value,
				view: {
					scene: scene.value,
					model: () => isLoading.value ? null : modelRoot.value,
					millimetresPerUnit: () => modelMillimetresPerUnit.value,
					guides: () => [grid.value, axes.value],
				},
				onEnd: () => {
					if (unmounted) return
					// One loop: a frame still asked for is not asked for twice
					if (animationFrameId.value !== null) {
						cancelAnimationFrame(animationFrameId.value)
					}
					// three.js puts back the canvas size it had when VR started
					onWindowResize()
					animate()
				},
			})
			if (ok && unmounted) {
				// The viewer closed while the headset was starting
				webxr.exitVR()
				return
			}
			if (ok && animationFrameId.value !== null) {
				// The XR runtime drives the frames now
				cancelAnimationFrame(animationFrameId.value)
				animationFrameId.value = null
			}
		}

		/**
		 * Set the viewer's own shading and exploded view aside, as an export does, so
		 * View in AR shows the model's own materials with its parts together.
		 * @return {Function} Puts them back; safe to call once
		 */
		const holdModelAsExported = () => {
			const modeToken = clippingPlane.aroundMaterialSwap(() => renderMode.suspend())
			const explosionToken = explodedView.suspend()
			return () => {
				clippingPlane.aroundMaterialSwap(() => renderMode.resume(modeToken))
				explodedView.resume(explosionToken)
			}
		}

		/**
		 * Set Exploded view aside, and the Parts panel unless only the parts showing are
		 * written, as Export does for a 3MF: Send to Slicer writes its 3MF across `await`s,
		 * so `withExportState` cannot hold them for it.
		 * @param {object} [options] - Options
		 * @param {boolean} [options.shownOnly] - Only the parts showing are written
		 * @return {Function} Puts them back; safe to call once
		 */
		const holdModelForSlicer = ({ shownOnly = false } = {}) => {
			const explosionToken = explodedView.suspend()
			const partsToken = partsApi.value && !shownOnly ? partsApi.value.suspend() : null
			let held = true
			return () => {
				if (!held) {
					return
				}
				held = false
				explodedView.resume(explosionToken)
				if (partsToken !== null) {
					partsApi.value?.resume(partsToken)
				}
			}
		}

		/**
		 * View in AR: put the open model in the room at real size (useViewInAR). On an
		 * iPhone or iPad this opens AR Quick Look with a USDZ file made here; on Android
		 * Chrome it starts a WebXR session over the camera.
		 */
		const startViewInAR = async () => {
			// A scan, a splat or a drawing has no surface to stand in a room (utils/offTools.js)
			if (!viewInAR.path.value || !modelRoot.value || !renderer.value || pointCloud.value || splat.value || isFlatDrawing(modelRoot.value)) {
				return
			}
			// A VR session already has the renderer
			if (renderer.value.xr.isPresenting) {
				return
			}

			const result = await viewInAR.start({
				object: modelRoot.value,
				millimetresPerUnit: modelMillimetresPerUnit.value,
				triangles: getGeometryStats(modelRoot.value).triangles,
				hold: holdModelAsExported,
				notify: (type, message) => emit('push-toast', { type, title: t('threedviewer', 'View in AR'), message }),
				xr: {
					renderer: renderer.value,
					scene: scene.value,
					camera: camera.camera.value,
					renderFrame: (time) => animate(time),
					// The session has given the renderer back: the page draws its own frames again
					onEnd: () => {
						onWindowResize()
						animate()
					},
				},
			})

			// The session draws the frames now
			if (result.status === 'session' && animationFrameId.value !== null) {
				cancelAnimationFrame(animationFrameId.value)
				animationFrameId.value = null
			}
		}

		/**
		 * Format a number for the stats panel — scientific notation for very large values,
		 * locale-formatted for large ones, and at least three significant figures below.
		 * @param {number} value - Number to format
		 * @return {string} Formatted display string
		 */
		const formatStatNumber = (value) => {
			if (value == null || !isFinite(value)) return '0'
			const abs = Math.abs(value)
			if (abs === 0) return displayNumber('0.00')
			if (abs >= 1e6) return displayNumber(value.toExponential(2))
			if (abs >= 1000) return displayCount(value, 1)
			// Two decimals, or as many as three significant figures need: 0.05 m is
			// 0.0500, not 0.05, and 0.0004 m is 0.000400
			return displayLength(value, 2)
		}

		/**
		 * Format an integer delta with explicit sign for the diff overlay.
		 * @param {number} value - Signed integer delta
		 * @return {string} Formatted string like "+12", "-5", "0"
		 */
		const formatDeltaInt = (value) => {
			if (value == null || !isFinite(value)) return '—'
			if (value === 0) return '0'
			const sign = value > 0 ? '+' : ''
			return `${sign}${displayCount(value)}`
		}

		/**
		 * Format a float delta (e.g. bbox dimensions) with explicit sign.
		 * @param {number} value - Signed float delta
		 * @return {string} Formatted string like "+1.42", "-0.30", "0.00"
		 */
		const formatDeltaFloat = (value) => {
			if (value == null || !isFinite(value)) return '—'
			if (Math.abs(value) < 0.005) return displayNumber('0.00')
			const sign = value > 0 ? '+' : ''
			return `${sign}${displayNumber(value.toFixed(2))}`
		}

		const statsUnitSuffix = computed(() => unitText(modelStatsComposable.unitConfig.value))

		/**
		 * A comparison length, kept in millimetres, in the stats panel's display unit;
		 * "units" are the original model's file units.
		 * @param {number} millimetres - Length in millimetres
		 * @return {number} The same length in the display unit
		 */
		const diffLength = (millimetres) => {
			const unit = modelStatsComposable.unitConfig.value
			return millimetres / (unit.fileUnits ? modelMillimetresPerFileUnit.value : unit.factor)
		}

		/**
		 * A change's size in the stats panel's unit.
		 *
		 * @param {number} millimetres - The change, in millimetres
		 * @param {boolean} [signed] - With + for added and − for removed
		 * @return {string} For example "0.42 mm" or "+0.042 in"
		 */
		const changeLength = (millimetres, signed = false) => {
			if (!Number.isFinite(millimetres)) {
				return '—'
			}
			const value = diffLength(millimetres)
			const size = Math.abs(value)
			const sign = signed && size > 0 ? (value > 0 ? '+' : '−') : ''
			const written = `${sign}${displayNumber(changeDigits(size))} ${statsUnitSuffix.value}`
			// Set in a sentence: marked left to right, a right-to-left one leaves the sign before the number
			return sign ? `\u2066${written}\u2069` : written
		}

		// The key's size field reads and writes the panel's unit
		const changesPerMillimetre = computed(() => diffLength(1))

		/**
		 * Pick a CSS class for the diff column based on delta sign.
		 * @param {number} value - Signed delta
		 * @return {string} CSS class name
		 */
		const diffDeltaClass = (value) => {
			if (value == null || !isFinite(value) || Math.abs(value) < 0.005) return 'delta-zero'
			return value > 0 ? 'delta-pos' : 'delta-neg'
		}

		/**
		 * Truncate a filename label so the diff overlay header stays compact.
		 * @param {string} label - Original filename
		 * @return {string} Truncated label
		 */
		const truncateLabel = (label) => {
			if (!label) return ''
			if (label.length <= 22) return label
			return label.slice(0, 10) + '…' + label.slice(-10)
		}

		// User-facing labels for the annotation persistence pill in the
		// annotation overlay header. Kept as computeds so they react to
		// status changes without re-renders of the whole overlay.
		const annotationSyncLabel = computed(() => {
			switch (sharedNotes.status.value) {
			case 'loading': return t('threedviewer', 'Loading…')
			case 'saving': return t('threedviewer', 'Saving…')
			case 'saved': return t('threedviewer', 'Saved')
			case 'error': return t('threedviewer', 'Save failed')
			case 'readonly': return t('threedviewer', 'View only')
			default: return ''
			}
		})
		const annotationSyncTooltip = computed(() => {
			switch (sharedNotes.status.value) {
			case 'loading': return t('threedviewer', 'Loading notes…')
			case 'saving': return t('threedviewer', 'Saving notes…')
			case 'saved': return t('threedviewer', 'Shared with everyone who can open this model')
			case 'error': return t('threedviewer', 'Some notes could not be saved')
			case 'readonly': return t('threedviewer', 'You can see these notes but not change them')
			default: return ''
			}
		})

		const annotationPersistenceStatus = computed(() => sharedNotes.status.value)

		const notesCanEdit = computed(() => sharedNotes.canEdit.value)

		// The view-only hints wait for a load that says so. `canEdit` is false before the
		// notes load and after a failed load too, and neither means the user can't edit.
		const notesReadOnly = computed(() => sharedNotes.status.value === 'readonly')

		/**
		 * Whether this user may change a given note: shared notes need edit rights. Only a
		 * note made here and never sent ('local') is theirs to change without them; a
		 * 'private' note is a legacy annotation nothing would save a change to.
		 */
		// Each measurement's number in the panel, distances, angles and diameters counted apart
		const measurementNumber = computed(() => measurementNumbers(measurement.measurements.value))
		const measurementTitle = (m) => (m.type === 'angle'
			? t('threedviewer', 'Angle {number}', { number: measurementNumber.value.get(m.id) })
			: m.type === 'diameter'
				? t('threedviewer', 'Diameter {number}', { number: measurementNumber.value.get(m.id) })
				: `${t('threedviewer', 'Measurement')} ${measurementNumber.value.get(m.id)}`)

		const canChangeNote = (item) => notesCanEdit.value || item.meta?.saveState === 'local'

		const noteStateLabel = (item) => {
			switch (item.meta?.saveState) {
			case 'saving': return t('threedviewer', 'Saving…')
			case 'failed':
			case 'gone':
			case 'conflict':
				return t('threedviewer', 'Not saved')
			case 'local': return t('threedviewer', 'Not saved')
			case 'private': return t('threedviewer', 'Private, not shared')
			default: return ''
			}
		}

		/**
		 * Update cache statistics: after a load, which is what changes them, and when they are
		 * about to be looked at, as another tab may have changed them too
		 */
		const updateCacheStats = async () => {
			try {
				const stats = await getCacheStats()
				cacheStats.value = stats
				emit('cache-stats-changed', stats)
			} catch (error) {
				logger.warn('ThreeViewer', 'Failed to update cache stats', error)
			}
		}

		/**
		 * Clear dependency cache
		 */
		const handleClearCache = async () => {
			try {
				logger.info('ThreeViewer', 'Clearing dependency cache')
				await clearAll()
				await updateCacheStats() // Refresh stats after clearing
				logger.info('ThreeViewer', 'Cache cleared', cacheStats.value)

				emit('push-toast', {
					type: 'success',
					title: t('threedviewer', 'Cache cleared'),
					message: t('threedviewer', 'The dependency cache has been cleared'),
				})
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to clear cache', error)
				emit('push-toast', {
					type: 'error',
					title: t('threedviewer', 'Clearing the cache failed'),
					message: error.message || t('threedviewer', 'Failed to clear cache'),
				})
			}
		}

		/**
		 * Read the picture as it is without a phone's open tools panel, which has the canvas in
		 * the height above it. All of it happens before the page is next drawn, so nothing moves.
		 *
		 * @template T
		 * @param {function(): T} capture - Reads the canvas before it returns
		 * @return {T} What `capture` returned
		 */
		const withoutToolsSheet = (capture) => {
			const sheet = 'tools-sheet-open'
			if (!container.value?.classList.contains(sheet)) {
				return capture()
			}
			const draw = () => {
				onWindowResize()
				camera.render(renderer.value, scene.value)
			}
			container.value.classList.remove(sheet)
			try {
				draw()
				return capture()
			} finally {
				container.value.classList.add(sheet)
				draw()
			}
		}

		/**
		 * Handle screenshot capture
		 * @param {object} options - Screenshot options
		 */
		const handleScreenshot = async (options = {}) => {
			if (!renderer.value) {
				logger.warn('ThreeViewer', 'No renderer available for screenshot')
				emit('push-toast', {
					type: 'error',
					title: t('threedviewer', 'Screenshot failed'),
					message: t('threedviewer', 'The viewer is not ready yet'),
				})
				return
			}

			try {
				logger.info('ThreeViewer', 'Capturing screenshot', options)

				// Default options
				const screenshotOptions = {
					format: 'png',
					quality: 0.95,
					filename: null,
					...options,
				}

				// Generate filename if not provided
				if (!screenshotOptions.filename) {
					// The model's own name: the app's file browser hands over its path, and a
					// "/" in a download's name becomes "_"
					const baseFilename = (props.filename && turntableModelName.value.replace(/\.[^/.]+$/, '')) || '3dviewer'
					const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5)
					const extension = screenshotOptions.format === 'png' ? 'png' : 'jpg'
					screenshotOptions.filename = `${baseFilename}-screenshot-${timestamp}.${extension}`
				}

				// Capture and download screenshot
				await withoutToolsSheet(() => screenshot.captureAndDownload(renderer.value, screenshotOptions))

				logger.info('ThreeViewer', 'Screenshot captured successfully', {
					filename: screenshotOptions.filename,
				})

				emit('push-toast', {
					type: 'success',
					title: t('threedviewer', 'Screenshot captured'),
					message: t('threedviewer', 'Screenshot saved as {file}', { file: screenshotOptions.filename }, undefined, { escape: false, sanitize: false }),
				})
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to capture screenshot', error)
				emit('push-toast', {
					type: 'error',
					title: t('threedviewer', 'Screenshot failed'),
					message: error.message || t('threedviewer', 'Failed to capture screenshot'),
				})
			}
		}

		/**
		 * Export the model in a format, as a download, or with `save` into the model's
		 * own folder under a name nothing there has (davFiles.saveNewFile).
		 *
		 * @param {string} format - glb, stl, obj, ply, 3mf, usdz or zip
		 * @param {object} [options] - Options
		 * @param {boolean} [options.save] - Save it next to the model instead
		 * @param {boolean} [options.shownOnly] - Write only the parts showing, not the
		 *   whole model (shownForExport.js); a ZIP is the source files, always all of them
		 * @param {boolean} [options.chosenOnly] - Write only the parts chosen in Parts, as
		 *   chosen when the export starts; with shownOnly, those of them showing
		 * @param {boolean} [options.eachFile] - With chosenOnly, each part chosen to a file of
		 *   its own: one ZIP downloaded, or each file saved
		 */
		const handleExport = async (format, { save = false, shownOnly = false, chosenOnly = false, eachFile = false } = {}) => {
			// Export saves meshes; a scan is points and a drawing lines (utils/offTools.js)
			if (pointCloud.value || isFlatDrawing(modelRoot.value) || !download.allowed.value) {
				return
			}
			if (save && !canSaveExport.value) {
				return
			}
			// Where a save went: the name the file was written under
			let savedAs = null
			const onFile = save
				? async (blob, name) => {
					const dot = name.lastIndexOf('.')
					try {
						const { freeName, saveNewFile } = await import('../utils/davFiles.js')
						savedAs = await saveNewFile(turntableUserId.value, turntableFolder.value, (existing) => freeName(name.slice(0, dot), name.slice(dot + 1), existing), blob)
					} catch (error) {
						throw new ExportSaveError(error)
					}
				}
				: undefined
			// What the toast says once the file is out: downloaded, or saved and where (or how
			// many files were saved, for each part to a file of its own)
			const exported = (name, count = 0, savedFiles = 0) => emit('push-toast', {
				type: 'success',
				title: t('threedviewer', 'Export Successful'),
				message: save
					? savedFiles
						? n('threedviewer', 'Saved {count} file next to the model', 'Saved {count} files next to the model', savedFiles, { count: savedFiles })
						: t('threedviewer', 'Saved {name} next to the model', { name: savedAs ?? name })
					: count
						? n('threedviewer', 'Model exported as {name} ({count} file)', 'Model exported as {name} ({count} files)', count, { name, count })
						: t('threedviewer', 'Model exported as {name}', { name }),
				...(save ? { timeout: 5000 } : {}),
			})
			if (!modelRoot.value) {
				logger.warn('ThreeViewer', 'No model loaded for export')
				emit('push-toast', {
					type: 'error',
					title: t('threedviewer', 'Export Failed'),
					message: t('threedviewer', 'No model loaded to export'),
				})
				return
			}

			// Export the model's own materials, not a render mode standing in for them,
			// and its parts together, not where Exploded view moved them, but as placed
			// with the gizmo and posed by its animation (withExportState says why). STL,
			// OBJ and PLY are written in one synchronous call inside withExportState.
			// GLB, USDZ and 3MF are written asynchronously, so the explosion is set aside
			// for the export, and for GLB and USDZ the mode too (each counted, so two
			// exports at once both finish first); 3MF and ZIP write no materials, so the
			// viewer keeps its shading for those.
			const setsModeAside = ['glb', 'usdz'].includes(format.toLowerCase())
			const setsExplosionAside = ['glb', 'usdz', '3mf'].includes(format.toLowerCase())
			// Outside the try, so a resume in `finally` always has its own suspend to undo.
			// The tokens tie each resume to the model this export started on: if another
			// one opens meanwhile, this export's resume leaves its count alone.
			const modeToken = setsModeAside
				? clippingPlane.aroundMaterialSwap(() => renderMode.suspend())
				: null
			const explosionToken = setsExplosionAside ? explodedView.suspend() : null
			// Every part is exported, whatever the Parts panel has hidden, unless only the
			// parts showing are asked for
			const onlyShown = shownOnly && format.toLowerCase() !== 'zip'
			// The parts chosen, read before Parts is set aside, and kept for the whole export
			const chosen = chosenOnly && format.toLowerCase() !== 'zip' ? (partsApi.value?.chosenNodes() ?? []) : null
			// Each with its label, for a file of its own
			const eachParts = eachFile && chosen ? (partsApi.value?.chosenParts() ?? []) : null
			const partsToken = partsApi.value && !onlyShown ? partsApi.value.suspend() : null

			try {
				logger.info('ThreeViewer', 'Starting export', { format })

				// Pre-export geometry check
				// Of what will be written: only the parts showing or chosen, when asked for
				const shown = onlyShown || chosen ? (await import('../utils/shownForExport.js')).exportScope({ shown: onlyShown, chosen }) : null
				const stats = shown
					? shown.withShownOnly(modelRoot.value, () => getGeometryStats(modelRoot.value))
					: getGeometryStats(modelRoot.value)
				logger.info('ThreeViewer', 'Export geometry stats', stats)

				if (stats.triangles > 2_000_000) {
					emit('push-toast', {
						type: 'warning',
						title: t('threedviewer', 'Large Model'),
						message: t('threedviewer', '{count}M triangles — export may take a while', { count: displayNumber((stats.triangles / 1_000_000).toFixed(1)) }),
					})
				} else if (stats.triangles > 500_000) {
					emit('push-toast', {
						type: 'info',
						title: t('threedviewer', 'Export Started'),
						message: t('threedviewer', '{count}K triangles', { count: (stats.triangles / 1000).toFixed(0) }),
					})
				}

				// The file's own name without its last extension: "bracket.v2.stl" is
				// "bracket.v2", not "bracket"
				const baseFilename = turntableModelName.value.replace(/\.[^./]+$/, '') || 'model'

				// Each part chosen to a file of its own, by the format's own export with only
				// that part chosen: one ZIP downloaded, or each file saved next to the model
				if (eachParts) {
					const { writePartsEach, eachPartPercentage } = await import('../utils/eachPartExport.js')
					const onProgress = (step) => {
						eachPartStep.value = { ...step, bar: (inner) => eachPartPercentage(step, inner) }
					}
					const files = await writePartsEach(exportComposable, modelRoot.value, eachParts, { format, base: baseFilename, millimetresPerUnit: modelMillimetresPerUnit.value, up: exportUp.value, shownOnly: onlyShown, onFile, onProgress })
					// The bar full, for a moment
					await new Promise((resolve) => setTimeout(resolve, SET_DONE_MS))
					exported(`${baseFilename}-parts.zip`, files.length, save ? files.length : 0)
					return
				}

				// Export based on format
				switch (format.toLowerCase()) {
				case 'glb':
					// glTF is in metres: an STL's millimetres are written as thousandths
					await exportComposable.exportAsGLB(modelRoot.value, baseFilename, { millimetresPerUnit: modelMillimetresPerUnit.value, onFile, shownOnly: onlyShown, chosen })
					exported(`${baseFilename}.glb`)
					break
				case 'stl':
					// Millimetres with Z up, as a slicer reads an STL
					await exportComposable.exportAsSTL(modelRoot.value, baseFilename, { millimetresPerUnit: modelMillimetresPerUnit.value, up: exportUp.value, onFile, shownOnly: onlyShown, chosen })
					exported(`${baseFilename}.stl`)
					break
				case 'obj':
					await exportComposable.exportAsOBJ(modelRoot.value, baseFilename, { onFile, shownOnly: onlyShown, chosen })
					exported(`${baseFilename}.obj`)
					break
				case 'ply':
				case '3mf':
				case 'usdz': {
					const ext = format.toLowerCase()
					const exporters = {
						ply: exportComposable.exportAsPLY,
						'3mf': exportComposable.exportAs3MF,
						usdz: exportComposable.exportAsUSDZ,
					}
					// PLY, 3MF and USDZ carry a real size too: a glTF is in metres, an STL in millimetres
					await exporters[ext](modelRoot.value, baseFilename, {
						millimetresPerUnit: modelMillimetresPerUnit.value,
						up: exportUp.value,
						onFile,
						shownOnly: onlyShown,
						chosen,
					})
					exported(`${baseFilename}.${ext}`)
					break
				}
				case 'zip':
					if (!modelSourceFiles.value || modelSourceFiles.value.length <= 1) {
						emit('push-toast', {
							type: 'warning',
							title: t('threedviewer', 'ZIP Not Available'),
							message: t('threedviewer', 'This model has no additional files to package'),
						})
						return
					}
					await exportComposable.exportAsZIP(modelSourceFiles.value, baseFilename, { onFile })
					exported(`${baseFilename}.zip`, modelSourceFiles.value.length)
					break
				default:
					throw new Error(`Unsupported export format: ${format}`)
				}

				logger.info('ThreeViewer', 'Export completed successfully', { format, filename: baseFilename })
			} catch (error) {
				logger.error('ThreeViewer', 'Export failed', error)
				emit('push-toast', {
					type: 'error',
					title: t('threedviewer', 'Export Failed'),
					// A toolpath is lines: say so, in the user's language, rather than save
					// an empty file
					message: error?.name === 'NothingToExportError'
						? t('threedviewer', 'This model has no surfaces to save as {format}.', { format: error.format })
						: error instanceof ExportSaveError
							? exportSaveErrorMessage(error)
							: (error.message || t('threedviewer', 'Failed to export model')),
				})
			} finally {
				if (setsModeAside) {
					clippingPlane.aroundMaterialSwap(() => renderMode.resume(modeToken))
				}
				if (setsExplosionAside) {
					explodedView.resume(explosionToken)
				}
				if (partsToken !== null) {
					partsApi.value?.resume(partsToken)
				}
				eachPartStep.value = null
			}
		}

		/**
		 * Draw the model in an inspection shading (standard, clay, normals, xray)
		 * @param {string} mode - one of RENDER_MODES
		 */
		const setRenderMode = (mode) => {
			clippingPlane.aroundMaterialSwap(() => renderMode.setMode(mode))
		}

		/**
		 * Show one of the looks the model comes in (utils/materialVariants.js). What the
		 * tools show of the materials is set aside for it, and shown again on the new ones.
		 * @param {?number} variant - the variant's number, null for the file's own look
		 */
		const selectVariant = (variant) => {
			const root = modelRoot.value
			if (!variantsOf(root)) return
			// An AR file that waits for its tap shows the variant before
			viewInAR.dropReady()
			clippingPlane.aroundMaterialSwap(() => {
				const modeToken = renderMode.suspend()
				if (props.wireframe) setViewerWireframe(root, false)
				showVariant(root, variant)
				if (props.wireframe) setViewerWireframe(root, true)
				renderMode.resume(modeToken)
			})
			modelStatsComposable.refreshMaterials(root)
			emit('variant-changed', variantsOf(root))
		}

		/**
		 * Show an OpenSCAD design as it is drawn with other settings, in place of the model on
		 * screen. The same file is open: its notes, its unit and the camera stay, unless the
		 * new model is of quite another size.
		 *
		 * @param {THREE.Object3D} object - The model, as its loader gives it
		 */
		const showRedrawn = (object) => {
			const old = modelRoot.value
			if (unmounted || !old) {
				disposeObject(object)
				return
			}
			// Both work on the model that goes
			printCheck.value?.close()
			if (comparison.isComparisonMode.value) {
				toggleComparisonMode()
			}
			viewInAR.dropReady()
			const sizeOf = (model) => new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).length()
			const oldSize = sizeOf(old)
			const moving = transformGizmo.isActive.value
			if (moving) {
				transformGizmo.toggle(null)
			}
			partsApi.value?.clear()
			partsRoot = null
			scene.value.remove(old)
			disposeObject(old)

			modelRoot.value = markRaw(object)
			modelLoading.modelRoot.value = modelRoot.value
			scene.value.add(object)
			metalReflections.apply(object)
			object.updateMatrixWorld(true)
			const box = new THREE.Box3().setFromObject(object)
			const centre = box.getCenter(new THREE.Vector3())
			object.position.x -= centre.x
			object.position.y -= box.min.y
			object.position.z -= centre.z
			object.updateMatrixWorld(true)
			transformGizmo.rememberTransform(object)
			if (moving) {
				transformGizmo.toggle(object)
			}

			const placed = new THREE.Box3().setFromObject(object)
			const grown = sizeOf(object) / oldSize
			// One turns flat, or stops being it, only here: the fit steers it as what it is
			if (!(grown > 0.5 && grown < 1.5) || isFlatDrawing(object) !== isFlatDrawing(old)) {
				camera.fitCameraToObject(object, placed.getCenter(new THREE.Vector3()))
			}
			updateGridSize(object)
			if (props.showFaceLabels) {
				faceLabels.addFaceLabels(object, scene.value)
			}
			explodedView.init(object)
			measureCut()
			clippingPlane.aroundMaterialSwap(() => renderMode.init(object))
			syncParts()
			if (props.wireframe) {
				setViewerWireframe(object, true)
			}
			modelStatsComposable.analyzeModel(object, statsFile.filename, statsFile.size)
		}

		const scadDesign = useScadDesign({ onDrawn: showRedrawn })
		watch(scadDesign.state, (state) => emit('design-changed', state))

		/**
		 * Draw an OpenSCAD design with the settings a view link gives it. The camera and the
		 * hidden or chosen parts were for the model drawn with them, so they are put back
		 * once it is: the link's camera may not even have framed the file's own.
		 *
		 * @param {object} view - a ViewState with `design`
		 */
		const applyLinkedDesign = async (view) => {
			const root = modelRoot.value
			const drawing = scadDesign.take(view.design)
			if (!drawing || !(await drawing) || modelRoot.value === root) {
				return
			}
			applyLinkedCamera(view, new THREE.Box3().setFromObject(modelRoot.value))
			const hiding = view.parts ? applyLinkedParts(view.parts) : null
			if (view.chosen) {
				await hiding
				await applyLinkedChoice(view.chosen)
			}
		}

		/** Save the design, drawn as it is now, as an STL. */
		const downloadDesign = async () => {
			const { downloadDesignStl } = await import('../openscad/designStl.js')
			if (modelRoot.value && download.allowed.value) {
				downloadDesignStl(modelRoot.value, statsFile.filename)
			}
		}

		/**
		 * Get the current model object for external use (e.g., slicer modal)
		 * @return {THREE.Object3D|null} The model object or null if not loaded
		 */
		const getModelObject = () => {
			return modelRoot.value
		}

		const deleteAnnotation = (item) => {
			if (mayDeleteNote(item)) annotation.deleteAnnotation(item.id)
		}

		const updateAnnotationText = (annotationId, newText) => {
			annotation.updateAnnotationText(annotationId, newText)
		}

		const confirmClearShared = (count) => !notesCanEdit.value || count === 0
			|| window.confirm(t('threedviewer', 'Delete all {count} notes for everyone who can open this model?', { count }))

		const clearAllAnnotations = () => {
			if (confirmClearShared(annotation.annotations.value.length)) {
				annotation.clearAllAnnotations()
			}
		}

		const clearAllMeasurements = () => {
			if (confirmClearShared(measurement.measurements.value.length)) {
				measurement.clearAllMeasurements()
			}
		}

		const annotationImportInput = ref(null)

		const exportAnnotationsJSON = () => {
			try {
				// Each point on the model, not where this opening drew it (notesFileSpace.js):
				// where shared notes know it, as the model may have moved since; else through
				// the model as it is. In the order exportAsJSON and measurementsToJson write.
				const listed = measurement.measurements.value
				const doc = notesFileInModelSpace({
					...annotation.exportAsJSON(props.filename || ''),
					version: 3,
					// Distances, angles and diameters, each under a key of its own (see measurementJson.js)
					...measurementsToJson(listed),
				}, toRaw(modelRoot.value), {
					annotations: annotation.annotations.value.map(sharedNotes.placeOnModel),
					measurements: listed.filter(m => m.type === 'distance').map(sharedNotes.placeOnModel),
					angles: listed.filter(m => m.type === 'angle').map(sharedNotes.placeOnModel),
					diameters: listed.filter(m => m.type === 'diameter').map(sharedNotes.placeOnModel),
				})
				const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' })
				const url = URL.createObjectURL(blob)
				const link = document.createElement('a')
				link.href = url
				const baseName = (props.filename || 'model').split('/').pop().replace(/\.[^.]+$/, '')
				link.download = `${baseName}-annotations.json`
				document.body.appendChild(link)
				link.click()
				setTimeout(() => {
					document.body.removeChild(link)
					URL.revokeObjectURL(url)
				}, 100)
				emit('push-toast', {
					type: 'success',
					title: t('threedviewer', 'Annotations exported'),
					message: t('threedviewer', '{count} note(s) saved to JSON', { count: doc.annotations.length + doc.measurements.length + doc.angles.length + doc.diameters.length }),
				})
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to export annotations', error)
				emit('push-toast', {
					type: 'error',
					title: t('threedviewer', 'Export failed'),
					message: error.message || t('threedviewer', 'Could not export annotations'),
				})
			}
		}

		const triggerAnnotationImport = () => {
			annotationImportInput.value?.click()
		}

		const onAnnotationImportFile = async (event) => {
			const file = event.target.files?.[0]
			if (!file) return

			try {
				const text = await file.text()
				// A file written on the model is placed on the model as it is now; an older
				// one, in scene space, where it says
				const parsed = notesFileInSceneSpace(JSON.parse(text), toRaw(modelRoot.value))
				const result = annotation.importFromJSON(parsed)
				// Each measurement is added whole, not click by click: the panel's Distance /
				// Angle / Diameter switch must not decide how many of the file's points make one, and a
				// half-taken measurement is dropped rather than paired with them.
				const { items, skipped } = measurementsFromJson(parsed)
				for (const { type, points } of items) {
					measurement.addMeasurement(type, points.map(p => new THREE.Vector3(p.x, p.y, p.z)))
					result.added++
				}
				result.skipped += skipped
				emit('push-toast', {
					type: 'success',
					title: t('threedviewer', 'Annotations imported'),
					message: t('threedviewer', '{added} added, {skipped} skipped', result),
				})
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to import annotations', error)
				emit('push-toast', {
					type: 'error',
					title: t('threedviewer', 'Import failed'),
					message: error.message || t('threedviewer', 'Could not parse annotation file'),
				})
			} finally {
				// Reset so the same file can be picked again
				if (annotationImportInput.value) {
					annotationImportInput.value.value = ''
				}
			}
		}

		/**
		 * Put a comparison model that has just loaded into the scene, beside the open model,
		 * and fill the diff table once both have valid matrices.
		 */
		const addLoadedComparisonModel = () => {
			// Settled once the models are placed and fitted, for a view link to wait for
			return new Promise((resolve) => {
				// Pause rendering during comparison model initialization to prevent race conditions
				renderPaused.value = true

				// Add the comparison model to the scene
				if (!comparison.comparisonModel.value) {
					resolve()
					return
				}
				if (comparison.comparisonModel.value) {
					// Ensure comparison model has valid matrices before adding to scene
					// This prevents render errors with undefined matrices
					try {
						const comparisonModel = comparison.comparisonModel.value
						metalReflections.apply(comparisonModel)

						// Ensure matrices exist for the model and all its children recursively
						// This validates the entire hierarchy before adding to scene
						// Validates parents before children to prevent multiplyMatrices errors
						comparison.ensureMatricesValid(comparisonModel, 0)

						// Update matrices before adding to scene
						comparisonModel.updateMatrix()

						// Add to scene first
						scene.value.add(comparisonModel)

						// Then update all matrices in the scene hierarchy
						// This ensures all objects including the new model have valid world matrices
						// All objects should now have valid matrices due to ensureMatricesValid call above
						try {
							scene.value.updateMatrixWorld(true)
						} catch (updateError) {
							logger.warn('ThreeViewer', 'Error updating scene matrices after adding comparison model', updateError)
							// Try to recover by validating again and updating
							comparison.ensureMatricesValid(comparisonModel, 0)
							comparison.ensureMatricesValid(scene.value, 0)
							scene.value.updateMatrixWorld(true)
						}

						logger.info('ThreeViewer', 'Comparison model added to scene with validated matrices')
					} catch (matrixError) {
						logger.error('ThreeViewer', 'Failed to initialize comparison model matrices', matrixError)
						// Still try to add to scene but ensure basic validation
						const comparisonModel = comparison.comparisonModel.value
						comparison.ensureMatricesValid(comparisonModel, 0)
						scene.value.add(comparisonModel)
					}

					// Use triple requestAnimationFrame to ensure models are fully rendered before fitting
					requestAnimationFrame(() => {
						requestAnimationFrame(() => {
							requestAnimationFrame(() => {
								try {
									// Ensure all scene matrices are valid before fitting
									// This prevents render errors during positioning
									if (scene.value) {
										scene.value.updateMatrixWorld(true)
									}

									// Fit both models to view after everything is ready
									fitBothModelsToView()

									// One more matrix update after positioning to ensure everything is valid
									if (scene.value) {
										scene.value.updateMatrixWorld(true)
									}

									// Compute the side-by-side diff stats now that both models
									// have valid world matrices and are placed in the scene.
									try {
										comparison.computeDiffStats(modelRoot.value, props.filename || '', modelMillimetresPerUnit.value, diffLabels())
									} catch (diffError) {
										logger.warn('ThreeViewer', 'Failed to compute comparison diff stats', diffError)
									}
								} catch (fitError) {
									logger.warn('ThreeViewer', 'Failed to fit models to view', fitError)
								} finally {
									// Ensure matrices are valid one final time before resuming rendering
									try {
										if (modelRoot.value && comparison.comparisonModel.value) {
											if (modelRoot.value.updateMatrixWorld) {
												modelRoot.value.updateMatrixWorld(true)
											}
											if (comparison.comparisonModel.value.updateMatrixWorld) {
												comparison.comparisonModel.value.updateMatrixWorld(true)
											}
										}
										if (scene.value && scene.value.updateMatrixWorld) {
											scene.value.updateMatrixWorld(true)
										}
									} catch (finalUpdateError) {
										logger.warn('ThreeViewer', 'Final matrix update failed', finalUpdateError)
									}

									// Resume rendering after fitting is complete and matrices are validated
									renderPaused.value = false
									resolve()
								}
							})
						})
					})
				}
			})
		}

		/**
		 * The diff table's column names: the file names, or for an earlier version of the
		 * open file, "This version" and the version's date.
		 * @return {?{original: string, comparison: string}} Labels, or null for the file names
		 */
		const diffLabels = () => {
			const version = comparison.comparisonVersion.value
			return version ? { original: t('threedviewer', 'This version'), comparison: formatVersionDate(version.mtime) } : null
		}

		// The earlier-version dialog: open while the user picks, with the list it shows
		const versionPicker = reactive({ open: false, loading: false, error: false, multiFile: false, versions: [] })
		// Closing the dialog cancels its listing, so a late answer never lands in the next one
		let versionListing = null

		/**
		 * Compare the open model with an earlier version of its file: enter comparison mode
		 * and list the versions Nextcloud kept for the user to pick from.
		 */
		const startVersionComparison = async () => {
			const userId = getCurrentUser()?.uid
			if (comparison.isComparisonMode.value || !modelRoot.value || !userId || props.fileId === null) {
				return
			}
			comparison.toggleComparisonMode()
			const extension = String(props.filename || '').split('.').pop().toLowerCase()
			Object.assign(versionPicker, { open: true, loading: true, error: false, multiFile: MULTI_FILE_FORMATS.includes(extension), versions: [] })
			const listing = new AbortController()
			versionListing = listing
			try {
				const versions = await listVersions({ userId, fileId: props.fileId, signal: listing.signal })
				if (!listing.signal.aborted) {
					versionPicker.versions = versions
				}
			} catch (error) {
				if (!listing.signal.aborted) {
					logger.warn('ThreeViewer', 'Could not list the earlier versions', error)
					versionPicker.error = true
				}
			} finally {
				if (versionListing === listing) {
					versionListing = null
					versionPicker.loading = false
				}
			}
		}

		/**
		 * Load an earlier version of the open file beside it, placed and fitted.
		 *
		 * @param {import('../utils/fileVersions.js').Version} version - The version
		 * @return {Promise<void>} Settled once placed; rejected when it could not be loaded
		 */
		const loadVersionComparison = async (version) => {
			const context = {
				THREE,
				scene: scene.value,
				applyWireframe: props.wireframe,
				ensurePlaceholderRemoved: () => {},
				wireframe: props.wireframe,
				// An earlier version of the same file is in the unit chosen for it
				fileUnit: fileUnit.chosen.value,
				// A scan is turned the way the open scan is
				scanUp: modelRoot.value?.userData?.tdvPointCloud?.up ?? null,
			}
			await comparison.loadComparisonModelFromVersion(version, { fileId: props.fileId, filename: props.filename || '', dirPath: props.dir }, context)
			await addLoadedComparisonModel()
		}

		/**
		 * Load the version the user picked beside the open model.
		 * @param {import('../utils/fileVersions.js').Version} version - The version
		 */
		const onVersionPicked = async (version) => {
			versionPicker.open = false
			try {
				await loadVersionComparison(version)
			} catch (error) {
				// Stopped by leaving comparison: it is left already, and may be another by now
				if (error?.name === 'AbortError') {
					return
				}
				renderPaused.value = false
				emit('push-toast', {
					message: t('threedviewer', "Couldn't open the version from {date}", { date: formatVersionDate(version.mtime) }),
					type: 'error',
					timeout: 5000,
				})
				if (comparison.isComparisonMode.value) {
					comparison.clearComparison()
					comparison.toggleComparisonMode()
				}
			}
		}

		/**
		 * Load another file, by its path in the user's files, beside the open model, placed
		 * and fitted, as the file picker does.
		 *
		 * @param {string} filePath - The file's path
		 * @return {Promise<void>} Settled once placed; rejected when it could not be loaded
		 */
		const loadFileComparison = async (filePath) => {
			const context = {
				THREE,
				scene: scene.value,
				abortController: new AbortController(),
				applyWireframe: props.wireframe,
				ensurePlaceholderRemoved: () => {},
				wireframe: props.wireframe,
				// A scan is turned the way the open scan is
				scanUp: modelRoot.value?.userData?.tdvPointCloud?.up ?? null,
			}
			await comparison.loadComparisonModelFromPath(filePath, context)
			await addLoadedComparisonModel()
		}

		/**
		 * The dialog was closed without picking: leave comparison mode.
		 */
		const onVersionPickerCancel = () => {
			versionListing?.abort()
			versionListing = null
			versionPicker.open = false
			if (comparison.isComparisonMode.value && !comparison.hasComparisonModel.value) {
				comparison.toggleComparisonMode()
			}
		}

		/**
		 * Show the earlier version over the open model, or beside it again.
		 */
		const toggleOverlay = () => {
			comparison.setOverlay(!comparison.overlayActive.value, modelRoot.value, fitCameraToModels, scene.value)
		}

		const toggleComparisonMode = async () => {
			try {
				if (!comparison.isComparisonMode.value) {
					// Entering comparison mode - open native file picker
					comparison.toggleComparisonMode()

					let picked = null
					try {
						const filePath = await comparison.openFilePicker()

						// Check if user cancelled (null return)
						if (!filePath) {
							logger.info('ThreeViewer', 'File picker cancelled by user')
							// Exit comparison mode
							comparison.toggleComparisonMode()
							return
						}

						picked = filePath
						await loadFileComparison(filePath)
					} catch (error) {
						// Stopped by leaving comparison while it loaded: it is left already, and may
						// be another by now
						if (error?.name === 'AbortError') {
							return
						}
						if (picked === null) {
							// The picker itself failed: said below
							throw error
						}
						// Ensure rendering is resumed on error
						renderPaused.value = false
						logger.error('ThreeViewer', 'Failed to load comparison model', error)
						notify(comparisonFailed(picked, error))
						if (comparison.isComparisonMode.value) {
							comparison.toggleComparisonMode()
						}
					}
				} else {
					// Exiting comparison mode - clear comparison
					comparison.clearComparison()
					comparison.toggleComparisonMode()
				}
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to toggle comparison mode', error)
				// Ensure rendering is resumed on error
				renderPaused.value = false
				// Show user-friendly error message
				emit('push-toast', {
					message: t('threedviewer', 'Comparison mode is currently unavailable due to a technical issue. Please try again later.'),
					type: 'error',
					timeout: 5000,
				})
				// Reset comparison mode state
				if (comparison.isComparisonMode.value) {
					comparison.toggleComparisonMode()
				}
			}
		}

		// Counts the comparisons view links opened: a fit asked for before a link's camera was put is dropped
		let linkCameraPlaced = 0

		/**
		 * Point the camera at two models together: the open one and the comparison model.
		 * @param {THREE.Object3D} model1 - The open model
		 * @param {THREE.Object3D} model2 - The comparison model
		 * @param {object} [options] - Options
		 * @param {boolean} [options.now] - At once, not after the current render cycle
		 */
		const fitCameraToModels = (model1, model2, { now = false } = {}) => {
			const placed = linkCameraPlaced
			const frame = () => {
				// Compare left meanwhile: the camera is back where it was
				if (!comparison.comparisonModel.value || placed !== linkCameraPlaced) {
					return
				}
				try {
					// Set flag to prevent OrbitControls from updating during this operation
					if (camera.isPositioningCamera !== undefined) {
						camera.isPositioningCamera.value = true
					}

					// Ensure both models have valid matrices before calculating bounding boxes
					// This prevents render errors with undefined matrices
					if (model1.matrix && model2.matrix) {
						model1.updateMatrixWorld(true)
						model2.updateMatrixWorld(true)
					}

					// Ensure scene matrices are also updated
					if (scene.value && scene.value.updateMatrixWorld) {
						scene.value.updateMatrixWorld(true)
					}

					// After positioning, fit camera to the combined bounding box
					const box1 = new THREE.Box3().setFromObject(model1)
					const box2 = new THREE.Box3().setFromObject(model2)
					const combinedBox = box1.union(box2)

					if (combinedBox.isEmpty()) {
						logger.warn('ThreeViewer', 'Combined bounding box is empty')
						// Reset flag
						if (camera.isPositioningCamera !== undefined) {
							camera.isPositioningCamera.value = false
						}
						return
					}

					framePair(camera, combinedBox)
					measureCut()

					// Reset flag after positioning is complete
					if (camera.isPositioningCamera !== undefined) {
						camera.isPositioningCamera.value = false
					}
				} catch (error) {
					logger.error('ThreeViewer', 'Error in deferred camera positioning', error)
					// Ensure flag is reset even on error
					if (camera.isPositioningCamera !== undefined) {
						camera.isPositioningCamera.value = false
					}
				}
			}
			// Use requestAnimationFrame to defer camera updates until after current render cycle
			if (now) {
				frame()
			} else {
				requestAnimationFrame(frame)
			}
		}

		// Compare's Align: where the compared model fits the open one. Its progress while it
		// runs, from 0 to 1, and null when it does not
		const alignProgress = ref(null)
		let alignController = null

		// The alignment taken away, by Align, a new unit or another model: a version back in its
		// file's coordinates, another file back beside the open model, where Overlay is not
		// offered for it; the colours were measured where the model was aligned
		watch(() => comparison.aligned.value, (now) => {
			if (now) {
				return
			}
			const root = modelRoot.value
			versionChanges.value?.clear()
			if (comparison.comparisonSource.value === 'version') {
				comparison.syncOverlay(root)
				measureCut()
			} else {
				comparison.setOverlay(false, root, fitCameraToModels, scene.value)
			}
		})

		/**
		 * Lay the compared model where it was fitted, by Align or as saved, under Overlay.
		 *
		 * @param {THREE.Object3D} root - The open model
		 */
		const showAlignment = (root) => {
			// The colours were measured where the model was before
			versionChanges.value?.clear()
			if (comparison.overlayActive.value) {
				comparison.syncOverlay(root)
				fitCameraToModels(toRaw(root), toRaw(comparison.comparisonModel.value))
			} else {
				comparison.setOverlay(true, root, fitCameraToModels, scene.value)
			}
			// The fit is told in the diff panel
			comparison.showDiffOverlayPanel()
		}

		// Align's fit saved with the model, for the pair compared: laid when the pair is
		// compared again, saved or forgotten from the diff panel. Loaded with the first
		// comparison, as Changes is
		const savedAlignment = shallowRef(null)
		let savedAlignmentLoading = null
		// Settled once the saved fit of the pair compared was asked for, for a view link to wait for
		let savedAlignmentAsked = Promise.resolve()
		const loadSavedAlignment = () => {
			savedAlignmentLoading ??= import('../composables/useSavedAlignment.js').then(({ useSavedAlignment }) => {
				savedAlignment.value = markRaw(useSavedAlignment({
					comparison,
					fileId: () => props.fileId,
					isPublic: () => Boolean(getPublicShareContext()),
					openRoot: () => modelRoot.value,
					openMmPerUnit: () => modelMillimetresPerUnit.value,
					onApplied: () => showAlignment(modelRoot.value),
				}))
				return savedAlignment.value
			}, (error) => {
				// A failed download is tried again with the next comparison
				savedAlignmentLoading = null
				throw error
			})
			return savedAlignmentLoading
		}
		const alignmentSaved = computed(() => savedAlignment.value?.saved.value ?? false)
		const alignmentCanSave = computed(() => savedAlignment.value?.canSave.value ?? false)
		const alignmentCanEdit = computed(() => savedAlignment.value?.canEdit.value ?? false)
		const alignmentBusy = computed(() => savedAlignment.value?.busy.value ?? false)

		/**
		 * A saved alignment's save or forget failed: say so.
		 *
		 * @param {string} message - What could not be done
		 * @param {Error} error - Why, for the log
		 */
		const alignmentFailed = (message, error) => {
			logger.warn('ThreeViewer', message, error)
			notify({ type: 'error', message, timeout: 5000 })
		}

		/** Save the fit in view for this pair, and say so if it could not be */
		const saveAlignmentOfPair = async () => {
			try {
				await savedAlignment.value?.save()
			} catch (error) {
				alignmentFailed(t('threedviewer', 'Couldn\'t save the alignment'), error)
			}
		}

		/** Forget the fit saved for this pair, and say so if it could not be */
		const forgetAlignmentOfPair = async () => {
			try {
				await savedAlignment.value?.forget()
			} catch (error) {
				alignmentFailed(t('threedviewer', 'Couldn\'t forget the alignment'), error)
			}
		}

		/**
		 * Find where the compared model fits the open one and lay it there; stop while it
		 * runs, and take the alignment away once there is one.
		 */
		const toggleAlign = async () => {
			if (alignController) {
				alignController.abort()
				return
			}
			const root = modelRoot.value
			if (!root || !comparison.comparisonModel.value) {
				return
			}
			if (comparison.aligned.value) {
				comparison.clearAlignment()
				return
			}
			const controller = new AbortController()
			alignController = controller
			alignProgress.value = 0
			try {
				const result = await comparison.align(root, {
					openMmPerUnit: modelMillimetresPerUnit.value,
					signal: controller.signal,
					onProgress: (done, total) => {
						if (alignController === controller) {
							alignProgress.value = total > 0 ? done / total : 0
						}
					},
				})
				if (toRaw(modelRoot.value) !== toRaw(root)) {
					// Fitted to a model since replaced
					comparison.clearAlignment()
					return
				}
				if (result.refused) {
					emit('push-toast', { type: 'warning', message: t('threedviewer', 'Couldn\'t find where these models match'), timeout: 5000 })
					return
				}
				showAlignment(root)
			} catch (error) {
				if (error?.name !== 'AbortError') {
					logger.warn('ThreeViewer', 'Could not align the compared model', error)
					emit('push-toast', { type: 'error', message: t('threedviewer', 'Couldn\'t align these models'), timeout: 5000 })
				}
			} finally {
				if (alignController === controller) {
					alignController = null
					alignProgress.value = null
				}
			}
		}

		// Another model on either side: a fit running for the old ones stops, and one found
		// for them is forgotten
		watch(() => [comparison.comparisonModel.value, modelRoot.value], ([compared, root]) => {
			alignController?.abort()
			comparison.clearAlignment()
			// A fit saved for the new pair is laid as Align would lay it, once the compared model
			// is laid out beside the open one (wrapped): laid before, it would be under Overlay
			// when Fit Both comes, which then leaves the model as it is
			savedAlignment.value?.reset()
			if (compared && root && toRaw(compared).userData?.comparisonWrapper) {
				savedAlignmentAsked = loadSavedAlignment()
					.then((saved) => (toRaw(comparison.comparisonModel.value) === toRaw(compared) ? saved.load() : null))
					.catch((error) => logger.warn('ThreeViewer', 'Could not read the saved alignment', error))
			}
		})

		/**
		 * What the model is compared with, as a view link names it: an earlier version or
		 * another Nextcloud file, Overlay, Changes and its sizes. Null otherwise.
		 *
		 * @return {?object} utils/viewLink.js LinkedComparison
		 */
		function linkedComparisonNow() {
			return linkedComparison({
				source: comparison.comparisonSource.value,
				fileId: comparison.comparisonFileId.value,
				version: comparison.comparisonVersion.value,
				hasModel: Boolean(comparison.comparisonModel.value),
				overlay: comparison.overlayActive.value,
				changesShown: ['running', 'done'].includes(changesState.value.state),
				toleranceMm: changesToleranceMm.value,
				farMm: changesFarMm.value,
			})
		}

		/**
		 * Open the comparison a view link names, once its model is shown: an earlier version
		 * among the file's, or another file where the reader keeps it, if they can read it
		 * (the status the thumbnails use names only those). Laid where its saved fit puts it,
		 * Overlay as the link says, then Changes with the link's sizes for this comparison only.
		 * The link's camera is put once it is loaded, and again after Overlay's fit. In the full
		 * viewer, for someone signed in.
		 *
		 * @param {object} view - A ViewState with `comparison`
		 * @return {?Promise<boolean>} Whether it was opened; null when it cannot be here
		 */
		function openLinkedComparison(view) {
			const userId = getCurrentUser()?.uid
			const root = modelRoot.value
			if (!userId || props.fileId === null || props.fileId === undefined || getPublicShareContext() || splat.value || !root || comparison.isComparisonMode.value) {
				return null
			}
			// Whether the link entered comparison mode, which only it then leaves
			let entered = false
			// Whether the reader has moved the camera since the link's was put: then it is theirs
			let linkedCameraMoved = () => false
			const stillOpen = () => {
				if (modelRoot.value !== root) {
					throw new DOMException('Another model was opened', 'AbortError')
				}
			}
			// Someone who starts Compare while the link looks for its file keeps their own
			const notComparing = () => {
				stillOpen()
				if (comparison.isComparisonMode.value) {
					throw new DOMException('Compare was started meanwhile', 'AbortError')
				}
			}
			return applyLinkedComparison(view.comparison, {
				load: async (linked) => {
					try {
						if (linked.source === 'version') {
							const versions = await listVersions({ userId, fileId: props.fileId })
							const version = versions.find((each) => String(each.id) === linked.id)
							if (!version) {
								throw new Error('The version is no longer kept')
							}
							notComparing()
							comparison.toggleComparisonMode()
							entered = true
							await loadVersionComparison(version)
						} else {
							const { fetchStatus } = await import('../thumbnails/thumbnailApi.js')
							const path = comparedPath((await fetchStatus([linked.id])).get(linked.id))
							if (!path) {
								throw new Error('The file cannot be read')
							}
							notComparing()
							comparison.toggleComparisonMode()
							entered = true
							await loadFileComparison(path)
						}
						stillOpen()
					} catch (error) {
						// The reader comparing meanwhile, or another model: theirs is left as it is
						if (!entered) {
							notComparing()
						}
						stillOpen()
						throw error
					}
				},
				savedFit: async () => {
					await nextTick()
					await savedAlignmentAsked
				},
				overlay: () => comparison.setOverlay(true, modelRoot.value, fitCameraToModels, scene.value),
				overlayOffered: () => comparison.comparisonSource.value === 'version' || comparison.aligned.value,
				setSizes: ({ toleranceMm, farMm }) => {
					linkedSizesKey = changesPairKey.value
					changesToleranceMm.value = toleranceMm
					changesFarMm.value = farMm
				},
				changesOffered: () => changesAvailable.value,
				showChanges: () => toggleChanges(),
				camera: () => {
					// Those that loading, Overlay and a saved fit asked for would come a frame later
					linkCameraPlaced++
					if (linkedCameraMoved()) {
						return
					}
					// The fit first, for what a link does not hold: how far an orthographic camera draws
					fitCameraToModels(modelRoot.value, comparison.comparisonModel.value, { now: true })
					applyLinkedCamera(view, new THREE.Box3().setFromObject(modelRoot.value ?? root))
					linkedCameraMoved = cameraMoved(camera)
				},
				fail: (error) => {
					logger.warn('ThreeViewer', 'Could not open the comparison in a view link', error)
					renderPaused.value = false
					notify({ type: 'error', message: t('threedviewer', 'Couldn\'t open the comparison in this link'), timeout: 5000 })
					if (entered && comparison.isComparisonMode.value) {
						comparison.clearComparison()
						comparison.toggleComparisonMode()
					}
				},
			})
		}

		/**
		 * Fit both original and comparison models to camera view
		 * Positions models side by side and adjusts camera to show both
		 */
		const fitBothModelsToView = () => {
			if (!modelRoot.value || !comparison.comparisonModel.value) {
				logger.warn('ThreeViewer', 'Cannot fit both models: one or both models missing')
				return
			}
			// With Overlay on the two are already where they belong: only the camera moves
			if (comparison.overlayActive.value) {
				fitCameraToModels(modelRoot.value, comparison.comparisonModel.value)
				return
			}

			try {
				if (cameraBeforeCompare?.root !== toRaw(modelRoot.value)) {
					rememberCamera()
				}
				// First position the models side by side
				// Pass scene to ensure entire scene hierarchy is validated
				comparison.fitBothModelsToView(modelRoot.value, comparison.comparisonModel.value, fitCameraToModels, scene.value, modelMillimetresPerUnit.value)
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to fit both models to view', error)
				// Ensure flag is reset even on error
				if (camera.isPositioningCamera !== undefined) {
					camera.isPositioningCamera.value = false
				}
			}
		}

		/**
		 * The open file's unit changed: another file keeps its own and is drawn in the open
		 * one's, so it is laid out again, beside it. Its alignment went with the old unit.
		 */
		function layOtherFileInUnit() {
			if (comparison.comparisonSource.value === 'file') {
				comparison.setOverlay(false, modelRoot.value, fitCameraToModels, scene.value)
				fitBothModelsToView()
			}
		}

		/**
		 * The open scan was turned, and back on the grid, while something is compared with it:
		 * turn a scan compared the same way, and lay the two out and measure them again.
		 * Overlay is taken off and put back, so the place it returns the model to beside the
		 * open one is laid out afresh.
		 *
		 * @param {string} up - One of UPS
		 */
		async function turnComparedScan(up) {
			const root = modelRoot.value
			if (!comparison.hasComparisonModel.value || !root) {
				return
			}
			// An alignment holds through a turn: it is from one root's own space to the other's,
			// and a turn only turns the roots
			// The turn gave the scan a new place on the grid, and fitted the camera to it
			comparison.rememberOpenPlace(root)
			rememberCamera()
			const overlay = comparison.overlayActive.value
			if (overlay) {
				comparison.setOverlay(false, root, fitCameraToModels, scene.value)
			}
			await comparison.turnComparisonScan(up)
			fitBothModelsToView()
			comparison.computeDiffStats(root, props.filename || '', modelMillimetresPerUnit.value, diffLabels())
			if (overlay) {
				comparison.setOverlay(true, root, fitCameraToModels, scene.value)
			}
		}

		const setPerformanceMode = (mode) => {
			if (performance && typeof performance.setPerformanceMode === 'function') {
				performance.setPerformanceMode(mode, renderer.value)
				logger.info('ThreeViewer', 'Performance mode set', { mode })
			}
		}

		/**
		 * Cycle performance mode from stats overlay click
		 */
		const cyclePerformanceModeFromStats = () => {
			const modes = ['auto', 'low', 'balanced', 'high', 'ultra']
			const currentIndex = modes.indexOf(props.performanceMode)
			const nextIndex = (currentIndex + 1) % modes.length
			const nextMode = modes[nextIndex]
			emit('cycle-performance-mode', nextMode)
		}

		/**
		 * Handle view cube face click
		 * Animates camera to the selected face view
		 * @param {object} faceView - Face view data with position and label
		 */
		const handleViewCubeFaceClick = (faceView) => {
			if (!camera.camera.value || !camera.controls.value || !modelRoot.value) {
				logger.warn('ThreeViewer', 'Cannot animate to face view: camera, controls, or model not ready')
				return
			}

			try {
			// Calculate the bounding box of the model to determine distance
				const box = new THREE.Box3().setFromObject(modelRoot.value)
				const center = box.getCenter(new THREE.Vector3())
				const size = box.getSize(new THREE.Vector3())
				const maxDim = Math.max(size.x, size.y, size.z)

				// Calculate appropriate distance based on FOV
				const fov = camera.camera.value.fov * (Math.PI / 180)
				const cameraDistance = Math.abs(maxDim / Math.sin(fov / 2)) * 1.5

				// Calculate target camera position based on face direction
				const targetPosition = new THREE.Vector3()
					.copy(faceView.position)
					.multiplyScalar(cameraDistance)
					.add(center)

				// Animate camera to target position
				animateCameraToPosition(targetPosition, center, 1000)

				logger.info('ThreeViewer', 'Animating camera to face view', {
					face: faceView.label,
					targetPosition: { x: targetPosition.x, y: targetPosition.y, z: targetPosition.z },
					center: { x: center.x, y: center.y, z: center.z },
				})
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to animate to face view', error)
			}
		}

		/**
		 * Animate camera to a specific position
		 * @param {THREE.Vector3} targetPosition - Target camera position
		 * @param {THREE.Vector3} targetLookAt - Target look-at point
		 * @param {number} duration - Animation duration in ms
		 */
		const animateCameraToPosition = (targetPosition, targetLookAt, duration = 1000) => {
			if (!camera.camera.value || !camera.controls.value) return

			const startPosition = camera.camera.value.position.clone()
			const startLookAt = camera.controls.value.target.clone()
			const startTime = Date.now()

			const animate = () => {
				const elapsed = Date.now() - startTime
				const progress = Math.min(elapsed / duration, 1)

				// Easing function (ease-in-out cubic)
				const easeProgress = progress < 0.5
					? 4 * progress * progress * progress
					: 1 - Math.pow(-2 * progress + 2, 3) / 2

				// Interpolate position
				camera.camera.value.position.lerpVectors(startPosition, targetPosition, easeProgress)

				// Interpolate look-at target
				camera.controls.value.target.lerpVectors(startLookAt, targetLookAt, easeProgress)
				camera.controls.value.update()

				if (progress < 1) {
					requestAnimationFrame(animate)
				} else {
					logger.info('ThreeViewer', 'Camera animation completed')
				}
			}

			animate()
		}

		// From a note's card to its place: the view moves there and keeps its direction and
		// distance, at once for whoever asked for less motion
		const showNoteOnModel = (item) => {
			const point = noteFocus.highlightForView(item)
			if (!camera.camera.value || !camera.controls.value) return
			const from = camera.camera.value.position.clone().sub(camera.controls.value.target)
			const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
			animateCameraToPosition(from.add(point), point, still ? 1 : 500)
		}

		/**
		 * Handle controller rotation event
		 * @param root0
		 * @param root0.deltaX
		 * @param root0.deltaY
		 */
		const handleControllerRotate = ({ deltaX, deltaY }) => {
			logger.info('ThreeViewer', 'handleControllerRotate called', { deltaX, deltaY, hasCamera: !!camera.camera.value, hasControls: !!camera.controls.value })

			if (!camera.camera.value || !camera.controls.value) {
				logger.warn('ThreeViewer', 'Camera or controls not ready for rotation')
				return
			}

			try {
				camera.rotateCameraByDelta(deltaX, deltaY)
				logger.info('ThreeViewer', 'Camera rotated from controller', { deltaX, deltaY })
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to rotate camera from controller', error)
			}
		}

		/**
		 * Handle test pan event
		 * @param data
		 */
		// eslint-disable-next-line no-unused-vars
		const handleTestPan = () => {
			// Test pan handler - placeholder
		}

		/**
		 * Direct pan method that can be called from CircularController
		 * @param panDelta
		 */
		const directPan = (panDelta) => {
			if (!camera.camera.value || !camera.controls.value) {
				return
			}

			try {
			// Use the existing panCameraByDelta method
				camera.panCameraByDelta(panDelta.x, panDelta.y)
				logger.info('ThreeViewer', 'Camera panned from direct call', { x: panDelta.x, y: panDelta.y })
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to pan camera from direct call', error)
			}
		}

		/**
		 * Handle controller pan event
		 * @param root0
		 * @param root0.x
		 * @param root0.y
		 */
		// eslint-disable-next-line no-unused-vars
		const handleControllerPan = ({ x, y }) => {
			if (!camera.camera.value || !camera.controls.value) {
				return
			}

			try {
				camera.panCameraByDelta(x, y)
				logger.info('ThreeViewer', 'Camera panned from controller', { x, y })
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to pan camera from controller', error)
			}
		}

		/**
		 * Handle controller zoom event
		 * @param root0
		 * @param root0.delta
		 */
		const handleControllerZoom = ({ delta }) => {
			if (!camera.camera.value || !camera.controls.value) return

			try {
				// Zoom in = positive delta, zoom out = negative delta
				camera.zoomBy(Math.exp(delta * 0.2)) // Adjust sensitivity

				const currentDistance = camera.getCameraDistance()
				logger.info('ThreeViewer', 'Camera zoomed from controller', { delta, newDistance: currentDistance })
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to zoom camera from controller', error)
			}
		}

		/**
		 * Handle controller snap to view event
		 * @param root0
		 * @param root0.viewName
		 */
		const handleSnapToView = ({ viewName }) => {
			logger.info('ThreeViewer', 'handleSnapToView called', { viewName, hasCamera: !!camera.camera.value, hasControls: !!camera.controls.value })

			if (!camera.camera.value || !camera.controls.value) {
				logger.warn('ThreeViewer', 'Camera or controls not ready for snap')
				return
			}

			try {
				camera.snapToNamedView(viewName, VIEWER_CONFIG.controller.animationDuration)
				logger.info('ThreeViewer', 'Snapped to view from controller', { viewName })
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to snap to view from controller', error)
			}
		}

		/**
		 * Handle controller nudge camera event
		 * @param root0
		 * @param root0.direction
		 */
		const handleNudgeCamera = ({ direction }) => {
			logger.info('ThreeViewer', 'handleNudgeCamera called', { direction, hasCamera: !!camera.camera.value, hasControls: !!camera.controls.value })

			if (!camera.camera.value || !camera.controls.value) {
				logger.warn('ThreeViewer', 'Camera or controls not ready for nudge')
				return
			}

			try {
			// Convert direction to delta rotation
				const nudgeAmount = VIEWER_CONFIG.controller.arrowNudgeAmount
				const deltaMap = {
					up: { x: 0, y: -nudgeAmount },
					down: { x: 0, y: nudgeAmount },
					left: { x: nudgeAmount, y: 0 },
					right: { x: -nudgeAmount, y: 0 },
					'up-left': { x: nudgeAmount * 0.707, y: -nudgeAmount * 0.707 },
					'up-right': { x: -nudgeAmount * 0.707, y: -nudgeAmount * 0.707 },
					'down-left': { x: nudgeAmount * 0.707, y: nudgeAmount * 0.707 },
					'down-right': { x: -nudgeAmount * 0.707, y: nudgeAmount * 0.707 },
				}

				const delta = deltaMap[direction]
				if (delta) {
					camera.rotateCameraByDelta(delta.x, delta.y)
					logger.info('ThreeViewer', 'Camera nudged from controller', { direction, delta })
				} else {
					logger.warn('ThreeViewer', 'Unknown nudge direction', { direction })
				}
			} catch (error) {
				logger.error('ThreeViewer', 'Failed to nudge camera from controller', error)
			}
		}

		/**
		 * Handle controller position change event
		 * @param position
		 */
		const handleControllerPositionChange = (position) => {
			logger.info('ThreeViewer', 'Controller position changed', position)
		}

		/**
		 * Toggle controller visibility
		 */
		const toggleController = () => {
			controller.controllerVisible.value = !controller.controllerVisible.value
			controller.saveVisibility(controller.controllerVisible.value)
			logger.info('ThreeViewer', 'Controller toggled', { visible: controller.controllerVisible.value })
		}

		/**
		 * Toggle face labels visibility
		 */
		const toggleFaceLabels = () => {
			if (modelRoot.value && scene.value) {
				faceLabels.toggleLabels(modelRoot.value, scene.value)
			}
		}

		// Watchers
		// Surface a one-time toast when auto-memory-pressure trips. The flag
		// latches in usePerformance until memory drops under 70 %, so this watcher
		// only fires once per pressure event.
		watch(() => performance.memoryPressureAutoApplied?.value, (applied, wasApplied) => {
			if (applied && !wasApplied) {
				emit('push-toast', {
					type: 'warning',
					title: t('threedviewer', 'Auto-reduced quality'),
					message: t('threedviewer', 'Memory pressure detected — switched to low performance mode. You can raise it again from the performance overlay.'),
				})
			}
		})

		// Rebuild the grid + apply scene background whenever the user edits
		// their palette. Deep watch so any key change re-fires.
		watch(() => themeComposable.customPalette?.value, (palette) => {
			if (!scene.value || !palette) return
			rebuildGridForPalette()
			const bg = palette.background
			if (bg && scene.value) {
				try {
					scene.value.background = new THREE.Color(bg)
				} catch (err) {
					logger.warn('ThreeViewer', 'Invalid palette background color, ignoring', { bg })
				}
			}
		}, { deep: true })

		watch(() => props.showGrid, (val) => {
			if (grid.value) {
				grid.value.visible = val
			}
		})

		watch(() => props.showAxes, (val) => {
			if (axes.value) {
				axes.value.visible = val
			}
		})

		watch(() => props.showFaceLabels, (val) => {
			if (val && modelRoot.value) {
				faceLabels.addFaceLabels(modelRoot.value, scene.value)
			} else {
				faceLabels.clearLabels(scene.value)
			}
		})

		watch(() => props.wireframe, (val) => {
			// Through the registry, so a thumbnail draws each material's own value and
			// off gives back a wireframe the file itself set
			if (modelRoot.value) {
				setViewerWireframe(modelRoot.value, val)
			}
		})

		// The compared model has its edges too, but not as Overlay's ghost, which is there to be
		// looked through
		watch(
			() => [props.edges, modelRoot.value, comparison.comparisonModel.value, comparison.overlayActive.value],
			([on, root, compared, ghost]) => modelEdges.show(scene.value, on && root ? [root, ghost ? null : compared] : []).then(idleDrawing.wake),
		)

		// Whether the open model is small enough to have them, for the switch
		watch(modelRoot, (root) => emit('edgesFitChanged', withinEdgeLimits(outlinedMeshes(toRaw(root)))))

		watch(() => props.background, (val) => {
			if (scene.value) {
				scene.value.background = val ? new THREE.Color(val) : null
			}
		})

		watch(() => props.performanceMode, (mode) => {
			if (performance && typeof performance.setPerformanceMode === 'function') {
			// Pass renderer to enable smart detection for auto mode
			// setPerformanceMode already calls applyPerformanceSettings internally
				performance.setPerformanceMode(mode, renderer.value)
				slowModel.modeChosen()
				logger.info('ThreeViewer', 'Performance mode changed', { mode })
			}
		})

		watch(() => props.themeMode, (mode) => {
			themeComposable.setTheme(mode)
		})

		// Watch for ambient light intensity changes
		watch(() => props.ambientLightIntensity, (newIntensity) => {
			if (viewerLights) {
				setAmbientIntensity(viewerLights, newIntensity)
				logger.info('ThreeViewer', 'Ambient light intensity updated', { intensity: newIntensity })
			}
		})

		// Watch for directional light intensity changes
		watch(() => props.directionalLightIntensity, (newIntensity) => {
			if (viewerLights) {
				setDirectionalIntensity(viewerLights, newIntensity)
				logger.info('ThreeViewer', 'Directional light intensity updated', { intensity: newIntensity })
			}
		})

		// Orthographic has a camera of its own: what was given the other one follows
		watch(camera.camera, (active) => {
			if (active) {
				transformGizmo.setCamera(toRaw(active))
				progressiveTexturesComposable.setStreamingContext(active, scene.value)
			}
		})

		// Watch for autoRotate prop changes
		watch(() => props.autoRotate, (newValue) => {
			if (newValue !== camera.autoRotate.value) {
				camera.toggleAutoRotate()
			}
		})

		// Watch for autoRotateSpeed prop changes
		watch(() => props.autoRotateSpeed, (newSpeed) => {
			camera.setAutoRotateSpeed(newSpeed)
		})

		// Watch for zoomSpeed prop changes
		watch(() => props.zoomSpeed, (newSpeed) => {
			camera.setZoomSpeed(newSpeed)
		})

		// Watch for panSpeed prop changes
		watch(() => props.panSpeed, (newSpeed) => {
			camera.setPanSpeed(newSpeed)
		})

		// Watch for enableDamping prop changes
		watch(() => props.enableDamping, (enabled) => {
			camera.setDamping(enabled)
		})

		// Watch for G-code color mode prop changes
		watch(() => props.gcodeColorMode, (newMode) => {
			setGcodeColorScheme(newMode, props.gcodeSingleColor)
		})

		// Watch for G-code single color prop changes
		watch(() => props.gcodeSingleColor, (newColor) => {
			setGcodeColorScheme(props.gcodeColorMode, newColor)
		})

		// Emit loading state changes
		watch(() => modelLoading.isLoading.value, (loading) => {
			emit('loading-state-changed', loading)
			if (!loading) {
				performance.countAfresh()
			}
		})

		// Emit FPS updates (throttled)
		let lastFpsEmit = 0
		const fpsThrottle = VIEWER_CONFIG.uiTiming.fpsEmitThrottle
		watch(() => performance.currentFPS.value, (fps) => {
			const now = Date.now()
			if (now - lastFpsEmit > fpsThrottle) {
				emit('fps-updated', fps)
				lastFpsEmit = now
			}
		})

		// Watch for theme changes to update scene background
		watch(() => themeComposable.resolvedTheme.value, (newTheme) => {
			if (scene.value) {
			// Apply theme to scene background
				const themeColors = VIEWER_CONFIG.theme[newTheme] || VIEWER_CONFIG.theme.light
				if (themeColors.background) {
					scene.value.background = new THREE.Color(themeColors.background)
					logger.info('ThreeViewer', 'Scene theme applied', { theme: newTheme, background: themeColors.background })
				}
			}
		})

		// Take the model shown off the screen, and what belongs to it, before another loads
		const clearShownModel = () => {
			// A splat's splats are freed with it
			dropSplatHost()
			splat.value = null
			if (modelRoot.value) {
				scene.value.remove(modelRoot.value)
				// three keeps a geometry's arrays until it is disposed of, so without this every
				// file or plate opened in the same page stays in memory
				disposeObject(modelRoot.value)
				disposeSplat(modelRoot.value)
				modelRoot.value = null
				modelSourceFiles.value = null
			}
			comparison.originalReplaced()
			partsApi.value?.clear()
			partsRoot = null
			scadDesign.describe(null)

			// The last file's notes go with it, now: left until the next file's notes load,
			// they read in the wrong unit meanwhile, and stay if it cannot be opened
			// (useSharedNotes.leave: a text edit still waiting is saved to that file first,
			// and nothing is deleted on the server)
			sharedNotes.leave()

			// Clear model stats
			modelStatsComposable.clearStats()
			fileUnit.reset()
			fileUp.reset()
			pointCloud.value = null
			applySourceUnits(null, null)
		}

		/**
		 * Show another plate of the sliced 3MF that is open.
		 *
		 * @param {number} plate - The plate's number in the file
		 */
		const selectPlate = async (plate) => {
			if (activeLoad !== null || initializing.value) {
				return
			}
			chosenPlate = { fileId: props.fileId, plate }
			clearShownModel()
			try {
				await loadModel(props.fileId)
			} catch {
				// Logged and reported by loadModel
			}
		}

		// Watch for fileId changes to reload model when file is selected from navigation
		// Also watch filename and dir to ensure they're updated before loading
		watch([() => props.fileId, () => props.filename, () => props.dir], async ([newFileId, newFilename, newDir], [oldFileId]) => {
			// Only reload if fileId actually changed and is valid, and not during initialization
			if (newFileId && newFileId !== oldFileId && !initializing.value) {
				// Wait for Vue to update all props before loading
				await nextTick()

				logger.info('ThreeViewer', 'File changed, reloading model', {
					oldFileId,
					newFileId,
					filename: newFilename || props.filename,
					dir: newDir || props.dir,
				})

				chosenPlate = null
				clearShownModel()

				// Load new model (loadModel will use updated props.filename and props.dir)
				try {
					await loadModel(newFileId)
				} catch {
					// loadModel has logged and reported a failure already, and Cancel loading is
					// none. Don't show demo scene on error - let error state handle it
				}
			}
		}, { immediate: false })

		// Helper function to verify container is ready
		const isContainerReady = () => {
			if (!container.value) return false
			if (!(container.value instanceof HTMLElement)) return false
			// Check if element is actually in the DOM
			if (!container.value.isConnected) return false
			// Check if element has dimensions (is visible)
			if (container.value.clientWidth === 0 && container.value.clientHeight === 0) return false
			return true
		}

		// Watch container ref as fallback initialization
		watch(container, async (newContainer, oldContainer) => {
			// Only initialize if container changed from null to a value, and not already initialized
			if (newContainer && !oldContainer && !isInitialized.value) {
				logger.info('ThreeViewer', 'Container ref became available, waiting for DOM...')
				// Wait a bit to ensure the DOM element is fully ready
				await nextTick()
				await new Promise(resolve => setTimeout(resolve, 150))

				// Retry checking if container is ready
				let retries = 0
				const maxRetries = 10
				while (!isContainerReady() && retries < maxRetries && !isInitialized.value) {
					await nextTick()
					await new Promise(resolve => setTimeout(resolve, 50))
					retries++
				}

				// Double-check that container is ready
				if (isContainerReady() && !isInitialized.value) {
					logger.info('ThreeViewer', 'Container DOM element ready, initializing...', {
						width: container.value.clientWidth,
						height: container.value.clientHeight,
						isConnected: container.value.isConnected,
					})
					isInitialized.value = true
					initializing.value = true
					await initializeViewer()
				} else if (!isContainerReady()) {
					const logFn = typeof logger.debug === 'function' ? logger.debug : logger.info
					logFn('ThreeViewer', 'Container ref was set but DOM element is not ready yet, will retry', {
						hasContainer: !!container.value,
						isHTMLElement: container.value instanceof HTMLElement,
						isConnected: container.value?.isConnected,
						width: container.value?.clientWidth,
						height: container.value?.clientHeight,
					})
				}
			}
		})

		// Initialization function
		const initializeViewer = async () => {
			try {
				// Initialize dependency cache
				try {
					await initCache()
					await clearExpired()
					const stats = await getCacheStats()
					logger.info('ThreeViewer', 'Cache initialized', stats)
				} catch (error) {
					logger.warn('ThreeViewer', 'Cache init failed, continuing without cache', error)
				}

				// Initialize theme system
				themeComposable.initTheme()
				if (props.themeMode && props.themeMode !== 'auto') {
					themeComposable.setTheme(props.themeMode)
				}

				// Initialize camera auto-rotate from props
				if (props.autoRotate && !camera.autoRotate.value) {
					camera.toggleAutoRotate()
				}

				// Initialize controller visibility from props (if explicitly set to false)
				if (props.showController === false) {
					controller.controllerVisible.value = false
				}

				// Initialize controller persist position from props
				// We only need to check if it's explicitly false since it defaults to true in useController
				if (props.persistControllerPosition === false) {
				// We don't have a direct setter for this config in useController,
				// but we can just not load the position if we want to respect the setting immediately
				// However, useController loads position on init.
				// Let's rely on useController checking the config, but we need to update the config
				// or pass this prop down to CircularController.
				}

				// Initialize rotation speed
				if (props.autoRotateSpeed) {
					camera.setAutoRotateSpeed(props.autoRotateSpeed)
				}

				// Test hooks for Playwright/testing
				if (typeof window !== 'undefined') {
					window.__LOAD_STARTED = true
					window.__THREEDVIEWER_VIEWER = Object.assign({}, window.__THREEDVIEWER_VIEWER, {
						cancelLoad,
						retryLoad,
					})
				}
				await init()
			} catch (error) {
				console.error('ThreeViewer: Initialization failed', error)
				logger.error('ThreeViewer', 'Initialization failed', error)
				initializing.value = false
				isInitialized.value = false
			}
		}

		// Lifecycle
		onMounted(async () => {
			// Wait for container to be available before initializing
			await nextTick()
			// Wait for parent wrapper to be in DOM first
			let wrapperRetries = 0
			const maxWrapperRetries = 20
			while (!document.getElementById('viewer-wrapper') && wrapperRetries < maxWrapperRetries) {
				await nextTick()
				await new Promise(resolve => setTimeout(resolve, 50))
				wrapperRetries++
			}

			// Wait a bit more to ensure DOM is fully ready
			await new Promise(resolve => setTimeout(resolve, 100))

			// Now wait for container ref to be available
			let retries = 0
			const maxRetries = 30 // Increased retries
			while (!container.value && retries < maxRetries) {
				await nextTick()
				await new Promise(resolve => setTimeout(resolve, 50))
				retries++
			}

			if (!container.value) {
				console.warn('ThreeViewer: Container ref missing after waiting')
				logger.warn('ThreeViewer', 'Container not available after waiting, will retry when container ref is set', {
					retries,
					maxRetries,
					wrapperRetries,
					containerRef: container,
					parentWrapper: document.getElementById('viewer-wrapper'),
					containerElement: container.value,
				})
				// Don't initialize yet - the watch on container will handle it when it becomes available
				return
			}

			// Container is available, initialize if not already initialized
			if (!isInitialized.value) {
				isInitialized.value = true
				await initializeViewer()
			}
		})

		onBeforeUnmount(() => {
			unmounted = true
			// A model still on its way is for nobody
			cancelLoad()
			// Ends a running print-check worker and takes its overlays out of the scene
			printCheckGone = true
			printCheck.value?.dispose()
			turntable.dispose()
			walk.stop()
			scadDesign.dispose()
			versionListing?.abort()
			renderer.value?.domElement?.removeEventListener('pointermove', onPrintCheckHover)
			// Ends a running measurement of changes and takes its colours out of the scene
			versionChanges.value?.clear()

			// Note edits still waiting on their debounce are sent before the viewer goes. The
			// requests carry on after the component is gone, and tell of a refused one
			sharedNotes.leave()
			stopGuardingNotes()

			// End any active VR session and stop the XR-driven loop
			if (webxr.isSessionActive.value) {
				webxr.exitVR()
			}
			viewInAR.dispose()
			if (renderer.value?.xr?.enabled) {
				renderer.value.setAnimationLoop(null)
			}

			// Cancel animation loop
			idleDrawing.dispose()
			if (animationFrameId.value !== null) {
				cancelAnimationFrame(animationFrameId.value)
				animationFrameId.value = null
			}

			// Cleanup event listeners
			window.removeEventListener('resize', onWindowResize)

			// Clean up ResizeObserver
			if (container.value && container.value._resizeObserver) {
				container.value._resizeObserver.disconnect()
				delete container.value._resizeObserver
			}

			// Remove canvas click listener - check domElement exists
			if (renderer.value?.domElement) {
				renderer.value.domElement.removeEventListener('click', onCanvasClick)
				renderer.value.domElement.removeEventListener('pointerdown', onCanvasPointerDown)
				renderer.value.domElement.removeEventListener('pointermove', canvasPress.move)
			}
			snapHover?.dispose()

			metalReflections?.dispose()
			if (renderer.value) {
				renderer.value.dispose()
			}

			camera.dispose()
			dropSplatHost()
			modelStatsComposable.clearStats()
			modelLoading.clearModel()
			comparison.clearComparison()

			// Dispose face labels
			faceLabels.dispose()

			// Dispose animations
			animation.dispose()

			// Dispose new composables
			clippingPlane.dispose()
			lightingPresets.dispose()
			bookmarksComposable.dispose()
			explodedView.dispose()
			partsApi.value?.dispose()
			gcodeLayers.dispose()
			modelEdges.clear()
			renderMode.dispose()
			transformGizmo.dispose()

			// Dispose performance monitoring
			if (performance && typeof performance.dispose === 'function') {
				performance.dispose()
			}

			// Browsers allow only a few contexts at once, and free one that is dropped late
			renderer.value?.forceContextLoss()
		})

		return {
		// Refs
			container,
			scene,
			renderer,
			grid,
			axes,
			modelRoot,
			slidesOnly,
			pointCloud,
			setColourBy,
			setPointSize,
			setUp,
			aborting,
			initializing,

			// Computed
			isLoading,
			hasError,
			canRetry,
			progress,
			progressPercentage,
			errorState,
			isComparisonMode,
			hasComparisonModel,
			availableUnits,
			currentUnitModel,

			// Measurement
			measurement,
			closeMeasurementPanel,
			measurementActive: measurement.isActive,
			measurementPoints: measurement.points,
			measurementCount: measurement.measurementCount,
			measurements: measurement.measurements,
			measurementMode: measurement.mode,
			measurementRoundMissed: measurement.roundMissed,
			measurementSnapping: measurement.snapping,
			measurementNumber,

			// Annotation
			annotation,
			closeAnnotationPanel,
			annotationActive: annotation.isActive,
			annotations: annotation.annotations,
			annotationCount: annotation.annotationCount,
			annotationPersistenceStatus,
			sharedNotes,
			notesCanEdit,
			notesReadOnly,
			canChangeNote,
			noteStateLabel,

			// Comparison
			isComparisonLoading: comparison.isComparisonLoading,
			comparisonFilenameRef: comparison.comparisonFilename,
			diffStats: comparison.diffStats,
			comparisonSource: comparison.comparisonSource,
			aligned: comparison.aligned,
			alignMedianMm: comparison.alignMedianMm,
			alignMostMm: comparison.alignMostMm,
			alignProgress,
			toggleAlign,
			alignmentSaved,
			alignmentCanSave,
			alignmentCanEdit,
			alignmentBusy,
			saveAlignmentOfPair,
			forgetAlignmentOfPair,
			printCheck,
			printCheckActive,
			printCheckState,
			fileUnitState: fileUnit.state,
			fileUnitChosen: fileUnit.chosen,
			modelMillimetresPerUnit,
			onSetFileUnit,
			togglePrintCheck,
			turntable,
			turntableOpen,
			turntableUserId,
			turntablePublicShare,
			turntableFolder,
			turntableModelName,
			openTurntable,
			walker: walk.walker,
			toggleWalk: walk.toggle,
			onTurntableSaved,
			onTurntableSaveFailed,
			onTurntableRecordFailed,
			overlayActive: comparison.overlayActive,
			originalShown: comparison.originalShown,
			comparisonShown: comparison.comparisonShown,
			versionPicker,
			startVersionComparison,
			onVersionPicked,
			onVersionPickerCancel,
			toggleOverlay,
			toggleChanges,
			changesAvailable,
			changesState,
			changesHoverMm,
			changesToleranceMm,
			changesPerMillimetre,
			setChangesTolerance,
			changesFarMm,
			setChangesFar,
			changeLength,
			showDiffOverlay: comparison.showDiffOverlay,
			dismissDiffOverlay: comparison.dismissDiffOverlay,
			showDiffOverlayPanel: comparison.showDiffOverlayPanel,

			// Camera composable
			camera,

			// Performance
			performance,
			currentFPS: performance.currentFPS,
			currentFrameTime: performance.currentFrameTime,
			currentMemoryUsage: performance.currentMemoryUsage,
			currentDrawCalls: performance.currentDrawCalls,
			currentTriangles: performance.currentTriangles,
			currentPerformanceMode: performance.currentPerformanceMode,
			performanceModeLabel,
			currentPixelRatio: performance.currentPixelRatio,
			showPerformanceStats,
			comparisonBar,
			comparisonBarHeight,
			performancePanel,
			performancePanelHeight,
			cacheStats,

			// Animation
			animation,
			hasAnimations: hasAnimationsComputed,
			isAnimationPlaying: isAnimationPlayingComputed,
			isAnimationLooping: isAnimationLoopingComputed,
			animationCurrentTime: animation.currentTime,
			animationDuration: animation.duration,
			animationClipNames: animation.clipNames,
			animationActiveClipIndex: animation.activeClipIndex,

			// Clipping plane
			clippingPlane,

			// Lighting presets
			lightingPresets,

			// Bookmarks
			bookmarksComposable,

			// Exploded view
			explodedView,
			partsApi,
			loadParts,
			gcodeLayers,
			selectPlate,
			renderMode,
			setRenderMode,
			selectVariant,

			// Camera
			cameraType: camera.cameraType,
			animationPresets: camera.animationPresets,

			// Export state
			isExporting: exportComposable.exporting,
			exportProgress: exportComposable.exportProgress,
			eachPartStep,
			exportProgressShown,

			// Model stats
			modelStats: modelStatsComposable.modelStats,
			isSurfaceModel,
			isScan,
			showModelStats: modelStatsComposable.showStats,
			statsCurrentUnit: modelStatsComposable.currentUnit,
			statsAvailableUnits: computed(() => modelStatsComposable.getAvailableUnits()),
			statsUnitSuffix,
			statsLengthScale: modelStatsComposable.lengthScale,
			statsAreaScale: modelStatsComposable.areaScale,
			statsVolumeScale: modelStatsComposable.volumeScale,
			statsSelectedMeshUuid: modelStatsComposable.selectedMeshUuid,
			statsIsPickingMesh: isPickingMesh,
			activeMeshStats,
			activeSurfaceArea,
			activeVolume,

			// Progressive textures
			loadingTextures: progressiveTexturesComposable.loadingTextures,
			textureProgress: progressiveTexturesComposable.textureProgress,

			// Theme
			currentTheme: themeComposable.currentTheme,
			resolvedTheme: themeComposable.resolvedTheme,
			direction: themeComposable.direction,
			isRTL: themeComposable.isRTL,
			customPalette: themeComposable.customPalette,
			setPaletteColor: themeComposable.setPaletteColor,
			resetPalette: themeComposable.resetPalette,
			getEffectivePalette: themeComposable.getEffectivePalette,

			// Methods
			toggleOriginalModel,
			toggleComparisonModel,
			fitBothModelsToView,
			cancelLoad,
			retryLoad,
			clearError,
			getStageText,
			formatFileSize,
			toggleAutoRotate: camera.toggleAutoRotate,
			toggleCameraProjection,
			resetView,
			fitToView,
			getShareableViewLink,
			getViewState,
			applyLinkedParts,
			viewLinkFor,
			highlightedNoteId,
			notePlacementHeld,
			isSharedNote,
			isHighlightedNote,
			hasThread,
			noteFilter,
			annotationCounts,
			measurementCounts,
			noteMatches,
			annotationFieldValue,
			expandMentions,
			onNoteCardClick,
			showNoteOnModel,
			measurementTitle,
			copyNoteLink,
			toggleMeasurementMode,
			handleUnitChange,
			deleteMeasurement,
			toggleAnnotationMode,
			toggleTransformGizmo,
			setTransformMode,
			resetTransform,
			transformGizmo,
			deleteAnnotation,
			updateAnnotationText,
			clearAllAnnotations,
			clearAllMeasurements,
			annotationImportInput,
			exportAnnotationsJSON,
			triggerAnnotationImport,
			onAnnotationImportFile,
			toggleComparisonMode,
			directPan,
			setPerformanceMode,
			cyclePerformanceModeFromStats,
			setTheme: themeComposable.setTheme,
			togglePerformanceStats,
			toggleModelStats,
			setStatsUnit,
			selectStatsMesh,
			clearStatsMeshSelection,
			toggleStatsMeshPick,
			copyMeasurementReport,
			formatStatNumber,
			displayCount,
			displayNumber,
			displayPoint,
			formatDeltaInt,
			formatDeltaFloat,
			diffLength,
			diffDeltaClass,
			truncateLabel,
			annotationSyncLabel,
			annotationSyncTooltip,
			toggleVR,
			startViewInAR,
			webxrSupported: webxr.isSupported,
			webxrActive: webxr.isSessionActive,
			handleExport,
			getModelObject,
			setDesignValue: scadDesign.set,
			resetDesign: scadDesign.reset,
			useDesignSet: scadDesign.useSet,
			saveDesignSet: scadDesign.saveSet,
			downloadDesign,
			holdModelForSlicer,
			// Expose G-code recolor method to parent
			setGcodeColorScheme,
			handleClearCache,
			updateCacheStats,
			handleScreenshot,
			toggleFaceLabels,
			handleViewCubeFaceClick,
			toggleController,
			handleControllerRotate,
			handleControllerZoom,
			handleSnapToView,
			handleNudgeCamera,
			handleControllerPositionChange,
			hasModel: computed(() => modelRoot.value !== null),
			hasMultipleSourceFiles: computed(() => modelSourceFiles.value && modelSourceFiles.value.length > 1),
		}
	},
}
</script>

<style scoped>
.three-viewer {
	position: relative;
	width: 100%;
	height: 100%;
	min-height: 400px; /* Ensure minimum height for proper canvas sizing */
	overflow: hidden;
}

/* The model above the tools panel, in the height that leaves, less the panel's round corners */
.three-viewer.tools-sheet-open {
	height: calc(100% - var(--tdv-tools-sheet-height) + var(--tdv-radius-dialog));
	min-height: 0;
}

/* Shorter than that minimum, a phone held sideways would have the end of every card off
   the screen, and nowhere to scroll from but the canvas, which turns the model instead */
@media (height <= 500px) {
	.three-viewer {
		min-height: 240px;
	}
}

/* Ensure canvas always fills container */
/* stylelint-disable selector-pseudo-class-no-unknown */
:deep(canvas) {
	width: 100% !important;
	height: 100% !important;
	display: block;
	outline: none;
}
/* stylelint-enable selector-pseudo-class-no-unknown */

/*
 * Covers the canvas, not the bar. The top bar floats over the top edge of this same box,
 * so an overlay laid out as the whole of it sat on top of every control in the bar for as
 * long as a load lasted — Help and the Tools button were unreachable while a large model
 * arrived. Starting below the bar leaves the bar clickable; its own opaque background
 * means nothing of the canvas shows through behind it.
 */
.loading {
	position: absolute;
	top: var(--tdv-topbar-height);
	inset-inline: 0;
	bottom: 0;
	background: rgb(0 0 0 / 80%);
	display: flex;
	align-items: center;
	justify-content: center;
	z-index: 1000;
}

.loading-content {
	text-align: center;
	color: white;
	max-width: 500px;
	padding: 20px;
}

.loading-text {
	margin-bottom: 20px;
}

.loading-stage {
	font-size: 18px;
	font-weight: bold;
	margin-bottom: 10px;
}

.loading-details {
	font-size: 14px;
	opacity: 0.9;
	margin-bottom: 5px;
}

.loading-percentage {
	font-size: 24px;
	font-weight: bold;
	margin-top: 10px;
	color: var(--tdv-color-primary-text);
}

.loading-actions {
	margin-top: 20px;
	display: flex;
	gap: 10px;
	justify-content: center;
}

.loading-spinner {
	width: 40px;
	height: 40px;
	border: 4px solid rgb(255 255 255 / 30%);
	border-top: 4px solid white;
	border-radius: 50%;
	animation: spin 1s linear infinite;
	margin: 0 auto 20px;
}

@keyframes spin {
	0% { transform: rotate(0deg); }
	100% { transform: rotate(360deg); }
}

/* Export progress overlay */
.export-progress-overlay {
	position: absolute;
	top: 0;
	inset-inline: 0;
	bottom: 0;
	background: rgb(0 0 0 / 85%);
	display: flex;
	align-items: center;
	justify-content: center;
	z-index: 1500;
	backdrop-filter: blur(4px);
}

.export-progress-content {
	text-align: center;
	color: white;
	max-width: 400px;
	padding: 30px;
	background: rgb(0 0 0 / 70%);
	border-radius: 12px;
	border: 1px solid rgb(255 255 255 / 10%);
	box-shadow: 0 8px 32px rgb(0 0 0 / 30%);
}

.export-icon {
	font-size: 48px;
	margin-bottom: 16px;
	animation: pulse 2s ease-in-out infinite;
}

@keyframes pulse {
	0%, 100% { transform: scale(1); opacity: 1; }
	50% { transform: scale(1.1); opacity: 0.8; }
}

.export-stage {
	font-size: 16px;
	font-weight: 500;
	margin-bottom: 12px;
	color: #fff;

	/* A part's name in "Writing part 2 of 5: …" may be one long word */
	overflow-wrap: anywhere;
}

.export-percentage {
	font-size: 28px;
	font-weight: bold;
	margin-bottom: 16px;
	color: var(--tdv-color-primary-text);
}

.export-progress-overlay.mobile .export-progress-content {
	max-width: 90%;
	padding: 20px;
}

.export-progress-overlay.mobile .export-icon {
	font-size: 36px;
}

.export-progress-overlay.mobile .export-stage {
	font-size: 14px;
}

.export-progress-overlay.mobile .export-percentage {
	font-size: 24px;
}

/* Model Statistics Panel */

/*
 * Canvas chrome, drawn like the rest of it. Surface, blur and text colour come from
 * .tdv-panel--hud, structure and shadow from .tdv-panel; what is left here is where it
 * sits.
 *
 * This was a light panel for a while, on the reasoning that it reads numbers rather than
 * the scene. What that missed is that it reads them *over* the scene, alongside the
 * performance HUD — so the app drew a light card and a dark card on the same rendered
 * model, and which of the two the eye took as chrome depended on the model.
 */
.model-stats-overlay {
	position: absolute;
	top: calc(var(--tdv-topbar-height) + 24px);
	inset-inline-start: 20px;
	z-index: 300;
	display: flex;
	flex-direction: column;
	width: min(320px, calc(100% - 40px));

	/* Never past the end of the viewer, where its last rows could not be scrolled to */
	max-height: min(600px, calc(100% - var(--tdv-topbar-height) - 44px));
}

.stats-panel-header {
	flex-shrink: 0;
	padding: 12px 10px 12px 18px;
}

.stats-title-group {
	display: flex;
	align-items: center;
	gap: 12px;
}

.stats-title-group .format-icon-text {
	font-size: 12px;
	font-weight: 700;
	line-height: 1;
	padding: 4px 8px;

	/* Outlined rather than filled, per the sheet. Drawn in the HUD's own foreground rather
	   than the instance's primary, which is chosen for contrast against Nextcloud's page
	   background and can be a near-black on this surface. */
	border: 1px solid var(--tdv-hud-border);
	border-radius: 8px;
	color: var(--tdv-hud-text);
	letter-spacing: 0.5px;
	display: flex;
	align-items: center;
	justify-content: center;
	min-width: 40px;
}

.stats-panel-header h3 {
	margin: 0;
	font-size: var(--tdv-font-size-section);
	font-weight: var(--tdv-font-weight-bold);
	color: var(--tdv-hud-text);
}

/*
 * Doubled for the same reason .tdv-btn is: Nextcloud's `button:not(...)` rule scores
 * (0,1,1) and would otherwise decide this button's colour, and its hover and pressed
 * states, out from under the panel.
 */
.close-stats-btn.close-stats-btn {
	color: var(--tdv-hud-text-secondary);
	border-radius: 4px;
	transition: background 0.2s ease;
}

.close-stats-btn.close-stats-btn:hover,
.close-stats-btn.close-stats-btn:focus,
.close-stats-btn.close-stats-btn:focus-visible {
	background: var(--tdv-hud-hover-bg);
	color: var(--tdv-hud-text);
}

.close-stats-btn.close-stats-btn:active {
	background: var(--tdv-hud-hover-bg) !important;
	color: var(--tdv-hud-text) !important;
}

.stats-panel-content {
	flex: 1;
	overflow-y: auto;
	padding: 16px 20px;
}

.stats-section {
	margin-bottom: 20px;
	padding-bottom: 16px;
	border-bottom: 1px solid var(--tdv-hud-border);
}

.stats-section:last-child {
	border-bottom: none;
	margin-bottom: 0;
}

.stats-section h4 {
	margin: 0 0 12px;
	font-size: 14px;
	font-weight: 600;
	color: var(--tdv-hud-text);
}

/* Deep, for the rows of a scan, a splat and a drawing, which are components of their own */
/* stylelint-disable selector-pseudo-class-no-unknown */
:deep(.stat-row) {
	display: flex;
	justify-content: space-between;
	align-items: center;
	padding: 6px 0;
	font-size: 13px;
}

/* The label half of a readout, and the value half. Both follow the panel's surface — they
   have already been white on white once, when the surface changed and they did not. */
:deep(.stat-row span:first-child) {
	color: var(--tdv-hud-text-secondary);
}

:deep(.stat-row .stat-value) {
	font-family: var(--tdv-font-mono);
	font-weight: var(--tdv-font-weight-medium);
	color: var(--tdv-hud-text);
}
/* stylelint-enable selector-pseudo-class-no-unknown */

.material-list {
	display: flex;
	flex-direction: column;
	gap: 6px;
}

.material-item {
	gap: 12px;
	display: flex;
	justify-content: space-between;
	padding: 8px 12px;
	background: var(--tdv-hud-sunken-bg);
	border-radius: 4px;
	font-size: 12px;
}

.material-name {
	/* The name is the part worth reading, so it takes the space and truncates; the type
	   keeps its own width rather than being pushed into the name. */
	overflow: hidden;
	flex: 1;
	color: var(--tdv-hud-text);
	font-weight: 500;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.material-type {
	flex-shrink: 0;
	color: var(--tdv-hud-text-secondary);
	font-size: 11px;
}

/* "No textures", "+ 3 more". Text that has been the same colour as its own background
   once already, which reads as a section that rendered nothing rather than as text. */
.no-items {
	color: var(--tdv-hud-text-secondary);
	font-style: italic;
	font-size: 12px;
	padding: 8px 0;
}

.more-items {
	color: var(--tdv-hud-text-secondary);
	font-size: 12px;
	padding: 8px 12px;
	text-align: center;
	font-style: italic;
}

/* Measurements section: unit picker, watertightness, per-mesh breakdown */
.stats-section-header {
	display: flex;
	justify-content: space-between;
	align-items: center;
	gap: 8px;
	margin-bottom: 10px;
}

.stats-section-header h4 {
	margin: 0;
}

/* Doubled: Nextcloud styles every select on the page through a rule that outscores a
   single class, so the panel would lose this control's colours to the page's. */
.stats-unit-select.stats-unit-select {
	background: var(--tdv-hud-sunken-bg);
	color: var(--tdv-hud-text);
	border: 1px solid var(--tdv-hud-border);
	border-radius: 4px;
	padding: 4px 6px;
	font-size: 12px;
	cursor: pointer;
}

/* The list itself is drawn by the platform, on the platform's surface — so its options
   have to be legible there rather than on this panel. */
.stats-unit-select.stats-unit-select option {
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
}

.stats-unit-select.stats-unit-select:focus {
	outline: 2px solid var(--tdv-hud-text);
}

.stats-watertight-row {
	margin-bottom: 10px;
}

.stats-file-unit {
	margin-bottom: 10px;
}

/*
 * One chip, three foregrounds — the same treatment the HUD gives a live value, for the
 * same reason: the state is in the word, and a filled panel-status chip on this surface is
 * a bright block that draws the eye to whichever badge happens to be showing rather than
 * to the one that says something is wrong. Outlined, as the status colours are picked for
 * the panel's own surface.
 */
.stats-badge {
	display: inline-block;
	padding: 3px 7px;
	border: 1px solid var(--tdv-hud-border);
	border-radius: 4px;
	font-size: 12px;
	font-weight: 500;
	cursor: default;
}

.stats-badge-ok {
	color: var(--tdv-hud-success);
}

.stats-badge-warn {
	color: var(--tdv-hud-warning);
}

/* Neutral rather than dim: the chip is already the lightest surface in the panel, and the
   secondary text colour on it measures 3.06:1 — over the line, with nothing to spare. */
.stats-badge-unknown {
	color: var(--tdv-hud-text);
}

.stats-selected-row {
	display: flex;
	justify-content: space-between;
	align-items: center;
	padding: 6px 8px;
	margin-bottom: 6px;
	background: rgb(33 150 243 / 18%);
	border-radius: 4px;
	font-size: 12px;
}

.stats-selected-label {
	color: var(--tdv-hud-text);
}

/* Doubled, like every other bare button on this surface: Nextcloud's own button rule sets
   a background and a text colour and outscores a single class. */
.stats-link-btn.stats-link-btn {
	background: transparent;
	border: none;
	color: var(--tdv-hud-accent-text);
	font-size: 12px;
	cursor: pointer;
	padding: 0;
	text-decoration: underline;
}

.stats-link-btn.stats-link-btn:hover,
.stats-link-btn.stats-link-btn:focus,
.stats-link-btn.stats-link-btn:focus-visible {
	background: transparent;
	color: var(--tdv-hud-text);
}

/* Nextcloud's pressed rule carries enough `:not()`s to outscore the doubled class, and a
   click leaves a button focused but not focus-visible — so without this the button keeps
   the page's pressed colours for as long as it holds focus. */
.stats-link-btn.stats-link-btn:active {
	background: transparent !important;
	color: var(--tdv-hud-text) !important;
}

.per-mesh-panel {
	margin-top: 12px;
	padding-top: 10px;
	border-top: 1px dashed var(--tdv-hud-border);
}

.per-mesh-header {
	font-size: 12px;
	color: var(--tdv-hud-text-secondary);
	margin-bottom: 6px;
}

.per-mesh-list {
	list-style: none;
	margin: 0;
	padding: 0;
	max-height: 180px;
	overflow-y: auto;
	display: flex;
	flex-direction: column;
	gap: 4px;
}

/* Doubled, like the panel's other buttons; the margin comes from a Nextcloud rule that
   outranks that too. */
.per-mesh-item.per-mesh-item {
	display: grid;
	grid-template-columns: 1fr auto auto;
	column-gap: 8px;
	align-items: center;
	width: 100%;
	min-height: 0;
	margin: 0 !important;
	padding: 6px 8px;
	border: none;
	background: var(--tdv-hud-sunken-bg);
	border-radius: 4px;
	font-size: 12px;
	font-weight: normal;
	text-align: start;
	cursor: pointer;
	transition: background-color 0.15s ease;
}

.per-mesh-item.per-mesh-item:hover,
.per-mesh-item.per-mesh-item:focus {
	background: var(--tdv-hud-hover-bg);
}

.per-mesh-item.per-mesh-item:active {
	background: var(--tdv-hud-hover-bg) !important;
}

.per-mesh-item.per-mesh-item.is-selected {
	background: rgb(33 150 243 / 28%);
	outline: 1px solid rgb(33 150 243 / 55%);
}

/* After the picked row's outline, which it replaces, and inside the row: the list scrolls,
   and would cut a ring drawn around it */
.per-mesh-item.per-mesh-item:focus-visible {
	outline: 2px solid var(--tdv-hud-text);
	outline-offset: -2px;
}

.per-mesh-item:hover .per-mesh-meta,
.per-mesh-item:focus .per-mesh-meta,
.per-mesh-item.is-selected .per-mesh-meta {
	color: var(--tdv-hud-text);
}

.per-mesh-name {
	color: var(--tdv-hud-text);
	font-weight: 500;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.per-mesh-meta {
	color: var(--tdv-hud-text-secondary);
	font-family: var(--tdv-font-mono);
	font-size: 11px;
	text-align: right;
}

.per-mesh-flag {
	font-size: 12px;
	color: var(--tdv-hud-warning);
}

.per-mesh-flag-ok {
	color: var(--tdv-hud-success);
}

.stats-actions {
	display: flex;
	gap: 8px;
	margin-top: 12px;
	flex-wrap: wrap;
}

/* Doubled, as everywhere else on this surface: a single class loses this button's
   background and text colour to Nextcloud's own button rule. */
.stats-action-btn.stats-action-btn {
	flex: 1 1 auto;
	min-width: 120px;
	padding: 6px 10px;
	background: var(--tdv-hud-sunken-bg);
	color: var(--tdv-hud-text);
	border: 1px solid var(--tdv-hud-border);
	border-radius: 4px;
	font-size: 12px;
	cursor: pointer;
	transition: background-color 0.15s ease, border-color 0.15s ease;
}

.stats-action-btn.stats-action-btn:hover,
.stats-action-btn.stats-action-btn:focus,
.stats-action-btn.stats-action-btn:focus-visible {
	background: var(--tdv-hud-hover-bg);
	color: var(--tdv-hud-text);
}

.stats-action-btn.stats-action-btn:active {
	background: var(--tdv-hud-hover-bg) !important;
	color: var(--tdv-hud-text) !important;
}

/* Pick-a-mesh is a mode, not a press — it stays on until a mesh is clicked, so it has to
   outrank the pressed state above rather than sit beside it. */
.stats-action-btn.stats-action-btn.is-active,
.stats-action-btn.stats-action-btn.is-active:active {
	background: rgb(33 150 243 / 35%) !important;
	border-color: rgb(33 150 243 / 70%);
}

/* Mobile adjustments for stats panel */

/* Over the comparison and Print check, which are at the same place on a phone. Part of the
   model stays in sight, to pick a mesh on. */
.model-stats-overlay.mobile {
	top: calc(var(--tdv-topbar-height) + 10px);
	inset-inline: 10px;
	z-index: 310;
	width: auto;
	max-height: min(60%, calc(100% - var(--tdv-topbar-height) - 20px));
}

.model-stats-overlay.mobile .stats-panel-header {
	padding: 12px 16px;
}

.model-stats-overlay.mobile .stats-panel-content {
	padding: 12px 16px;
}

/* stylelint-disable-next-line selector-pseudo-class-no-unknown */
.model-stats-overlay.mobile :deep(.stat-row) {
	font-size: 12px;
}

.error-display {
	position: absolute;
	top: calc(var(--tdv-topbar-height) + 16px);
	inset-inline: 20px;
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
	padding: 20px;
	border: 1px solid var(--tdv-color-error);
	border-inline-start-width: 4px;
	border-radius: 8px;
	z-index: 1001;
}

.error-display .error-icon {
	color: var(--tdv-color-error);
}

/* Clear of the open tool panel, which stacks above the viewer's content */
.error-display.is-offset {
	inset-inline-end: 352px;
}

/* Texture Progress Indicator */
.texture-progress-indicator {
	position: absolute;
	bottom: 10px;
	inset-inline-end: 10px;
	background: rgb(0 0 0 / 85%);
	color: white;
	padding: 12px 16px;
	border-radius: 8px;
	font-size: 12px;
	z-index: 250;
	display: flex;
	align-items: center;
	gap: 8px;
	border: 1px solid rgb(255 255 255 / 20%);
	box-shadow: 0 4px 12px rgb(0 0 0 / 30%);
	backdrop-filter: blur(10px);
	min-width: 200px;
}

.texture-icon {
	font-size: 16px;
	line-height: 1;
}

.texture-status {
	flex: 1;
	font-size: 11px;
	color: var(--tdv-color-text);
}

.mini-progress-bar {
	width: 80px;
	height: 4px;
	background: rgb(255 255 255 / 20%);
	border-radius: 2px;
	overflow: hidden;
}

.progress-fill {
	height: 100%;
	background: var(--tdv-color-primary);
	transition: width 0.3s ease;
	border-radius: 2px;
}

.texture-progress-indicator.mobile {
	bottom: 60px;
	inset-inline: 10px;
	font-size: 11px;
}

/* Performance Stats Overlay */

/*
 * Surface, radius, blur and text colour come from .tdv-hud; what is left here is where
 * the panel sits and how wide it is. The !important flags are gone with them: they were
 * on every declaration, so any of these values could only ever be overridden by another
 * !important, and none of them was defending against anything.
 */
.performance-stats {
	position: absolute;
	bottom: 24px;
	inset-inline-start: 24px;
	z-index: 900;
	width: 220px;
	gap: 6px;
}

.stats-header {
	display: flex;
	align-items: center;
	gap: 8px;
}

.stats-title {
	flex: 1;
	font-size: var(--tdv-font-size-secondary);
	font-weight: var(--tdv-font-weight-bold);
}

/*
 * One neutral chip, per the sheet, rather than a colour per mode. Five colours for five
 * modes said nothing the word inside the chip did not already say, and spent the HUD's
 * only accent on which mode is selected instead of on the readout that is in trouble.
 */
.stats-mode {
	display: inline-flex;
	align-items: center;
	text-transform: uppercase;
}

.stats-mode.clickable {
	border: none;
	cursor: pointer;
	transition: opacity 0.2s, transform 0.1s;
}

.stats-mode.clickable:hover {
	opacity: 0.8;
	transform: scale(1.05);
}

.stats-mode.clickable:active {
	transform: scale(0.95);
}

.stats-grid {
	display: flex;
	flex-direction: column;
	gap: 6px;
}

.stat-item {
	align-items: center;
}

.stat-item.cache-stats {
	border-top: 1px solid var(--tdv-hud-border);
	padding-top: 6px;
	margin-top: 4px;
}

/*
 * A live value in one of three states. The sheet colours these as text rather than as
 * filled chips — a chip per row turns a six-row readout into six coloured blocks, and
 * the point of the colour is the one row that is not fine.
 */
.stat-item .stat-value.good {
	color: var(--tdv-hud-success);
}

.stat-item .stat-value.warning {
	color: var(--tdv-hud-warning);
}

.stat-item .stat-value.poor {
	color: var(--tdv-hud-error);
}

.comparison-controls {
	position: absolute;
	top: 60px; /* Position below main toolbar */
	inset-inline-end: 8px;
	z-index: 160; /* Over the 3D controller, which is in this corner right to left */
	padding: 6px 8px;
	border-radius: 8px;
	display: flex;
	flex-direction: column;
	gap: 6px;
	align-items: center;
	transition: all 0.3s ease;
	border: 1px solid var(--tdv-hud-border);
	box-shadow: 0 4px 12px rgb(0 0 0 / 15%);
	max-width: calc(100% - 16px);
}

/* Beside the tools panel while it is open: it is where Compare is started. The buttons wrap
   before they reach the 3D controller, which starts in the other corner. */
.comparison-controls.is-offset {
	inset-inline-end: 352px;
	max-width: max(190px, calc(100% - 352px - 262px));
}

.comparison-loading {
	flex-direction: row;
	gap: 8px;
	max-width: min(320px, calc(100% - 16px));
	font-size: 12px;
}

.comparison-loading-name {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

/* A long name gives way, not the button */
.comparison-loading .comparison-btn {
	flex-shrink: 0;
}

.comparison-buttons {
	display: flex;
	gap: 4px;
	align-items: center;
	flex-wrap: wrap;
}

.comparison-diff-overlay {
	position: absolute;

	/* Just below comparison-controls, however many rows its buttons take */
	--diff-top: calc(64px + var(--comparison-bar-height, 46px));

	top: var(--diff-top);
	inset-inline-end: 8px;
	z-index: 160;
	padding: 8px 10px 10px;
	border-radius: 8px;
	border: 1px solid var(--tdv-hud-border);
	box-shadow: 0 4px 12px rgb(0 0 0 / 25%);
	min-width: 250px;
	max-width: 320px;
	max-height: calc(100% - var(--diff-top) - 8px);
	overflow-y: auto;
	font-size: 11px;
	display: flex;
	flex-direction: column;

	/* The compared model's colour, against the panel's surface in either theme; the open
	   model's is the accent */
	--diff-comparison: #ffc78f;
}

.theme--dark .comparison-diff-overlay {
	--diff-comparison: #8a3d00;
}

.comparison-diff-overlay > * {
	flex-shrink: 0;
}

/* Beside the tools panel while it is open, as the measurement panel is: under it, the
   Changes key's size field and Automatic could not be reached */
.comparison-diff-overlay.is-offset {
	inset-inline-end: 352px;
}

.comparison-diff-overlay .diff-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-bottom: 6px;
}

.comparison-diff-overlay .diff-title {
	font-weight: 600;
	font-size: 12px;
}

.comparison-diff-overlay .diff-close-btn {
	background: transparent;
	color: var(--tdv-hud-text);
	border: none;
	font-size: 18px;
	line-height: 1;
	cursor: pointer;
	padding: 0 4px;
	min-height: 22px;
	border-radius: 4px;
}

.comparison-diff-overlay .diff-close-btn:hover {
	background: var(--tdv-hud-hover-bg);
}

.comparison-diff-overlay .diff-labels {
	display: flex;
	align-items: center;
	gap: 6px;
	font-size: 10px;
	margin-bottom: 6px;
	flex-wrap: nowrap;
}

.comparison-diff-overlay .diff-label {
	flex: 1 1 0;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.comparison-diff-overlay .diff-label-orig {
	color: var(--tdv-hud-accent-text);
}

.comparison-diff-overlay .diff-label-comp {
	color: var(--diff-comparison);
	text-align: end;
}

.comparison-diff-overlay .diff-label-vs {
	flex: 0 0 auto;
	color: var(--tdv-hud-text-secondary);
}

.comparison-diff-overlay .diff-aligned {
	margin: 6px 0 0;
	font-size: 11px;
	color: var(--tdv-hud-text-secondary);
}

.comparison-diff-overlay .diff-aligned-action {
	min-height: 0;
	margin-inline-start: 6px;
	padding: 1px 8px;
	font-size: 11px;
}

.comparison-diff-overlay .diff-table {
	width: 100%;
	border-collapse: collapse;
	font-size: 11px;
}

.comparison-diff-overlay .diff-table th,
.comparison-diff-overlay .diff-table td {
	padding: 3px 4px;
	text-align: end;
	font-variant-numeric: tabular-nums;
}

.comparison-diff-overlay .diff-table th:first-child,
.comparison-diff-overlay .diff-table td:first-child {
	text-align: start;
	color: var(--tdv-hud-text-secondary);
}

/* Numbers run left to right in every language, so a difference keeps its sign before it */
.comparison-diff-overlay .diff-table td:not(:first-child) {
	direction: ltr;
}

[dir="rtl"] .comparison-diff-overlay .diff-table td:not(:first-child) {
	text-align: start;
}

.comparison-diff-overlay .diff-table thead th {
	font-weight: 600;
	font-size: 10px;
	border-bottom: 1px solid var(--tdv-hud-border);
}

.comparison-diff-overlay .diff-table tbody tr + tr td {
	border-top: 1px solid var(--tdv-hud-sunken-bg);
}

.comparison-diff-overlay .diff-col-orig {
	color: var(--tdv-hud-accent-text);
}

.comparison-diff-overlay .diff-col-comp {
	color: var(--diff-comparison);
}

.comparison-diff-overlay .diff-col-delta.delta-pos {
	color: var(--tdv-hud-success);
	font-weight: 600;
}

.comparison-diff-overlay .diff-col-delta.delta-neg {
	color: var(--tdv-hud-error);
	font-weight: 600;
}

.comparison-diff-overlay .diff-col-delta.delta-zero {
	color: var(--tdv-hud-text-secondary);
}

.comparison-diff-overlay.mobile {
	top: auto;
	bottom: 8px;
	inset-inline: 8px;
	min-width: 0;
	max-width: none;
	max-height: min(40%, calc(100% - var(--tdv-topbar-height) - var(--comparison-bar-height, 46px) - 16px));
}

/* Where the card is too short for both, the key to the colours comes before the table: it is
   what Changes was pressed for */
.comparison-diff-overlay.mobile .diff-table,
.comparison-diff-overlay.mobile .diff-aligned {
	order: 1;
}

@media (height <= 500px) {
	.comparison-diff-overlay .diff-table,
	.comparison-diff-overlay .diff-aligned {
		order: 1;
	}
}

/* Outlined, and filled while what it turns on is on */
.comparison-btn.comparison-btn {
	font-size: 11px;
	line-height: 1;
	padding: 6px 8px;
	background: transparent;
	color: var(--tdv-hud-text);
	border: 1px solid var(--tdv-hud-text-secondary);
	border-radius: 6px;
	cursor: pointer;
	display: flex;
	align-items: center;
	gap: 4px;
	transition: all 0.2s ease;
	touch-action: manipulation;
	min-height: 32px;
	font-weight: 500;
	position: relative;
	overflow: hidden;
}

.comparison-btn.comparison-btn[aria-pressed="true"] {
	background: var(--tdv-color-primary);
	color: var(--tdv-color-on-primary);
	border-color: var(--tdv-color-primary);
}

.comparison-btn.comparison-btn::before {
	content: '';
	position: absolute;
	top: 0;
	inset-inline-start: -100%;
	width: 100%;
	height: 100%;
	background: linear-gradient(90deg, transparent, rgb(255 255 255 / 20%), transparent);
	transition: left 0.5s;
}

.comparison-btn.comparison-btn:hover::before {
	inset-inline-start: 100%;
}

.comparison-btn.comparison-btn:hover,
.comparison-btn.comparison-btn:focus {
	background: var(--tdv-hud-hover-bg);
	color: var(--tdv-hud-text);
}

.comparison-btn.comparison-btn[aria-pressed="true"]:hover,
.comparison-btn.comparison-btn[aria-pressed="true"]:focus {
	background: var(--tdv-color-primary-hover);
	color: var(--tdv-color-on-primary);
}

.comparison-btn.comparison-btn:hover {
	transform: translateY(-1px);
}

.comparison-btn.comparison-btn:active {
	background: var(--tdv-hud-hover-bg) !important;
	color: var(--tdv-hud-text) !important;
}

.comparison-btn.comparison-btn[aria-pressed="true"]:active {
	background: var(--tdv-color-primary-hover) !important;
	color: var(--tdv-color-on-primary) !important;
}

.btn-icon {
	font-size: 12px;
	line-height: 1;
}

.btn-text {
	font-size: 10px;
	white-space: nowrap;
}

/* On a phone: across the screen under the bar, wrapping, with buttons a thumb can press.
   They keep their words, as two of them have the same icon. */
.comparison-controls.mobile {
	top: calc(var(--tdv-topbar-height) + 4px);
	inset-inline: 4px;
	max-width: none;
}

.comparison-controls.mobile .comparison-btn {
	min-height: 44px;
}

/* Accessibility improvements for comparison controls */
.comparison-btn.comparison-btn:focus-visible {
	outline: 2px solid var(--tdv-color-primary);
	outline-offset: 2px;
	box-shadow: 0 0 0 4px rgb(13 71 161 / 20%);
}

/* High contrast mode for comparison controls */
@media (prefers-contrast: high) {
	.comparison-btn.comparison-btn {
		border: 2px solid currentcolor;
	}

	.comparison-controls {
		border: 2px solid var(--tdv-hud-text-secondary);
	}
}

/* Reduced motion for comparison controls */
@media (prefers-reduced-motion: reduce) {
	.comparison-btn.comparison-btn::before {
		display: none;
	}

	.comparison-btn.comparison-btn:hover {
		transform: none;
	}

	.comparison-controls {
		transition: none;
	}
}

/*
 * Measurements and annotations: one panel, drawn twice.
 *
 * Both were black boxes outlined in a saturated primary — `#0f0` for measurements, `#f00`
 * for annotations, headings to match, set in Arial. That is the palette you reach for to
 * make an overlay findable while you are building it, and the same decision as the
 * fluorescent green the ground grid carried for years. Neither panel had been touched
 * since; nothing failed, because each rendered exactly as its own styles asked.
 *
 * They share this block rather than each carrying a copy. The two are the same object —
 * a titled card over the canvas, a row of actions, an instruction, a list of entries with
 * a delete — and the pair that came before differed in every measurement of padding,
 * radius and colour, none of it deliberately.
 *
 * Surface and text come from .tdv-panel--hud, the same tokens as the performance HUD and
 * the statistics panel; what is here is the layout.
 */
.canvas-panel {
	position: absolute;

	/* Clear of the viewer's own bar, and of Nextcloud's above it. */
	top: calc(var(--tdv-topbar-height) + 16px);
	inset-inline-end: 16px;
	z-index: 250;
	display: flex;
	flex-direction: column;
	width: 320px;
	max-height: calc(100% - var(--tdv-topbar-height) - 32px);
}

/*
 * The tools panel is 320px at the same edge and sits above these in the stacking order,
 * so a panel it opens has to step aside or it is simply not there. The measurement panel
 * spent its whole life underneath it: switching the mode on produced no visible change
 * beyond the row's own "Active" badge.
 */
.canvas-panel.is-offset {
	inset-inline-end: 352px;
}

.canvas-panel-header h3 {
	display: inline-flex;
	gap: 8px;
	align-items: center;
	margin: 0;
	font-size: var(--tdv-font-size-section);
	font-weight: var(--tdv-font-weight-bold);
	color: var(--tdv-hud-text);
}

/* Doubled, like every button on this surface: Nextcloud's own button rule sets a
   background and a text colour through a selector a single class does not beat. */
.canvas-panel-close.canvas-panel-close,
.canvas-panel-link.canvas-panel-link,
.canvas-panel-delete.canvas-panel-delete {
	color: var(--tdv-hud-text-secondary);
	border-radius: 4px;
	transition: background 0.2s ease;
}

.canvas-panel-close.canvas-panel-close:hover,
.canvas-panel-close.canvas-panel-close:focus,
.canvas-panel-close.canvas-panel-close:focus-visible,
.canvas-panel-link.canvas-panel-link:hover,
.canvas-panel-link.canvas-panel-link:focus,
.canvas-panel-link.canvas-panel-link:focus-visible {
	background: var(--tdv-hud-hover-bg);
	color: var(--tdv-hud-text);
}

.canvas-panel-close.canvas-panel-close:active,
.canvas-panel-link.canvas-panel-link:active {
	background: var(--tdv-hud-hover-bg) !important;
	color: var(--tdv-hud-text) !important;
}

.canvas-panel-content {
	display: flex;
	flex: 1;
	flex-direction: column;
	gap: 12px;
	overflow-y: auto;
	padding: 14px 18px 16px;
}

.canvas-panel-actions {
	display: flex;
	gap: 8px;
	align-items: center;
}

.canvas-panel-select.canvas-panel-select {
	flex: 1;
	min-width: 0;
	height: 34px;
	padding: 0 10px;
	background: var(--tdv-hud-sunken-bg);
	color: var(--tdv-hud-text);
	border: 1px solid var(--tdv-hud-border);
	border-radius: 8px;
	font-size: var(--tdv-font-size-secondary);
	cursor: pointer;
}

/* The list is drawn by the platform, on the platform's surface, so its options have to be
   legible there rather than on this panel. */
.canvas-panel-select.canvas-panel-select option {
	background: var(--tdv-color-surface);
	color: var(--tdv-color-text);
}

.canvas-panel-outline.canvas-panel-outline {
	height: 34px;
	padding: 0 14px;
	background: transparent;
	border: 2px solid var(--tdv-hud-text-secondary);
	border-radius: 17px;
	color: var(--tdv-hud-text);
	font-size: var(--tdv-font-size-secondary);
	font-weight: var(--tdv-font-weight-medium);
	font-family: inherit;
	cursor: pointer;
}

/* Alone in the panel's column, a full list below would squeeze it flat */
.canvas-panel-content > .canvas-panel-outline {
	flex-shrink: 0;
}

.canvas-panel-outline.canvas-panel-outline:hover:not(:disabled),
.canvas-panel-outline.canvas-panel-outline:focus:not(:disabled),
.canvas-panel-outline.canvas-panel-outline:focus-visible:not(:disabled) {
	background: var(--tdv-hud-hover-bg);
	color: var(--tdv-hud-text);
}

.canvas-panel-outline.canvas-panel-outline:active:not(:disabled) {
	background: var(--tdv-hud-hover-bg) !important;
	color: var(--tdv-hud-text) !important;
}

/*
 * Destructive, so it is the only coloured thing in the panel — and text rather than a
 * filled block, per the sheet. "Clear all" that shouts louder than the readings it would
 * delete is the wrong way round.
 */
.canvas-panel-danger.canvas-panel-danger {
	height: 34px;
	margin-inline-start: auto;
	padding: 0 14px;
	background: transparent;
	border: none;
	border-radius: 17px;
	color: var(--tdv-hud-error);
	font-size: var(--tdv-font-size-secondary);
	font-weight: var(--tdv-font-weight-medium);
	font-family: inherit;
	cursor: pointer;
}

.canvas-panel-danger.canvas-panel-danger:hover:not(:disabled),
.canvas-panel-danger.canvas-panel-danger:focus:not(:disabled),
.canvas-panel-danger.canvas-panel-danger:focus-visible:not(:disabled) {
	background: var(--tdv-hud-hover-bg);
	color: var(--tdv-hud-error);
}

.canvas-panel-danger.canvas-panel-danger:active:not(:disabled) {
	background: var(--tdv-hud-hover-bg) !important;
	color: var(--tdv-hud-error) !important;
}

.canvas-panel-outline:disabled,
.canvas-panel-danger:disabled {
	opacity: 0.4;
	cursor: not-allowed;
}

/* What to do to get an entry into the list. Both modes need two or one click on the model
   itself, which is not discoverable from a panel that only ever shows results. */
.canvas-panel-hint {
	margin: 0;
	color: var(--tdv-hud-text-secondary);
	font-size: var(--tdv-font-size-secondary);
}

.canvas-panel-card {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 12px 14px;
	border: 1px solid var(--tdv-hud-border);
	border-radius: 12px;
}

/* The note a link pointed at: drawn in the HUD's own foreground, and focused when the
   panel opens on it, so a keyboard user starts from it too */
.canvas-panel-card.is-highlighted {
	border-color: var(--tdv-hud-text);
	box-shadow: inset 0 0 0 1px var(--tdv-hud-text);
}

.canvas-panel-card:focus-visible {
	outline: 2px solid var(--tdv-hud-text);
	outline-offset: 2px;
}

.canvas-panel-card-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
}

/* The card's buttons keep together at the other end */
.canvas-panel-card-title {
	margin-inline-end: auto;
	color: var(--tdv-hud-text-secondary);
	font-size: var(--tdv-font-size-secondary);
	font-weight: var(--tdv-font-weight-bold);
}

.canvas-panel-delete.canvas-panel-delete:hover,
.canvas-panel-delete.canvas-panel-delete:focus,
.canvas-panel-delete.canvas-panel-delete:focus-visible {
	background: var(--tdv-hud-hover-bg);
	color: var(--tdv-hud-error);
}

.canvas-panel-delete.canvas-panel-delete:active {
	background: var(--tdv-hud-hover-bg) !important;
	color: var(--tdv-hud-error) !important;
}

.canvas-panel-row {
	display: flex;
	justify-content: space-between;
	gap: 8px;
	color: var(--tdv-hud-text-secondary);
	font-size: var(--tdv-font-size-secondary);
}

/* Left to right in every language: right to left, the commas would turn it into (z, y, x) */
.point-coords {
	direction: ltr;
	unicode-bidi: isolate;
	color: var(--tdv-hud-text);
	font-family: var(--tdv-font-mono);
	font-size: var(--tdv-font-size-label);
}

.measurement-list,
.annotation-list {
	display: flex;
	flex-direction: column;
	gap: 10px;
}

/* What somebody else wrote in a note meanwhile, to choose between it and the text in the field */
.note-theirs {
	margin: 0;
	padding-inline-start: 10px;
	border-inline-start: 2px solid var(--tdv-hud-border);
	color: var(--tdv-hud-text);
	font-size: var(--tdv-font-size-body);
	overflow-wrap: anywhere;
}

/* The reading is what the panel is for, so it is the largest thing in the card. */
.measurement-distance {
	color: var(--tdv-hud-text);
	font-family: var(--tdv-font-mono);
	font-size: 20px;
	font-weight: var(--tdv-font-weight-bold);
}

/* Distance, angle or diameter: the panel is narrow, so they share its width. It clips its
   corners, so a list longer than the panel would press it flat rather than scroll. */
.measurement-mode {
	flex-shrink: 0;
	width: 100%;
}

.measurement-mode button {
	flex: 1;
	height: 32px;
	padding: 0 12px;
}

.measurement-snap {
	display: none;
	flex-shrink: 0;
	align-items: center;
	gap: 8px;
	color: var(--tdv-hud-text);
	font-size: var(--tdv-font-size-secondary);
	cursor: pointer;
}

@media (any-pointer: coarse) {
	.measurement-snap {
		display: flex;
		min-height: 34px;
	}
}

.annotation-text-input {
	width: 100%;
	height: 36px;
	box-sizing: border-box;
	padding: 0 12px;
	background: var(--tdv-hud-sunken-bg);
	border: 2px solid var(--tdv-hud-border);
	border-radius: 8px;
	color: var(--tdv-hud-text);
	font-family: inherit;
	font-size: var(--tdv-font-size-body);
}

.annotation-text-input::placeholder {
	color: var(--tdv-hud-text-secondary);
}

.annotation-text-input:focus {
	outline: none;
	border-color: var(--tdv-hud-text);
}

/* Outlined rather than filled: the status colours are picked for the panel's own surface */
.annotation-sync-pill {
	display: inline-flex;
	align-items: center;
	padding: 1px 8px;
	border: 1px solid var(--tdv-hud-border);
	border-radius: 10px;
	color: var(--tdv-hud-text);
	font-size: 11px;
	font-weight: var(--tdv-font-weight-bold);
	white-space: nowrap;
}

.annotation-sync-pill.sync-loading,
.annotation-sync-pill.sync-saving {
	color: var(--tdv-hud-warning);
}

.annotation-sync-pill.sync-saved {
	color: var(--tdv-hud-success);
}

.annotation-sync-pill.sync-error {
	color: var(--tdv-hud-error);
}

@media (width <= 768px) {
	/* Nothing to step aside from: the tools panel is a bottom sheet at this width. */
	.canvas-panel,
	.canvas-panel.is-offset {
		top: calc(var(--tdv-topbar-height) + 10px);
		inset-inline: 10px;
		width: auto;
		max-height: min(300px, calc(100% - var(--tdv-topbar-height) - 20px));
	}

	.canvas-panel-content {
		padding: 12px 14px 14px;
	}
}
</style>
