/**
 * What the viewers' lights make of a matt surface: its share of its own colour, by the way it
 * faces. Three's shaders do this sum; a picture of it is in tests/playwright/lighting.spec.ts.
 */
import * as THREE from 'three'
import { LIGHTING_PRESETS } from '../../../src/config/lightingPresets.js'
import { LIGHTING_SETTINGS } from '../../../src/config/viewer-config.js'
import {
	applyLightingPreset,
	createViewerLights,
	setAmbientIntensity,
	setDirectionalIntensity,
} from '../../../src/utils/viewerLights.js'

const FACES = {
	right: [1, 0, 0],
	top: [0, 1, 0],
	front: [0, 0, 1],
	left: [-1, 0, 0],
	bottom: [0, -1, 0],
	back: [0, 0, -1],
}
const NAMES = Object.keys(LIGHTING_PRESETS)

const shown = (lights, facing) => {
	const normal = new THREE.Vector3(...facing).normalize()
	return lights.reduce((sum, light) => sum + light.color.r * light.intensity / Math.PI
		* (light.isAmbientLight ? 1 : Math.max(0, light.position.clone().normalize().dot(normal))), 0)
}
/** As a screen has it, 0 to 255, for a surface that reflects this much */
const pixel = (light, reflects = 1) => Math.round(255 * new THREE.Color(light * reflects, 0, 0).getRGB({}, THREE.SRGBColorSpace).r)
const lit = (name) => {
	const lights = createViewerLights()
	applyLightingPreset(lights, LIGHTING_PRESETS[name])
	return lights
}
const facesOf = (lights) => Object.fromEntries(Object.entries(FACES).map(([name, facing]) => [name, shown(lights, facing)]))

/** Directions all around */
const AROUND = Array.from({ length: 2000 }, (_, i) => {
	const y = 1 - 2 * (i + 0.5) / 2000
	const turn = i * Math.PI * (3 - Math.sqrt(5))
	return [Math.cos(turn) * Math.sqrt(1 - y * y), y, Math.sin(turn) * Math.sqrt(1 - y * y)]
})

const GREY = new THREE.Color(0x888888).r

test('a grey model shows as grey, not black, whichever face one looks at', () => {
	const faces = Object.values(facesOf(createViewerLights())).map((light) => pixel(light, GREY))

	expect(Math.min(...faces)).toBeGreaterThan(0x3c)
	expect(pixel(facesOf(createViewerLights()).front, GREY)).toBeGreaterThanOrEqual(0x55)
})

test.each(NAMES)('%s never takes a white surface past white, and lights one nearly white', (name) => {
	const brightest = Math.max(...AROUND.map((facing) => shown(lit(name), facing)))

	expect(brightest).toBeLessThanOrEqual(1)
	expect(pixel(brightest)).toBeGreaterThan(220)
})

test.each(NAMES)('%s gives the top, the front and the side of a grey cube a grey each', (name) => {
	const { top, front, right } = facesOf(lit(name))
	const greys = [top, front, right].map((light) => pixel(light, GREY)).sort((a, b) => a - b)

	expect(greys[1] - greys[0]).toBeGreaterThanOrEqual(5)
	expect(greys[2] - greys[1]).toBeGreaterThanOrEqual(5)
})

test('no two faces of a cube are the same in Default, from behind either', () => {
	const greys = Object.values(facesOf(lit('default'))).map((light) => pixel(light, GREY)).sort((a, b) => a - b)

	greys.slice(1).forEach((grey, i) => expect(grey - greys[i]).toBeGreaterThanOrEqual(3))
})

test('Flat has the least between its faces and Dramatic the most', () => {
	const between = NAMES.map((name) => {
		const { top, front, right } = facesOf(lit(name))
		return [name, Math.max(top, front, right) / Math.min(top, front, right)]
	}).sort((a, b) => a[1] - b[1]).map(([name]) => name)

	expect(between[0]).toBe('flat')
	expect(between[between.length - 1]).toBe('dramatic')
})

test('the settings\' own numbers are Default\'s', () => {
	expect(LIGHTING_SETTINGS.ambient.intensity).toBe(LIGHTING_PRESETS.default.ambient.intensity)
	expect(LIGHTING_SETTINGS.directional.intensity).toBe(LIGHTING_PRESETS.default.directional.intensity)

	const set = createViewerLights({ ambientIntensity: LIGHTING_SETTINGS.ambient.intensity, directionalIntensity: LIGHTING_SETTINGS.directional.intensity })
	expect(facesOf(set)).toEqual(facesOf(lit('default')))
})

test('an intensity counts in proportion, and the fill goes with the main light', () => {
	const lights = createViewerLights()
	const { back, top } = facesOf(lights)
	setAmbientIntensity(lights, 0)
	setDirectionalIntensity(lights, 2)
	const twice = facesOf(lights)
	setDirectionalIntensity(lights, 1)
	const once = facesOf(lights)

	expect(twice.top).toBeCloseTo(2 * once.top)
	expect(twice.back).toBeCloseTo(2 * once.back)
	expect(once.top).toBeLessThan(top)
	expect(once.back).toBeLessThan(back)

	setDirectionalIntensity(lights, 0)
	expect(Math.max(...Object.values(facesOf(lights)))).toBe(0)
})

test('the light is the same on a model of any size', () => {
	createViewerLights().forEach((light) => expect(light.isAmbientLight || light.isDirectionalLight).toBe(true))
})
