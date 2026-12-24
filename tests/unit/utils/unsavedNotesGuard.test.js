const { ref } = require('vue')
const { guardUnsavedNotes } = require('../../../src/utils/unsavedNotesGuard.js')

/** Whether the browser would ask before leaving */
const asks = () => {
	const event = new Event('beforeunload', { cancelable: true })
	window.dispatchEvent(event)
	return event.defaultPrevented
}

describe('leaving the page', () => {
	test('asks only while something could not be saved', () => {
		const hasUnsaved = ref(false)
		const stop = guardUnsavedNotes({ hasUnsaved, sendWaiting: jest.fn() })
		expect(asks()).toBe(false)
		hasUnsaved.value = true
		expect(asks()).toBe(true)
		hasUnsaved.value = false
		expect(asks()).toBe(false)
		hasUnsaved.value = true
		// The viewer closed inside Files: the page is not its own to hold any more
		stop()
		expect(asks()).toBe(false)
	})

	test('sends what is waiting, as does a phone putting the page away', () => {
		const sendWaiting = jest.fn()
		const stop = guardUnsavedNotes({ hasUnsaved: ref(false), sendWaiting })
		window.dispatchEvent(new Event('pagehide'))
		expect(sendWaiting).toHaveBeenCalledTimes(1)

		const state = jest.spyOn(document, 'visibilityState', 'get')
		state.mockReturnValue('visible')
		document.dispatchEvent(new Event('visibilitychange'))
		expect(sendWaiting).toHaveBeenCalledTimes(1)
		state.mockReturnValue('hidden')
		document.dispatchEvent(new Event('visibilitychange'))
		expect(sendWaiting).toHaveBeenCalledTimes(2)

		stop()
		window.dispatchEvent(new Event('pagehide'))
		expect(sendWaiting).toHaveBeenCalledTimes(2)
		state.mockRestore()
	})
})
