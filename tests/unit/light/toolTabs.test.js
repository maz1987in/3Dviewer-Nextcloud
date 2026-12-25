/** Which tools the light viewer offers for what is open. */
import { Group } from 'three'
import { toolTabs } from '../../../src/light/toolTabs.js'

const model = (userData = {}, name = '') => Object.assign(new Group(), { userData, name })

it('offers all three for a model of several parts, and no list for one part', () => {
	expect(toolTabs(model(), 4)).toEqual(['measure', 'crossSection', 'parts'])
	expect(toolTabs(model(), 1)).toEqual(['measure', 'crossSection'])
})

it('offers a scan no parts, and a splat nothing', () => {
	expect(toolTabs(model({ tdvPointCloud: {} }), 5)).toEqual(['measure', 'crossSection'])
	expect(toolTabs(model({ tdvSplat: {} }), 5)).toEqual([])
})

it('offers a flat drawing its layers and measuring, and no cut', () => {
	expect(toolTabs(model({ tdvDrawing: { flat: true } }), 5)).toEqual(['measure', 'parts'])
})

it('offers a toolpath the cut alone: its lines are no surface to measure, and its parts are its layers', () => {
	expect(toolTabs(model({}, 'GCodeToolpath'), 90)).toEqual(['crossSection'])
})

it('offers nothing with no model', () => {
	expect(toolTabs(null, 0)).toEqual([])
})
