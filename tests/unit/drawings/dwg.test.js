/**
 * @jest-environment node
 */
/**
 * DWG drawings through LibreDWG's WebAssembly, as the app ships it: the glue rewritten so it
 * needs no `unsafe-eval`, run where code generation from strings is forbidden, as it is under
 * Nextcloud's Content Security Policy, and the WASM made to start with 16 MB of memory rather
 * than 1 GB. The two samples are LibreDWG's own drawing in two versions; its DXF copy of the
 * same drawing says what they must read as.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import url from 'node:url'
import opentype from 'opentype.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { libredwgNoEval, stripDynamicExecution } from '../../../scripts/libredwg-no-eval.mjs'
import { lowerInitialMemory, memoryOf } from '../../../scripts/libredwg-memory.mjs'

const ROOT = process.cwd()
const WASM = path.join(ROOT, 'node_modules/@mlightcad/libredwg-web/wasm')
const FIXTURES = path.join(ROOT, 'tests/fixtures/drawings')
const glue = () => fs.readFileSync(path.join(WASM, 'libredwg-web.js'), 'utf8')
const published = () => fs.readFileSync(path.join(WASM, 'libredwg-web.wasm'))

/**
 * Convert files in a child process, through the app's converter.
 *
 * @param {string} source - The glue to run
 * @param {boolean} banEval - Forbid compiling code from strings, as the CSP does
 * @param {string[]} inputs - Paths of the files, converted in this order
 * @param {Buffer} [wasm] - The WebAssembly, as the app serves it unless said
 * @return {{status: number, output: string, results: ?Array<{error?: string, dxf?: Buffer}>}}
 */
function convert(source, banEval, inputs, wasm = lowerInitialMemory(published())) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libredwg-'))
	try {
		fs.writeFileSync(path.join(dir, 'glue.mjs'), source)
		fs.writeFileSync(path.join(dir, 'libredwg-web.wasm'), wasm)
		fs.writeFileSync(path.join(dir, 'run.mjs'), `
			import fs from 'node:fs'
			import createModule from './glue.mjs'
			import { dwgConverter } from ${JSON.stringify(url.pathToFileURL(path.join(ROOT, 'src/drawings/dwgConverter.js')).href)}
			const convert = dwgConverter(() => createModule({ wasmBinary: fs.readFileSync(${JSON.stringify(path.join(dir, 'libredwg-web.wasm'))}) }))
			const results = []
			for (const [i, input] of ${JSON.stringify(inputs)}.entries()) {
				const bytes = fs.readFileSync(input)
				try {
					fs.writeFileSync(${JSON.stringify(dir)} + '/' + i + '.dxf', await convert(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)))
					results.push({})
				} catch (error) {
					results.push({ error: String(error?.message ?? error) })
				}
			}
			console.log('RESULT ' + JSON.stringify(results))
		`)
		const child = spawnSync(process.execPath, [...(banEval ? ['--disallow-code-generation-from-strings'] : []), path.join(dir, 'run.mjs')], { encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024 })
		const output = child.stdout + child.stderr
		const line = output.split('\n').find((l) => l.startsWith('RESULT '))
		const results = line && JSON.parse(line.slice('RESULT '.length)).map((result, i) => (result.error ? result : { dxf: fs.readFileSync(path.join(dir, `${i}.dxf`)) }))
		return { status: child.status, output, results }
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
}

const font = async () => opentype.parse(new Uint8Array(fs.readFileSync(path.join(ROOT, 'node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf'))).buffer)
const arrayBufferOf = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)

/** What a drawing reads as, rounded so a value written twice compares equal. */
async function drawn(bytes) {
	const { primitives, layers, unit, flat, undrawn } = await readDxf(arrayBufferOf(bytes), font)
	const round = (n) => Math.round(n * 1e6) / 1e6
	const shapes = primitives.map(({ type, layer, color, vertices }) => JSON.stringify([type, layer, color, vertices.map((v) => v.map(round))])).sort()
	return { shapes, layers: [...layers], unit, flat, undrawn }
}

beforeAll(() => {
	jest.spyOn(console, 'log').mockImplementation(() => {})
	jest.spyOn(console, 'warn').mockImplementation(() => {})
})
afterAll(() => {
	console.log.mockRestore()
	console.warn.mockRestore()
})

test('the glue as published can\'t start where code from strings is forbidden', () => {
	const { results, output } = convert(glue(), true, [path.join(FIXTURES, 'sample_2018.dwg')])

	expect(output).toMatch(/EvalError|Code generation from strings disallowed/)
	expect(results?.[0]?.dxf).toBeUndefined()
}, 60000)

