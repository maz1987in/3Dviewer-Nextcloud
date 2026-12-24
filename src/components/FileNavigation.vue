<template>
	<NcAppNavigation @click.stop>
		<template #list>
			<!-- Sort Mode Selector -->
			<NcAppNavigationItem
				v-for="mode in sortModes"
				:key="mode.id"
				:name="mode.name"
				:to="null"
				:class="{ 'active': currentSort === mode.id }"
				@click.prevent.stop="changeSort(mode.id, $event)">
				<template #icon>
					<component :is="mode.icon" />
				</template>
			</NcAppNavigationItem>

			<div class="app-navigation-divider" />

			<!-- Loading Indicator -->
			<h2 v-if="loading"
				class="icon-loading-small loading-icon" />

			<!-- Empty State -->
			<NcEmptyContent v-else-if="!loading && hasNoFiles && !indexing"
				:name="t('threedviewer', 'No 3D files found')"
				:description="t('threedviewer', 'Models you add to your files show up here.')">
				<template #icon>
					<FileIcon :size="20" />
				</template>
				<template #action>
					<button type="button" class="tdv-btn tdv-btn--secondary" @click="$emit('open-sample')">
						{{ t('threedviewer', 'Open a sample model') }}
					</button>
				</template>
			</NcEmptyContent>

			<!-- Indexing State -->
			<NcEmptyContent v-else-if="indexing"
				:name="t('threedviewer', 'Indexing files...')">
				<template #icon>
					<h2 class="icon-loading-small" />
				</template>
			</NcEmptyContent>

			<!-- Navigation sidebar only shows sort mode options -->
			<!-- Folders, types, dates, and files are shown in main content area -->
		</template>
	</NcAppNavigation>
</template>

<script>
import { NcAppNavigation, NcAppNavigationItem, NcEmptyContent, useIsMobile } from '@nextcloud/vue'

import FolderIcon from 'vue-material-design-icons/Folder.vue'
import FileIcon from 'vue-material-design-icons/File.vue'
import CalendarIcon from 'vue-material-design-icons/Calendar.vue'
import StarIcon from 'vue-material-design-icons/Star.vue'
import FileTypeIcon from 'vue-material-design-icons/FileCode.vue'
import ViewDashboardIcon from 'vue-material-design-icons/ViewDashboard.vue'

// FolderItem, TypeItem, DateItem are not used in navigation sidebar
// They are only used for emitting navigation events

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import axios from '@nextcloud/axios'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { emit as emitNextcloud } from '@nextcloud/event-bus'
import { generateUrl } from '@nextcloud/router'
import { pushAll } from '../utils/arrayHelpers.js'

/** Going from view to view asks for a refresh this often at most, in milliseconds. */
const REFRESH_INTERVAL = 5 * 60 * 1000

