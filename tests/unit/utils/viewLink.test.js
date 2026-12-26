/**
 * A view, carried in a link: written short, read back strictly. Whatever arrives in a
 * link was typed or edited by someone, so nothing in it is trusted until it is checked.
 */
import * as THREE from 'three'
import { encodeView, decodeView, readViewFromUrl, buildViewUrl, isUsableTarget, isUsableCamera, viewerLinkBase, cameraToScene, takeViewFromUrl, captureViewState, publicView, VIEW_PARAM, VIEW_VERSION } from '../../../src/utils/viewLink.js'

const full = {
	camera: { position: [1.23456, 2, 3], target: [0, 0.5, 0], zoom: 1, projection: 'orthographic' },
	renderMode: 'clay',
	wireframe: true,
	lighting: 'studio',
	variant: 0,
	clipping: { mode: 'plane', axis: 'z', position: -0.25, flipped: true },
	exploded: 0.4,
	note: 42,
}

/** A payload encoded the way the module does, for inputs it would never write itself. */
const raw = (object) => `${VIEW_VERSION}.` + Buffer.from(JSON.stringify(object)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

describe('a view in a link', () => {
	it('round-trips a full view', () => {
		expect(decodeView(encodeView(full))).toEqual({ ...full, camera: { ...full.camera, position: [1.2346, 2, 3] } })
	})

	it('round-trips a box cut', () => {
		const view = { ...full, clipping: { mode: 'box', offsets: { xMin: 0.1, xMax: 0, yMin: 0, yMax: 0.2, zMin: 0, zMax: 0 } } }
		expect(decodeView(encodeView(view)).clipping).toEqual(view.clipping)
	})

	it('round-trips a camera-only view', () => {
		const view = { camera: full.camera }
		expect(Object.keys(decodeView(encodeView(view)))).toEqual(['camera'])
	})

	it('names the model\'s variant, and nothing for the file\'s own look', () => {
		const state = { camera: new THREE.PerspectiveCamera(), controls: { target: new THREE.Vector3() } }

		expect(decodeView(encodeView(captureViewState({ ...state, variant: 2 }))).variant).toBe(2)
		expect(captureViewState({ ...state, variant: null })).not.toHaveProperty('variant')
		expect(captureViewState(state)).not.toHaveProperty('variant')
	})

	it.each([-1, 1.5, '1', null, 1e9])('drops a variant no model has: %p', (m) => {
		const view = decodeView(raw({ c: { p: [1, 2, 3], t: [0, 0, 0], z: 1, o: 0 }, m }))

		expect(view.camera).toBeDefined()
		expect(view).not.toHaveProperty('variant')
	})

	it('starts with the version', () => {
		expect(VIEW_PARAM).toBe('view')
		expect(encodeView(full).startsWith('1.')).toBe(true)
	})

	it('stays short', () => {
		expect(encodeView(full).length).toBeLessThan(400)
	})

	it('is safe in a URL as it is', () => {
		expect(encodeView(full)).toMatch(/^[0-9]+\.[A-Za-z0-9_-]+$/)
	})

	it.each([
		['empty', ''],
		['no version', 'x'],
		['another version', '2.e30'],
		['not base64', '1.!!!'],
		['not an object', raw([])],
		['a camera of the wrong shape', raw({ c: 'nope' })],
		['no camera', raw({ r: 'clay' })],
		['not a string', 42],
	])('rejects %s', (_, value) => {
		expect(decodeView(value)).toBeNull()
	})

	it('drops unknown or bad optional fields and keeps the camera', () => {
		const view = decodeView(encodeView({ ...full, renderMode: 'evil', lighting: '<img>', note: -1, exploded: 9 }))
		expect(view.camera).toBeDefined()
		expect(view.renderMode).toBeUndefined()
		expect(view.lighting).toBeUndefined()
		expect(view.note).toBeUndefined()
		expect(view.exploded).toBe(1)
	})

	it('ignores a lighting name inherited from Object.prototype', () => {
		expect(decodeView(encodeView({ ...full, lighting: 'constructor' })).lighting).toBeUndefined()
	})

	it('drops a cut with an unknown axis or face', () => {
		expect(decodeView(encodeView({ ...full, clipping: { mode: 'plane', axis: 'w', position: 0, flipped: false } })).clipping).toBeUndefined()
		expect(decodeView(encodeView({ ...full, clipping: { mode: 'box', offsets: { xMin: 'a' } } })).clipping).toBeUndefined()
	})

	it.each([
		[{ mode: 'plane', axis: 'z', position: 0.25, flipped: true }],
		[{ mode: 'box', offsets: { xMin: 0.1, xMax: 0, yMin: 0, yMax: 0.5, zMin: 0, zMax: 0 } }],
	])('keeps the cut for a public page, which draws it (%o)', (clipping) => {
		expect(publicView({ camera: full.camera, renderMode: 'clay', clipping })).toEqual({ camera: full.camera, clipping })
	})

	it('clamps the cut position and zoom', () => {
		const view = decodeView(encodeView({ ...full, clipping: { ...full.clipping, position: 7 }, camera: { ...full.camera, zoom: 1e9 } }))
		expect(view.clipping.position).toBe(1)
		expect(view.camera.zoom).toBe(100)
	})

	it('rejects non-finite or huge coordinates', () => {
		expect(decodeView(encodeView({ ...full, camera: { ...full.camera, position: [1e12, 0, 0] } }))).toBeNull()
		expect(decodeView(raw({ c: { p: [0, 0, null], t: [0, 0, 0], z: 1, o: 0 } }))).toBeNull()
	})
})

describe('the edges of a view', () => {
	const camera = { position: [1, 2, 3], target: [0, 0, 0], zoom: 1, projection: 'perspective' }

	it.each([true, false])('a link says whether they are drawn (%s), to the light viewer too', (edges) => {
		expect(decodeView(encodeView({ camera, edges })).edges).toBe(edges)
		expect(publicView({ camera, edges })).toEqual({ camera, edges })
	})

	it('a link that does not say, or says neither, leaves them to the reader', () => {
		expect(decodeView(encodeView({ camera }))).not.toHaveProperty('edges')
		expect(publicView({ camera })).toEqual({ camera })
		expect(decodeView(raw({ c: { p: [1, 2, 3], t: [0, 0, 0], z: 1, o: 0 }, b: 2 }))).not.toHaveProperty('edges')
	})
})

describe('a scan\'s view', () => {
	const scan = { camera: full.camera, pointSize: 3.5, colourBy: 'intensity' }

	it('round-trips point size and colour by', () => {
		const view = decodeView(encodeView(scan))
		expect(view.pointSize).toBe(3.5)
		expect(view.colourBy).toBe('intensity')
	})

	it('rounds the point size to the slider\'s step', () => {
		expect(decodeView(encodeView({ ...scan, pointSize: 3.3 })).pointSize).toBe(3.5)
	})

	it('clamps a point size out of range', () => {
		expect(decodeView(raw({ c: { p: [0, 0, 5], t: [0, 0, 0], z: 1, o: 0 }, ps: 99 })).pointSize).toBe(10)
		expect(decodeView(raw({ c: { p: [0, 0, 5], t: [0, 0, 0], z: 1, o: 0 }, ps: -4 })).pointSize).toBe(1)
		expect(decodeView(raw({ c: { p: [0, 0, 5], t: [0, 0, 0], z: 1, o: 0 }, ps: 'big' })).pointSize).toBeUndefined()
	})

	it('drops a colour by it doesn\'t know, and keeps the rest', () => {
		const view = decodeView(raw({ c: { p: [0, 0, 5], t: [0, 0, 0], z: 1, o: 0 }, cb: 'rainbow', r: 'clay' }))
		expect(view.colourBy).toBeUndefined()
		expect(view.renderMode).toBe('clay')
	})

	it('is captured only for a scan', () => {
		const base = { camera: { position: new THREE.Vector3(0, 0, 5), zoom: 1, isOrthographicCamera: false }, controls: { target: new THREE.Vector3() }, renderMode: 'standard', wireframe: false, lightingPreset: 'default' }
		expect(captureViewState({ ...base, pointCloud: { pointSize: 4, colourBy: 'height' } })).toMatchObject({ pointSize: 4, colourBy: 'height' })
		const mesh = captureViewState(base)
		expect(mesh.pointSize).toBeUndefined()
		expect(mesh.colourBy).toBeUndefined()
	})
})

describe('reading the view from the page URL', () => {
	it('reads the legacy cam parameter, which is in the full viewer\'s scene', () => {
		const view = readViewFromUrl('?cam=1,2,3,0,0,0,1')
		expect(view.camera).toEqual({ position: [1, 2, 3], target: [0, 0, 0], zoom: 1, projection: 'perspective' })
		expect(view.inScene).toBe(true)
	})

	it('reads a view link as relative to the model', () => {
		expect(readViewFromUrl(`?view=${encodeView(full)}`).inScene).toBeUndefined()
	})

	it('prefers view over cam', () => {
		expect(readViewFromUrl(`?cam=9,9,9,0,0,0,1&view=${encodeView(full)}`).renderMode).toBe('clay')
	})

	it('is null with neither, or with a broken view and no cam', () => {
		expect(readViewFromUrl('?fileId=3')).toBeNull()
		expect(readViewFromUrl('?view=1.zzz')).toBeNull()
	})

	describe('a link to a note alone, as a notification carries', () => {
		it('reads the note and no camera', () => {
			expect(readViewFromUrl('?note=42')).toEqual({ note: 42 })
		})

		it('lets a view or a cam win, which carry more', () => {
			expect(readViewFromUrl(`?note=7&view=${encodeView(full)}`).note).toBe(42)
			expect(readViewFromUrl('?note=7&cam=1,2,3,0,0,0,1').camera).toBeDefined()
		})

		it('also serves a broken view that came with a note', () => {
			expect(readViewFromUrl('?view=1.zzz&note=5')).toEqual({ note: 5 })
		})

		it.each(['', '0', '-3', '1.5', '1e3', '0x10', ' 7', 'abc', '9999999999999999'])('ignores %j as a note id', (value) => {
			expect(readViewFromUrl(`?note=${encodeURIComponent(value)}`)).toBeNull()
		})
	})
})

describe('building a link', () => {
	it('keeps other parameters and drops cam', () => {
		const url = new URL(buildViewUrl('https://cloud.test/apps/threedviewer/f/7?dir=a&cam=1,2,3,0,0,0,1', full))
		expect(url.pathname).toBe('/apps/threedviewer/f/7')
		expect(url.searchParams.get('dir')).toBe('a')
		expect(url.searchParams.has('cam')).toBe(false)
		expect(decodeView(url.searchParams.get('view'))).not.toBeNull()
	})

	it('stays well under 2,000 characters', () => {
		expect(buildViewUrl('https://cloud.example.com/index.php/apps/threedviewer/f/123456', full).length).toBeLessThan(2000)
	})
})

describe('whether a linked camera still looks at the model', () => {
	const box = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(10, 20, 10))

	it('takes a target on the model', () => {
		expect(isUsableTarget([5, 10, 5], box)).toBe(true)
	})

	it('takes a target off the model by up to its own size', () => {
		expect(isUsableTarget([-9.9, 39.9, 19.9], box)).toBe(true)
	})

	it('refuses a target further off than that', () => {
		expect(isUsableTarget([-10.1, 10, 5], box)).toBe(false)
		expect(isUsableTarget([5, 40.1, 5], box)).toBe(false)
	})

	it('takes anything when there is no box to judge by', () => {
		expect(isUsableTarget([1e6, 0, 0], new THREE.Box3())).toBe(true)
	})
})

