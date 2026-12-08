/**
 * The toasts are a nicety: when their module cannot be loaded (a flaky network, or a page
 * left open across an upgrade whose chunks are gone), the viewer still opens, and a warning
 * it raises is dropped without an error.
 */

jest.mock('@nextcloud/dialogs/toast', () => {
	throw new Error('Failed to fetch dynamically imported module')
}, { virtual: true })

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

import ViewerWrapper from '../../src/views/ViewerWrapper.js'

it('opens the viewer, and drops a warning quietly, when the toasts cannot be loaded', async () => {
	const container = document.createElement('div')
	const wrapper = { $refs: { container }, $el: container, $emit: jest.fn() }

	await ViewerWrapper.methods.mountVue3App.call(wrapper)

	expect(wrapper._vue3App).toBeTruthy()
	expect(container.textContent).not.toContain('Failed to load 3D viewer')

	const unhandled = jest.fn()
	process.on('unhandledRejection', unhandled)
	try {
		expect(() => raise({ type: 'warning', message: 'Something' })).not.toThrow()
		for (let i = 0; i < 5; i++) {
			await new Promise((resolve) => setTimeout(resolve, 0))
		}
		expect(unhandled).not.toHaveBeenCalled()
	} finally {
		process.off('unhandledRejection', unhandled)
	}
})
