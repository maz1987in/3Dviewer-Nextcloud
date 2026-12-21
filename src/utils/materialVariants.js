/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The looks a model comes in, such as a shoe's colours, and which one is showing.
 *
 * A glTF file can name variants (KHR_materials_variants), each giving some of its meshes
 * another material. The loader records them here (loaders/gltfVariants.js), and the viewers
 * offer them. A thumbnail is shared with everyone who can see the file, so it is drawn inside
 * `withOwnVariant`, whichever variant is showing; an export writes the one showing.
 *
 * Plain module, no Vue and no DOM: the thumbnail renderer that reads it also runs in a
 * Web Worker.
 */

/**
 * @typedef {object} VariantMesh
 * @property {THREE.Mesh} mesh - A mesh whose material depends on the variant
 * @property {THREE.Material} own - The material the file gives it without one
 * @property {Map<number, THREE.Material>} byVariant - Its material in each variant that gives it one
 */

// model -> { names, meshes, shown }
const records = new WeakMap()

/**
 * @param {VariantMesh} entry - A mesh
 * @param {?number} variant - The variant's number, null for the file's own look
 * @return {THREE.Material} What the mesh has in it; a variant that doesn't name it leaves it its own
 */
const materialIn = ({ own, byVariant }, variant) => byVariant.get(variant) ?? own

/**
 * Remember a model's variants.
 *
 * @param {THREE.Object3D} root - The model, showing the file's own look
 * @param {string[]} names - The variants' names, in the file's order
 * @param {VariantMesh[]} meshes - The meshes they change
 */
export function recordVariants(root, names, meshes) {
	records.set(root, { names, meshes, shown: null })
}

/**
 * What there is to choose from. The file's own look is a choice only when no variant is the same.
 *
 * @param {?THREE.Object3D} root - The model
 * @return {?{names: string[], own: boolean, shown: ?number}} The variants' names, whether the
 *   file's own look is one more choice, and the number of the one showing (null for the file's
 *   own); null when there are not two looks to choose between
 */
export function variantsOf(root) {
	const record = records.get(root)
	if (!record) {
		return null
	}
	const { names, meshes, shown } = record
	const sameAsOwn = names.findIndex((_, variant) => meshes.every((entry) => materialIn(entry, variant) === entry.own))
	const own = sameAsOwn === -1
	if (names.length + (own ? 1 : 0) < 2) {
		return null
	}
	return { names, own, shown: shown ?? (own ? null : sameAsOwn) }
}

/**
 * Show a variant. The caller first sets aside what its tools have done to the materials
 * (render modes, Wireframe, an open cut), and does it again to the new ones.
 *
 * @param {THREE.Object3D} root - The model
 * @param {?number} variant - The variant's number, null for the file's own look
 * @return {boolean} Whether the model has it
 */
export function showVariant(root, variant) {
	const record = records.get(root)
	if (!record || !(variant === null || (Number.isInteger(variant) && variant >= 0 && variant < record.names.length))) {
		return false
	}
	for (const entry of record.meshes) {
		entry.mesh.material = materialIn(entry, variant)
	}
	record.shown = variant
	return true
}

/**
 * Every material of a model's variants, the ones showing and the ones that are not: what is
 * done once to a model's materials when it loads or goes has to reach these too.
 *
 * @param {?THREE.Object3D} root - The model
 * @return {THREE.Material[]} Each once; none for a model without variants
 */
export function variantMaterials(root) {
	const meshes = records.get(root)?.meshes ?? []
	return [...new Set(meshes.flatMap(({ own, byVariant }) => [own, ...byVariant.values()]))]
}

/**
 * Run `fn` with the model in the file's own look, then show again what was showing.
 * Synchronous, so nothing else can draw the model in between.
 *
 * @param {THREE.Object3D} root - The model
 * @param {Function} fn - Typically a single `renderer.render()`
 * @return {*} What `fn` returns
 */
export function withOwnVariant(root, fn) {
	const record = records.get(root)
	if (!record || record.shown === null) {
		return fn()
	}
	const showing = record.meshes.map(({ mesh }) => mesh.material)
	for (const { mesh, own } of record.meshes) {
		mesh.material = own
	}
	try {
		return fn()
	} finally {
		record.meshes.forEach(({ mesh }, i) => { mesh.material = showing[i] })
	}
}