describe('where a link from the light viewer points', () => {
	it('is the page itself for a public-link visitor', () => {
		expect(viewerLinkBase({ isPublic: true, pageUrl: 'https://cloud.test/s/abc?x=1', origin: 'https://cloud.test', fileId: 7 }))
			.toBe('https://cloud.test/s/abc?x=1')
	})

	it('is the full viewer for a logged-in user in Files', () => {
		expect(viewerLinkBase({ isPublic: false, pageUrl: 'https://cloud.test/apps/files/files/7?openfile=true', origin: 'https://cloud.test', fileId: 7 }))
			.toBe('https://cloud.test/index.php/apps/threedviewer/f/7')
	})
})

describe('the camera, relative to the model', () => {
	// The full viewer moves a model to the middle of the scene; the light viewer leaves it
	// where the file puts it. A link holds the camera relative to the model, so it means
	// the same in both.
	const placed = (x, y, z) => {
		const model = new THREE.Group()
		model.position.set(x, y, z)
		model.updateMatrixWorld(true)
		return model
	}
	const camera = () => {
		const c = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
		c.position.set(10, 20, 30)
		return c
	}
	const base = {
		renderMode: 'standard', wireframe: false, lightingPreset: 'default',
		clipping: { isActive: false }, exploded: { isActive: false, factor: 0 }, highlightedNoteId: null,
	}

	it('is captured relative to where the model sits', () => {
		const view = captureViewState({ ...base, camera: camera(), controls: { target: new THREE.Vector3(1, 2, 3) }, model: placed(-100, 0, 0) })
		expect(view.camera.position).toEqual([110, 20, 30])
		expect(view.camera.target).toEqual([101, 2, 3])
	})

	it('is put back in the scene of a viewer that placed the model elsewhere', () => {
		const linked = { position: [110, 20, 30], target: [101, 2, 3], zoom: 1, projection: 'perspective' }
		expect(cameraToScene(linked, placed(0, 0, 0))).toEqual({ position: [110, 20, 30], target: [101, 2, 3] })
		expect(cameraToScene(linked, placed(-100, 0, 0))).toEqual({ position: [10, 20, 30], target: [1, 2, 3] })
	})

	it('follows a rotated model too', () => {
		const model = placed(0, 0, 0)
		model.rotation.set(-Math.PI / 2, 0, 0)
		model.updateMatrixWorld(true)
		const view = captureViewState({ ...base, camera: camera(), controls: { target: new THREE.Vector3(0, 5, 0) }, model })
		const back = cameraToScene(view.camera, model)
		back.position.forEach((n, i) => expect(n).toBeCloseTo([10, 20, 30][i], 4))
		back.target.forEach((n, i) => expect(n).toBeCloseTo([0, 5, 0][i], 4))
	})
})

