/**
 * The translation check reads every t() and n() call from the source. A call it could not
 * read was skipped without a word: n('threedviewer', with a comment between its arguments
 * never reached en.json, so translators never saw it, and the check stayed green.
 */

import { extractJs, unreadCalls } from '../../scripts/l10n-extract.mjs'

describe('reading the strings of a JS or Vue file', () => {
	it('reads t() and this.t(), with either quote', () => {
		expect(extractJs(`t('threedviewer', 'Open')\nthis.t("threedviewer", "Close")`)).toEqual([
			['Open', 'Open'],
			['Close', 'Close'],
		])
	})

	it('reads a plural', () => {
		expect(extractJs(`n('threedviewer', '%n file', '%n files', count)`)).toEqual([
			['_%n file_::_%n files_', ['%n file', '%n files']],
		])
	})

	it('reads a call with comments between its arguments', () => {
		const code = `n(
			'threedviewer',
			// At least: what a layer names is not known
			'%n was left out', /* one */
			'%n were left out',
			count,
		)`

		expect(extractJs(code)).toEqual([['_%n was left out_::_%n were left out_', ['%n was left out', '%n were left out']]])
		expect(unreadCalls(code)).toEqual([])
	})
})

describe('a call the check cannot read', () => {
	it('is reported, with its line, rather than skipped', () => {
		const code = `const a = 1\nt('threedviewer', \`Hello \${name}\`)\nn('threedviewer', one, many, 2)\n`

		expect(unreadCalls(code)).toEqual([2, 3])
	})

	it('is not one written in a comment', () => {
		expect(unreadCalls(`// call it as t('threedviewer', …) so the check finds it\n * t('threedviewer', …)\n`)).toEqual([])
	})

	it('is not one the check reads', () => {
		expect(unreadCalls(`t('threedviewer', 'Open')\nn('threedviewer', 'a', 'b', 1)`)).toEqual([])
	})
})
