/**
 * Which files open with their edges drawn, and what is remembered of the switch.
 */
import { edgesKind, readEdgesChoice, saveEdgesChoice } from '../../../src/edges/edgesChoice.js'

beforeEach(() => localStorage.clear())

test.each(['part.step', 'Part.STP', '/Work/a.b/part.igs', 'part.iges', 'part.brep', 'part.brp', 'part.FCStd'])('%s is a CAD file', (name) => {
	expect(edgesKind(name)).toBe('cad')
})

test.each(['part.stl', 'part.glb', 'step', 'part.step.stl', '', null, undefined])('%s is not', (name) => {
	expect(edgesKind(name)).toBe('other')
})

test('CAD files open with them and others do not, until someone chooses, for each apart', () => {
	expect(readEdgesChoice()).toEqual({ cad: true, other: false })
	saveEdgesChoice({ cad: false, other: false })
	expect(readEdgesChoice()).toEqual({ cad: false, other: false })
	saveEdgesChoice({ cad: true, other: true })
	expect(readEdgesChoice()).toEqual({ cad: true, other: true })
})

test('what is stored but not a choice counts for nothing', () => {
	for (const stored of ['nonsense', 'null', '7', '{"cad":"yes","other":1}']) {
		localStorage.setItem('threedviewer.edges', stored)
		expect(readEdgesChoice()).toEqual({ cad: true, other: false })
	}
})