describe('whether a linked camera still frames the model', () => {
	const box = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(10, 10, 10))

	it('takes a camera at a sensible distance', () => {
		expect(isUsableCamera([5, 5, 30], [5, 5, 5], box)).toBe(true)
	})

	it('refuses a camera much too far for the model, or inside a point of it', () => {
		expect(isUsableCamera([5, 5, 5 + 2000], [5, 5, 5], box)).toBe(false)
		expect(isUsableCamera([5, 5, 5.05], [5, 5, 5], box)).toBe(false)
	})

	it('refuses a target off the model, as isUsableTarget does', () => {
		expect(isUsableCamera([100, 5, 5], [80, 5, 5], box)).toBe(false)
	})
})

describe('reading the view once per page', () => {
	it('hands the view out once: the next viewer on the page frames as usual', () => {
		const search = `?view=${encodeView(full)}`
		expect(takeViewFromUrl(search)).not.toBeNull()
		expect(takeViewFromUrl(search)).toBeNull()
	})
})

describe('which parts a view shows', () => {
	const camera = { c: { p: [0, 0, 5], t: [0, 0, 0], z: 1, o: 0 } }

	it('round-trips the parts drawn', () => {
		const parts = { count: 1200, runs: [40, 3, 1157] }
		expect(decodeView(encodeView({ camera: full.camera, parts })).parts).toEqual(parts)
	})

	it('stays short for one part isolated in a large model', () => {
		const view = { ...full, parts: { count: 250000, runs: [0, 181234, 412, 68354] } }
		expect(encodeView(view).length).toBeLessThan(450)
	})

	it.each([
		['not a list', 'all'],
		['a count alone', [12]],
		['runs that do not add up', [10, 4, 4]],
		['a negative run', [3, 4, -1]],
		['a fraction', [3, 1.5, 1.5]],
		['nothing hidden', [5, 5]],
		['no parts', [0, 0]],
		['too many parts', [20000001, 1, 20000000]],
	])('drops %s, and keeps the rest of the view', (_, p) => {
		const view = decodeView(raw({ ...camera, p, r: 'clay' }))
		expect(view.parts).toBeUndefined()
		expect(view.renderMode).toBe('clay')
	})

	it('drops a list of runs too long to be a link anyone sent', () => {
		const runs = new Array(100002).fill(1)
		expect(decodeView(raw({ ...camera, p: [runs.length, ...runs] })).parts).toBeUndefined()
	})

	it('is captured when the viewer says what is hidden', () => {
		const base = { camera: { position: new THREE.Vector3(0, 0, 5), zoom: 1, isOrthographicCamera: false }, controls: { target: new THREE.Vector3() }, renderMode: 'standard', wireframe: false, lightingPreset: 'default' }
		expect(captureViewState({ ...base, parts: { count: 3, runs: [1, 2] } }).parts).toEqual({ count: 3, runs: [1, 2] })
		expect(captureViewState(base).parts).toBeUndefined()
	})
})

