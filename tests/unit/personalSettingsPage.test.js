/**
 * The personal settings page: what it shows while it works or cannot, and what Save keeps.
 */
const { mountSfc } = require('./helpers/mountSfc.js')
const vue = require('vue')
const config = require('../../src/config/viewer-config.js')

const plain = { template: '<div><slot /></div>' }
const button = { emits: ['click'], template: '<button type="button" @click="$emit(\'click\')"><slot /></button>' }
const NcSettingsSection = { props: ['name'], template: '<section><h2>{{ name }}</h2><slot /></section>' }
const NcProgressBar = { template: '<progress />' }
const NcCheckboxRadioSwitch = {
	props: ['modelValue'],
	emits: ['update:modelValue'],
	template: '<label><input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)"><slot /></label>',
}
const NcSelect = {
	props: ['modelValue', 'options'],
	emits: ['update:modelValue'],
	template: '<div><button v-for="o in options" :key="o.value" type="button" @click="$emit(\'update:modelValue\', o)">{{ o.label }}</button></div>',
}

let saved
let get
let put
let post
let page

const flush = async () => {
	await new Promise((resolve) => setTimeout(resolve, 0))
	await vue.nextTick()
}

async function mount() {
	page = mountSfc('views/PersonalSettings', {}, new Proxy({
		'@nextcloud/vue': { NcSettingsSection, NcButton: button, NcCheckboxRadioSwitch, NcTextField: plain, NcSelect, NcSettingsSelectGroup: plain, NcProgressBar },
		'@nextcloud/router': { generateUrl: (path) => path, imagePath: () => '' },
		'@nextcloud/axios': { default: { get, put, post, delete: async () => ({}) } },
		'@nextcloud/dialogs': { showSuccess: () => {}, showError: () => {} },
		'../config/viewer-config.js': config,
	}, { get: (known, name) => known[name] ?? { default: { template: '<i />' } } }))
	await flush()
}

const buttons = (text) => [...page.host.querySelectorAll('button')].filter((b) => b.textContent.trim() === text)
async function press(text) {
	buttons(text)[0].click()
	await flush()
}
async function toggle(text) {
	const label = [...page.host.querySelectorAll('label')].find((l) => l.textContent.trim() === text)
	const box = label.querySelector('input')
	box.checked = !box.checked
	box.dispatchEvent(new Event('change'))
	await vue.nextTick()
}

beforeEach(() => {
	global.OC = { L10N: { translate: (_app, text, vars) => text.replace(/{(\w+)}/g, (all, name) => vars?.[name] ?? all) } }
	jest.spyOn(console, 'error').mockImplementation(() => {})
	saved = {}
	get = jest.fn(async (url) => (url.endsWith('/settings') ? { data: { settings: JSON.parse(JSON.stringify(saved)) } } : { data: {} }))
	put = jest.fn(async (_url, { settings }) => { saved = JSON.parse(JSON.stringify(settings)) })
	post = jest.fn(async () => ({}))
})
afterEach(() => {
	page.unmount()
	document.body.replaceChildren()
	localStorage.clear()
	jest.restoreAllMocks()
})

test('indexing shows one progress bar, by its own setting, and keeps the buttons after it', async () => {
	let done
	post = jest.fn(() => new Promise((resolve) => { done = resolve }))
	await mount()
	expect(page.host.querySelectorAll('.index-progress-row')).toHaveLength(0)
	await press('Re-index now')
	expect(page.host.querySelectorAll('.index-progress-row')).toHaveLength(1)
	expect(buttons('Clear cache')).toHaveLength(1)
	expect(buttons('Retry skipped files')).toHaveLength(1)
	done({})
	await flush()
})

