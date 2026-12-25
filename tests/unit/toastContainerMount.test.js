/**
 * A toast list mounted while toasts are showing still times them out.
 *
 * The viewer, and its ToastContainer with it, is taken down while the file browser shows and
 * put back when a model opens from it. The toasts watcher is immediate, so it ran before
 * `created()` made the timer Maps, threw on `undefined.has`, and left every toast already
 * showing on screen for good. The script is read out of the component, so what is checked is
 * what ships; the template is not needed to see the timers.
 */

const { readFileSync } = require('fs')
const { join } = require('path')
const { createApp } = require('vue')
const { coveredBy, freePlace } = require('../../src/utils/freePlace.js')

const SOURCE = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'ToastContainer.vue'), 'utf8')
// The script's one import is handed to it, and the rest is a plain `export default {…}`
const SCRIPT = /<script>\n([\s\S]*?)<\/script>/.exec(SOURCE)[1]
const OPTIONS = new Function('coveredBy', 'freePlace', SCRIPT.replace(/^import .*$/m, '').replace('export default', 'return'))(coveredBy, freePlace)

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

test('toasts showing as the list mounts get their timers, and nothing throws', () => {
	const errors = []
	const host = document.createElement('div')
	const app = createApp({ ...OPTIONS, template: '<div />' }, {
		toasts: [{ id: 1, title: 'Model loaded', message: 'Loaded Demo Scene', timeout: 4000 }],
		onDismiss: (id) => errors.push(`dismissed ${id}`),
	})
	app.config.errorHandler = (error) => errors.push(error)
	app.config.globalProperties.t = (app, text) => text
	app.mount(host)

	expect(errors).toEqual([])
	jest.advanceTimersByTime(4500)
	expect(errors).toEqual(['dismissed 1'])
	app.unmount()
})
