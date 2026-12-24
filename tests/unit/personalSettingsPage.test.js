/**
 * The personal settings page: what it shows while it works or cannot, and what Save keeps.
 */
const { mountSfc } = require('./helpers/mountSfc.js')
const vue = require('vue')
const config = require('../../src/config/viewer-config.js')
const theme = require('../../src/composables/useTheme.js')

const plain = { template: '<div><slot /><slot name="action" /></div>' }
const button = { emits: ['click'], template: '<button type="button" @click="$emit(\'click\')"><slot /></button>' }
const NcSettingsSection = { props: ['name'], template: '<section><h2>{{ name }}</h2><slot /></section>' }
const NcEmptyContent = { props: ['name'], template: '<div class="empty">{{ name }}<slot name="action" /></div>' }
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
		'@nextcloud/vue': { NcSettingsSection, NcButton: button, NcCheckboxRadioSwitch, NcTextField: plain, NcSelect, NcSettingsSelectGroup: plain, NcProgressBar, NcEmptyContent },
		'@nextcloud/router': { generateUrl: (path) => path, imagePath: () => '' },
		'@nextcloud/axios': { default: { get, put, post, delete: async () => ({}) } },
		'@nextcloud/dialogs': { showSuccess: () => {}, showError: () => {} },
		'../config/viewer-config.js': config,
		'../composables/useTheme.js': theme,
	}, { get: (known, name) => known[name] ?? { default: { template: '<i />' } } }))
	await flush()
}

const buttons = (text) => [...page.host.querySelectorAll('button')].filter((b) => b.textContent.trim() === text)
async function press(text) {
	buttons(text)[0].click()
	await flush()
}

beforeEach(() => {
	global.OC = { L10N: { translate: (_app, text) => text } }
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
