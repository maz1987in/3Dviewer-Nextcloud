/**
 * Where the person is in the file browser, brought up to date with a newly read list.
 *
 * The list of a view has everything below it, so an open folder, type or month is found in
 * it without asking the server again.
 */

const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)

/**
 * The folder at a path, in a tree of folders.
 *
 * @param {Array<object>} folders - the tree
 * @param {string} path - the folder's path below the home
 * @return {object|undefined} the folder, if it still holds models
 */
function folderAt(folders, path) {
	const next = (folders ?? []).find((folder) => folder.path === path || path.startsWith(`${folder.path}/`))
	return !next || next.path === path ? next : folderAt(next.children, path)
}

/**
 * What the browser shows at a place, once its list was read again. A folder, type or month
 * that is gone gives way to its view.
 *
 * @param {object} place - as App.vue keeps it (`saveBrowserStateSnapshot`)
 * @param {object} list - the view's new list, as FileNavigation's `listing` gives it
 * @return {object} the place
 */
export function refreshPlace(place, list) {
	const { folders = null, types = null, dates = null, files = [] } = list
	const view = {
		...place,
		browserPath: null,
		browserType: null,
		browserDate: null,
		browserFolders: folders,
		browserTypes: types,
		browserDates: dates,
		browserFiles: files,
	}

	if (place.browserPath) {
		const folder = folderAt(folders, place.browserPath)
		return folder
			? {
				...place,
				// In the order the server gives an opened folder's
				browserFolders: folder.children?.length ? [...folder.children].sort(byPath) : null,
				browserFiles: folder.files ?? [],
			}
			: view
	}
	if (place.browserType) {
		const type = types?.find(({ extension }) => extension === place.browserType)
		return type ? { ...place, browserFiles: type.files } : view
	}
	if (place.browserDate) {
		const { year, month } = place.browserDate
		const months = dates?.find((entry) => entry.year === year)?.months
		const open = month ? months?.find(({ name }) => name === month) : months
		return open ? { ...place, browserDates: dates, browserFiles: month ? open.files : [] } : view
	}
	return view
}
