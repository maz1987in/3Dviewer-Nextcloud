import { gatherScadCompanions, scadPathsIn } from '../../../src/openscad/scadCompanions.js'
import { MAX_SCAD_FILES } from '../../../src/openscad/limits.js'

const file = (text) => ({ arrayBuffer: async () => new TextEncoder().encode(text).buffer })
const gather = (text, files, options) => {
	const asked = []
	return gatherScadCompanions(text, async (path) => {
		asked.push(path)
		return path in files ? file(files[path]) : null
	}, options).then(({ files: found, skipped }) => ({ asked, found: found.map(({ path }) => path), skipped }))
}

describe('scadPathsIn', () => {
	it('finds what a design includes, uses and imports, each once', () => {
		expect(scadPathsIn(`
			include <lib/a.scad>
			use<b.scad>;
			use <font.ttf>
			import("part.stl"); import(file = "part.stl", convexity = 3);
			surface("map.PNG");
		`)).toEqual([
			{ path: 'lib/a.scad', design: true },
			{ path: 'b.scad', design: true },
			{ path: 'font.ttf', design: false },
			{ path: 'part.stl', design: false },
			{ path: 'map.PNG', design: false },
		])
	})

	it('leaves out comments, other strings, and paths outside the files', () => {
		expect(scadPathsIn(`
			// include <no.scad>
			/* import("no.stl"); */
			echo("// not a comment"); text("hello");
			import("/etc/x.stl"); import("C:\\\\x.stl"); import("https://example.com/x.stl");
			include </abs.scad>
		`)).toEqual([])
		expect(scadPathsIn('echo("http://x"); include <yes.scad>')).toEqual([{ path: 'yes.scad', design: true }])
	})
})

describe('gatherScadCompanions', () => {
	it('follows includes, each beside the file that names it', async () => {
		const { found } = await gather('include <lib/a.scad>\nuse <../up.scad>', {
			'lib/a.scad': 'use <b.scad>\nimport("../c.stl");',
			'lib/b.scad': 'include <a.scad>',
			'c.stl': 'include <not-a-design.scad>',
			'../up.scad': 'use <beside.scad>',
			'../beside.scad': '',
		})
		expect(found.sort()).toEqual(['../beside.scad', '../up.scad', 'c.stl', 'lib/a.scad', 'lib/b.scad'])
	})

	it('leaves a file it did not find for OpenSCAD to report', async () => {
		expect(await gather('include <BOSL2/std.scad>', {})).toEqual({ asked: ['BOSL2/std.scad'], found: [], skipped: [] })
	})

	it('stops at the limit, and says what it left out', async () => {
		const text = Array.from({ length: MAX_SCAD_FILES + 2 }, (_, i) => `import("${i}.stl");`).join('\n')
		const { asked, skipped } = await gather(text, {}, { concurrency: 50 })
		expect(asked).toHaveLength(MAX_SCAD_FILES)
		expect(skipped).toEqual([`${MAX_SCAD_FILES}.stl`, `${MAX_SCAD_FILES + 1}.stl`])
	})
})
