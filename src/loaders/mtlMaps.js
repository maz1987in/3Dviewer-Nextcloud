import { NoColorSpace } from 'three'
import { requestedFileNames } from './BaseLoader.js'

/** What each map of an MTL file is to the viewer; the others it names are not drawn */
export const MTL_MAPS = new Map([
	['map_Kd', 'colour'],
	['map_Bump', 'bump'],
	['bump', 'bump'],
	['map_bump', 'bump'],
	['map_Ks', 'shine'],
	['map_Ns', 'shine'],
	['map_d', 'mask'],
])

/** How see-through a point of a mask is before it is not drawn, as glTF has it */
const MASK_CUTOFF = 0.5

/** The same for a part that is blended: only what can't be seen, which would hide what is behind it */
const BLEND_CUTOFF = 0.02

/** Up to where a point of a mask, of 255, is clear, and from where it is solid. A JPEG is never quite either */
const CLEAR = 16
const SOLID = 224

/** How many of the points a mask leaves to draw may be neither, as at a leaf's soft edge, for it to be a cut-out */
const SOFT_SHARE = 0.2

/** Pixels across the points of a mask that are looked at */
const MASK_SAMPLE = 256

/** A mask read from a picture's alpha is no more than this many pixels across, which any phone has a canvas for */
const MAX_MASK = 2048

/** Pixels across the small copy of a picture that its kind is told from */
const SAMPLE = 16

/** How much bluer than red and green, of 255, a picture of directions is than one of heights */
const BLUER = 40

/**
 * @typedef {object} MtlMap
 * @property {string} path - The picture, as the MTL names it
 * @property {number[]} repeat - How often it repeats across and up a face (`-s`)
 * @property {number[]} offset - How far it is moved (`-o`)
 * @property {number} strength - Of a bump map (`-bm`)
 */

/**
 * One map statement, from what follows its keyword: `-s 4 4 1 wood.png`. The path is what
 * mtlMapPath() in multiFileHelpers.js takes it for, since the picture was fetched by that.
 *
 * @param {string} value - The statement after its keyword, trimmed
 * @return {MtlMap} The map
 */
export function readMtlMap(value) {
	const map = { path: value, repeat: [1, 1], offset: [0, 0], strength: 1 }
	if (!value.startsWith('-')) {
		return map
	}
	const words = value.split(/\s+/)
	map.path = words.pop()
	const numbersAfter = (at) => {
		const numbers = words.slice(at + 1, at + 3).map(Number)
		const end = numbers.findIndex((number) => !Number.isFinite(number))
		return end === -1 ? numbers : numbers.slice(0, end)
	}
	words.forEach((word, at) => {
		if (word === '-s') {
			const [u = 1, v = 1] = numbersAfter(at)
			map.repeat = [u, v]
		} else if (word === '-o') {
			const [u = 0, v = 0] = numbersAfter(at)
			map.offset = [u, v]
		} else if (word === '-bm') {
			map.strength = numbersAfter(at)[0] ?? 1
		}
	})
	return map
}

/**
 * @param {number} width - Pixels across
 * @param {number} height - Pixels down
 * @return {HTMLCanvasElement|OffscreenCanvas} A canvas; the thumbnail worker has no document
 */
function createCanvas(width, height) {
	return typeof OffscreenCanvas === 'undefined'
		? Object.assign(document.createElement('canvas'), { width, height })
		: new OffscreenCanvas(width, height)
}

/**
 * @param {HTMLImageElement|ImageBitmap} image - A picture
 * @param {number} size - Pixels across the square copy to read
 * @param {boolean} smooth - Whether each is the mean of those around it, or one as it is
 * @return {?Uint8ClampedArray} Red, green, blue and alpha of each, or null where a picture can't be looked at
 */
function pixelsOf(image, size, smooth) {
	const context = createCanvas(size, size).getContext('2d', { willReadFrequently: true })
	if (!context) {
		return null
	}
	context.imageSmoothingEnabled = smooth
	context.drawImage(image, 0, 0, size, size)
	return context.getImageData(0, 0, size, size).data
}

/**
 * Whether a picture is one of directions, a normal map, rather than one of heights. An MTL
 * names both as `bump`. Directions are mostly outwards, which is blue; heights are greys.
 *
 * @param {HTMLImageElement|ImageBitmap} image - The picture
 * @return {boolean} True for directions; false also where the picture can't be looked at
 */
export function isNormalMap(image) {
	const data = pixelsOf(image, SAMPLE, true)
	if (!data) {
		return false
	}
	const sum = [0, 0, 0]
	for (let i = 0; i < data.length; i++) {
		if (i % 4 < 3) {
			sum[i % 4] += data[i]
		}
	}
	const [red, green, blue] = sum.map((total) => total / SAMPLE ** 2)
	return blue - Math.max(red, green) > BLUER
}

