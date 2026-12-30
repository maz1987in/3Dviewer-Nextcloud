/**
 * How BOSL2 is packed for the app (scripts/pack-scad-library.mjs): without its comments,
 * which are more than half of it, and with every line where it was, as OpenSCAD's messages
 * name lines.
 */
import fs from 'node:fs'
import path from 'node:path'
import { strToU8, strFromU8, unzipSync, zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { packLibrary, stripComments } from '../../../scripts/scad-library-lib.mjs'
import { LIBRARIES } from '../../../src/openscad/limits.js'

describe('stripComments', () => {
	test('takes out both kinds of comment and leaves the lines where they were', () => {
		expect(stripComments('a = 1; // one\n/* two\n   lines */ b = 2;\n// three\nc = 3;\n')).toBe('a = 1;\n\n b = 2;\n\nc = 3;\n')
	})

	test('leaves strings and paths alone', () => {
		const code = 'echo("// no", "a \\" /* no */");\ninclude <a//b.scad>\nuse <c/*d.scad>\n'
		expect(stripComments(code)).toBe(code)
	})

	test('leaves who made a part, and on what terms, with it', () => {
		const code = 'a = 1;\n//  based on https://example.com/thing by Someone\n/* Copyright 2020\n   Someone */\n// under the Creative Commons License\n'
		expect(stripComments(`// the manual\n${code}`)).toBe(`\n${code}`)
	})

	test('leaves a string of several lines alone, also after a path with a quote in it', () => {
		const code = 'use <a"b.scad>\nx = "one  \n two";\n'
		expect(stripComments(code)).toBe(code)
	})

	test('keeps two words apart that only a comment was between', () => {
		expect(stripComments('function/* */f() = 1;')).toBe('function f() = 1;')
	})

	test('takes a comment that ends the file, and one inside the other kind', () => {
		expect(stripComments('a = 1; // /* not open\nb = 2; /* // */ c = 3; // end')).toBe('a = 1;\nb = 2;   c = 3;')
	})
})

test('packs a library: its designs without comments, its other files as they are', () => {
	const packed = packLibrary(zipSync({ 'a.scad': strToU8('x = 1; // y\n'), 'dir/b.scad': strToU8('/* z */\n'), LICENSE: strToU8('// kept\n') }))
	const files = Object.fromEntries(Object.entries(unzipSync(packed)).map(([name, data]) => [name, strFromU8(data)]))

	expect(files).toEqual({ 'a.scad': 'x = 1;\n', 'dir/b.scad': '\n', LICENSE: '// kept\n' })
	expect(Buffer.from(packLibrary(packed)).equals(Buffer.from(packed))).toBe(true)
})

test('BOSL2 is shipped so, with its licence', () => {
	const files = unzipSync(new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../../../openscad', LIBRARIES.BOSL2))))

	expect(strFromU8(files.LICENSE)).toContain('Redistribution and use')
	// The snap pin is another author's, under terms of its own
	expect(strFromU8(files['joiners.scad'])).toMatch(/thing:213310 by Emmett Lalishe\n.*thing:3218332 by acwest\n.*Creative Commons - Attribution - Share Alike License/)
	expect(strFromU8(files['gears.scad'])).toContain('inspired by code by Leemon Baird')
	for (const [name, data] of Object.entries(files).filter(([file]) => file.endsWith('.scad'))) {
		expect([name, stripComments(strFromU8(data)) === strFromU8(data)]).toEqual([name, true])
	}
})
