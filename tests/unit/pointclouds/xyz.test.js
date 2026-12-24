/**
 * @jest-environment node
 */
/**
 * XYZ scans: text, a point per line, in whatever separators the exporter chose. A
 * chemistry .xyz (atom count, comment, then element symbols) is not a scan.
 */
import { NotAScanError } from '../../../src/pointclouds/scanFormats.js'
import { read } from '../../../src/pointclouds/readers/xyz.js'

const blob = (text) => new Blob([text])
const first = (sink) => Array.from(sink.positions.slice(0, 3))

test('reads x y z with spaces, tabs, commas or semicolons', async () => {
	for (const sep of [' ', '\t', ',', ';', ' , ']) {
		const { sink, format, unit } = await read(blob(`1${sep}2${sep}3\n4${sep}6${sep}8\n`), { budget: 10 })
		expect(sink.count).toBe(2)
		expect(sink.origin).toEqual([1, 2, 3])
		expect(Array.from(sink.positions)).toEqual([0, 0, 0, 3, 4, 5])
		expect(format).toBe('xyz')
		expect(unit).toBeNull()
	}
})

test('reads rgb as 0–255', async () => {
	const { sink } = await read(blob('0 0 0 255 128 0\n1 1 1 0 64 255\n'), { budget: 10 })

	expect(Array.from(sink.colors)).toEqual([255, 128, 0, 0, 64, 255])
	expect(sink.intensity).toBeUndefined()
})

test('reads rgb as 0–1 when every value in the first window is', async () => {
	const { sink } = await read(blob('0 0 0 1 0.5 0\n1 1 1 0 0.25 1\n'), { budget: 10 })

	expect(Array.from(sink.colors)).toEqual([255, 128, 0, 0, 64, 255])
})

test('reads intensity in a fourth column', async () => {
	const { sink } = await read(blob('0 0 0 100\n1 1 1 2000\n'), { budget: 10 })

	expect(Array.from(sink.intensity)).toEqual([100, 2000])
	expect(sink.colors).toBeUndefined()
})

test('skips a count header, # comments, a column header and blank lines', async () => {
	const { sink } = await read(blob('3\n# exported\nX Y Z\n\n1 2 3\r\n4 5 6\r\n7 8 9'), { budget: 10 })

	expect(sink.count).toBe(3)
	expect(first(sink)).toEqual([0, 0, 0])
	expect(sink.total).toBe(3)
})

test('refuses a chemistry file', async () => {
	await expect(read(blob('3\nwater\nO 0 0 0\nH 0.76 0.59 0\nH -0.76 0.59 0\n'), { budget: 10 })).rejects.toBeInstanceOf(NotAScanError)
})

test('a file of text with no points is refused', async () => {
	await expect(read(blob('hello\nworld\n'), { budget: 10 })).rejects.toThrow('no points')
})

test('thins an unknown total with the reservoir', async () => {
	const lines = Array.from({ length: 5000 }, (_, i) => `${i} ${i} ${i}`).join('\n')

	const { sink } = await read(blob(lines), { budget: 1000 })

	expect(sink.count).toBe(1000)
	expect(sink.total).toBe(5000)
})

test('a point split across two reading windows is read whole', async () => {
	const lines = Array.from({ length: 300 }, (_, i) => `${i}.25 ${i}.5 ${i}.75`).join('\n')

	const { sink } = await read(blob(lines), { budget: 1000, windowBytes: 64 })

	expect(sink.count).toBe(300)
	expect(sink.positions[299 * 3]).toBeCloseTo(299, 5)
})

