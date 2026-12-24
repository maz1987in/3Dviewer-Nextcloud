/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Whether a surface looks dark where its edges are drawn over it (modelEdges.js), so that
 * lines dark enough to show on a bright part are not lost on a dark or a dimly lit one.
 */

/**
 * A surface that shows darker than this (linear light, 0 to 1) gets light lines. About
 * where the two colours of line stand out from it equally.
 */
const DARK_SURFACE = 0.1
/** How much of a light from one side reaches a face, taken over the faces one sees */
const FACING = 0.55

/**
 * @param {THREE.Color} colour - A colour, in linear light
 * @return {number} How bright it looks, 0 to 1
 */
export const brightness = ({ r, g, b }) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/**
 * @param {THREE.Scene} scene - A scene, its lights directly in it
 * @return {number} How much of a surface's own colour shows in them, 0 to 1; 1 where there
 *   are none, as nothing is known of the light then
 */
export function lightIn(scene) {
	let around = 0
	let strongest = 0
	let any = false
	for (const light of scene.children) {
		if (!light.isAmbientLight && !light.isDirectionalLight) {
			continue
		}
		any = true
		const strength = light.visible ? brightness(light.color) * light.intensity / Math.PI : 0
		if (light.isAmbientLight) {
			around += strength
		} else {
			// Lights from other sides are on other faces
			strongest = Math.max(strongest, strength)
		}
	}
	return any ? Math.min(1, around + strongest * FACING) : 1
}

/**
 * @param {THREE.BufferGeometry} geometry - A mesh's geometry
 * @return {number} Which of the mesh's materials is on most of its triangles
 */
export function mainMaterialIndex({ groups }) {
	const corners = new Map()
	let main = 0
	for (const { materialIndex = 0, count } of groups) {
		corners.set(materialIndex, (corners.get(materialIndex) ?? 0) + count)
		if (corners.get(materialIndex) > (corners.get(main) ?? 0)) {
			main = materialIndex
		}
	}
	return main
}

/**
 * @param {THREE.Material} material - What the surface is drawn with now
 * @param {number} light - lightIn's result for the scene
 * @param {number} behind - How bright the background is
 * @return {boolean} Whether what is seen there is dark
 */
export function looksDark(material, light, behind) {
	// A picture, or a colour at each vertex, is taken for a light surface
	const own = material?.color?.isColor && !material.map && !material.vertexColors ? brightness(material.color) : 1
	const unlit = material?.isMeshBasicMaterial || material?.isMeshMatcapMaterial || material?.isMeshNormalMaterial
	const cover = material?.transparent ? material.opacity : 1
	return own * (unlit ? 1 : light) * cover + behind * (1 - cover) < DARK_SURFACE
}
