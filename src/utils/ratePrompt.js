/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * When to ask an admin, once they have used the viewer a while, to rate it on the App
 * Store. Admins are asked because they are the ones who chose the app and who sign in
 * to the App Store; everyone else is never asked.
 *
 * The count lives in the browser (localStorage), not on the server: it is a nudge, and
 * asking once more on a second device does no harm. Every choice is final but "Later",
 * which asks again only after many more models, and only once.
 */

const KEY = 'threedviewer:rate-prompt'

/** Models opened before the first ask */
export const FIRST_ASK_AFTER = 5

/** Models opened after "Later" before the one more ask */
export const ASK_AGAIN_AFTER = 25

/**
 * @param {Storage|null} storage - Where the state is kept
 * @return {{opens: number, state: string, askAt: number}} The state; a fresh one when
 *   nothing is kept or what is kept cannot be read
 */
export function readState(storage) {
	const fresh = { opens: 0, state: 'counting', askAt: FIRST_ASK_AFTER }
	try {
		const kept = JSON.parse(storage?.getItem(KEY) ?? 'null')
		if (kept && Number.isFinite(kept.opens) && typeof kept.state === 'string' && Number.isFinite(kept.askAt)) {
			return { opens: kept.opens, state: kept.state, askAt: kept.askAt }
		}
	} catch (error) {
		// Unreadable: start again
	}
	return fresh
}

/**
 * @param {Storage|null} storage - Where the state is kept
 * @param {{opens: number, state: string, askAt: number}} state - The state
 */
function writeState(storage, state) {
	try {
		storage?.setItem(KEY, JSON.stringify(state))
	} catch (error) {
		// Private mode or a full store: the prompt just never shows
	}
}

/**
 * Count a model the user opened, and say whether to ask now.
 *
 * @param {Storage|null} storage - Where the state is kept
 * @param {object} who - Who is looking
 * @param {boolean} who.isAdmin - Whether they administer this Nextcloud
 * @return {boolean} True when the prompt should show for this model
 */
export function countOpen(storage, { isAdmin }) {
	if (!isAdmin || !storage) {
		return false
	}
	const state = readState(storage)
	if (state.state === 'done') {
		return false
	}
	state.opens += 1
	writeState(storage, state)
	return state.opens >= state.askAt
}

/**
 * Record what the user chose.
 *
 * @param {Storage|null} storage - Where the state is kept
 * @param {'rated'|'later'|'never'} choice - What they pressed; closing the prompt counts
 *   as "later"
 */
export function choose(storage, choice) {
	const state = readState(storage)
	// "Later" a second time is a no
	if (choice === 'later' && state.state === 'counting') {
		state.state = 'later'
		state.askAt = state.opens + ASK_AGAIN_AFTER
	} else {
		state.state = 'done'
	}
	writeState(storage, state)
}
