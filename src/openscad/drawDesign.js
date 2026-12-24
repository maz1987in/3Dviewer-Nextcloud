/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Draws an OpenSCAD design with OpenSCAD itself, built for the web (the app's `openscad/`
 * folder). It runs in a worker: scad.worker.js, or the thumbnail worker. A design is a
 * program, but one that can only make shapes: it sees the files given to it here, in
 * memory, and nothing else.
 */

import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js'
import OpenSCAD from '../../openscad/openscad.js'
import { appAssetPath } from '../loaders/appAssetPath.js'
import { ENGINE, FONTS, LIBRARIES } from './limits.js'
import { readOff } from './readOff.js'

/**
 * The engine's stack. The build has 64 KB, which a design adding up a list of a hundred
 * numbers one by one runs out of, and then it fails without a word; with this much, the
 * browser's own stack is what ends a design that calls itself without end.
 */
const STACK_BYTES = 16 << 20

/** The engine's functions by the names this build gives them (tests/unit/openscad/engine.test.js). */
export const ENGINE_EXPORTS = Object.freeze({ memalign: 'bc', stackRestore: 'ec' })

/** A design that was not drawn, and why: `empty`, `depth`, `design` (OpenSCAD's words) or `download`. */
export class ScadError extends Error {

	constructor(kind, message, missing = []) {
		super(message)
		this.name = 'ScadError'
		this.kind = kind
		// The files it names that were not found, which may be the reason
		this.missing = missing
	}

}

/**
 * @param {string} name - A file of the app's `openscad/` folder
 * @return {Promise<ArrayBuffer>} Its bytes
 */
async function download(name) {
	let reason
	try {
		const response = await fetch(appAssetPath('openscad', name))
		if (response.ok) {
			return await response.arrayBuffer()
		}
		reason = response.status
	} catch (error) {
		reason = error?.message
	}
	throw new ScadError('download', `Failed to fetch ${name}: ${reason}`)
}

/**
 * Run OpenSCAD once. Each run has an engine of its own: one that has run keeps what it
 * read, and one that has failed can't be used again.
 *
 * @param {WebAssembly.Module} engine - OpenSCAD, compiled
 * @param {Map<string, Uint8Array>} files - The files it sees, by absolute path
 * @param {string[]} args - Its command line, the output file last
 * @return {Promise<{output: ?Uint8Array, log: string[]}>} The file it wrote, if it did, and
 *   what it said
 */
async function run(engine, files, args) {
	const log = []
	let exports
	const scad = await OpenSCAD({
		noInitialRun: true,
		print: (line) => log.push(line),
		printErr: (line) => log.push(line),
		instantiateWasm: (imports, done) => {
			WebAssembly.instantiate(engine, imports).then((instance) => {
				exports = instance.exports
				done(instance, engine)
			})
			return {}
		},
		preRun: [(module) => { module.ENV.OPENSCADPATH = '/libraries' }],
	})
	for (const [path, bytes] of files) {
		scad.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')) || '/')
		scad.FS.writeFile(path, bytes)
	}
	const stack = exports[ENGINE_EXPORTS.memalign](16, STACK_BYTES) >>> 0
	if (stack !== 0) {
		exports[ENGINE_EXPORTS.stackRestore](stack + STACK_BYTES)
	}
	try {
		scad.callMain(args)
	} catch (error) {
		// Its own failures are numbers, and said in its log
		if (error instanceof RangeError || error instanceof WebAssembly.RuntimeError) {
			throw new ScadError('depth', error.message)
		}
	}
	const output = args[args.length - 1]
	return { output: scad.FS.analyzePath(output).exists ? scad.FS.readFile(output) : null, log }
}

/**
 * @param {string} name - A ZIP of the app's `openscad/` folder
 * @param {ArrayBuffer} bytes - The ZIP
 * @param {string} folder - Where its files go
 * @param {Map<string, Uint8Array>} files - Given them
 */
function unpack(name, bytes, folder, files) {
	for (const [path, content] of Object.entries(unzipSync(new Uint8Array(bytes)))) {
		files.set(`${folder}/${path}`, content)
	}
}

// How OpenSCAD says it did not find a file: an include, a library, and what is imported
const NOT_FOUND = /(?:Can't (?:find|open) (?:include file|library|import file|file)|The file) '(.+?)'(?:\.|,| couldn't)/

// The errors a design stops at. OpenSCAD still writes what it had drawn until then, which is
// not the design; others leave one shape out, or name a missing file, and the rest is right
const STOPPED = /^ERROR: (?:Assertion|Recursion detected|Parser error|.*counter exceeded limit)/

// What OpenSCAD reports of a shape it left out or could not read. Some of it changes nothing
// in the model: a value given twice, the design's own camera, a sphere or a circle asked to be
// centred, which it always is, a radius beside the diameter that is used, and a mesh it goes on
// to mend, which has an error of its own when that fails
const PROBLEM = /^(?:ERROR|WARNING): (.+)/
const HARMLESS = /was assigned on line \d+ but was overwritten|^Viewall and autocenter|^PolySet -> Manifold conversion failed|^unexpected argument "center"|^Ignoring radius argument/
const MAX_PROBLEM_LENGTH = 300

