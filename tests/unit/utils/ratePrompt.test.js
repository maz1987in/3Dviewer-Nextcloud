/**
 * Asking an admin, once they have used the viewer a while, to rate it: never before the
 * fifth model, never anyone else, once more at most after "Later".
 */
import { countOpen, choose, readState, FIRST_ASK_AFTER, ASK_AGAIN_AFTER } from '../../../src/utils/ratePrompt.js'

function memoryStorage() {
	const items = new Map()
	return {
		getItem: (key) => (items.has(key) ? items.get(key) : null),
		setItem: (key, value) => items.set(key, String(value)),
	}
}

const admin = { isAdmin: true }

function openModels(storage, count, who = admin) {
	const asked = []
	for (let i = 0; i < count; i++) {
		asked.push(countOpen(storage, who))
	}
	return asked
}

test('an admin is asked on the fifth model, not before', () => {
	const storage = memoryStorage()
	const asked = openModels(storage, FIRST_ASK_AFTER)
	expect(asked.slice(0, -1).every((ask) => !ask)).toBe(true)
	expect(asked.at(-1)).toBe(true)
})

test('someone who is not an admin is never asked or counted', () => {
	const storage = memoryStorage()
	expect(openModels(storage, 50, { isAdmin: false }).some(Boolean)).toBe(false)
	expect(readState(storage).opens).toBe(0)
})

test('rating ends it', () => {
	const storage = memoryStorage()
	openModels(storage, FIRST_ASK_AFTER)
	choose(storage, 'rated')
	expect(openModels(storage, 100).some(Boolean)).toBe(false)
})

test('"Don\'t ask again" ends it', () => {
	const storage = memoryStorage()
	openModels(storage, FIRST_ASK_AFTER)
	choose(storage, 'never')
	expect(openModels(storage, 100).some(Boolean)).toBe(false)
})

test('"Later" asks once more, many models on, and a second "Later" ends it', () => {
	const storage = memoryStorage()
	openModels(storage, FIRST_ASK_AFTER)
	choose(storage, 'later')
	const asked = openModels(storage, ASK_AGAIN_AFTER)
	expect(asked.slice(0, -1).every((ask) => !ask)).toBe(true)
	expect(asked.at(-1)).toBe(true)
	choose(storage, 'later')
	expect(openModels(storage, 100).some(Boolean)).toBe(false)
})

test('an unreadable or missing store never asks and never throws', () => {
	const broken = { getItem: () => '{not json', setItem: () => { throw new Error('full') } }
	expect(() => openModels(broken, 10)).not.toThrow()
	expect(countOpen(null, admin)).toBe(false)
	expect(readState(broken)).toEqual({ opens: 0, state: 'counting', askAt: FIRST_ASK_AFTER })
})
