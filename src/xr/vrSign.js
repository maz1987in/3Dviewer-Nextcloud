/**
 * The sign beside the model in VR: the scale it is shown at, and what the controllers in the
 * person's hands do. The page's own words are not in sight there.
 */

import { CanvasTexture, Mesh, PlaneGeometry, ShaderMaterial, SRGBColorSpace } from 'three'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'

/** The sign's width, in metres, and its canvas's, in pixels. */
const WIDTH = Object.freeze({ metres: 0.6, pixels: 1024 })

/** The lettering, in pixels of the canvas: 44 are 2.6 cm. */
const TEXT = Object.freeze({ size: 44, line: 60, margin: 48 })

/**
 * Where it stands in the room, in metres, for someone at the origin facing -Z: to the left of
 * a model on a table and in front of a larger one, turned to the person.
 */
export const SIGN_PLACE = Object.freeze({ x: -0.6, y: 1.25, z: -0.95, yaw: Math.atan2(0.6, 0.95) })

/**
 * @param {?string} scale - The scale the model is shown at, null at its real size
 * @param {{sticks: number, leave: boolean}} controllers - What those in hand can do (vrControllers.js)
 * @return {string[]} What the sign says
 */
export function signLines(scale, { sticks, leave }) {
	const lines = [scale === null
		? t('threedviewer', 'Shown at its real size.')
		: t('threedviewer', 'Not shown at its real size: the scale is {scale}.', { scale })]
	if (sticks > 0) {
		lines.push(sticks > 1
			? t('threedviewer', 'Left stick: move. Right stick: turn.')
			: t('threedviewer', 'Stick: move and turn.'))
	}
	if (leave) {
		lines.push(t('threedviewer', 'Press B or Y to leave VR.'))
	}
	return lines
}

/**
 * Break a line where it is too wide: at a space or after a full-width comma or stop, or
 * between any two characters where the words between those are too long.
 *
 * @param {string} text - The line
 * @param {number} width - The most it may take
 * @param {(text: string) => number} measure - How wide a text is
 * @return {string[]} The lines
 */
export function wrap(text, width, measure) {
	const lines = ['']
	for (const word of text.split(/(?<=[ 。，、])/)) {
		const pieces = measure(word.trimEnd()) > width ? [...word] : [word]
		for (const piece of pieces) {
			const longer = lines[lines.length - 1] + piece
			if (lines[lines.length - 1] && measure(longer.trimEnd()) > width) {
				lines.push(piece)
			} else {
				lines[lines.length - 1] = longer
			}
		}
	}
	return lines.map((line) => line.trim())
}

/**
 * @param {string[]} lines - What it says
 * @param {Document} [doc] - The page
 * @return {THREE.Mesh} The sign, in metres; `dispose` it when done with
 */
export function createSign(lines, doc = document) {
	const canvas = doc.createElement('canvas')
	canvas.width = WIDTH.pixels
	const ctx = canvas.getContext('2d')
	const font = `${TEXT.size}px ${getComputedStyle(doc.body).fontFamily || 'sans-serif'}`
	ctx.font = font
	const measure = (text) => ctx.measureText(text).width
	const paragraphs = lines.map((line) => wrap(line, WIDTH.pixels - 2 * TEXT.margin, measure))
	const rows = paragraphs.flat().length
	canvas.height = 2 * TEXT.margin + rows * TEXT.line + (paragraphs.length - 1) * TEXT.line / 2

	// Setting the height cleared the canvas and its font
	ctx.fillStyle = '#1b1b1b'
	ctx.fillRect(0, 0, canvas.width, canvas.height)
	ctx.fillStyle = '#ffffff'
	ctx.font = font
	ctx.textAlign = 'center'
	ctx.textBaseline = 'middle'
	ctx.direction = doc.documentElement.dir === 'rtl' ? 'rtl' : 'ltr'
	let y = TEXT.margin + TEXT.line / 2
	for (const paragraph of paragraphs) {
		for (const row of paragraph) {
			ctx.fillText(row, canvas.width / 2, y)
			y += TEXT.line
		}
		y += TEXT.line / 2
	}

	const texture = new CanvasTexture(canvas)
	texture.colorSpace = SRGBColorSpace
	texture.anisotropy = 4
	const height = WIDTH.metres * canvas.height / canvas.width
	// A shader of its own, without three.js's clipping: a cross-section open in the viewer
	// cuts everything drawn with the others, the sign too
	const material = new ShaderMaterial({
		uniforms: { map: { value: texture } },
		vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
		fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.0);\n#include <colorspace_fragment>\n}',
	})
	const sign = new Mesh(new PlaneGeometry(WIDTH.metres, height), material)
	sign.name = 'vr-sign'
	sign.dispose = () => {
		texture.dispose()
		material.dispose()
		sign.geometry.dispose()
	}
	return sign
}
