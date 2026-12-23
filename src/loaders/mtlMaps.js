import { NoColorSpace } from 'three'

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
 * Whether a picture is one of directions, a normal map, rather than one of heights. An MTL
 * names both as `bump`. Directions are mostly outwards, which is blue; heights are greys.
 *
 * @param {HTMLImageElement|ImageBitmap} image - The picture
 * @return {boolean} True for directions; false also where the picture can't be looked at
 */
export function isNormalMap(image) {
	// The thumbnail worker has no document
	const canvas = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(SAMPLE, SAMPLE)
	canvas.width = canvas.height = SAMPLE
	const context = canvas.getContext('2d', { willReadFrequently: true })
	if (!context) {
		return false
	}
	context.drawImage(image, 0, 0, SAMPLE, SAMPLE)
	const { data } = context.getImageData(0, 0, SAMPLE, SAMPLE)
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
 * Load a material's maps and put each on it once it is there. A picture that is missing or
 * does not open leaves the material as it is without it.
 *
 * @param {THREE.MeshPhongMaterial} material - The material
 * @param {Record<string, MtlMap>} maps - Its maps, by what they are (MTL_MAPS)
 * @param {function(string): Promise<?THREE.Texture>} load - Loads a picture, as a colour
 * @return {Promise<void>} Settled once all are there
 */
export async function loadMtlMaps(material, maps, load) {
	const sameName = (a, b) => a?.path.toLowerCase() === b?.path.toLowerCase()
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
			texture.colorSpace = NoColorSpace
			material.alphaMap = texture
			material.alphaTest = MASK_CUTOFF * material.opacity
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
			material.alphaTest = MASK_CUTOFF * material.opacity
		}
		material.needsUpdate = true
	}))
}
