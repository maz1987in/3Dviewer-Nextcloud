/**
 * What a loose USD stage names, where each of those files goes in the package the viewer opens
 * it as, and where it is in the user's files.
 *
 * tests/fixtures/usd-assembly is written by OpenUSD itself (scripts/make-usd-fixture.py): a
 * text root that references a binary bolt and a text nut, the bolt's texture named through
 * `..`, and a sub-layer that is not there.
 */

import fs from 'fs'
import path from 'path'
import { folderPath, gatherUsdCompanions, MAX_USD_FILES, packageKey, USD_FETCH_CONCURRENCY, usdPathsIn } from '../../../src/loaders/usdCompanions.js'

const ASSEMBLY = path.join(__dirname, '..', '..', 'fixtures', 'usd-assembly')

/** @return {Uint8Array} A file of the fixture */
const read = (name) => new Uint8Array(fs.readFileSync(path.join(ASSEMBLY, name)))
const text = (usda) => new TextEncoder().encode(usda)

describe('the paths a layer names', () => {
	it('names the layers a text stage references, and not its sub-layers, which three does not read', () => {
		expect(usdPathsIn(read('assembly.usda'))).toEqual(['./parts/bolt.usdc', 'parts/nut.usda'])
	})

	it('names the texture a binary layer\'s shader reads', () => {
		expect(usdPathsIn(read('parts/bolt.usdc'))).toEqual(['../textures/checker.png'])
	})

	it('names nothing for a layer that names nothing', () => {
		expect(usdPathsIn(read('parts/nut.usda'))).toEqual([])
	})

	it('reads a payload, a reference to a prim, an asset attribute, and an extension in capitals, once each; not an image the server will not serve', () => {
		const layer = `#usda 1.0
def Xform "A" (
    prepend payload = @./heavy.usdc@</Heavy>
    prepend references = [@./a.usd@</A>, @./a.usd@]
)
{
    def Shader "Image"
    {
        asset inputs:file = @textures/Wood.PNG@
        string inputs:note = "not a path"
        asset inputs:normal = @textures/normal.exr@
        asset inputs:roughness = @textures/rough.avif@
    }
}
`
		expect(usdPathsIn(text(layer))).toEqual(['./heavy.usdc', './a.usd', 'textures/Wood.PNG'])
	})

	it('names nothing in bytes that are not a layer', () => {
		expect(usdPathsIn(text('not a stage at all'))).toEqual([])
		expect(usdPathsIn(new Uint8Array([0x50, 0x58, 0x52, 0x2d, 0x55, 0x53, 0x44, 0x43, 0, 0]))).toEqual([])
	})
})

describe('where a file goes in the package', () => {
	it.each([
		['assembly.usda', './parts/bolt.usdc', 'parts/bolt.usdc'],
		['assembly.usda', 'parts/nut.usda', 'parts/nut.usda'],
		// Joined to the layer's folder, `.` and `..` folded, as the viewer teaches three's composer to
		['parts/bolt.usdc', '../textures/checker.png', 'textures/checker.png'],
		['parts/sub/../bolt.usdc', './../textures/./checker.png', 'textures/checker.png'],
		['assembly.usda', '../shared/nut.usda', '../shared/nut.usda'],
		['parts/bolt.usdc', '../../shared/nut.usda', '../shared/nut.usda'],
		['assembly.usda', '/Users/bob/wood.png', '/Users/bob/wood.png'],
	])('a layer at %s naming %s: %s', (layer, ref, key) => {
		expect(packageKey(layer, ref)).toBe(key)
	})
})

describe('where a file is in the user\'s files, from the root model\'s folder', () => {
	it.each([
		['assembly.usda', './parts/bolt.usdc', 'parts/bolt.usdc'],
		['parts/bolt.usdc', '../textures/checker.png', 'textures/checker.png'],
		['parts/../parts/bolt.usdc', './../textures/./checker.png', 'textures/checker.png'],
		['assembly.usda', 'textures\\wood.png', 'textures/wood.png'],
	])('a layer at %s naming %s: %s', (layer, ref, where) => {
		expect(folderPath(layer, ref)).toBe(where)
	})

	it.each([
		['a path above the model\'s folder', 'assembly.usda', '../shared/nut.usda'],
		['a path above it from a folder inside', 'parts/bolt.usdc', '../../x.png'],
		['an absolute path', 'assembly.usda', '/Users/bob/wood.png'],
		['a drive letter', 'assembly.usda', 'C:\\models\\wood.png'],
		['a URL', 'assembly.usda', 'https://example.invalid/wood.png'],
		['a file URL', 'assembly.usda', 'file:///Users/bob/wood.png'],
	])('has none for %s, which is looked for by its name beside the model', (_what, layer, ref) => {
		expect(folderPath(layer, ref)).toBeNull()
	})
})

