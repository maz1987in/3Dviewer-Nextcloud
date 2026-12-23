<template>
	<div class="folder-hierarchy-item">
		<!-- Current folder card -->
		<button
			type="button"
			class="folder-card"
			:class="{ 'has-children': hasFilteredChildren, 'has-files': has3DFiles }"
			@click="handleFolderClick">
			<span class="folder-thumbnail">
				<FolderIcon :size="48" />
			</span>
			<span class="folder-info">
				<span class="folder-name" :title="folder.name || t('threedviewer', 'Root')">
					{{ folder.name || t('threedviewer', 'Root') }}
				</span>
				<span class="folder-meta">
					<!-- Backend already filters, so count all files and children as-is -->
					<span v-if="hasFiles && hasChildren">
						{{ n('threedviewer', '%n 3D file', '%n 3D files', getFilesArray.length) }}, {{ n('threedviewer', '%n folder', '%n folders', folder.children.length) }}
					</span>
					<span v-else-if="hasFiles">
						{{ n('threedviewer', '%n 3D file', '%n 3D files', getFilesArray.length) }}
					</span>
					<span v-else-if="hasChildren">
						{{ n('threedviewer', '%n folder', '%n folders', folder.children.length) }}
					</span>
					<span v-else>
						{{ n('threedviewer', '%n 3D file', '%n 3D files', 0) }}
					</span>
				</span>
			</span>
		</button>
	</div>
</template>

<script>
import FolderIcon from 'vue-material-design-icons/Folder.vue'

export default {
	name: 'FolderHierarchy',
	components: {
		FolderIcon,
	},
	props: {
		folder: {
			type: Object,
			required: true,
		},
	},
	emits: ['navigate-folder', 'select-file'],
	computed: {
		hasChildren() {
			return this.folder.children && Array.isArray(this.folder.children) && this.folder.children.length > 0
		},
		hasFiles() {
			// Handle both array and object formats
			if (!this.folder.files) return false
			if (Array.isArray(this.folder.files)) {
				return this.folder.files.length > 0
			}
			// If it's an object, check if it has any enumerable properties
			if (typeof this.folder.files === 'object') {
				return Object.keys(this.folder.files).length > 0
			}
			return false
		},
		getFilesArray() {
			// Convert files to array if it's an object
			if (!this.folder.files) return []
			if (Array.isArray(this.folder.files)) {
				return this.folder.files
			}
			if (typeof this.folder.files === 'object') {
				// Convert object to array
				return Object.values(this.folder.files)
			}
			return []
		},
		// These computed properties are kept for backward compatibility but simplified
		// since backend already filters
		has3DFiles() {
			return this.hasFiles
		},
		filteredChildren() {
			return this.hasChildren ? this.folder.children : []
		},
		hasFilteredChildren() {
			return this.hasChildren
		},
		filtered3DFiles() {
			return this.hasFiles ? this.getFilesArray : []
		},
	},
	mounted() {
		// Component mounted - folder data is ready
	},
	methods: {
		handleFolderClick() {
			// Always navigate to the folder (click to open, not expand)
			this.$emit('navigate-folder', this.folder)
		},
		selectFile(file) {
			this.$emit('select-file', file)
		},
	},
}
</script>

<style scoped lang="scss">
.folder-hierarchy-item {
	width: 100%;
	margin-bottom: 12px;
}

/* A button, which Nextcloud paints as one of its own; its margin and its border under the
   pointer come from rules that outrank any class here */
.folder-card {
	margin: 0 !important;
	font-weight: normal;
	color: var(--tdv-color-text);
	background: var(--tdv-color-surface);
	border: 2px solid var(--tdv-color-border);
	border-radius: 8px;
	padding: 16px;
	cursor: pointer;
	transition: all 0.2s ease;
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 12px;
	position: relative;
	width: 100%;

	&:hover,
	&:focus {
		background: var(--tdv-color-surface);
	}

	&:focus-visible {
		outline: 2px solid var(--tdv-color-primary);
		outline-offset: 2px;
	}

	&:hover {
		border-color: var(--tdv-color-primary) !important;
		box-shadow: 0 2px 8px rgb(0, 0, 0, 0.1);
		transform: translateY(-2px);
	}

	&.has-files {
		// Folders with files get a different style
		border-left: 4px solid var(--tdv-color-primary);
	}
}

.folder-thumbnail {
	width: 80px;
	height: 80px;
	display: flex;
	align-items: center;
	justify-content: center;
	background: var(--tdv-color-surface-sunken);
	border-radius: 4px;
}

.folder-info {
	display: block;
	width: 100%;
	text-align: center;
}

.folder-name {
	display: block;
	font-weight: 500;
	font-size: 14px;
	color: var(--tdv-color-text);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	margin-bottom: 4px;
}

.folder-meta {
	font-size: 12px;
	color: var(--tdv-color-text-secondary);
	display: flex;
	justify-content: center;
}

.file-card {
	background: var(--tdv-color-surface);
	border: 2px solid var(--tdv-color-border);
	border-radius: 8px;
	padding: 16px;
	cursor: pointer;
	transition: all 0.2s ease;
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 12px;

	&:hover {
		border-color: var(--tdv-color-primary);
		box-shadow: 0 2px 8px rgb(0, 0, 0, 0.1);
		transform: translateY(-2px);
	}
}

.file-thumbnail {
	position: relative;
	width: 80px;
	height: 80px;
	display: flex;
	align-items: center;
	justify-content: center;
	background: var(--tdv-color-surface-sunken);
	border-radius: 4px;

	.file-extension {
		position: absolute;
		bottom: 4px;
		right: 4px;
		background: var(--tdv-color-primary);
		color: white;
		font-size: 10px;
		font-weight: bold;
		padding: 2px 6px;
		border-radius: 3px;
	}
}

.file-info {
	width: 100%;
	text-align: center;
}

.file-name {
	font-weight: 500;
	font-size: 14px;
	color: var(--tdv-color-text);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
</style>
