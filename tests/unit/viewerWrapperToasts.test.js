/**
 * In Files the model opens in the Nextcloud Viewer, which renders ViewerWrapper and listens to
 * none of the viewer's own events but `update:loaded` and `error`. A warning the viewer raised
 * ("3 textures could not be loaded") was passed up as `push-toast` and went nowhere: the
 * wrapper shows it as a Nextcloud toast itself. So does a public link's page, which mounts the
 * same viewer and listened to nothing.
 */

jest.mock('@nextcloud/dialogs/toast', () => ({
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

import { showError, showInfo, showSuccess, showWarning } from '@nextcloud/dialogs/toast'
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

/** The toasts load with the first one; let that import settle */
const settled = async () => {
	for (let i = 0; i < 5; i++) {
		await new Promise((resolve) => setTimeout(resolve, 0))
	}
}

it('shows a warning the viewer raises as a Nextcloud toast', async () => {
	await mounted()

	raise({ type: 'warning', title: 'Model loaded with warnings', message: '3 textures could not be loaded', timeout: 8000 })
	await settled()

	// For as long as the person's own toast setting says, not the viewer's own timeout
	expect(showWarning).toHaveBeenCalledWith('3 textures could not be loaded')
})

it('no longer passes the warning up, where a Viewer that showed it would show it twice', async () => {
	const wrapper = await mounted()

	raise({ type: 'warning', message: 'Something' })

	expect(wrapper.$emit).not.toHaveBeenCalledWith('push-toast', expect.anything())
	expect(ViewerWrapper.emits).not.toContain('push-toast')
})

it('shows a file name with < or & in it as written, which the toast would read as HTML', async () => {
	await mounted()

	raise({ type: 'warning', message: 'A texture could not be loaded: x<y & a&amp;b.png' })
	await settled()

	// The toast reads the text as HTML and keeps what it shows: escaped, that is the text itself
	expect(showWarning).toHaveBeenCalledWith('A texture could not be loaded: x&lt;y &amp; a&amp;amp;b.png')
})

it('shows nothing for a toast with no text', async () => {
	await mounted()

	raise({ type: 'warning' })
	await settled()

	expect(showWarning).not.toHaveBeenCalled()
	expect(showInfo).not.toHaveBeenCalled()
})

it.each([
	['error', showError],
	['info', showInfo],
	['success', showSuccess],
])('shows an %s toast as one', async (type, show) => {
	await mounted()

	raise({ type, title: 'Title', message: 'What happened' })
	await settled()

	expect(show).toHaveBeenCalledWith('What happened')
})

it('shows the title when there is no message, and an unknown type as information', async () => {
	await mounted()

	raise({ type: 'odd', title: 'Only a title' })
	await settled()

	expect(showInfo).toHaveBeenCalledWith('Only a title')
})

it('shows a warning on a public link\'s page too', async () => {
	raise = null
	mountPublicViewer(document.body, { fileId: 7, filename: 'chair.obj', mime: 'model/obj' })
	for (let i = 0; i < 20 && !raise; i++) {
		await new Promise((resolve) => setTimeout(resolve, 0))
	}

	raise({ type: 'warning', title: 'Model loaded with warnings', message: '2 textures could not be loaded', timeout: 8000 })
	await settled()

	expect(showWarning).toHaveBeenCalledWith('2 textures could not be loaded')
})

it('reaches from the title bar to the bottom of the window, below the room the Viewer gives it', () => {
	// The Viewer's title bar takes some of the window: the rest of a 100vh view was outside what it shows
	const h = jest.fn()
	ViewerWrapper.render(h)

	expect(h.mock.calls[0][1].style).toMatchObject({
		position: 'absolute', top: '0', width: '100%', height: 'calc(100% + var(--header-height, 0px))',
	})
})

describe('a warning about a file that is left', () => {
	const warning = { type: 'warning', message: '3 textures could not be loaded' }
	const raised = async () => {
		const toast = { hideToast: jest.fn() }
		showWarning.mockReturnValueOnce(toast)
		const wrapper = await mounted()
		raise(warning)
		await settled()
		return { toast, wrapper }
	}

	it('goes when the reader pages to the next file, which it says nothing about', async () => {
		const { toast, wrapper } = await raised()

		ViewerWrapper.watch.active.call(wrapper, true)
		await settled()
		expect(toast.hideToast).not.toHaveBeenCalled()

		ViewerWrapper.watch.active.call(wrapper, false)
		await settled()
		expect(toast.hideToast).toHaveBeenCalledTimes(1)
	})

	it('goes when another file is shown in its place, and when the Viewer closes', async () => {
		const first = await raised()
		ViewerWrapper.watch.fileid.call(first.wrapper, 8)
		await settled()
		expect(first.toast.hideToast).toHaveBeenCalledTimes(1)

		const second = await raised()
		ViewerWrapper.beforeDestroy.call(second.wrapper)
		await settled()
		expect(second.toast.hideToast).toHaveBeenCalledTimes(1)
	})

	it('goes too when it was not up yet, and leaves the next file\'s own', async () => {
		const { toast, wrapper } = await raised()
		const other = await raised()
		const late = { hideToast: jest.fn() }
		showWarning.mockReturnValueOnce(late)
		const wrapperOfLate = await mounted()
		raise(warning)
		ViewerWrapper.watch.active.call(wrapperOfLate, false)
		await settled()

		expect(late.hideToast).toHaveBeenCalledTimes(1)
		expect(toast.hideToast).not.toHaveBeenCalled()
		expect(other.toast.hideToast).not.toHaveBeenCalled()
		expect(wrapper).toBeDefined()
	})
})