describe('gathering a stage\'s companions', () => {
	/** The fixture's files by their path from its folder, each fetch recorded */
	const fromAssembly = () => {
		const asked = []
		const fetchFile = async (where) => {
			asked.push(where)
			const file = path.join(ASSEMBLY, where)
			return fs.existsSync(file) ? new File([fs.readFileSync(file)], where.split('/').pop()) : null
		}
		return { asked, fetchFile }
	}

	it('fetches each layer the stage references and each texture they name, under the keys three looks them up by', async () => {
		const { asked, fetchFile } = fromAssembly()

		const { files, missing } = await gatherUsdCompanions('assembly.usda', read('assembly.usda'), fetchFile)

		expect(asked).toEqual(['parts/bolt.usdc', 'parts/nut.usda', 'textures/checker.png'])
		expect(files.map(({ path: where, keys }) => [where, keys])).toEqual([
			['parts/bolt.usdc', ['parts/bolt.usdc']],
			['parts/nut.usda', ['parts/nut.usda']],
			['textures/checker.png', ['textures/checker.png']],
		])
		expect(files.every(({ file }) => file instanceof File)).toBe(true)
		expect(missing).toEqual([])
	})

	it('looks for a file it cannot find by its name beside the model, and says what it could not find', async () => {
		const root = text(`#usda 1.0
def Xform "A" (
    prepend references = [@./parts/gone.usda@, @../outside/wood.png@, @./elsewhere/checker.png@]
)
{
}
`)
		const asked = []
		const beside = { 'checker.png': new File(['png'], 'checker.png'), 'wood.png': new File(['png'], 'wood.png') }
		const { files, missing } = await gatherUsdCompanions('scene.usda', root, async (where) => {
			asked.push(where)
			return beside[where] ?? null
		}, { concurrency: 1 })

		// A path above the folder only by its name; a path in it, then by its name
		expect(asked).toEqual(['parts/gone.usda', 'gone.usda', 'wood.png', 'elsewhere/checker.png', 'checker.png'])
		expect(files.map(({ path: where, keys }) => [where, keys])).toEqual([
			['wood.png', ['../outside/wood.png']],
			['checker.png', ['elsewhere/checker.png']],
		])
		expect(missing).toEqual(['./parts/gone.usda'])
	})

	it('fetches a file once, however many layers name it, and keeps every key it is looked up by', async () => {
		const root = text(`#usda 1.0
def Xform "A" (
    prepend references = [@./parts/a.usda@, @./parts/b.usda@]
)
{
}
`)
		const layer = (texture) => text(`#usda 1.0
def Xform "P"
{
    def Shader "Image"
    {
        asset inputs:file = @${texture}@
    }
}
`)
		const store = {
			'parts/a.usda': layer('../textures/t.png'),
			'parts/b.usda': layer('../textures/t.png'),
			'textures/t.png': text('png'),
		}
		const asked = []
		const { files } = await gatherUsdCompanions('scene.usda', root, async (where) => {
			asked.push(where)
			return store[where] ? new File([store[where]], where.split('/').pop()) : null
		})

		expect(asked).toEqual(['parts/a.usda', 'parts/b.usda', 'textures/t.png'])
		expect(files.find(({ path: where }) => where === 'textures/t.png').keys).toEqual(['textures/t.png'])
	})

	it('packs a file once however differently the layers spell it', async () => {
		const root = text(`#usda 1.0
def Xform "A" (
    prepend references = [@./parts/a.usda@, @./other/b.usda@, @./textures/../textures/t.png@]
)
{
}
`)
		const layer = text(`#usda 1.0
def Xform "P"
{
    def Shader "Image"
    {
        asset inputs:file = @../textures/t.png@
    }
}
`)
		const store = { 'parts/a.usda': layer, 'other/b.usda': layer, 'textures/t.png': text('png') }
		const { files } = await gatherUsdCompanions('scene.usda', root, async (where) => (store[where] ? new File([store[where]], where.split('/').pop()) : null))

		expect(files.map(({ path: where, keys }) => [where, keys])).toEqual([
			['parts/a.usda', ['parts/a.usda']],
			['other/b.usda', ['other/b.usda']],
			['textures/t.png', ['textures/t.png']],
		])
	})

	it('ends when layers reference each other through the folder above them', async () => {
		const layer = (other) => text(`#usda 1.0
def Xform "L" (
    prepend references = @${other}@
)
{
}
`)
		const store = { 'parts/a.usda': layer('../shared/b.usda'), 'shared/b.usda': layer('../parts/a.usda') }
		const asked = []
		const { files } = await gatherUsdCompanions('scene.usda', layer('parts/a.usda'), async (where) => {
			asked.push(where)
			return store[where] ? new File([store[where]], where.split('/').pop()) : null
		})

		expect(asked).toEqual(['parts/a.usda', 'shared/b.usda'])
		expect(files.map(({ path: where }) => where)).toEqual(['parts/a.usda', 'shared/b.usda'])
	})

	it('reports a layer that cannot be read missing, and does not pack it', async () => {
		const root = text(`#usda 1.0
def Xform "A" (
    prepend references = [@./parts/broken.usdc@, @./parts/nut.usda@]
)
{
}
`)
		const store = {
			'parts/broken.usdc': new Uint8Array([0x50, 0x58, 0x52, 0x2d, 0x55, 0x53, 0x44, 0x43, 0, 0]),
			'parts/nut.usda': read('parts/nut.usda'),
		}
		const { files, missing } = await gatherUsdCompanions('scene.usda', root, async (where) => (store[where] ? new File([store[where]], where.split('/').pop()) : null))

		expect(files.map(({ path: where }) => where)).toEqual(['parts/nut.usda'])
		expect(missing).toEqual(['./parts/broken.usdc'])
	})

	it('ends when layers reference each other', async () => {
		const loop = (other) => text(`#usda 1.0
def Xform "L" (
    prepend references = @./${other}@
)
{
}
`)
		const store = { 'a.usda': loop('b.usda'), 'b.usda': loop('a.usda') }
		const asked = []
		const { files } = await gatherUsdCompanions('a.usda', store['a.usda'], async (where) => {
			asked.push(where)
			return new File([store[where]], where)
		})

		expect(asked).toEqual(['b.usda'])
		expect(files.map(({ path: where }) => where)).toEqual(['b.usda'])
	})

	describe('side by side', () => {
		const many = (count) => text(`#usda 1.0
def Xform "A" (
    prepend references = [${Array.from({ length: count }, (_, i) => `@./t${i}.png@`).join(', ')}]
)
{
}
`)
		/** A fetch that takes a turn of the timer, counting how many are under way at once */
		const timed = (present = () => true) => {
			const state = { now: 0, most: 0, asked: [] }
			state.fetchFile = async (where) => {
				state.asked.push(where)
				state.now++
				state.most = Math.max(state.most, state.now)
				await new Promise((resolve) => setTimeout(resolve, 1))
				state.now--
				return present(where) ? new File(['png'], where) : null
			}
			return state
		}

		it(`fetches the files a level of layers names ${USD_FETCH_CONCURRENCY} at a time, and keeps them in the order the layers name them`, async () => {
			const state = timed()

			const { files } = await gatherUsdCompanions('a.usda', many(20), state.fetchFile)

			expect(USD_FETCH_CONCURRENCY).toBeGreaterThan(1)
			expect(state.most).toBe(USD_FETCH_CONCURRENCY)
			expect(files.map(({ path: where }) => where)).toEqual(Array.from({ length: 20 }, (_, i) => `t${i}.png`))
		})

		it('says what is missing in the order the layers name it, however the fetches end', async () => {
			const state = timed((where) => !['t3.png', 't7.png'].includes(where))

			const { files, missing } = await gatherUsdCompanions('a.usda', many(10), state.fetchFile)

			expect(missing).toEqual(['./t3.png', './t7.png'])
			expect(files).toHaveLength(8)
		})

		it('fetches one at a time when asked to, as the thumbnail worker does for its budget', async () => {
			const state = timed()

			await gatherUsdCompanions('a.usda', many(8), state.fetchFile, { concurrency: 1 })

			expect(state.most).toBe(1)
			expect(state.asked).toEqual(Array.from({ length: 8 }, (_, i) => `t${i}.png`))
		})
	})

	it('ends when a layer names a copy of itself in a folder that is not there, which its name beside the model finds', async () => {
		const self = text(`#usda 1.0
def Xform "L" (
    prepend references = @./sub/a.usda@
)
{
}
`)
		const asked = []
		const { files, missing } = await gatherUsdCompanions('scene.usda', text(`#usda 1.0
def Xform "A" (
    prepend references = @./a.usda@
)
{
}
`), async (where) => {
			asked.push(where)
			return where === 'a.usda' ? new File([self], 'a.usda') : null
		})

		// a.usda is read once; under sub/ it is packed too, as that is where the layer names it
		expect(files.map(({ path: where, keys }) => [where, keys])).toEqual([['a.usda', ['a.usda', 'sub/a.usda']]])
		expect(missing).toEqual([])
		expect(asked).toEqual(['a.usda', 'sub/a.usda'])
	})

	it(`fetches at most ${MAX_USD_FILES} files`, async () => {
		const many = Array.from({ length: MAX_USD_FILES + 10 }, (_, i) => `@./t${i}.png@`).join(', ')
		const root = text(`#usda 1.0
def Xform "A" (
    prepend references = [${many}]
)
{
}
`)
		const fetchFile = jest.fn(async (where) => new File(['png'], where))

		const { files } = await gatherUsdCompanions('a.usda', root, fetchFile)

		expect(fetchFile).toHaveBeenCalledTimes(MAX_USD_FILES)
		expect(files).toHaveLength(MAX_USD_FILES)
	})

	/*
	 * A file the cap kept the viewer from asking for may well be there; reported missing, it
	 * sent the user looking for files that were in the folder all along.
	 */
	it('reports what the cap kept it from asking for as skipped, not missing', async () => {
		const many = Array.from({ length: MAX_USD_FILES + 10 }, (_, i) => `@./t${i}.png@`).join(', ')
		const root = text(`#usda 1.0
def Xform "A" (
    prepend references = [${many}]
)
{
}
`)

		const { missing, skipped } = await gatherUsdCompanions('a.usda', root, async (where) => new File(['png'], where))

		expect(missing).toEqual([])
		expect(skipped).toEqual(Array.from({ length: 10 }, (_, i) => `./t${MAX_USD_FILES + i}.png`))
	})

	it('still reports as missing what it asked for everywhere and did not find, once the cap is reached', async () => {
		// Each absent file is asked for in its folder and by its name: two fetches each
		const absent = Array.from({ length: MAX_USD_FILES / 2 }, (_, i) => `@./sub/gone${i}.png@`)
		const root = text(`#usda 1.0
def Xform "A" (
    prepend references = [${[...absent, '@./sub/there.png@'].join(', ')}]
)
{
}
`)

		// One at a time: fetching six at once, a file near the cap can be asked for in its
		// folder and capped before its name, and is then skipped
		const { files, missing, skipped } = await gatherUsdCompanions('a.usda', root, async () => null, { concurrency: 1 })

		expect(files).toEqual([])
		expect(missing).toHaveLength(MAX_USD_FILES / 2)
		expect(skipped).toEqual(['./sub/there.png'])
	})

	/*
	 * On a public share a layer is never asked for: the server does not serve one. It is
	 * missing, whatever the cap, and costs nothing against it, so the images the share does
	 * serve are still asked for.
	 */
	it('neither counts nor skips what it is told never to ask for', async () => {
		const layers = Array.from({ length: MAX_USD_FILES + 4 }, (_, i) => `@./parts/p${i}.usda@`)
		const root = text(`#usda 1.0
def Xform "A" (
    prepend references = [${[...layers, '@./textures/wood.png@'].join(', ')}]
)
{
}
`)
		const fetchFile = jest.fn(async (where) => (where.endsWith('.png') ? new File(['png'], where) : null))

		const { files, missing, skipped } = await gatherUsdCompanions('a.usda', root, fetchFile, { asks: (where) => !where.endsWith('.usda') })

		expect(fetchFile.mock.calls.map(([where]) => where)).toEqual(['textures/wood.png'])
		expect(files.map(({ path: where }) => where)).toEqual(['textures/wood.png'])
		expect(missing).toHaveLength(MAX_USD_FILES + 4)
		expect(skipped).toEqual([])
	})

	it('skips nothing when the cap is not reached', async () => {
		const { skipped } = await gatherUsdCompanions('a.usda', text('#usda 1.0\ndef Xform "A" (\n    prepend references = @./b.png@\n)\n{\n}\n'), async () => null)

		expect(skipped).toEqual([])
	})
})
