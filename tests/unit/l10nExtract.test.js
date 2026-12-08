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

	it('is not read from a quoted word in a comment between its arguments', () => {
		const code = `t('threedviewer', // was 'Old label'\n\tlabel)\nn('threedviewer', 'One', // see 'x'\n many, c)\n`

		expect(extractJs(code)).toEqual([])
		expect(unreadCalls(code)).toEqual([1, 3])
	})

	it('is reported when its string is joined to another', () => {
		const code = `t('threedviewer', 'Hello ' + name)\nt('threedviewer', 'Hello ' +\n 'world')\nn('threedviewer', 'a', 'b' + c, 1)\n`

		expect(extractJs(code)).toEqual([])
		expect(unreadCalls(code)).toEqual([1, 2, 4])
	})

	it('is not one that ends its argument with a comment', () => {
		const code = `t('threedviewer', 'Open' /* the menu */)\nt(\n\t'threedviewer',\n\t'Close', // the panel\n\t{ a: 1 },\n)\n`

		expect(extractJs(code)).toEqual([['Open', 'Open'], ['Close', 'Close']])
		expect(unreadCalls(code)).toEqual([])
	})

	it('is found quickly in a long comment', () => {
		const code = `// Readers we don't\n${'// - https://example.com/spec  \n'.repeat(40)}x = t\n${'/'.repeat(80)}\nt ${'// '.repeat(30)}\n`
		const started = Date.now()

		unreadCalls(code)
		extractJs(code)

		expect(Date.now() - started).toBeLessThan(500)
	})

	it('is not one written in a comment', () => {
		expect(unreadCalls(`// call it as t('threedviewer', …) so the check finds it\n * t('threedviewer', …)\n`)).toEqual([])
	})

	it('is not one the check reads', () => {
		expect(unreadCalls(`t('threedviewer', 'Open')\nn('threedviewer', 'a', 'b', 1)`)).toEqual([])
	})
})
