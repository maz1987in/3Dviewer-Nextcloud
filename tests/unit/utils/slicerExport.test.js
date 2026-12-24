/**
 * What Send to Slicer sends: a slicer reads an STL, OBJ or PLY as millimetres, so a copy
 * is written in millimetres, and a file is sent as it is only when that is what it holds.
 */
import * as THREE from 'three'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { parseInMillimetres, sendsFileAsIs, sendFormat, hasSurface, sentName, placedOtherwise } from '../../../src/utils/slicerExport.js'
import { rememberOwnTransform, MOVED_BY } from '../../../src/utils/viewerTransforms.js'
import * as shown from '../../../src/utils/shownForExport.js'

const passthrough = { extension: 'stl', passthroughFormats: ['stl', '3mf'], fileId: 7, unitChosen: false, millimetresPerUnit: 1 }

test('writes the STL in millimetres', () => {
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
	const root = new THREE.Group()
	root.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()))
	root.updateMatrixWorld(true)

	const stl = parseInMillimetres(root, 25.4, () => new STLExporter().parse(root))

	expect(stl).toContain('vertex 25.4 0 0')
})

test('sends a passthrough file as-is otherwise', () => {
	expect(sendsFileAsIs(passthrough)).toBe(true)
	// A 3MF records its unit: whatever the viewer's scale, the file says what it is in
	expect(sendsFileAsIs({ ...passthrough, extension: '3mf', millimetresPerUnit: 1000 })).toBe(true)
})

test('converts a passthrough format whose unit was set to something other than millimetres', () => {
	expect(sendsFileAsIs({ ...passthrough, unitChosen: true, millimetresPerUnit: 25.4 })).toBe(false)
	expect(sendsFileAsIs({ ...passthrough, unitChosen: true, millimetresPerUnit: 1 })).toBe(true)
})

test('converts anything not on the passthrough list, or with no file to send', () => {
	expect(sendsFileAsIs({ ...passthrough, extension: 'obj' })).toBe(false)
	expect(sendsFileAsIs({ ...passthrough, fileId: null })).toBe(false)
	expect(sendsFileAsIs({ ...passthrough, extension: '' })).toBe(false)
	expect(sendsFileAsIs({ ...passthrough, passthroughFormats: ['STL'] })).toBe(true)
})

test('a slicer that opens only 3MF from a link is sent a 3MF, whatever format was picked', () => {
	const bambu = ['3mf']
	expect(sendFormat({ linkFormats: bambu, selected: 'stl', extension: 'stl', asIs: true })).toEqual({ format: '3mf', asIs: false })
	expect(sendFormat({ linkFormats: bambu, selected: 'obj', extension: 'obj', asIs: false })).toEqual({ format: '3mf', asIs: false })
	// G-code cannot become a 3MF: a copy is made of the model, which says so if it has no mesh
	expect(sendFormat({ linkFormats: bambu, selected: 'stl', extension: 'gcode', asIs: true })).toEqual({ format: '3mf', asIs: false })
})

test('a 3MF is still sent as it is to a slicer that opens only 3MF', () => {
	expect(sendFormat({ linkFormats: ['3mf'], selected: 'stl', extension: '3mf', asIs: true })).toEqual({ format: '3mf', asIs: true })
	expect(sendFormat({ linkFormats: ['3mf'], selected: 'stl', extension: '3MF', asIs: true })).toEqual({ format: '3mf', asIs: true })
})

test('other slicers get the picked format, and a passthrough file as it is', () => {
	expect(sendFormat({ linkFormats: undefined, selected: 'obj', extension: 'stl', asIs: false })).toEqual({ format: 'obj', asIs: false })
	expect(sendFormat({ linkFormats: undefined, selected: 'stl', extension: 'gcode', asIs: true })).toEqual({ format: 'stl', asIs: true })
})

test('a slicer that opens some formats from a link gets a copy in one of them', () => {
	const orca = ['stl', '3mf', 'obj', 'amf', 'gcode', 'g']
	expect(sendFormat({ linkFormats: orca, selected: 'ply', extension: 'ply', asIs: false })).toEqual({ format: 'stl', asIs: false })
	expect(sendFormat({ linkFormats: orca, selected: 'stl', extension: 'gcode', asIs: true })).toEqual({ format: 'gcode', asIs: true })
	expect(sendFormat({ linkFormats: orca, selected: 'stl', extension: 'gco', asIs: true })).toEqual({ format: 'stl', asIs: false })
	expect(sendFormat({ linkFormats: ['stl'], selected: 'obj', extension: '3mf', asIs: true })).toEqual({ format: 'stl', asIs: false })
})

