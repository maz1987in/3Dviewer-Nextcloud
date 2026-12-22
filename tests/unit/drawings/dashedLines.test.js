/**
 * Lines drawn in a line type's pattern: which points of a line are drawn (the rule the
 * shader follows), and the distances along each line it measures them by.
 */
import * as THREE from 'three'
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { MAX_ELEMENTS, canDash, dashedMaterial, isDrawn } from '../../../src/drawings/dashedLines.js'

const FINE = 0.01 // drawing units a pixel covers, zoomed in

describe('isDrawn', () => {
	test('draws the dashes of a pattern and leaves its gaps, over and over', () => {
		const pattern = [1, -0.5]

		expect([0.2, 0.9, 1.2, 1.4, 1.6, 2.7, 3.1].map((at) => isDrawn(at, pattern, FINE))).toEqual([true, true, false, false, true, false, true])
	})

	test('draws a dot a pixel long, and a dash shorter than a pixel as long as one', () => {
		const dots = [0, -1]

		expect(isDrawn(0, dots, FINE)).toBe(true)
		expect(isDrawn(0.005, dots, FINE)).toBe(true)
		expect(isDrawn(0.5, dots, FINE)).toBe(false)
		expect(isDrawn(1.005, dots, FINE)).toBe(true)
	})

	test('follows a pattern of several dashes and gaps', () => {
		const center = [1.25, -0.25, 0.25, -0.25]

		expect([0.5, 1.4, 1.6, 1.9].map((at) => isDrawn(at, center, FINE))).toEqual([true, false, true, false])
	})

	test('draws the line solid when a repeat of the pattern is under three pixels long', () => {
		expect(isDrawn(0.75, [0.5, -0.5], 0.4)).toBe(true)
		expect(isDrawn(0.75, [0.5, -0.5], 0.3)).toBe(false)
	})
})

describe('dashedMaterial', () => {
	test('puts its pattern in place of three.js\'s own dashes', () => {
		const material = dashedMaterial({ color: 0xffffff }, [1, -0.5, 0, -0.5])
		const shader = { uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.dashed.uniforms), vertexShader: THREE.ShaderLib.dashed.vertexShader, fragmentShader: THREE.ShaderLib.dashed.fragmentShader }

		material.onBeforeCompile(shader)

		expect(shader.fragmentShader).not.toMatch(/mod\( vLineDistance, totalSize \) > dashSize/)
		expect(shader.fragmentShader).toMatch(/uniform float tdvPattern\[ 16 \];/)
		expect(shader.fragmentShader).toMatch(/tdvPattern\[ i \]/)
		expect([...shader.uniforms.tdvPattern.value.slice(0, 4)]).toEqual([1, -0.5, 0, -0.5])
		expect(shader.uniforms.tdvCount.value).toBe(4)
		expect(shader.uniforms.tdvPeriod.value).toBe(2)
	})

	test('draws a pattern of gaps only solid, rather than not at all', () => {
		expect(canDash([-1])).toBe(false)
		expect(canDash([0, -1])).toBe(true)
	})
})

describe('a drawing with line types', () => {
	const content = {
		primitives: [
			{ type: 'POLYLINE', layer: 'H', color: 0x000000, vertices: [[0, 0], [3, 0], [3, 4]], lineType: '1:DASHED' },
			{ type: 'POLYLINE', layer: 'H', color: 0x000000, vertices: [[10, 0], [10, 2]], lineType: '1:DASHED' },
			{ type: 'POLYLINE', layer: 'H', color: 0x000000, vertices: [[20, 0], [30, 0]], lineType: null },
			{ type: 'POLYLINE', layer: 'H', color: 0x000000, vertices: [[40, 0], [50, 0]], lineType: '1:LONG' },
		],
		lineTypes: new Map([['1:DASHED', [1, -0.5]], ['1:LONG', Array.from({ length: MAX_ELEMENTS + 2 }, (_, i) => (i % 2 ? -1 : 1))]]),
		flat: true,
		layers: new Map([['H', true]]),
		unit: 1,
	}
	const objects = () => buildDrawing(content).children[0].children

	test('draws each line type of a colour as an object of its own, in its pattern', () => {
		const dashed = objects().filter(({ material }) => material.isLineDashedMaterial)

		expect(objects()).toHaveLength(2)
		expect(dashed).toHaveLength(1)
		expect(dashed[0].material.userData.tdvPattern).toEqual([1, -0.5])
	})

	test('measures distances along each line from its start', () => {
		const [dashed] = objects().filter(({ material }) => material.isLineDashedMaterial)

		expect([...dashed.geometry.getAttribute('lineDistance').array]).toEqual([0, 3, 3, 7, 0, 2])
	})

	test('keeps a continuous line, and a pattern too long for the shader, solid and as it was', () => {
		const [solid] = objects().filter(({ material }) => !material.isLineDashedMaterial)

		expect(solid.material).toBeInstanceOf(THREE.LineBasicMaterial)
		expect(solid.geometry.getAttribute('lineDistance')).toBeUndefined()
		expect(solid.geometry.getAttribute('position').count).toBe(4)
	})

	test('its colour still follows the background', () => {
		const [dashed] = objects().filter(({ material }) => material.isLineDashedMaterial)

		dashed.onBeforeRender({}, { background: new THREE.Color(0x000000) }, null, dashed.geometry, dashed.material)
		const onBlack = dashed.material.color.getHex()
		dashed.onBeforeRender({}, { background: new THREE.Color(0xffffff) }, null, dashed.geometry, dashed.material)

		expect(dashed.material.color.getHex()).not.toBe(onBlack)
	})
})