/**
 * How a picture masks a part.
 *
 * @param {HTMLImageElement|ImageBitmap} image - The mask, or a colour picture that is its own
 * @return {{inAlpha: boolean, soft: boolean}} Whether the mask is in the picture's alpha,
 *   and whether much of it is half clear, as glass is, rather than a part cut out
 */
function readMask(image) {
	const data = pixelsOf(image, MASK_SAMPLE, false)
	if (!data) {
		// Blended, a part is never lost
		return { inAlpha: false, soft: true }
	}
	const channel = (at) => data.filter((_, i) => i % 4 === at)
	const alpha = channel(3)
	const inAlpha = alpha.some((value) => value < 255) && alpha.some((value) => value > 0)
	const drawn = (inAlpha ? alpha : channel(1)).filter((value) => value > CLEAR)
	return { inAlpha, soft: drawn.filter((value) => value < SOLID).length > drawn.length * SOFT_SHARE }
}

/**
 * Have a material drawn as its mask is: cut out, which needs no sorting, or blended.
 *
 * @param {THREE.MeshPhongMaterial} material - The material
 * @param {boolean} soft - Whether much of the mask is half clear
 */
function applyMask(material, soft) {
	material.alphaTest = (soft ? BLEND_CUTOFF : MASK_CUTOFF) * material.opacity
	material.transparent ||= soft
}

/**
 * Make a texture of a picture's alpha, as three reads a mask from the green.
 *
 * @param {THREE.Texture} texture - The picture's, whose image is replaced
 */
function alphaAsGreen(texture) {
	const { image } = texture
	const scale = Math.min(1, MAX_MASK / Math.max(image.width, image.height))
	const width = Math.max(1, Math.round(image.width * scale))
	const height = Math.max(1, Math.round(image.height * scale))
	const canvas = createCanvas(width, height)
	const context = canvas.getContext('2d')
	// White where the picture is, as much as it is, over black
	context.fillStyle = '#fff'
	context.fillRect(0, 0, width, height)
	context.globalCompositeOperation = 'destination-in'
	context.drawImage(image, 0, 0, width, height)
	context.globalCompositeOperation = 'destination-over'
	context.fillStyle = '#000'
	context.fillRect(0, 0, width, height)
	texture.image = canvas
	// The thumbnail worker's bitmaps are the right way up for WebGL already
	texture.flipY = typeof ImageBitmap === 'undefined' || !(image instanceof ImageBitmap)
}

/**
 * Load a material's maps and put each on it once it is there. A picture that is missing or
 * does not open leaves the material as it is without it.
 *
 * @param {THREE.MeshPhongMaterial} material - The material
 * @param {Record<string, MtlMap>} maps - Its maps, by what they are (MTL_MAPS)
 * @param {function(string): Promise<?THREE.Texture>} load - Loads a picture, as a colour
 * @return {Promise<void>} Settled once all are there
 */
export async function loadMtlMaps(material, maps, load) {
	// By the file's name alone, as it is looked for: both lines then get one picture
	const names = (map) => requestedFileNames(map?.path ?? '').map((name) => name.toLowerCase()).filter(Boolean)
	const sameName = (a, b) => names(a).some((name) => names(b).includes(name))
	const put = {
		colour(texture) {
			material.map = texture
		},
		bump(texture, { strength }) {
			// Numbers, not colours, which are lit as they are
			texture.colorSpace = NoColorSpace
			if (isNormalMap(texture.image)) {
				material.normalMap = texture
				material.normalScale.setScalar(strength)
			} else {
				material.bumpMap = texture
				material.bumpScale = strength
			}
		},
		shine(texture) {
			material.specularMap = texture
		},
		mask(texture) {
			const { inAlpha, soft } = readMask(texture.image)
			if (inAlpha) {
				alphaAsGreen(texture)
			}
			texture.colorSpace = NoColorSpace
			material.alphaMap = texture
			applyMask(material, soft)
		},
	}
	await Promise.all(Object.entries(maps).map(async ([kind, map]) => {
		if (!map.path || (kind === 'mask' && sameName(map, maps.colour))) {
			return
		}
		const texture = await load(map.path)
		if (!texture) {
			return
		}
		texture.repeat.fromArray(map.repeat)
		texture.offset.fromArray(map.offset)
		put[kind](texture, map)
		if (kind === 'colour' && sameName(map, maps.mask)) {
			// The mask is the colour picture's own alpha
			const { inAlpha, soft } = readMask(texture.image)
			applyMask(material, inAlpha && soft)
		}
		material.needsUpdate = true
	}))
}