describe('which parts a view has chosen', () => {
	const camera = { c: { p: [0, 0, 5], t: [0, 0, 0], z: 1, o: 0 } }

	it('round-trips the rows chosen, in order, beside the parts drawn', () => {
		const chosen = { count: 1200, rows: [[40, 3], [0, 2, 10, 1]] }
		const parts = { count: 1200, runs: [40, 3, 1157] }
		const view = decodeView(encodeView({ camera: full.camera, parts, chosen }))
		expect(view.chosen).toEqual(chosen)
		expect(view.parts).toEqual(parts)
	})

	it.each([
		['not a list', 'bolt'],
		['a count alone', [12]],
		['no parts', [0, 1, 0]],
		['a row with no runs', [10, 0]],
		['a row whose runs go past the count', [10, 2, 8, 4]],
		['a row that holds no part', [10, 2, 0, 4]],
		['a row with fewer runs than it says', [10, 3, 1, 1]],
		['a fraction', [10, 2, 1.5, 1]],
		['a negative run', [10, 2, -1, 3]],
		['too many parts', [20000001, 2, 0, 1]],
	])('drops %s, and keeps the rest of the view', (_, s) => {
		const view = decodeView(raw({ ...camera, s, p: [10, 4, 6], r: 'clay' }))
		expect(view.chosen).toBeUndefined()
		expect(view.parts).toEqual({ count: 10, runs: [4, 6] })
		expect(view.renderMode).toBe('clay')
	})

	it('drops more rows, or more numbers, than a link anyone sent', () => {
		const rows = new Array(1001).fill([1, 0, 1]).flat()
		expect(decodeView(raw({ ...camera, s: [5, ...rows] })).chosen).toBeUndefined()
		const runs = new Array(100002).fill(1)
		expect(decodeView(raw({ ...camera, s: [200000, runs.length, ...runs] })).chosen).toBeUndefined()
	})

	it('is captured when the viewer says what is chosen', () => {
		const base = { camera: { position: new THREE.Vector3(0, 0, 5), zoom: 1, isOrthographicCamera: false }, controls: { target: new THREE.Vector3() }, renderMode: 'standard', wireframe: false, lightingPreset: 'default' }
		expect(captureViewState({ ...base, chosen: { count: 3, rows: [[1, 2]] } }).chosen).toEqual({ count: 3, rows: [[1, 2]] })
		expect(captureViewState(base).chosen).toBeUndefined()
	})
})

