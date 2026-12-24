/**
 * The number boxes of the personal settings: one left empty means the default, and what is
 * typed is brought into its range once the box is left, not while it is typed.
 */
const { mountSfc } = require('./helpers/mountSfc.js')
const vue = require('vue')
const config = require('../../src/config/viewer-config.js')

const NcTextField = {
	props: ['modelValue'],
	emits: ['update:modelValue'],
	template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
}
const plain = { template: '<div><slot /></div>' }
const button = { emits: ['click'], template: '<button type="button" @click="$emit(\'click\')"><slot /></button>' }

let put
let saved

async function mount() {
	global.OC = { L10N: { translate: (_app, text) => text } }
	mountSfc('views/PersonalSettings', {}, new Proxy({
		'@nextcloud/vue': { NcSettingsSection: plain, NcButton: button, NcCheckboxRadioSwitch: plain, NcTextField, NcSelect: plain, NcSettingsSelectGroup: plain, NcProgressBar: plain },
		'@nextcloud/router': { generateUrl: (path) => path, imagePath: () => '' },
		'@nextcloud/axios': { default: { put, get: async () => ({ data: { settings: saved } }) } },
		'@nextcloud/dialogs': { showSuccess: () => {}, showError: () => {} },
		'../config/viewer-config.js': config,
	}, { get: (known, name) => known[name] ?? { default: plain } }))
	await flush()
}
const flush = async () => {
	await new Promise((resolve) => setTimeout(resolve, 0))
	await vue.nextTick()
}
const box = () => document.getElementById('setting-camera-camera.fov')

async function type(value) {
	box().value = value
	box().dispatchEvent(new Event('input'))
	await vue.nextTick()
}
async function leave() {
	box().dispatchEvent(new Event('change'))
	await vue.nextTick()
}
async function save() {
	[...document.querySelectorAll('button')].find((b) => /Save/.test(b.textContent)).click()
	await flush()
	return put.mock.calls.at(-1)[1].settings
}

beforeEach(() => {
	put = jest.fn(async () => ({}))
	saved = { grid: { visible: false } }
})
afterEach(() => document.body.replaceChildren())

test('a box left empty saves nothing for it, and shows the default', async () => {
	await mount()
	await type('')
	expect(box().value).toBe('')
	expect(await save()).toEqual({ grid: { visible: false } })
	await leave()
	expect(box().value).toBe(String(config.CAMERA_SETTINGS.fov))
})

test('a number is typed freely, and brought into its range when the box is left', async () => {
	await mount()
	await type('4')
	expect(box().value).toBe('4')
	await type('45')
	await leave()
	expect(box().value).toBe('45')
	await type('3')
	await leave()
	expect(box().value).toBe('30')
	expect((await save()).camera.fov).toBe(30)
})

test('Save pressed with a number out of range saves one in it', async () => {
	await mount()
	await type('500')
	expect((await save()).camera.fov).toBe(120)
})

test('what another part of the app keeps in the settings is saved again as it was', async () => {
	saved = { printCheck: { printerId: 'custom', custom: { width: 200, depth: 200, height: 180 }, infill: 0 } }
	await mount()
	await type('60')
	expect(await save()).toEqual({ ...saved, camera: { fov: 60 } })
})

test('a setting saved empty before shows its default, and is saved without', async () => {
	saved = { camera: { fov: null }, grid: { visible: false } }
	await mount()
	expect(box().value).toBe(String(config.CAMERA_SETTINGS.fov))
	expect(await save()).toEqual({ grid: { visible: false } })
})