test('leaves no code compiled from text in the glue', () => {
	expect(stripDynamicExecution(glue())).not.toMatch(/new Function\b|\beval\(/)
})

test('an AutoCAD 2018 and an AutoCAD 2000 DWG read as their drawing\'s DXF copy, with eval forbidden', async () => {
	const { status, output, results } = convert(stripDynamicExecution(glue()), true, ['sample_2018.dwg', 'sample_2000.dwg'].map((name) => path.join(FIXTURES, name)))

	expect([status, results?.map((r) => r.error ?? 'ok')]).toEqual([0, ['ok', 'ok']])
	const reference = await drawn(fs.readFileSync(path.join(FIXTURES, 'sample_2018.dxf')))
	// Three lines, a circle, a polyline and the text's triangles
	expect(reference.shapes.filter((s) => s.startsWith('["POLYLINE"')).length).toBe(5)
	expect(reference.shapes.filter((s) => s.startsWith('["TRIANGLE"')).length).toBeGreaterThan(0)
	expect(reference.layers).toEqual(expect.arrayContaining([['0', true], ['Tavolo 1', true]]))
	for (const { dxf } of results) {
		expect(await drawn(dxf)).toEqual(reference)
	}
	expect(output).not.toMatch(/EvalError/)
}, 120000)

test('an AutoCAD 2007 DWG large enough that the memory has to grow converts, the samples before and after it too', async () => {
	const names = ['sample_2018.dwg', 'example_2007.dwg', 'sample_2000.dwg']
	const { status, results } = convert(stripDynamicExecution(glue()), true, names.map((name) => path.join(FIXTURES, name)))

	expect([status, results?.map((r) => r.error ?? 'ok')]).toEqual([0, ['ok', 'ok', 'ok']])
	const { shapes, layers, flat, undrawn } = await drawn(results[1].dxf)
	expect(flat).toBe(true)
	expect(layers.map(([name]) => name)).toEqual(expect.arrayContaining(['Tavolo 2', 'Tavolo 3']))
	// Its table: the file's block of 31 lines that show, where the table is
	const inTable = shapes.map((shape) => JSON.parse(shape)).filter(([, , , vertices]) => vertices.every(([x, y]) => x > 3298 && x < 3298.8 + 800 && y < 839.7 && y > 839.6 - 400))
	expect(inTable.filter(([type]) => type === 'POLYLINE').length).toBe(31)
	expect(undrawn).toEqual([{ kind: 'solids', count: 3 }, { kind: 'construction', count: 2 }, { kind: 'tolerances', count: 1 }])
	expect(results[2].dxf.equals(results[0].dxf)).toBe(false)
}, 120000)

test('a file that isn\'t a DWG is refused, and the next one still converts', () => {
	const notDwg = path.join(FIXTURES, 'info.txt')
	const { results } = convert(stripDynamicExecution(glue()), true, [notDwg, path.join(FIXTURES, 'sample_2018.dwg')])

	expect(results[0].error).toMatch(/LibreDWG/)
	expect(results[1].dxf.length).toBeGreaterThan(1000)
}, 60000)

describe('libredwgNoEval, the build\'s plugin', () => {
	const GLUE_ID = '/app/node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.js'
	const WORKER = /[\\/]src[\\/]printCheck[\\/]printCheck\.worker\.js$/

	function build(plugin, ids) {
		plugin.buildStart()
		const out = ids.map((id) => plugin.transform(id === GLUE_ID ? glue() : 'export {}', id))
		return { out, end: () => plugin.buildEnd() }
	}

	test('rewrites the glue as it is bundled, and only the glue', () => {
		const { out, end } = build(libredwgNoEval(), ['/app/src/main.js', GLUE_ID])

		expect(out[0]).toBeNull()
		expect(out[1].code).not.toMatch(/new Function\b/)
		expect(end).not.toThrow()
	})

	test('a build that never sees the glue fails, unless its entry has none', () => {
		expect(build(libredwgNoEval(), ['/app/src/main.js']).end).toThrow('was never seen')
		expect(build(libredwgNoEval({ exemptEntry: WORKER }), ['/app/src/printCheck/printCheck.worker.js']).end).not.toThrow()
	})

	test('glue it doesn\'t recognise fails the build rather than shipping eval', () => {
		const plugin = libredwgNoEval()
		plugin.buildStart()

		expect(() => plugin.transform('var x = new Function("a", "return a")', GLUE_ID)).toThrow(/libredwg-no-eval/)
	})
})

describe('lowerInitialMemory, applied as the WASM is copied', () => {
	test('LibreDWG as published asks for 1 GB before it reads a byte, which is why', () => {
		expect(memoryOf(published())).toEqual({ initial: 16384, maximum: 65536 })
	})

	test('starts it at 16 MB, may still grow to 4 GB, and changes nothing else', () => {
		const before = published()
		const after = lowerInitialMemory(before)

		expect(memoryOf(after)).toEqual({ initial: 256, maximum: 65536 })
		expect(after.length).toBe(before.length)
		const changed = [...after.keys()].filter((i) => after[i] !== before[i])
		expect(changed.length).toBeGreaterThan(0)
		expect(changed.length).toBeLessThanOrEqual(3)
		expect(before).toEqual(published())
	})

	test('refuses to start it below what its data and stack take, and a file that is no WebAssembly', () => {
		// Its stack ends at 7.4 MB, 113 pages
		expect(() => lowerInitialMemory(published(), 64)).toThrow(/libredwg-memory/)
		expect(() => lowerInitialMemory(Buffer.from('not a module'))).toThrow(/libredwg-memory/)
	})
})
