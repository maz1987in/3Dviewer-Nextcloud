import { Color, DoubleSide, Loader, MeshStandardMaterial, SRGBColorSpace } from 'three'

/**
 * What an object on a black layer is drawn in. Rhino's Default layer is pure black, and
 * Rhino draws surfaces that are as white in its shaded views, so its own lines on them show.
 */
const FOR_BLACK = 0xcccccc

/**
 * @param {{r: number, g: number, b: number}} colour - A colour of the file, 0..255 each
 * @return {Color} The same colour as three.js holds one
 */
export function fileColour({ r, g, b }) {
	return new Color().setRGB(r / 255, g / 255, b / 255, SRGBColorSpace)
}

/**
 * What a surface with no render material is drawn in: the colour Rhino shows it in, its
 * layer's or its own. Named as the loader names its own default, so that Parts does not
 * list it as a material of the file.
 *
 * @param {{r: number, g: number, b: number}} drawColour - Its colour, 0..255 each
 * @return {MeshStandardMaterial} A material of that colour
 */
export function shadedMaterial(drawColour) {
	const { r, g, b } = drawColour
	return new MeshStandardMaterial({
		color: r === 0 && g === 0 && b === 0 ? FOR_BLACK : fileColour(drawColour),
		metalness: 0.1,
		roughness: 0.8,
		name: Loader.DEFAULT_MATERIAL_NAME,
		side: DoubleSide,
	})
}

/**
 * @param {import('three').BufferGeometry} geometry - A geometry the loader made, changed:
 *   the colours of its points are read as the screen colours they are
 * @return {import('three').BufferGeometry} The same
 */
export function pointColoursToLinear(geometry) {
	const colours = geometry.getAttribute('color')
	const colour = new Color()
	for (let i = 0; i < (colours?.count ?? 0); i++) {
		colour.fromBufferAttribute(colours, i).convertSRGBToLinear()
		colours.setXYZ(i, colour.r, colour.g, colour.b)
	}
	return geometry
}

/**
 * Whether an object has the colour of the block instance it is in.
 *
 * @param {object} [attributes] - Its attributes
 * @return {boolean}
 */
export function isColouredByParent(attributes) {
	return attributes?.colorSource?.name === 'ObjectColorSource_ColorFromParent'
}