export default {
	name: 'FileNavigation',
	components: {
		NcAppNavigation,
		NcAppNavigationItem,
		NcEmptyContent,
		FolderIcon,
		FileIcon,
		CalendarIcon,
		StarIcon,
		FileTypeIcon,
		ViewDashboardIcon,
	},

	props: {
		selectedFileId: {
			type: Number,
			default: null,
		},
		defaultSort: {
			type: String,
			default: 'folders',
		},
		restoreSortState: {
			type: Function,
			default: null,
		},
	},
	emits: ['navigate-all', 'navigate-viewer', 'open-sample', 'list-refreshed'],

	setup() {
		// Below this width Nextcloud lays the navigation over the page
		return { navigationCovers: useIsMobile() }
	},

	data() {
		return {
			currentSort: this.defaultSort,
			loading: false,
			folderItems: [],
			homeFiles: [], // The models of the home folder itself, which are in none of the folders
			typeItems: [],
			dateItems: [],
			favoriteFiles: [],
			indexing: false,
			indexTriggered: false,
			refreshing: false,
			refreshedAt: 0,
		}
	},

	computed: {
		sortModes() {
			return [
				{ id: 'viewer', name: this.t('threedviewer', 'Viewer'), icon: ViewDashboardIcon },
				{ id: 'folders', name: this.t('threedviewer', 'By Folders'), icon: FolderIcon },
				{ id: 'type', name: this.t('threedviewer', 'By Type'), icon: FileTypeIcon },
				{ id: 'date', name: this.t('threedviewer', 'By Added Date'), icon: CalendarIcon },
				{ id: 'favorites', name: this.t('threedviewer', 'Favorites'), icon: StarIcon },
			]
		},
		hasNoFiles() {
			switch (this.currentSort) {
			case 'viewer':
				return false // Viewer mode doesn't show file list
			case 'folders':
				return this.folderItems.length === 0 && this.homeFiles.length === 0
			case 'type':
				return this.typeItems.length === 0
			case 'date':
				return this.dateItems.length === 0
			case 'favorites':
				return this.favoriteFiles.length === 0
			default:
				return true
			}
		},
	},

	async mounted() {
		// Don't load files if in viewer mode
		if (this.currentSort !== 'viewer') {
			await this.loadFiles()
			// Emit initial navigation with folder/type/date structure
			this.$emit('navigate-all', this.listing(this.currentSort))
			this.refresh()
		}
	},

	methods: {
		async loadFiles() {
			this.loading = true
			try {
				this.updateDataFromResponse(await this.readList(this.currentSort))

				// If no files found and we haven't triggered indexing yet, trigger it automatically.
				// No favorites says nothing about the index: most people have starred no model.
				if (this.hasNoFiles && this.currentSort !== 'favorites' && !this.indexTriggered && !this.indexing) {
					await this.triggerIndexing()
				}
			} catch (error) {
				console.error('Failed to load files:', error)
			} finally {
				this.loading = false
			}
		},

		async readList(sort) {
			const response = await axios.get(generateUrl('/apps/threedviewer/api/files/list'), {
				params: {
					sort,
					...(sort === 'folders' ? { home: 1 } : {}),
				},
			})
			return response.data
		},

		/**
		 * Have the server look for what changed without this user's doing: a colleague's
		 * files in a shared folder, a new share. The list it had is on screen meanwhile, and
		 * is read again only when it is another now.
		 */
		async refresh() {
			if (this.refreshing || Date.now() - this.refreshedAt < REFRESH_INTERVAL) {
				return
			}

			this.refreshing = true
			const sort = this.currentSort
			try {
				const { data } = await axios.post(generateUrl('/apps/threedviewer/api/files/index'), { onlyChanges: true })
				this.refreshedAt = Date.now()
				if (data?.changed) {
					// Of the view the person is in by now, or was in before opening a model
					const shown = this.currentSort === 'viewer' ? sort : this.currentSort
					this.updateDataFromResponse(await this.readList(shown), shown)
					this.$emit('list-refreshed', this.listing(shown))
				}
			} catch (error) {
				console.error('Failed to refresh the list of files:', error)
			} finally {
				this.refreshing = false
			}
		},

		async triggerIndexing() {
			if (this.indexing || this.indexTriggered) {
				return
			}

			this.indexing = true
			this.indexTriggered = true

			try {
				const url = generateUrl('/apps/threedviewer/api/files/index')
				await axios.post(url)
				this.refreshedAt = Date.now()

				// Reload files after indexing
				await this.loadFiles()
			} catch (error) {
				console.error('Failed to trigger indexing:', error)
				// Reset flag on error so user can try again
				this.indexTriggered = false
			} finally {
				this.indexing = false
			}
		},

		updateDataFromResponse(data, sort = this.currentSort) {
			switch (sort) {
			case 'viewer':
				// Viewer mode doesn't load files
				break
			case 'folders':
				this.folderItems = Array.isArray(data?.folders) ? data.folders : []
				this.homeFiles = Array.isArray(data?.files) ? data.files : []
				break
			case 'type':
				this.typeItems = Array.isArray(data) ? data : []
				break
			case 'date':
				this.dateItems = Array.isArray(data) ? data : []
				break
			case 'favorites':
				this.favoriteFiles = data?.files || []
				break
			}
		},

		setActiveSort(sort, { persist = false } = {}) {
			if (!sort || this.currentSort === sort) {
				return
			}
			this.currentSort = sort
			if (persist) {
				this.saveSortPreference(sort)
			}
		},

		async changeSort(mode, event, forceReload = false) {
			// Prevent any default navigation behavior
			if (event) {
				event.preventDefault()
				event.stopPropagation()
			}

			// Laid over the page, the navigation hides the list just asked for. Nextcloud closes
			// it for entries that are links, which these are not; now, not once the list is in
			if (this.navigationCovers) {
				emitNextcloud('toggle-navigation', { open: false })
			}

			// Always allow switching to viewer mode, even if already in viewer mode
			// This allows users to return to viewer from file browser
			if (mode === 'viewer') {
				this.currentSort = mode
				this.saveSortPreference(mode)
				this.$emit('navigate-viewer')
				return
			}

			// If already in this mode and not forcing reload, return early
			if (this.currentSort === mode && !forceReload) {
				return
			}

			// Allow parent to restore previous state (e.g., return to last folder view) without reloading
			if (this.restoreSortState && this.restoreSortState(mode)) {
				this.currentSort = mode
				this.saveSortPreference(mode)
				this.refresh()
				return
			}

			this.currentSort = mode
			this.saveSortPreference(mode)

			// Load files first, then emit navigation event
			await this.loadFiles()

			// Emit navigation event with folder/type/date structure for main content
			this.$emit('navigate-all', this.listing(mode))
			this.refresh()
		},

		/**
		 * What the main content shows for a sort mode: the structure first. Files only
		 * where they are in no part of it: favorites, and those of the home folder itself.
		 * @param {string} sort - the sort mode
		 */
		listing(sort) {
			return {
				sort,
				folders: sort === 'folders' ? this.folderItems : null,
				types: sort === 'type' ? this.typeItems : null,
				dates: sort === 'date' ? this.dateItems : null,
				files: { favorites: this.favoriteFiles, folders: this.homeFiles }[sort] ?? [],
			}
		},

		getAllFilesForSort(sort) {
			switch (sort) {
			case 'folders':
				return [...this.homeFiles, ...this.getAllFilesFromFolders(this.folderItems)]
			case 'type':
				return this.typeItems.flatMap(type => type.files || [])
			case 'date':
				return this.dateItems.flatMap(year =>
					(year.months || []).flatMap(month => month.files || []),
				)
			case 'favorites':
				return this.favoriteFiles
			default:
				return []
			}
		},

		getAllFilesFromFolders(items) {
			const files = []
			items.forEach(item => {
				if (item.files) {
					pushAll(files, item.files)
				}
				if (item.children) {
					pushAll(files, this.getAllFilesFromFolders(item.children))
				}
			})
			return files
		},

		saveSortPreference(sort) {
			const url = generateUrl('/apps/threedviewer/config')
			axios.put(url, {
				values: {
					file_sort: sort,
				},
			}).catch(error => {
				console.error('Failed to save sort preference:', error)
			})
		},
	},
}
</script>

<style scoped lang="scss">
.loading-icon {
	margin: 20px auto;
	text-align: center;
}

.app-navigation-divider {
	border-bottom: 1px solid var(--tdv-color-border);
	margin: 8px 0;
}

/* stylelint-disable selector-pseudo-class-no-unknown */
:deep(.active) {
	> .app-navigation-entry {
		background: var(--tdv-color-primary-light);
		font-weight: bold;
	}
}
/* stylelint-enable selector-pseudo-class-no-unknown */
</style>
