/**
 * Colouring a print by what each move is for, from the words each slicer uses.
 */
import * as THREE from 'three'
import { readFileSync } from 'fs'
import path from 'path'
import { FEATURES, featureOf, featuresIn, kindsOf } from '../../../src/gcode/features.js'
import { applyGcodeColorScheme } from '../../../src/utils/gcodeColorScheme.js'
import { withOwnDisplayState } from '../../../src/utils/ownDisplayState.js'
import { giveOwnMaterialCopies, showsViewerValues } from '../../../src/utils/viewerMaterialProps.js'
import GCodeLoader from '../../../src/loaders/types/gcode.js'

const load = async (text) => (await new GCodeLoader().loadModel(new TextEncoder().encode(text).buffer, {})).object3D
const fixture = async (name) => {
	const bytes = new Uint8Array(readFileSync(path.resolve('tests/fixtures/gcode', name)))
	return (await new GCodeLoader().loadModel(bytes.buffer, {})).object3D
}
const PRINT = 'M83\nG1 Z.2\n;TYPE:External perimeter\nG1 X10 E1\nG1 Y10 E1\n;TYPE:Internal infill\nG1 X0 E1\nG1 Z.4\nG1 Y0 E1\n'

describe('featureOf', () => {
	it.each([
		['outerWall', ';TYPE:External perimeter', '; FEATURE: Outer wall', ';TYPE:Outer wall', ';TYPE:WALL-OUTER', '; feature outer perimeter'],
		['innerWall', ';TYPE:Perimeter', '; FEATURE: Inner wall', ';TYPE:WALL-INNER', '; feature inner perimeter'],
		['overhang', ';TYPE:Overhang perimeter', '; FEATURE: Overhang wall'],
		['infill', ';TYPE:Internal infill', '; FEATURE: Sparse infill', ';TYPE:FILL', ';TYPE:Gap fill', '; feature infill'],
		['solidInfill', ';TYPE:Solid infill', '; FEATURE: Internal solid infill', '; FEATURE: Bottom surface', '; FEATURE: Floating vertical shell', ';TYPE:SKIN', '; feature solid layer'],
		['topSurface', ';TYPE:Top solid infill', '; FEATURE: Top surface', ';TYPE:Ironing'],
		['bridge', ';TYPE:Bridge infill', '; FEATURE: Internal Bridge'],
		['support', ';TYPE:Support material', '; FEATURE: Support', ';TYPE:SUPPORT'],
		['supportInterface', ';TYPE:Support material interface', '; FEATURE: Support interface', '; FEATURE: Support transition', ';TYPE:SUPPORT-INTERFACE', '; feature dense support'],
		['adhesion', ';TYPE:Skirt/Brim', '; FEATURE: Prime tower', ';TYPE:Wipe tower', ';TYPE:PRIME-TOWER', '; feature raft'],
		['other', ';TYPE:Custom'],
	])('%s', (id, ...comments) => {
		comments.forEach((comment) => expect([comment, FEATURES[featureOf(comment)].id]).toEqual([comment, id]))
	})

	it('passes over other comments', () => {
		[';LAYER_CHANGE', '; perimeter_speed = 45', ';WIDTH:0.45', '; filament_type = PLA', ';', '; TYPED'].forEach((comment) => expect(featureOf(comment)).toBeNull())
	})
})

describe('a toolpath', () => {
	it('knows what each move is for, and lists the kinds it has', async () => {
		const toolpath = await load(PRINT)
		expect(toolpath.children.map((line) => [...kindsOf(line)].map((kind) => FEATURES[kind].id))).toEqual([['outerWall', 'outerWall', 'infill'], ['infill']])
		expect(featuresIn(toolpath).map(({ id }) => id)).toEqual(['outerWall', 'infill'])
	})

	it('lists none for a file that does not say', async () => {
		expect(featuresIn(await load('M83\nG1 X10 E1\n'))).toEqual([])
	})

	it('reads them from a real file, plain and binary', async () => {
		const [plain, binary] = [await fixture('mini-cube.gcode'), await fixture('mini-cube.bgcode')]
		const ids = featuresIn(plain).map(({ id }) => id)
		expect(ids).toEqual(expect.arrayContaining(['outerWall', 'innerWall', 'infill', 'solidInfill']))
		expect(featuresIn(binary).map(({ id }) => id)).toEqual(ids)
	})
})

describe('colour by type', () => {
	const colorAt = (line, vertex) => new THREE.Color().fromBufferAttribute(line.geometry.attributes.color, vertex)
	const expected = (id) => new THREE.Color(FEATURES.find((feature) => feature.id === id).color)
	const near = (a, b) => ['r', 'g', 'b'].forEach((part) => expect(a[part]).toBeCloseTo(b[part], 2))

	it('gives both ends of a move its kind\'s colour, and the gradient back', async () => {
		const toolpath = await load(PRINT)
		const [line] = toolpath.children
		const gradient = line.geometry.attributes.color

		applyGcodeColorScheme(toolpath, 'feature', '#ff0000')
		near(colorAt(line, 0), expected('outerWall'))
		near(colorAt(line, 3), expected('outerWall'))
		near(colorAt(line, 4), expected('infill'))
		near(colorAt(line, 5), expected('infill'))
		expect(line.material.vertexColors).toBe(true)

		applyGcodeColorScheme(toolpath, 'single', '#ff0000')
		expect(line.material.vertexColors).toBe(false)
		applyGcodeColorScheme(toolpath, 'feature', '#ff0000')
		expect(line.material.color.getHexString()).toBe('ffffff')

		applyGcodeColorScheme(toolpath, 'gradient', '#ff0000')
		expect(line.geometry.attributes.color).toBe(gradient)
		expect(showsViewerValues(toolpath)).toBe(false)
	})

	it('shows the gradient for a file that does not say', async () => {
		const toolpath = await load('M83\nG1 X10 E1\n')
		const gradient = toolpath.children[0].geometry.attributes.color
		applyGcodeColorScheme(toolpath, 'feature', '#ff0000')
		expect(toolpath.children[0].geometry.attributes.color).toBe(gradient)
	})

	it('is the viewer\'s alone: a thumbnail and an export have the gradient', async () => {
		const toolpath = await load(PRINT)
		const [line] = toolpath.children
		const gradient = line.geometry.attributes.color
		applyGcodeColorScheme(toolpath, 'feature', '#ff0000')
		const shown = line.geometry.attributes.color

		withOwnDisplayState(toolpath, () => expect(line.geometry.attributes.color).toBe(gradient))
		expect(line.geometry.attributes.color).toBe(shown)

		expect(showsViewerValues(toolpath)).toBe(true)
		const copy = toolpath.clone()
		giveOwnMaterialCopies(copy)
		expect(copy.children[0].geometry.attributes.color).toBe(gradient)
		expect(copy.children[0].geometry.attributes.position).toBe(line.geometry.attributes.position)
		expect(copy.children[0].geometry.isBufferGeometry).toBe(true)
		expect(line.geometry.attributes.color).toBe(shown)
	})
})
