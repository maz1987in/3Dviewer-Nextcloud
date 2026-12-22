/**
 * The "3D" tab of the Files sidebar of Nextcloud 33 and later is a web component the
 * sidebar hands the file, its folder and the Files view. The tab needs all three to open
 * the model in Nextcloud 36's viewer the way the Files list does.
 */

jest.mock('../../../src/css/design-system.css', () => ({}), { virtual: false })
jest.mock('../../../src/components/sidebar/ModelStatsTab.vue', () => {
	const { defineComponent, h } = require('vue')
	return {
		__esModule: true,
		default: defineComponent({
			name: 'ModelStatsTabStub',
			props: ['fileId', 'name', 'dir', 'active', 'node', 'folder', 'view'],
			render() {
				globalThis.__tabProps = { ...this.$props }
				return h('div', { class: 'stub' })
			},
		}),
	}
})

const { createTabElement } = require('../../../src/stats/tabElement.js')

const TAG = 'tdv-test-sidebar-tab'
customElements.define(TAG, createTabElement())

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
	document.body.replaceChildren()
	delete globalThis.__tabProps
})

test('hands the tab the file, the folder and the view the sidebar gave it', async () => {
	const node = { fileid: 7, basename: 'bracket.stl', dirname: '/models', type: 'file' }
	const folder = { path: '/models' }
	const view = { id: 'files' }
	const el = document.createElement(TAG)
	el.node = node
	el.folder = folder
	el.view = view
	el.active = true
	document.body.appendChild(el)
	await settle()

	expect(globalThis.__tabProps).toMatchObject({ fileId: 7, name: 'bracket.stl', dir: '/models', active: true })
	expect(globalThis.__tabProps.node).toBe(node)
	expect(globalThis.__tabProps.folder).toBe(folder)
	expect(globalThis.__tabProps.view).toBe(view)
})
