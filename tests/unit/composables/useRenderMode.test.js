/**
 * Render modes stand in for the model's materials; they must never change them. Every
 * path back to standard — switching mode, exporting, loading the next model — has to
 * hand each mesh exactly the material it came with.
 */

const THREE = require('three')
const { useRenderMode, RENDER_MODES } = require('../../../src/composables/useRenderMode.js')
const { setViewerWireframe } = require('../../../src/utils/viewerMaterialProps.js')

function model() {
	const group = new THREE.Group()
	const red = new THREE.MeshStandardMaterial({ color: 0xff3300, opacity: 0.8 })
	const a = new THREE.Mesh(new THREE.BoxGeometry(), red)
	const b = new THREE.Mesh(new THREE.BoxGeometry(), red) // shares a material with a
	const multi = new THREE.Mesh(new THREE.BoxGeometry(), [red, new THREE.MeshPhongMaterial()])
	const line = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial())
	group.add(a, b, multi, line)
	return { group, a, b, multi, line, red }
}

describe('useRenderMode', () => {
	it('offers standard, clay, normals and x-ray', () => {
		expect(RENDER_MODES).toEqual(['standard', 'clay', 'normals', 'xray'])
	})

	it('rejects a mode it does not know', () => {
		expect(() => useRenderMode().setMode('toon')).toThrow()
	})

	it.each([
		['clay', 'MeshMatcapMaterial'],
		['normals', 'MeshNormalMaterial'],
		['xray', 'MeshStandardMaterial'],
	])('%s stands in for every mesh material', (m, type) => {
		const { group, a, b, multi, line, red } = model()
		const rm = useRenderMode()
		rm.init(group)
		rm.setMode(m)

		expect(a.material.type).toBe(type)
		// One stand-in per material, not per mesh
		expect(b.material).toBe(a.material)
		expect(multi.material).toHaveLength(2)
		expect(multi.material[0]).toBe(a.material)
		// Lines (G-code toolpaths) are left alone
		expect(line.material.type).toBe('LineBasicMaterial')
		// The model's own material is untouched
		expect(red.transparent).toBe(false)
		expect(red.opacity).toBe(0.8)
	})

	it.each(['clay', 'normals', 'xray'])('%s keeps what the part is called, its faceting, and a hidden material hidden', (m) => {
		const group = new THREE.Group()
		const own = new THREE.MeshPhongMaterial({ name: 'Bracket_Steel', flatShading: true, polygonOffset: true, polygonOffsetFactor: -1 })
		const hidden = new THREE.MeshPhongMaterial({ visible: false })
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(), [own, hidden])
		group.add(mesh)
		const rm = useRenderMode()
		rm.init(group)
		rm.setMode(m)
		const [standIn, hiddenStandIn] = mesh.material
		expect(standIn.name).toBe('Bracket_Steel')
		expect(standIn.flatShading).toBe(true)
		expect(standIn.polygonOffset).toBe(true)
		expect(standIn.polygonOffsetFactor).toBe(-1)
		expect(hiddenStandIn.visible).toBe(false)
	})

	it('keeps each part its colour in clay', () => {
		const { group, a } = model()
		const rm = useRenderMode()
		rm.init(group)
		rm.setMode('clay')
		expect(a.material.color.getHex()).toBe(0xff3300)
	})

	it('makes x-ray see-through, relative to how see-through the part already was', () => {
		const { group, a } = model()
		const rm = useRenderMode()
		rm.init(group)
		rm.setMode('xray')
		expect(a.material.transparent).toBe(true)
		expect(a.material.opacity).toBeCloseTo(0.2, 6)
		expect(a.material.depthWrite).toBe(false)
	})

	it('still shows a part cut out by a mask in x-ray', () => {
		const { group, a, red } = model()
		// What is below the cut-off, of the picture's alpha times the opacity, is not drawn
		Object.assign(red, { alphaTest: 0.5, opacity: 1 })
		const rm = useRenderMode()
		rm.init(group)
		rm.setMode('xray')
		expect(a.material.opacity).toBe(0.25)
		// The same outline: half of what it is drawn at
		expect(a.material.alphaTest).toBe(0.125)
		expect(red.alphaTest).toBe(0.5)
	})

	it('gives every mesh its own material back', () => {
		const { group, a, b, multi, red } = model()
		const own = multi.material
		const rm = useRenderMode()
		rm.init(group)
		rm.setMode('normals')
		rm.setMode('clay')
		rm.setMode('standard')
		expect(a.material).toBe(red)
		expect(b.material).toBe(red)
		expect(multi.material).toBe(own)
	})

	it('keeps wireframe, switched while a mode was showing, when the mode comes off', () => {
		const { group, a, multi, red } = model()
		const rm = useRenderMode()
		rm.init(group)
		rm.setMode('clay')
		setViewerWireframe(group, true)
		// The stand-ins showing follow the model's own materials
		expect(a.material.wireframe).toBe(true)
		expect(multi.material.every((m) => m.wireframe)).toBe(true)
		rm.setMode('standard')
		expect(red.wireframe).toBe(true)
		setViewerWireframe(group, false)
		expect(red.wireframe).toBe(false)
	})

	it('makes a new mode\'s stand-ins with the wireframe the viewer shows', () => {
		const { group, a, red } = model()
		const rm = useRenderMode()
		rm.init(group)
		setViewerWireframe(group, true)
		rm.setMode('normals')
		expect(a.material).not.toBe(red)
		expect(a.material.wireframe).toBe(true)
		setViewerWireframe(group, false)
		expect(a.material.wireframe).toBe(false)
	})

	it('suspends for an export and resumes the same mode', () => {
		const { group, a, red } = model()
		const rm = useRenderMode()
		rm.init(group)
		rm.setMode('xray')
		const token = rm.suspend()
		expect(a.material).toBe(red)
		expect(rm.mode.value).toBe('xray')
		rm.resume(token)
		expect(a.material).not.toBe(red)
		expect(a.material.transparent).toBe(true)
	})

	it('waits for every export that set the mode aside before showing it again', () => {
		const { group, a, red } = model()
		const rm = useRenderMode()
		rm.init(group)
		rm.setMode('clay')
		const glb = rm.suspend() // a GLB export
		const usdz = rm.suspend() // a USDZ export started before the GLB finished
		rm.resume(glb) // the GLB is done
		expect(a.material).toBe(red)
		rm.setMode('xray') // the user switches while the USDZ is still writing
		expect(a.material).toBe(red)
		rm.resume(usdz) // the USDZ is done
		expect(a.material.type).toBe('MeshStandardMaterial')
		expect(a.material).not.toBe(red)
		expect(a.material.transparent).toBe(true)
		// A resume with nothing set aside changes nothing
		const shown = a.material
		rm.resume(usdz)
		expect(a.material).toBe(shown)
	})

	it('does not let an export on the last model end one on the next', () => {
		const first = model()
		const second = model()
		const rm = useRenderMode()
		rm.init(first.group)
		rm.setMode('xray')
		const onFirst = rm.suspend() // an export of the first model, still writing
		rm.init(second.group) // the next model opens
		const onSecond = rm.suspend() // and an export of it starts
		expect(second.a.material).toBe(second.red)

		rm.resume(onFirst) // the first model's export finishes
		expect(second.a.material).toBe(second.red)

		rm.resume(onSecond)
		expect(second.a.material).not.toBe(second.red)
		expect(second.a.material.transparent).toBe(true)
	})

	it('keeps the mode for the next model and releases the last one', () => {
		const first = model()
		const second = model()
		const rm = useRenderMode()
		rm.init(first.group)
		rm.setMode('normals')
		rm.init(second.group)
		expect(first.a.material).toBe(first.red)
		expect(second.a.material.type).toBe('MeshNormalMaterial')
	})
})

