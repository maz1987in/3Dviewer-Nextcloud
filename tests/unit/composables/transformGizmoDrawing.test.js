/**
 * The transform gizmo on a flat drawing. A drawing is always looked at from the front and never
 * orbited, so one turned out of its plane was left edge-on or mirrored, with no way round it.
 */
import * as THREE from 'three'
import { useTransformGizmo } from '../../../src/composables/useTransformGizmo.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const mockMade = []
jest.mock('three/examples/jsm/controls/TransformControls.js', () => {
	const { Object3D } = jest.requireActual('three')
	return {
		TransformControls: class {
			constructor() {
				Object.assign(this, { showX: true, showY: true, showZ: true })
				mockMade.push(this)
			}

			setMode() {}
			setSize() {}
			getHelper() { return new Object3D() }
			addEventListener() {}
			attach() {}
			detach() {}
			dispose() {}
		},
	}
})

const drawing = () => {
	const root = new THREE.Group()
	root.userData.tdvDrawing = { flat: true }
	return root
}
const shown = () => {
	const { showX, showY, showZ } = mockMade.at(-1)
	return { showX, showY, showZ }
}
const ALL = { showX: true, showY: true, showZ: true }
const IN_PLANE = { showX: false, showY: false, showZ: true }

describe('transform gizmo on a drawing', () => {
	let gizmo
	beforeEach(async () => {
		gizmo = useTransformGizmo()
		await gizmo.init(new THREE.Scene(), new THREE.PerspectiveCamera(), { domElement: document.createElement('canvas') }, null)
	})

	it('turns it in its plane only, and moves and scales it every way', () => {
		gizmo.toggle(drawing())
		expect(shown()).toEqual(ALL)
		gizmo.setMode('rotate')
		expect(shown()).toEqual(IN_PLANE)
		gizmo.setMode('scale')
		expect(shown()).toEqual(ALL)
	})

	it('goes by what it is on, also when Rotate was chosen before', () => {
		gizmo.setMode('rotate')
		gizmo.toggle(new THREE.Group())
		expect(shown()).toEqual(ALL)
		gizmo.toggle(null)
		gizmo.toggle(drawing())
		expect(shown()).toEqual(IN_PLANE)
		gizmo.toggle(null)
		gizmo.toggle(new THREE.Group())
		expect(shown()).toEqual(ALL)
	})
})
