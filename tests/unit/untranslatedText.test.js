/**
 * Texts the viewer shows must go through t('threedviewer', …): scripts/check-i18n.mjs gives
 * translators only the literals it finds in t() calls, and anything else shows in English to
 * everyone. This reads src/ for the places that show a text the user reads (a progress
 * message, an export stage, a toast title or message, the loading overlay, the error panel)
 * and fails on a bare string there.
 */

import { readFileSync, readdirSync, statSync } from 'fs'
import path from 'path'

const SRC = path.resolve(__dirname, '..', '..', 'src')

// three.js's own loader, whose messages go to the console only
const THREES_OWN = path.join(SRC, 'loaders', 'three')

const files = (dir) => readdirSync(dir).flatMap((entry) => {
	const p = path.join(dir, entry)
	if (p === THREES_OWN) return []
	if (statSync(p).isDirectory()) return files(p)
	return /\.(js|vue)$/.test(entry) ? [p] : []
})

// A place the viewer shows a text, given a string that starts with a capital
const SHOWN = [
	// A progress message, an export stage, a toast's title or message
	/\b(stage|message|title)\s*:\s*[`'"][A-Z]/,
	// The same with a literal fallback: message: error.message || 'Failed'
	/\b(stage|message|title)\s*:.*(\|\||\?\?)\s*[`'"][A-Z]/,
	// The loading overlay's message, passed to updateProgress(loaded, total, stage, message)
	// as an argument of its own, not inside a t() call
	/\bupdateProgress\((?:[^()'"`]|\([^()]*\))*,\s*[`'"][A-Z]/,
	// A text looked up by a constant: the overlay's stage names, the error panel's messages
	/\[[A-Z][A-Z_]*\.[A-Z_]+\]\s*:\s*[`'"][A-Z]/,
]

describe('texts the viewer shows', () => {
	it('are all written through t(), so translators get them', () => {
		const bare = files(SRC).flatMap((file) => readFileSync(file, 'utf-8').split('\n')
			.map((line, i) => ({ line: line.trim(), where: `${path.relative(SRC, file)}:${i + 1}` }))
			.filter(({ line }) => !/^(\/\/|\*|\/\*)/.test(line) && SHOWN.some(re => re.test(line)))
			.map(({ line, where }) => `${where}  ${line}`))

		expect(bare).toEqual([])
	})
})
