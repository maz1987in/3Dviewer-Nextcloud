/**
 * The letters one walks by: W A S D, Q and E on most keyboards, and what another has there.
 */
import { lettersHere } from '../../../src/walk/letters.js'

const layout = (keys) => Object.defineProperty(navigator, 'keyboard', {
	configurable: true,
	value: { getLayoutMap: async () => new Map(Object.entries(keys)) },
})
const USUAL = { w: 'forward', a: 'left', s: 'back', d: 'right', q: 'down', e: 'up' }

afterEach(() => { delete navigator.keyboard })

it('are W A S D, Q and E where the browser does not say', async () => {
	expect(await lettersHere()).toEqual(USUAL)
	Object.defineProperty(navigator, 'keyboard', { configurable: true, value: { getLayoutMap: () => Promise.reject(new DOMException('', 'SecurityError')) } })
	expect(await lettersHere()).toEqual(USUAL)
})

it('are Z Q S D, A and E on a French keyboard, in the same places', async () => {
	layout({ KeyW: 'z', KeyA: 'q', KeyS: 's', KeyD: 'd', KeyQ: 'a', KeyE: 'e' })
	expect(await lettersHere()).toEqual({ z: 'forward', q: 'left', s: 'back', d: 'right', a: 'down', e: 'up' })
})

it('are the Latin letters on a Russian keyboard, which has those too', async () => {
	layout({ KeyW: 'ц', KeyA: 'ф', KeyS: 'ы', KeyD: 'в', KeyQ: 'й', KeyE: 'у' })
	expect(await lettersHere()).toEqual(USUAL)
})
