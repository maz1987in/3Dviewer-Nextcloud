/**
 * Reading the translatable strings out of the app's source, for scripts/check-i18n.mjs.
 *
 *   JS / Vue: t('threedviewer', 'String', ...), n('threedviewer', 'One', 'Many', count, ...),
 *             and this.t / this.n, which Vue components use
 *   PHP:      $this->l10n->t('String') / $l->t('String'), $l->n('One', 'Many', $count)
 *
 * A plural is keyed `_One_::_Many_` with the value [One, Many], which is how Nextcloud's n()
 * looks it up in a language file. Only literal strings can be read: a template literal, a
 * variable or a string joined with `+` cannot, and `unreadCalls` names such a JS call so the
 * check can refuse it.
 */

/**
 * What may stand between a call's arguments: white space and comments. A line comment runs to
 * the end of its line, so a quoted word inside one is never read as the string, and the match
 * cannot stop part way through one (which made a long comment take minutes to search).
 */
const GAP = String.raw`(?:\s|//[^\n]*(?![^\n])|/\*[\s\S]*?\*/)*`
/** What must follow a call's last string: its next argument or its end, not a `+` */
const ENDS = String.raw`(?=${GAP}[,)])`
/** A string in single or double quotes; its quote is group `q`, its text the next group */
const quoted = (q) => `(['"])((?:\\\\.|(?!\\${q}).)*)\\${q}`
/** Where a call starts: t( or this.t(, not obj.t( or at( */
const START = String.raw`(?:^|[^a-zA-Z0-9_$.]|this\.)`
const APP = String.raw`(['"])threedviewer\1`

const JS_T_RE = new RegExp(String.raw`${START}t${GAP}\(${GAP}${APP}${GAP},${GAP}${quoted(2)}${ENDS}`, 'g')
const JS_N_RE = new RegExp(String.raw`${START}n${GAP}\(${GAP}${APP}${GAP},${GAP}${quoted(2)}${GAP},${GAP}${quoted(4)}${ENDS}`, 'g')
const JS_CALL_RE = new RegExp(String.raw`${START}[tn]${GAP}\(${GAP}${APP}`, 'g')
const PHP_T_RE = /->t\s*\(\s*(['"])((?:\\.|(?!\1).)*)\1/g
const PHP_N_RE = /->n\s*\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*(['"])((?:\\.|(?!\3).)*)\3/g

/**
 * @param {string} one - The singular
 * @param {string} many - The plural
 * @return {[string, string[]]} Its key in a language file, and its English value
 */
const plural = (one, many) => [`_${one}_::_${many}_`, [one, many]]

/**
 * @param {string} s - A string literal's text as written
 * @return {string} Its value
 */
function unescape(s) {
	return s.replace(/\\(['"\\nt])/g, (_, ch) => {
		switch (ch) {
		case 'n': return '\n'
		case 't': return '\t'
		default: return ch
		}
	})
}

/**
 * @param {string} src - A JS or Vue file
 * @return {Array<[string, string|string[]]>} Each string's key in en.json and its English value
 */
export function extractJs(src) {
	return [
		...[...src.matchAll(JS_T_RE)].map((m) => [unescape(m[3]), unescape(m[3])]),
		...[...src.matchAll(JS_N_RE)].map((m) => plural(unescape(m[3]), unescape(m[5]))),
	]
}

/**
 * @param {string} src - A PHP file
 * @return {Array<[string, string|string[]]>} Each string's key in en.json and its English value
 */
export function extractPhp(src) {
	return [
		...[...src.matchAll(PHP_T_RE)].map((m) => [unescape(m[2]), unescape(m[2])]),
		...[...src.matchAll(PHP_N_RE)].map((m) => plural(unescape(m[2]), unescape(m[4]))),
	]
}

/**
 * The app's t() and n() calls in a JS or Vue file that `extractJs` cannot read, such as one
 * given a template literal or a variable: its string would never reach en.json. A call
 * written in a comment (`// call it as t('threedviewer', …)`) is no call.
 *
 * @param {string} src - A JS or Vue file
 * @return {number[]} The line of each, from 1
 */
export function unreadCalls(src) {
	const read = new Set([...src.matchAll(JS_T_RE), ...src.matchAll(JS_N_RE)].map((m) => m.index))
	const lines = []
	for (const m of src.matchAll(JS_CALL_RE)) {
		if (read.has(m.index)) {
			continue
		}
		const lineStart = src.lastIndexOf('\n', m.index) + 1
		const before = src.slice(lineStart, m.index + 1)
		// A line comment, or a line of a block comment; `//` after a colon is a URL
		if (/(^|[^:])\/\//.test(before) || /^\s*(\*|\/\*)/.test(before)) {
			continue
		}
		lines.push(src.slice(0, m.index).split('\n').length + (src[m.index] === '\n' ? 1 : 0))
	}
	return lines
}
