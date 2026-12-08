/**
 * In Files the model opens in the Nextcloud Viewer, which renders ViewerWrapper and listens to
 * none of the viewer's own events but `update:loaded` and `error`. A warning the viewer raised
 * ("3 textures could not be loaded") was passed up as `push-toast` and went nowhere: the
 * wrapper shows it as a Nextcloud toast itself. So does a public link's page, which mounts the
 * same viewer and listened to nothing.
 */

jest.mock('@nextcloud/dialogs', () => ({
	showWarning: jest.fn(),
	showError: jest.fn(),
	showInfo: jest.fn(),
	showSuccess: jest.fn(),
}), { virtual: true })

let raise
jest.mock('../../src/views/ViewerComponent.vue', () => ({
	__esModule: true,
	default: {
		emits: ['push-toast'],
		setup(props, { emit }) {
			raise = (toast) => emit('push-toast', toast)
			return () => null
		},
	},
}))

import { showError, showInfo, showSuccess, showWarning } from '@nextcloud/dialogs'
import ViewerWrapper from '../../src/views/ViewerWrapper.js'
import { mountPublicViewer } from '../../src/utils/publicViewer.js'

/** Mount the wrapper as the Viewer's Vue 2 runtime would, with only what it uses */
async function mounted() {
	const container = document.createElement('div')
	const wrapper = {
		...Object.fromEntries(Object.entries(ViewerWrapper.props).map(([name, { default: value }]) => [name, typeof value === 'function' ? value() : value])),
		$refs: { container },
		$el: container,
		$emit: jest.fn(),
	}
	await ViewerWrapper.methods.mountVue3App.call(wrapper)
	return wrapper
}

beforeEach(() => {
	jest.clearAllMocks()
})

it('shows a warning the viewer raises as a Nextcloud toast', async () => {
	await mounted()

	raise({ type: 'warning', title: 'Model loaded with warnings', message: '3 textures could not be loaded', timeout: 8000 })

	expect(showWarning).toHaveBeenCalledWith('3 textures could not be loaded', { timeout: 8000 })
})

it.each([
	['error', showError],
	['info', showInfo],
	['success', showSuccess],
])('shows an %s toast as one', async (type, show) => {
	await mounted()

	raise({ type, title: 'Title', message: 'What happened' })

	expect(show).toHaveBeenCalledWith('What happened', {})
})

it('shows the title when there is no message, and an unknown type as information', async () => {
	await mounted()

	raise({ type: 'odd', title: 'Only a title' })

	expect(showInfo).toHaveBeenCalledWith('Only a title', {})
})

it('shows a warning on a public link\'s page too', async () => {
	raise = null
	mountPublicViewer(document.body, { fileId: 7, filename: 'chair.obj', mime: 'model/obj' })
	for (let i = 0; i < 20 && !raise; i++) {
		await new Promise((resolve) => setTimeout(resolve, 0))
	}

	raise({ type: 'warning', title: 'Model loaded with warnings', message: '2 textures could not be loaded', timeout: 8000 })

	expect(showWarning).toHaveBeenCalledWith('2 textures could not be loaded', { timeout: 8000 })
})
