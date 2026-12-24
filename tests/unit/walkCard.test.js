/**
 * The card on the view while walking: its keys are the keyboard's, and Escape leaves from it.
 */
const { mountSfc } = require('./helpers/mountSfc.js')

const t = (app, text, vars = {}) => text.replace(/{(\w+)}/g, (_, key) => vars[key])
const FRENCH = { z: 'forward', q: 'left', s: 'back', d: 'right', a: 'down', e: 'up' }
let shown
const card = () => mountSfc('WalkCard', { walker: { letters: FRENCH, setRate: jest.fn(), step: jest.fn() } }, {
	'@nextcloud/l10n': { translate: t },
	'./ViewerIcon.vue': { default: { props: ['name', 'size'], template: '<svg />' } },
	'../utils/displayNumber.js': require('../../src/utils/displayNumber.js'),
})
afterEach(() => {
	shown.unmount()
	shown.host.remove()
})

it('shows the letters of the keyboard, on the buttons and in words', () => {
	shown = card()
	expect([...shown.host.querySelectorAll('.walk-key')].map((key) => key.textContent)).toEqual(['A', 'Z', 'E', 'Q', 'S', 'D'])
	expect(shown.host.querySelector('.walk-hint').textContent).toContain('Move with Z Q S D or the arrow keys, A and E go down and up')
})

it('Escape on the speed leaves Walk, and closes nothing behind it', () => {
	shown = card()
	const slider = shown.host.querySelector('input[type="range"]')
	const behind = jest.fn()
	window.addEventListener('keydown', behind)
	slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
	expect(shown.events).toEqual([])
	expect(behind).toHaveBeenCalledTimes(1)
	slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
	window.removeEventListener('keydown', behind)
	expect(shown.events).toEqual([['close', []]])
	expect(behind).toHaveBeenCalledTimes(1)
})
