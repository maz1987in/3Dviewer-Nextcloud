/**
 * The app's file browser reads its lists from the server's index: what the navigation asks
 * for, and what it hands on to be shown.
 */
const { nextTick } = require('vue')
const { mountSfc } = require('./helpers/mountSfc.js')

const icon = { default: { template: '<i />' } }

/** The server: what each view lists, and every request made of it */
let lists
let requests

const axios = {
	get: async (url, { params } = {}) => {
		requests.push(`GET ${url.replace('/apps/threedviewer/api', '')}?${new URLSearchParams(params)}`)
		return { data: lists[params.sort] }
	},
	post: async (url) => {
		requests.push(`POST ${url.replace('/apps/threedviewer/api', '')}`)
		return { data: { status: 'success' } }
	},
	put: async () => ({}),
}

const MODULES = {
	'@nextcloud/vue': {
		NcAppNavigation: { template: '<nav><slot name="list" /></nav>' },
		NcAppNavigationItem: { props: ['name'], emits: ['click'], template: '<button @click="$emit(\'click\', $event)">{{ name }}</button>' },
		NcEmptyContent: { props: ['name', 'description'], template: '<div class="empty">{{ name }}<slot name="action" /></div>' },
	},
	'vue-material-design-icons/Folder.vue': icon,
	'vue-material-design-icons/File.vue': icon,
	'vue-material-design-icons/Calendar.vue': icon,
	'vue-material-design-icons/Star.vue': icon,
	'vue-material-design-icons/FileCode.vue': icon,
	'vue-material-design-icons/ViewDashboard.vue': icon,
	'@nextcloud/axios': { default: axios },
	'@nextcloud/router': { generateUrl: (path) => path },
	'../utils/arrayHelpers.js': { pushAll: (target, items) => target.push(...items) },
}

const HOME_MODEL = { id: 1, name: 'home.stl', extension: 'stl', folder_path: '' }
const FOLDER = { name: 'parts', path: 'parts', children: [], files: [{ id: 2, name: 'gear.stl', extension: 'stl' }] }

async function settle() {
	for (let i = 0; i < 20; i++) {
		await Promise.resolve()
	}
	await nextTick()
}

/**
 * Mount the navigation and open a view from it.
 * @param {string} view - the view's name in the navigation
 */
async function open(view) {
	const mounted = mountSfc('FileNavigation', { defaultSort: 'viewer' }, MODULES)
	await settle()
	;[...mounted.host.querySelectorAll('button')].find((button) => button.textContent === view).click()
	await settle()
	return mounted
}

const shown = (mounted) => mounted.events.filter(([event]) => event === 'navigate-all').at(-1)[1][0]

beforeEach(() => {
	requests = []
	lists = {
		folders: { folders: [FOLDER], files: [HOME_MODEL] },
		type: [{ extension: 'stl', name: 'STL', files: [HOME_MODEL] }],
		date: [],
		favorites: { files: [] },
	}
})

afterEach(() => document.body.replaceChildren())

test('By Folders hands on the models of the home folder with the folders', async () => {
	const navigation = await open('By Folders')

	expect(requests[0]).toBe('GET /files/list?sort=folders&home=1')
	expect(shown(navigation)).toMatchObject({ sort: 'folders', folders: [FOLDER], files: [HOME_MODEL] })
})

test('models in the home folder alone are not "no files", and start no indexing', async () => {
	lists.folders = { folders: [], files: [HOME_MODEL] }
	const navigation = await open('By Folders')

	expect(navigation.host.querySelector('.empty')).toBeNull()
	expect(requests).not.toContain('POST /files/index')
	expect(shown(navigation).files).toEqual([HOME_MODEL])
})

test('Favorites with no starred model re-indexes nothing', async () => {
	await open('Favorites')

	expect(requests.filter((request) => request.startsWith('POST'))).toEqual([])
})

test('a view with nothing in it indexes the files, once, and reads the list again', async () => {
	await open('By Added Date')

	expect(requests).toEqual(['GET /files/list?sort=date', 'POST /files/index', 'GET /files/list?sort=date'])
})