test('the page has one heading of the second level, with its name in it', async () => {
	await mount()
	expect([...page.host.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['3D Viewer Configuration'])
})

test('settings that could not be read are not shown as the defaults, and can be read again', async () => {
	get.mockRejectedValueOnce(new Error('503'))
	saved = { grid: { visible: false } }
	await mount()
	expect(page.host.querySelector('.load-failed').textContent).toContain('Could not load settings')
	expect(buttons('Save settings')).toHaveLength(0)
	expect(page.host.querySelectorAll('.setting-field')).toHaveLength(0)

	await press('Retry')
	expect(page.host.querySelector('.load-failed')).toBeNull()
	expect(buttons('Save settings')).toHaveLength(1)
	await press('Save settings')
	expect(saved).toEqual({ grid: { visible: false } })
})

test('saving keeps what was saved elsewhere while the page was open', async () => {
	saved = { grid: { visible: false }, printCheck: { infill: 20 } }
	await mount()
	saved = { grid: { visible: false }, printCheck: { infill: 80 }, camera: { fov: 60 } }
	await toggle('Show Axes')
	await press('Save settings')
	expect(saved).toEqual({ grid: { visible: false }, printCheck: { infill: 80 }, camera: { fov: 60 }, axes: { visible: false } })
})

test('a group saved empty, which PHP sends as a list, takes a new setting', async () => {
	saved = { axes: [] }
	await mount()
	await toggle('Show Axes')
	await press('Save settings')
	expect(saved).toEqual({ axes: { visible: false } })
})

test('nothing is saved when what is saved cannot be read first, and the change stays for the next try', async () => {
	await mount()
	await toggle('Show Axes')
	get.mockRejectedValueOnce(new Error('503'))
	await press('Save settings')
	expect(put).not.toHaveBeenCalled()
	await press('Save settings')
	expect(saved).toEqual({ axes: { visible: false } })
})

test('a change that could not be saved is saved by the next try', async () => {
	await mount()
	await toggle('Show Axes')
	put.mockRejectedValueOnce(new Error('503'))
	await press('Save settings')
	expect(saved).toEqual({})
	await press('Save settings')
	expect(saved).toEqual({ axes: { visible: false } })
})

test('every setting on the page has a default', async () => {
	await mount()
	const values = [...page.host.querySelectorAll('.slider-value')].map((v) => v.textContent.trim())
	expect(values.length).toBeGreaterThan(0)
	expect(values.filter((v) => !/^\(\d+(\.\d+)?%\)$/.test(v))).toEqual([])
})

test('the page offers no setting the viewer has no use for', async () => {
	await mount()
	expect(page.host.textContent).not.toContain('Clipping Plane')
})

describe('the theme', () => {
	const KEY = 'threedviewer:theme'

	test('chosen here wins over one chosen in the viewer before', async () => {
		localStorage.setItem(KEY, 'light')
		await mount()
		await press('Dark')
		expect(localStorage.getItem(KEY)).toBe('light')
		await press('Save settings')
		expect(localStorage.getItem(KEY)).toBeNull()
		expect(saved).toEqual({ theme: { mode: 'dark' } })
	})

	test('chosen in the viewer stays when something else is saved here', async () => {
		localStorage.setItem(KEY, 'light')
		await mount()
		await toggle('Show Axes')
		await press('Save settings')
		expect(localStorage.getItem(KEY)).toBe('light')
	})

	const note = () => page.host.querySelector('.theme-note')?.textContent

	// Saved here before the viewer's own choice was taken away on save, or chosen in the viewer
	// since: the list shows the saved theme already, so picking it again changes nothing
	test.each([
		['dark', 'light', 'Light'],
		['dark', 'auto', 'Auto (System)'],
		[undefined, 'dark', 'Dark'],
	])('%s saved here and %s in use in the viewer: the page says so, and can end it', async (mode, chosen, label) => {
		saved = mode ? { theme: { mode } } : {}
		const before = JSON.parse(JSON.stringify(saved))
		localStorage.setItem(KEY, chosen)
		await mount()
		expect(note()).toContain(`chosen in its tools: ${label}.`)
		await press('Apply the theme from these settings')
		expect(localStorage.getItem(KEY)).toBeNull()
		expect(note()).toBeUndefined()
		expect(saved).toEqual(before)
	})

	test.each([
		['nothing', null],
		['the same theme', 'dark'],
		['a value that is no theme', 'sepia'],
	])('with %s chosen in the viewer, there is nothing to say', async (_label, chosen) => {
		saved = { theme: { mode: 'dark' } }
		if (chosen) {
			localStorage.setItem(KEY, chosen)
		}
		await mount()
		expect(note()).toBeUndefined()
	})

	test('picked here is taken over by Save, so the note goes', async () => {
		localStorage.setItem(KEY, 'light')
		await mount()
		expect(note()).toBeDefined()
		await press('Dark')
		expect(note()).toBeUndefined()
		await press('Save settings')
		expect(note()).toBeUndefined()
	})

	test('is the default again after a reset', async () => {
		localStorage.setItem(KEY, 'light')
		window.confirm = () => true
		await mount()
		await press('Reset to defaults')
		expect(localStorage.getItem(KEY)).toBeNull()
	})
})
