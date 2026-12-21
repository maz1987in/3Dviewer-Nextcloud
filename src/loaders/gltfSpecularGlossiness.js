/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * glTF materials written as KHR_materials_pbrSpecularGlossiness: a diffuse colour, a
 * reflected colour and how glossy it is, rather than metalness and roughness. Khronos has
 * archived the extension and three no longer reads it, but most models downloaded from
 * Sketchfab as glTF are written so, with nothing beside it to fall back on: without this
 * they are drawn as plain white metal.
 *
 * Each is rewritten, before three reads it, as the material that looks the same without the
 * extension: no metal, the reflected colour as KHR_materials_specular, and the index of
 * refraction of 0 that KHR_materials_ior keeps for this, at which that colour is reflected
 * whole. What cannot be rewritten is glossiness in a texture, the opposite of roughness and
 * in another channel, so that picture is made over.
 *
 * Runs in the thumbnail worker too, so it must not need `document`.
 */

import { TextureSource } from 'three'
import { logger } from '../utils/logger.js'

const NAME = 'KHR_materials_pbrSpecularGlossiness'

/** Roughness is told apart no better than this many pixels across; a larger picture is made smaller. */
const MAX_SIZE = 2048

/**
 * @param {number} width - Pixels across
 * @param {number} height - Pixels down
 * @return {HTMLCanvasElement|OffscreenCanvas} A canvas, also where there is no page
 */
function createCanvas(width, height) {
	if (typeof document === 'undefined') {
		return new OffscreenCanvas(width, height)
	}
	return Object.assign(document.createElement('canvas'), { width, height })
}

/**
 * The picture of roughness (green, as glTF has it) for one of glossiness (alpha).
 *
 * @param {CanvasImageSource & {width: number, height: number}} image - The glossiness
 * @param {number} glossiness - The material's own, which the picture scales
 * @return {?(HTMLCanvasElement|OffscreenCanvas)} The roughness, or null when it is the same all over
 */
function roughnessImage(image, glossiness) {
	const scale = Math.min(1, MAX_SIZE / Math.max(image.width, image.height))
	const width = Math.max(1, Math.round(image.width * scale))
	const height = Math.max(1, Math.round(image.height * scale))
	const canvas = createCanvas(width, height)
	const context = canvas.getContext('2d', { willReadFrequently: true })
	context.drawImage(image, 0, 0, width, height)
	const pixels = context.getImageData(0, 0, width, height)
	const { data } = pixels
	let opaque = true
	for (let i = 0; i < data.length; i += 4) {
		opaque &&= data[i + 3] === 255
		data[i + 1] = 255 - data[i + 3] * glossiness
		data[i] = data[i + 2] = 0
		data[i + 3] = 255
	}
	if (opaque) {
		// A JPEG, say: it holds the reflected colour alone
		return null
	}
	context.putImageData(pixels, 0, 0)
	return canvas
}

/**
 * @param {unknown} value - A factor from the file
 * @return {number} It between 0 and 1, or 1, the extension's default, when it is no number
 */
function factor(value) {
	return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1
}

/**
 * Rewrite one material without the extension.
 *
 * @param {object} material - The material in the file's JSON; changed in place
 * @return {?{texture: ?object, glossiness: number}} Its glossiness, or null for a material without the extension
 */
function rewrite(material) {
	const old = material?.extensions?.[NAME]
	if (!old || typeof old !== 'object') {
		return null
	}
	const glossiness = factor(old.glossinessFactor)
	const { [NAME]: _, ...others } = material.extensions
	// Any pbrMetallicRoughness there is for programs without the extension
	material.pbrMetallicRoughness = {
		baseColorFactor: old.diffuseFactor,
		baseColorTexture: old.diffuseTexture,
		metallicFactor: 0,
		roughnessFactor: 1 - glossiness,
	}
	material.extensions = {
		...others,
		KHR_materials_ior: { ior: 0 },
		KHR_materials_specular: { specularColorFactor: old.specularFactor, specularColorTexture: old.specularGlossinessTexture },
	}
	return { texture: old.specularGlossinessTexture ?? null, glossiness }
}

/**
 * The extension as a GLTFLoader plugin: `loader.register((parser) => new SpecularGlossiness(parser))`.
 */
export class SpecularGlossiness {

	/**
	 * @param {object} parser - GLTFLoader's parser, before it has read any material
	 */
	constructor(parser) {
		this.name = NAME
		this.parser = parser
		this.glossiness = (parser.json.materials ?? []).map(rewrite)
		this.images = new Map()
	}

	/**
	 * Called for each material once three has read its factors.
	 *
	 * @param {number} index - Which material of the file
	 * @param {object} params - What the material is made with
	 */
	async extendMaterialParams(index, params) {
		const { texture, glossiness } = this.glossiness[index] ?? {}
		if (!texture) {
			return
		}
		const read = {}
		await this.parser.assignTexture(read, 'map', texture)
		const image = read.map?.image
		if (!image?.width) {
			return
		}
		try {
			const key = `${texture.index} ${glossiness}`
			if (!this.images.has(key)) {
				const made = roughnessImage(image, glossiness)
				this.images.set(key, made && new TextureSource(made))
			}
			if (!this.images.get(key)) {
				return
			}
			// The same place on the model, with a picture of its own
			const roughness = read.map.clone()
			roughness.source = this.images.get(key)
			roughness.colorSpace = ''
			roughness.needsUpdate = true
			params.roughnessMap = roughness
			params.roughness = 1
		} catch (error) {
			// A texture compressed for the graphics card, say: evenly rough is better than no model
			logger.warn('SpecularGlossiness', 'Could not read the glossiness texture', error)
		}
	}

}