// Where a problem is, and the values in what comes before that, which a loop changes each turn
const PLACE = /(?: in file .*)?, (?:import\(\) at )?line \d+$/
const VALUES = /\[.*\]|="[^"]*"|\b\d[\w.+-]*/g

/**
 * @param {string} problem - What OpenSCAD said
 * @return {string} The same for one mistake, whatever the values it is made with
 */
function mistakeIn(problem) {
	const place = PLACE.exec(problem)?.[0] ?? ''
	return problem.slice(0, problem.length - place.length).replace(VALUES, '') + place
}

/**
 * @param {string[]} log - What OpenSCAD said
 * @return {string[]} The problems in it, each mistake once, without the files it did not find
 */
function problemsIn(log) {
	const found = new Map()
	for (const line of log) {
		const problem = NOT_FOUND.test(line) ? null : PROBLEM.exec(line)?.[1]
		if (problem && !HARMLESS.test(problem)) {
			const mistake = mistakeIn(problem)
			if (!found.has(mistake)) {
				found.set(mistake, problem.slice(0, MAX_PROBLEM_LENGTH))
			}
		}
	}
	return [...found.values()]
}

/**
 * @param {object} job - What to draw
 * @param {string} job.name - The design's file name
 * @param {{path: string, bytes: Uint8Array}[]} job.files - The design, and the files it
 *   names, by their paths from its folder
 * @param {string[]} [job.settings] - Settings changed, as `name=value` in OpenSCAD's words
 * @param {boolean} [job.describe] - Also list the settings it offers
 * @param {object} [job.assets] - What an earlier job downloaded, by name; this one's are added
 * @return {Promise<object>} `solid`, its triangles by colour (readOff), or `flat`, a flat
 *   design's outline as a DXF file; `missing`, the files it names that were not found;
 *   `problems`, what else OpenSCAD reported, in its words; `parameters`, as OpenSCAD lists them; and `assets`
 * @throws {ScadError}
 */
export async function drawDesign({ name, files: given, settings = [], describe = false, assets = {} }) {
	const asset = async (file) => (assets[file] ??= await download(file))
	assets[ENGINE] ??= await WebAssembly.compile(await download(ENGINE))
	const engine = assets[ENGINE]

	// Deep enough for every `../` a design's files are named through
	const up = Math.max(0, ...given.map(({ path }) => path.match(/^(?:\.\.\/)*/)[0].length / 3))
	const base = `/design${'/_'.repeat(up)}`
	const files = new Map()
	for (const { path, bytes } of given) {
		const climbs = path.match(/^(?:\.\.\/)*/)[0].length / 3
		files.set(`/design${'/_'.repeat(up - climbs)}/${path.slice(climbs * 3)}`, bytes)
	}

	const text = given.filter(({ path }) => /\.scad$/i.test(path)).map(({ bytes }) => new TextDecoder().decode(bytes)).join('\n')
	for (const [library, file] of Object.entries(LIBRARIES)) {
		// The copy beside the design, when it has one, is the one it was written for
		if (text.includes(`${library}/`) && !given.some(({ path }) => path.startsWith(`${library}/`))) {
			unpack(file, await asset(file), `/libraries/${library}`, files)
		}
	}
	let fonts = false
	const addFonts = async () => {
		fonts = true
		unpack(FONTS, await asset(FONTS), '/fonts', files)
	}
	if (/\btext\s*\(/.test(text)) {
		await addFonts()
	}

	const main = `${base}/${name}`
	let parameters = null
	if (describe) {
		const { output } = await run(engine, files, [main, '--export-format', 'param', '-o', '/parameters.json'])
		try {
			parameters = JSON.parse(new TextDecoder().decode(output)).parameters ?? []
		} catch {
			// A design that can't be read says so when it is drawn
			parameters = []
		}
	}

	let flat = false
	let drawn
	for (;;) {
		const changes = settings.flatMap((setting) => ['-D', setting])
		drawn = await run(engine, files, [main, '--backend=manifold', ...changes, '-o', flat ? '/flat.dxf' : '/solid.off'])
		if (!fonts && drawn.log.some((line) => /Can't get font/i.test(line))) {
			// A library's own text(), which the design does not show
			await addFonts()
		} else if (!flat && !drawn.output && drawn.log.some((line) => line.includes('not a 3D object'))) {
			flat = true
		} else {
			break
		}
	}

	const own = (line) => line.replaceAll(`${base}/`, '').replaceAll('/design/', '').replaceAll('/libraries/', '')
	const missing = [...new Set(drawn.log.map((line) => line.match(NOT_FOUND)?.[1]).filter(Boolean).map(own))]
	const stopped = drawn.log.find((line) => STOPPED.test(line))
	if (stopped || !drawn.output) {
		const error = stopped ?? drawn.log.find((line) => line.startsWith('ERROR:'))
		if (!error || error.includes('object is empty')) {
			throw new ScadError('empty', missing.length > 0 ? missing.join(', ') : 'Nothing to draw', missing)
		}
		throw new ScadError('design', own(error.slice('ERROR:'.length).trim()), missing)
	}
	return {
		solid: flat ? null : readOff(new TextDecoder().decode(drawn.output)),
		flat: flat ? drawn.output : null,
		missing,
		problems: problemsIn(drawn.log).map(own),
		parameters,
		assets,
	}
}