describe('what a view is compared with', () => {
	const camera = { c: { p: [0, 0, 5], t: [0, 0, 0], z: 1, o: 0 } }

	it('round-trips an earlier version with Overlay and Changes on, and the sizes chosen', () => {
		const comparison = { source: 'version', id: '1765000000', overlay: true, changes: true, toleranceMm: 0.2, farMm: 20 }
		expect(decodeView(encodeView({ camera: full.camera, comparison })).comparison).toEqual(comparison)
	})

	it('round-trips another file, beside the model, with the automatic size and no points left out', () => {
		const comparison = { source: 'file', id: 4242, overlay: false, changes: false, toleranceMm: null, farMm: null }
		const encoded = encodeView({ camera: full.camera, comparison })
		expect(decodeView(encoded).comparison).toEqual(comparison)
		// Only what is set travels
		expect(JSON.parse(Buffer.from(encoded.slice(2), 'base64url').toString()).v).toEqual({ s: 'f', i: 4242 })
	})

	it.each([
		['not an object', 'bolt'],
		['a list', ['v', 1]],
		['another kind', { s: 'x', i: 4 }],
		['no id', { s: 'f' }],
		['a file id that is not a positive integer', { s: 'f', i: -3 }],
		['a file id as text', { s: 'f', i: '42' }],
		['a version id that is not digits', { s: 'v', i: '17650/../0' }],
		['a version id as a number', { s: 'v', i: 1765000000 }],
		['a version id too long', { s: 'v', i: '1'.repeat(21) }],
	])('drops %s, and keeps the rest of the view', (_, v) => {
		const view = decodeView(raw({ ...camera, v, r: 'clay' }))
		expect(view.comparison).toBeUndefined()
		expect(view.renderMode).toBe('clay')
	})

	it('drops a size that is not a positive, finite length, and keeps the comparison', () => {
		const view = decodeView(raw({ ...camera, v: { s: 'f', i: 7, o: 1, x: 1, t: -1, d: 'far' } }))
		expect(view.comparison).toEqual({ source: 'file', id: 7, overlay: true, changes: true, toleranceMm: null, farMm: null })
	})

	it('is captured when the viewer says what is compared', () => {
		const base = { camera: { position: new THREE.Vector3(0, 0, 5), zoom: 1, isOrthographicCamera: false }, controls: { target: new THREE.Vector3() }, renderMode: 'standard', wireframe: false, lightingPreset: 'default' }
		const comparison = { source: 'file', id: 7, overlay: false, changes: false, toleranceMm: null, farMm: null }
		expect(captureViewState({ ...base, comparison }).comparison).toEqual(comparison)
		expect(captureViewState(base).comparison).toBeUndefined()
	})
})

