/**
 * A comparison in a view link: what is captured, where the compared file is, and the order a
 * link's comparison is put back in.
 */
import { linkedComparison, comparedPath, applyLinkedComparison } from '../../../src/utils/linkedComparison.js'

describe('linkedComparison', () => {
	const shown = { hasModel: true, overlay: true, changesShown: true, toleranceMm: 0.2, farMm: 20 }

	test('an earlier version is named by its id, with Overlay, Changes and the sizes', () => {
		expect(linkedComparison({ ...shown, source: 'version', version: { id: '1765000000' }, fileId: null }))
			.toEqual({ source: 'version', id: '1765000000', overlay: true, changes: true, toleranceMm: 0.2, farMm: 20 })
	})

	test('another file is named by its id; Changes off carries no sizes', () => {
		expect(linkedComparison({ ...shown, source: 'file', fileId: 42, version: null, changesShown: false, overlay: false }))
			.toEqual({ source: 'file', id: 42, overlay: false, changes: false, toleranceMm: null, farMm: null })
		expect(linkedComparison({ ...shown, source: 'file', fileId: '42', version: null }).id).toBe(42)
	})

	test('nothing a link could name: no model yet, a model from the computer, or no comparison', () => {
		expect(linkedComparison({ ...shown, source: 'version', version: { id: '1765000000' }, hasModel: false })).toBeNull()
		expect(linkedComparison({ ...shown, source: 'local', fileId: null, version: null })).toBeNull()
		expect(linkedComparison({ ...shown, source: 'file', fileId: null, version: null })).toBeNull()
		expect(linkedComparison({ ...shown, source: 'version', version: { id: 'abc' } })).toBeNull()
		expect(linkedComparison({ ...shown, source: null, fileId: null, version: null })).toBeNull()
	})
})

describe('comparedPath', () => {
	test('the file\'s path in the reader\'s files, from the status the server gives', () => {
		expect(comparedPath({ name: 'bracket.stl', dir: '/Parts/2026' })).toBe('/Parts/2026/bracket.stl')
		expect(comparedPath({ name: 'bracket.stl', dir: '/' })).toBe('/bracket.stl')
		expect(comparedPath({ name: 'bracket.stl', dir: '.' })).toBe('/bracket.stl')
		expect(comparedPath({ name: 'bracket.stl', dir: '' })).toBe('/bracket.stl')
	})

	test('no status, or one without a name, is no path', () => {
		expect(comparedPath(undefined)).toBeNull()
		expect(comparedPath({ dir: '/' })).toBeNull()
	})
})

describe('applyLinkedComparison', () => {
	function steps({ offered = true, overlayOffered = true, camera, load = () => Promise.resolve(), savedFit = () => Promise.resolve() } = {}) {
		const order = []
		const record = (name, result) => jest.fn((...args) => {
			order.push(args.length ? [name, ...args] : name)
			return result?.(...args)
		})
		return {
			order,
			steps: {
				load: record('load', load),
				savedFit: record('savedFit', savedFit),
				overlay: record('overlay'),
				overlayOffered: jest.fn(() => overlayOffered),
				setSizes: record('setSizes'),
				changesOffered: jest.fn(() => offered),
				showChanges: record('showChanges', () => Promise.resolve()),
				camera: record('camera', camera),
				fail: record('fail'),
			},
		}
	}
	const linked = { source: 'version', id: '1765000000', overlay: true, changes: true, toleranceMm: 0.2, farMm: 20 }

	test('loads and places it with the link\'s camera, waits for the saved fit, then Overlay and the camera again, and Changes, which may take long, last', async () => {
		const { order, steps: s } = steps()
		await expect(applyLinkedComparison(linked, s)).resolves.toBe(true)
		expect(order).toEqual([['load', linked], 'camera', 'savedFit', 'overlay', 'camera', ['setSizes', { toleranceMm: 0.2, farMm: 20 }], 'showChanges'])
	})

	test('without Overlay or Changes, only the comparison and the camera', async () => {
		const { order, steps: s } = steps()
		await applyLinkedComparison({ ...linked, overlay: false, changes: false }, s)
		expect(order).toEqual([['load', { ...linked, overlay: false, changes: false }], 'camera', 'savedFit', 'camera'])
	})

	test('Changes not offered (another file with no saved fit) opens the comparison without it', async () => {
		const { order, steps: s } = steps({ offered: false })
		await expect(applyLinkedComparison({ ...linked, source: 'file', id: 4 }, s)).resolves.toBe(true)
		expect(order).not.toContain('showChanges')
		expect(order).not.toContainEqual(expect.arrayContaining(['setSizes']))
		expect(order[order.length - 1]).toBe('camera')
	})

	test('the link\'s camera is put before the answer about a saved fit, which may take long', async () => {
		let answer
		const { order, steps: s } = steps({ savedFit: () => new Promise((resolve) => { answer = resolve }) })
		const applied = applyLinkedComparison(linked, s)
		await new Promise((resolve) => setTimeout(resolve, 0))
		expect(order).toEqual([['load', linked], 'camera', 'savedFit'])
		answer()
		await expect(applied).resolves.toBe(true)
	})

	test('a saved fit that cannot be asked for does not stop the rest', async () => {
		const { order, steps: s } = steps({ savedFit: () => Promise.reject(new Error('offline')) })
		await expect(applyLinkedComparison(linked, s)).resolves.toBe(true)
		expect(order).toContain('showChanges')
	})

	test('a comparison that cannot be opened says so, and the link\'s camera is still put back', async () => {
		const error = new Error('Version no longer kept')
		const { order, steps: s } = steps({ load: () => Promise.reject(error) })
		await expect(applyLinkedComparison(linked, s)).resolves.toBe(false)
		expect(order).toEqual([['load', linked], ['fail', error], 'camera'])
	})

	test('a comparison stopped meanwhile is not said to have failed', async () => {
		const stopped = new DOMException('stopped', 'AbortError')
		const { order, steps: s } = steps({ load: () => Promise.reject(stopped) })
		await expect(applyLinkedComparison(linked, s)).resolves.toBe(false)
		expect(order).toEqual([['load', linked]])
	})

	test('Overlay is left off for a pair it is not offered for, another file not aligned', async () => {
		const { order, steps: s } = steps({ overlayOffered: false, offered: false })
		await expect(applyLinkedComparison(linked, s)).resolves.toBe(true)
		expect(order).toEqual([['load', linked], 'camera', 'savedFit', 'camera'])
	})

	test('settles only once the camera is put back, after the fits waiting for a frame', async () => {
		let placed
		const { steps: s } = steps({ camera: () => new Promise((resolve) => { placed = resolve }) })
		let settled = false
		const applied = applyLinkedComparison(linked, s).then(() => { settled = true })
		for (const times of [1, 2]) {
			await new Promise((resolve) => setTimeout(resolve, 0))
			expect(s.camera).toHaveBeenCalledTimes(times)
			expect(settled).toBe(false)
			placed()
		}
		await applied
		expect(settled).toBe(true)
	})

	test('a comparison that cannot be opened waits for the camera too', async () => {
		let placed
		const { steps: s } = steps({ load: () => Promise.reject(new Error('gone')), camera: () => new Promise((resolve) => { placed = resolve }) })
		let settled = false
		const applied = applyLinkedComparison(linked, s).then(() => { settled = true })
		await new Promise((resolve) => setTimeout(resolve, 0))
		expect(settled).toBe(false)
		placed()
		await expect(applied).resolves.toBeUndefined()
	})
})