test('the name a slicer is sent ends in a lower-case extension', () => {
	// eufyMake Studio opens ".3mf" but not ".3MF", and BambuStudio neither ".3Mf"
	expect(sentName('Bracket v2.3MF')).toBe('Bracket v2.3mf')
	expect(sentName('part.Stl')).toBe('part.stl')
	expect(sentName('part.stl')).toBe('part.stl')
	expect(sentName('README')).toBe('README')
})

test('a model has a surface only when a mesh in it has a face', () => {
	const root = new THREE.Group()
	expect(hasSurface(root)).toBe(false)
	// G-code is loaded as lines
	const path = new THREE.BufferGeometry()
	path.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3))
	root.add(new THREE.LineSegments(path, new THREE.LineBasicMaterial()))
	expect(hasSurface(root)).toBe(false)
	root.add(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()))
	expect(hasSurface(root)).toBe(false)
	const group = new THREE.Group()
	group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()))
	root.add(group)
	expect(hasSurface(root)).toBe(true)
})

describe('Send to Slicer of only the parts showing', () => {
	const scene = () => {
		const root = new THREE.Group()
		const shown = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
		const hidden = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
		hidden.position.x = 3
		hidden.visible = false
		root.add(shown, hidden)
		root.updateMatrixWorld(true)
		return { root, hidden }
	}
	const triangles = (stl) => (stl.match(/facet normal/g) ?? []).length

	it('writes only the parts showing, in millimetres, and leaves the model as it was', () => {
		const { root, hidden } = scene()

		const all = parseInMillimetres(root, 10, () => new STLExporter().parse(root))
		const written = parseInMillimetres(root, 10, () => new STLExporter().parse(root), { shown })

		expect(triangles(all)).toBe(24)
		expect(triangles(written)).toBe(12)
		expect(written).toContain('vertex 5 5 5')
		expect(root.children[1]).toBe(hidden)
	})

	it('finds no surface when none is showing', () => {
		const { root } = scene()
		root.children[0].visible = false

		expect(hasSurface(root)).toBe(true)
		expect(hasSurface(root, { shown })).toBe(false)
	})

	it('never sends the file as it is, which holds every part', () => {
		expect(sendsFileAsIs({ ...passthrough, shownOnly: true })).toBe(false)
		expect(sendsFileAsIs({ ...passthrough, chosen: [] })).toBe(false)
	})
})

describe('a model placed otherwise than its file has it', () => {
	const laidRoot = () => {
		const root = new THREE.Group()
		root.rotation.x = -Math.PI / 2
		return root
	}

	it('is one turned or scaled since it was opened, not one only moved', () => {
		const root = laidRoot()
		expect(placedOtherwise(root, { extension: '3mf' })).toBe(false)
		// Recorded by the gizmo, and not touched, or only moved: the slicer places it itself
		rememberOwnTransform(root, MOVED_BY.gizmo)
		root.position.set(5, 0, 0)
		expect(placedOtherwise(root, { extension: '3mf' })).toBe(false)
		root.rotation.z = Math.PI / 2
		expect(placedOtherwise(root, { extension: '3mf' })).toBe(true)
		root.rotation.z = 0
		expect(placedOtherwise(root, { extension: '3mf' })).toBe(false)
		root.scale.setScalar(2)
		expect(placedOtherwise(root, { extension: '3mf' })).toBe(true)
		expect(placedOtherwise(null, { extension: '3mf' })).toBe(false)
	})

	it('is one stood on another axis in Print check, where the viewer turned the file to stand', () => {
		expect(placedOtherwise(laidRoot(), { extension: '3mf', up: 'z' })).toBe(true)
		expect(placedOtherwise(laidRoot(), { extension: '3mf', up: 'y' })).toBe(false)
		// An AMF opens with its own axes, so with Z up it stands as a slicer stands its file
		expect(placedOtherwise(new THREE.Group(), { extension: 'amf', up: 'z' })).toBe(false)
	})

	it('goes as a copy, except G-code, which is always sent as it is', () => {
		expect(sendsFileAsIs({ ...passthrough, extension: '3mf', moved: true })).toBe(false)
		expect(sendsFileAsIs({ ...passthrough, extension: '3mf', moved: false })).toBe(true)
		expect(sendsFileAsIs({ ...passthrough, passthroughFormats: ['gcode'], extension: 'gcode', moved: true })).toBe(true)
	})
})
