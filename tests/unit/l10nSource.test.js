/**
 * l10n/en.json is the file Transifex translates from (.tx/config): a string the source
 * translates that is not in it can never be translated. scripts/check-i18n.mjs compares the
 * two, CI runs it, and this holds the file to it.
 */

import { execFileSync } from 'child_process'
import { readFileSync } from 'fs'
import path from 'path'

const ROOT = path.resolve(__dirname, '..', '..')
const en = () => JSON.parse(readFileSync(path.join(ROOT, 'l10n', 'en.json'), 'utf-8')).translations

describe('the strings Transifex translates from', () => {
	it('hold every string the source translates', () => {
		let output
		try {
			output = execFileSync(process.execPath, ['scripts/check-i18n.mjs'], { cwd: ROOT, encoding: 'utf-8', stdio: 'pipe' })
		} catch (error) {
			output = `${error.stdout}${error.stderr}`
		}

		expect(output).toContain('[i18n] OK: every source string has an en.json entry')
		// The browser reads l10n/<lang>.js; a language whose bundle is missing or out of date fails CI
		expect(output).toContain('[i18n] OK: every language has a browser bundle built from its .json')
	})

	// Copying the measurement report once translated these through a local helper the check
	// cannot read; they are written as t('threedviewer', …) so it finds them.
	it.each(['No measurements to copy', 'Measurements copied', 'Report placed on clipboard.'])(
		'hold the measurement report toast "%s"', (text) => {
			expect(en()[text]).toBe(text)
		},
	)

	it.each([
		// JS: n('threedviewer', singular, plural, count)
		['%n face turned the wrong way', '%n faces turned the wrong way'],
		// PHP: $l->n(singular, plural, count)
		['{user} added %n note on {file}', '{user} added %n notes on {file}'],
	])('hold a plural under the key Nextcloud looks it up by, with both its forms: "%s"', (singular, plural) => {
		expect(en()[`_${singular}_::_${plural}_`]).toEqual([singular, plural])
	})
})
