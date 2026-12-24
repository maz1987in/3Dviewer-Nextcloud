/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/** The keys one walks by, by their place: a cross for the left hand, with down and up beside it */
export const PLACES = { KeyW: 'forward', KeyA: 'left', KeyS: 'back', KeyD: 'right', KeyQ: 'down', KeyE: 'up' }

/**
 * What is on those keys: Z Q S D, A and E on a French keyboard. Only some browsers say, and only
 * for a keyboard with Latin letters is it of use; anywhere else they are W A S D, Q and E, which
 * then go by the letter, so that what the card shows is what works.
 *
 * @return {Promise<Object<string, string>>} The way each goes, by what is on the key, in lower case
 */
export async function lettersHere() {
	const usual = Object.keys(PLACES).map((code) => code.slice(-1).toLowerCase())
	let here = []
	try {
		const layout = await navigator.keyboard?.getLayoutMap()
		here = Object.keys(PLACES).map((code) => layout?.get(code)?.toLowerCase())
	} catch {
		// Not told in a frame of another site
	}
	const letters = here.length > 0 && here.every((letter) => /^[!-~]$/.test(letter)) ? here : usual
	return Object.fromEntries(Object.values(PLACES).map((direction, i) => [letters[i], direction]))
}
