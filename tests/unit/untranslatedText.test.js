/**
 * Texts the viewer shows must go through t('threedviewer', …): scripts/check-i18n.mjs gives
 * translators only the literals it finds in t() calls, and anything else shows in English to
 * everyone. This reads src/ for the places that show a text the user reads (a progress
 * message, an export stage, a toast title or message, an error the component displays) and
 * fails on a bare string there.
 */

import { readFileSync, readdirSync, statSync } from 'fs'
import path from 'path'

const SRC = path.resolve(__dirname, '..', '..', 'src')

const files = (dir) => readdirSync(dir).flatMap((entry) => {
	const p = path.join(dir, entry)
	if (statSync(p).isDirectory()) return files(p)
	return /\.(js|vue)$/.test(entry) ? [p] : []
})

// A property or ref the viewer shows, given a string that starts with a capital: a text
const SHOWN = [
	/\b(stage|message|title)\s*:\s*[`'"][A-Z]/,
	/\berror\.value\s*=\s*[`'"][A-Z]/,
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