describe('an OpenSCAD design\'s settings', () => {
	const camera = { c: { p: [0, 0, 5], t: [0, 0, 0], z: 1 } }
	const design = { width: 60, label: 'Größe ✓ 字', lid: true, size: [10, 2.5] }

	it('round-trip, in any language', () => {
		const view = decodeView(encodeView({ ...full, design }))
		expect(view.design).toEqual(design)
		expect(view.renderMode).toBe('clay')
		expect(encodeView({ ...full, design })).toMatch(/^[0-9]+\.[A-Za-z0-9_-]+$/)
	})

	it('leave a view without them written as before', () => {
		expect(encodeView(full)).toBe(raw({ c: { p: [1.2346, 2, 3], t: [0, 0.5, 0], z: 1, o: 1 }, r: 'clay', w: 1, l: 'studio', m: 0, k: { m: 'p', a: 'z', s: -0.25, f: 1 }, e: 0.4, n: 42 }))
	})

	it.each([
		['a list', [1, 2]],
		['text', 'width=60'],
		['nothing that is a setting', { 'a b': 1, c: null, d: { e: 1 }, f: [], g: ['x'] }],
		['more settings than any design has', Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`s${i}`, i]))],
	])('are dropped when %s, and the rest of the view stays', (_, d) => {
		const view = decodeView(raw({ ...camera, d, r: 'clay' }))
		expect(view.design).toBeUndefined()
		expect(view.renderMode).toBe('clay')
	})

	it('keep those that are settings, whatever else a link holds', () => {
		const view = decodeView(raw({ ...camera, d: { width: 60, 'a;b': 1, long: 'x'.repeat(2001), big: Array(65).fill(1), lid: false } }))
		expect(view.design).toEqual({ width: 60, lid: false })
	})

	it('do not reach Object.prototype', () => {
		const view = decodeView(`${VIEW_VERSION}.` + Buffer.from('{"c":{"p":[0,0,5],"t":[0,0,0],"z":1},"d":{"__proto__":{"polluted":1},"width":3}}').toString('base64url'))
		expect(view.design).toEqual({ width: 3 })
		expect(({}).polluted).toBeUndefined()
	})

	it('reject a link that is not UTF-8', () => {
		expect(decodeView(`${VIEW_VERSION}.` + Buffer.from([0x7b, 0xff, 0x7d]).toString('base64url'))).toBeNull()
	})

	it('are captured when the design has some that differ, and kept for a public page', () => {
		const base = { camera: { position: new THREE.Vector3(0, 0, 5), zoom: 1, isOrthographicCamera: false }, controls: { target: new THREE.Vector3() }, renderMode: 'standard', wireframe: false, lightingPreset: 'default' }
		const view = captureViewState({ ...base, design: { width: 60 } })
		expect(view.design).toEqual({ width: 60 })
		expect(captureViewState({ ...base, design: null }).design).toBeUndefined()
		expect(publicView({ ...view, renderMode: 'clay' })).toEqual({ camera: view.camera, design: { width: 60 } })
	})
})