/*
 * The cross-section makes materials double-sided so the inside shows at the cut, and
 * remembers each one's own side to give back. A render mode swaps the materials under
 * it; neither set may be left double-sided once the cut is closed.
 */
describe('render modes under an open cross-section', () => {
	const { useClippingPlane } = require('../../../src/composables/useClippingPlane.js')

	function setup() {
		const { group, a, red } = model()
		const scene = new THREE.Scene()
		scene.add(group)
		const clipping = useClippingPlane()
		clipping.init({}, scene)
		const rm = useRenderMode()
		rm.init(group)
		return { clipping, rm, a, red }
	}

	it('keeps the stand-in materials double-sided while the cut is open', () => {
		const { clipping, rm, a } = setup()
		clipping.toggle()
		clipping.aroundMaterialSwap(() => rm.setMode('clay'))
		expect(a.material.side).toBe(THREE.DoubleSide)
	})

	it('leaves every material its own side once the cut closes and the mode ends', () => {
		const { clipping, rm, a, red } = setup()
		clipping.toggle()
		clipping.aroundMaterialSwap(() => rm.setMode('clay'))
		clipping.toggle()
		expect(a.material.side).toBe(THREE.FrontSide)
		clipping.aroundMaterialSwap(() => rm.setMode('standard'))
		expect(a.material).toBe(red)
		expect(red.side).toBe(THREE.FrontSide)
	})

	it('hands the model its materials back double-sided while the cut is still open', () => {
		const { clipping, rm, red } = setup()
		clipping.aroundMaterialSwap(() => rm.setMode('normals'))
		clipping.toggle()
		clipping.aroundMaterialSwap(() => rm.setMode('standard'))
		expect(red.side).toBe(THREE.DoubleSide)
		clipping.toggle()
		expect(red.side).toBe(THREE.FrontSide)
	})
})