test('reports progress and stops when aborted', async () => {
	const lines = Array.from({ length: 300 }, (_, i) => `${i} ${i} ${i}`).join('\n')
	const seen = []
	await read(blob(lines), { budget: 1000, windowBytes: 256, onProgress: (f) => seen.push(f) })
	expect(seen.length).toBeGreaterThan(1)
	expect(seen.at(-1)).toBe(1)

	const controller = new AbortController()
	controller.abort()
	await expect(read(blob(lines), { budget: 10, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
})

test('a file with no line breaks is refused, not held whole', async () => {
	const oneLine = '1 2 3\r'.repeat(40000)

	await expect(read(blob(oneLine), { budget: 10, windowBytes: 4096 })).rejects.toThrow('line')
})

const repeated = (line, count) => `${line}\n`.repeat(count)

test('rgb is read as 0–255 when only later rows go past 1', async () => {
	const { sink } = await read(blob(repeated('0 0 0 0 0 0', 60) + repeated('5 5 5 1 0 1', 2) + '1 1 1 40 90 20\n'), { budget: 100 })

	expect(Array.from(sink.colors.slice(0, 3))).toEqual([0, 0, 0])
	expect(Array.from(sink.colors.slice(60 * 3))).toEqual([1, 0, 1, 1, 0, 1, 40, 90, 20])
})

test('0–1 rgb stays 0–1 when a later value strays past 1', async () => {
	const { sink } = await read(blob(repeated('0 0 0 0.5 0.5 0.5', 60) + '1 1 1 1.02 0.25 0\n'), { budget: 100 })

	expect(Array.from(sink.colors.slice(-6))).toEqual([128, 128, 128, 255, 64, 0])
})

test('an intensity of 0 or 1 at first is not scaled up once larger ones come', async () => {
	const { sink } = await read(blob(repeated('0 0 0 0', 59) + '0 0 0 1\n1 1 1 2000\n'), { budget: 100 })

	expect(Array.from(sink.intensity.slice(-3))).toEqual([0, 1, 2000])
})

describe('decimal commas', () => {
	test.each([
		['semicolons', '1,5;2,25;3,75\n10,5;20,25;30,75\n'],
		['spaces', '1,5 2,25 3,75\n10,5 20,25 30,75\n'],
		['tabs, and some whole numbers', '1,5\t2,25\t3,75\n10,5\t20,25\t30,75\n1\t2\t3\n'],
	])('with %s between the numbers', async (_, text) => {
		const { sink } = await read(blob(text), { budget: 10 })

		expect(sink.origin).toEqual([1.5, 2.25, 3.75])
		expect(Array.from(sink.positions.slice(3, 6))).toEqual([9, 18, 27])
		expect(sink.colors).toBeUndefined()
	})

	test('are read past the first rows, with colours', async () => {
		const { sink } = await read(blob(repeated('1,5;2,5;3,5;10;20;30', 60) + '2,5;3,5;4,5;40;50;60\n'), { budget: 100 })

		expect(Array.from(sink.positions.slice(-3))).toEqual([1, 1, 1])
		expect(Array.from(sink.colors.slice(-3))).toEqual([40, 50, 60])
	})

	test.each([
		['1, 2, 3\n4, 6, 8\n', undefined],
		['1,2,3 200,100,50\n4,6,8 200,100,50\n', [200, 100, 50, 200, 100, 50]],
		['1.5,2,3\n4.5,6,8\n', undefined],
	])('are not seen in %j, where commas separate', async (text, colors) => {
		const { sink } = await read(blob(text), { budget: 10 })

		expect(Array.from(sink.positions.slice(3))).toEqual([3, 4, 5])
		expect(sink.colors && Array.from(sink.colors)).toEqual(colors)
	})
})

describe('normals after the position are not colours', () => {
	test('when they point both ways', async () => {
		const { sink } = await read(blob('1 0 0 0.57 -0.57 0.57\n0 1 0 0 0 1\n0 0 1 0 0 -1\n'), { budget: 10 })

		expect(sink.count).toBe(3)
		expect(sink.colors).toBeUndefined()
	})

	test('when a flat floor comes first', async () => {
		const { sink } = await read(blob(repeated('0 0 0 0 0 1', 60) + '1 1 1 0 -1 0\n'), { budget: 100 })

		expect(sink.colors).toBeUndefined()
	})

	test('when none is negative, by their length', async () => {
		const { sink } = await read(blob('1 0 0 0.6 0.8 0\n0 1 0 0 0.6 0.8\n0 0 1 0 0 1\n'), { budget: 10 })

		expect(sink.colors).toBeUndefined()
	})

	test('but plain red, green and blue are', async () => {
		const { sink } = await read(blob('1 0 0 1 0 0\n0 1 0 0 1 0\n0 0 1 0 0 1\n'), { budget: 10 })

		expect(Array.from(sink.colors)).toEqual([255, 0, 0, 0, 255, 0, 0, 0, 255])
	})

	test('and so are 0–255 colours with -1 where there is none', async () => {
		const { sink } = await read(blob('1 0 0 -1 -1 -1\n0 1 0 200 100 50\n'), { budget: 10 })

		expect(Array.from(sink.colors)).toEqual([0, 0, 0, 200, 100, 50])
	})
})

test('a scanner\'s intensity before the colour is not read as red', async () => {
	const { sink } = await read(blob('1 2 3 -1200 200 100 50\n1 2 4 80 10 20 30\n'), { budget: 10 })

	expect(Array.from(sink.colors)).toEqual([200, 100, 50, 10, 20, 30])
})

test('an intensity after the colour is left out', async () => {
	const { sink } = await read(blob('1 2 3 200 100 50 -1200\n1 2 4 10 20 30 80\n'), { budget: 10 })

	expect(Array.from(sink.colors)).toEqual([200, 100, 50, 10, 20, 30])
})
