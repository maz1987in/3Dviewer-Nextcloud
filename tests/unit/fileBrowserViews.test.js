/**
 * Which part of the file browser renders for a given navigation state.
 *
 * The browser's body is one `v-if` / `v-else-if` chain: loading, the Folders/Types/Dates
 * overview, a year's months, the empty state, and the file grid. The grid was reachable
 * only once a folder, type or month was selected, so the Favorites view — a flat list
 * with none of those — fell through every branch. Its header counted the files and the
 * body stayed blank (#205). Nobody saw it while the backend returned no favorites at all.
 *
 * The chain is read out of the component, not copied into the test, so the conditions
 * checked here are the ones that ship.
 */

const { readFileSync } = require('fs')
const { join } = require('path')
const { nextTick } = require('vue')
const { mountSfc } = require('./helpers/mountSfc.js')

const SOURCE = readFileSync(
	join(__dirname, '..', '..', 'src', 'components', 'FileBrowser.vue'),
	'utf8',
)

/**
 * The top-level conditional chain that starts at the loading spinner, in order.
 *
 * @return {Array<{name: string, test: Function}>} each branch and its condition
 */
function bodyBranches() {
	const start = SOURCE.indexOf('\t\t<div v-if="loading"')
	// Whole opening tags of the template's top-level children (indented two tabs).
	// Attribute values are matched as quoted strings, since they contain `>`.
	const tags = SOURCE.slice(start).matchAll(/^\t\t<([\w-]+)((?:[^>"]|"[^"]*")*)>/gm)
	const branches = []
	for (const [, tag, attrs] of tags) {
		const m = attrs.match(/\bv-(if|else-if|else)\b(?:="([^"]*)")?/)
		if (!m) continue
		if (branches.length > 0 && m[1] === 'if') break
		const [, kind, expr] = m
		const cls = (attrs.match(/(?:^|\s)class="([^"]*)"/) || [])[1]
		const viewClass = (attrs.match(/'file-list' : '(file-grid)'/) || [])[1]
		branches.push({
			name: viewClass || cls || tag,
			// The expression comes from the component's own source, not from input.
			// eslint-disable-next-line no-new-func
			test: kind === 'else' ? () => true : new Function('s', `with (s) { return (${expr}) }`),
		})
		if (kind === 'else') break
	}
	return branches
}

function rendered(state) {
	const base = {
		loading: false,
		folders: null,
		types: null,
		dates: null,
		showsHome: false,
		currentPath: null,
		currentType: null,
		currentDate: null,
		filteredFiles: [],
	}
	const s = { ...base, ...state }
	return bodyBranches().find(b => b.test(s))?.name
}

const MODEL = { id: 162, name: 'chair.stl', extension: 'stl' }

test('the chain is found', () => {
	expect(bodyBranches().map(b => b.name)).toEqual([
		'file-browser-loading',
		'template',
		'template',
		'NcEmptyContent',
		'file-grid',
	])
})

test('the Favorites list renders its files', () => {
	expect(rendered({ filteredFiles: [MODEL] })).toBe('file-grid')
})

test('an empty Favorites list shows the empty state', () => {
	expect(rendered({ filteredFiles: [] })).toBe('NcEmptyContent')
})

test('the Folders overview still renders the overview, not the grid', () => {
	expect(rendered({ folders: [{ name: 'models' }] })).toBe('template')
})

test('a selected folder still renders its files', () => {
	expect(rendered({ folders: [], currentPath: 'models', filteredFiles: [MODEL] })).toBe('file-grid')
})

test('a year in the Dates view still lists its months, not the grid', () => {
	const dates = [{ year: 2026, months: [] }]
	expect(rendered({ dates, currentDate: { year: 2026 } })).toBe('template')
})

describe('models in the home folder itself', () => {
	const icon = { default: { template: '<i />' } }
	const MODULES = {
		'@nextcloud/vue': {
			NcEmptyContent: { props: ['name'], template: '<div class="empty">{{ name }}</div>' },
			NcBreadcrumbs: { template: '<ul><slot /></ul>' },
			NcBreadcrumb: { props: ['name'], template: '<li>{{ name }}</li>' },
		},
		'vue-material-design-icons/File.vue': icon,
		'vue-material-design-icons/FileCode.vue': icon,
		'vue-material-design-icons/Calendar.vue': icon,
		'vue-material-design-icons/Home.vue': icon,
		'./FileBrowser/FolderHierarchy.vue': { default: { props: ['folder'], template: '<div class="folder">{{ folder.name }}</div>' } },
		'@nextcloud/axios': { default: { get: async () => ({ data: { settings: {} } }) } },
		'@nextcloud/router': { generateUrl: (path) => path },
		'../utils/arrayHelpers.js': { pushAll: (target, items) => target.push(...items) },
		'../utils/displayNumber.js': require('../../src/utils/displayNumber.js'),
		'../utils/shownNames.js': require('../../src/utils/shownNames.js'),
	}
	const folders = [{ name: 'parts', path: 'parts', children: [], files: [{ id: 2, name: 'gear.stl', extension: 'stl' }] }]
	const home = { id: 1, name: 'home.stl', extension: 'stl', folder_path: '' }
	const mount = (props) => mountSfc('FileBrowser', { sort: 'folders', folders, files: [home], ...props }, MODULES)
	const names = (host, selector) => [...host.querySelectorAll(selector)].map((element) => element.textContent.trim())

	afterEach(() => document.body.replaceChildren())

	test('show beside the folders, and open', () => {
		const { host, events } = mount()

		expect(names(host, '.folder')).toEqual(['parts'])
		expect(names(host, '.file-name')).toEqual(['home.stl'])
		host.querySelector('.file-card').click()
		expect(events).toEqual([['select-file', [home]]])
	})

	test('show when there is no folder with a model', () => {
		const { host } = mount({ folders: [] })

		expect(names(host, '.file-name')).toEqual(['home.stl'])
		expect(host.querySelector('.empty')).toBeNull()
	})

	test('are found by the search, as those in the folders are', async () => {
		const { host } = mount()
		const search = host.querySelector('input[type=search]')

		search.value = 'home'
		search.dispatchEvent(new Event('input'))
		await nextTick()
		expect(names(host, '.file-name')).toEqual(['home.stl'])

		search.value = 'gear'
		search.dispatchEvent(new Event('input'))
		await nextTick()
		expect(names(host, '.file-name')).toEqual(['gear.stl'])
	})
})

test('the folders view keeps its overview while no model lies in the home folder', () => {
	expect(rendered({ folders: [{ name: 'models' }], showsHome: false })).toBe('template')
	expect(rendered({ folders: [{ name: 'models' }], showsHome: true, filteredFiles: [MODEL] })).toBe('file-grid')
})
