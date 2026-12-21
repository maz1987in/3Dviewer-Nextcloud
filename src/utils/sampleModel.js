/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A model to try the viewer on, for someone who has no 3D files yet. It is a toy rocket
 * made of named parts in a few materials, so the Parts list, exploded view, measuring
 * and export all have something to show. It is drawn here rather than shipped as a
 * file: nothing to license, and it costs a few kilobytes of code rather than a binary.
 *
 * "Try a sample model" saves it once into the user's own files, then opens it like any
 * other model, so thumbnails, notes and sharing work on it too. Pressed again, it opens
 * the copy already there.
 */

import axios from '@nextcloud/axios'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { putFile, userFilesUrl } from './davFiles.js'

const OC = 'http://owncloud.org/ns'

/** The folder the sample is saved in, from the root of the user's files */
export const SAMPLE_FOLDER = '3D Viewer samples'

/** The sample's file name */
export const SAMPLE_NAME = 'Toy rocket.glb'

/**
 * Build the rocket. Sizes are in metres, as glTF's are: it stands 23 cm tall.
 *
 * @param {object} THREE - three.js
 * @return {object} A THREE.Group named "Toy rocket", one named mesh per part
 */
export function buildSampleModel(THREE) {
	const rocket = new THREE.Group()
	rocket.name = 'Toy rocket'

	const paint = (color, roughness = 0.45, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
	const white = paint(0xf2f2f0, 0.35)
	const red = paint(0xd7263d, 0.4)
	const metal = paint(0x8a9099, 0.3, 0.9)
	const glass = paint(0x3a86ff, 0.08, 0.2)

	const part = (name, geometry, material, [x, y, z] = [0, 0, 0]) => {
		const mesh = new THREE.Mesh(geometry, material)
		mesh.name = name
		mesh.position.set(x, y, z)
		rocket.add(mesh)
		return mesh
	}

	part('Body', new THREE.CylinderGeometry(0.03, 0.03, 0.14, 48), white, [0, 0.1, 0])
	part('Nose cone', new THREE.ConeGeometry(0.03, 0.06, 48), red, [0, 0.2, 0])
	part('Band', new THREE.CylinderGeometry(0.0305, 0.0305, 0.01, 48), red, [0, 0.155, 0])
	part('Window frame', new THREE.TorusGeometry(0.012, 0.0025, 16, 48), metal, [0, 0.12, 0.03])
	const pane = part('Window', new THREE.SphereGeometry(0.0115, 32, 16), glass, [0, 0.12, 0.028])
	pane.scale.set(1, 1, 0.35)
	part('Engine nozzle', new THREE.CylinderGeometry(0.018, 0.024, 0.02, 48), metal, [0, 0.02, 0])

	// A fin is a swept-back triangle, cut 4 mm thick, set against the body three times
	const outline = new THREE.Shape()
	outline.moveTo(0.028, 0.075)
	outline.lineTo(0.06, 0.0)
	outline.lineTo(0.028, 0.03)
	outline.closePath()
	const finGeometry = new THREE.ExtrudeGeometry(outline, { depth: 0.004, bevelEnabled: false })
	finGeometry.translate(0, 0, -0.002)
	for (let i = 0; i < 3; i++) {
		part(`Fin ${i + 1}`, finGeometry, red).rotation.y = (i * 2 * Math.PI) / 3 + Math.PI / 2
	}

	return rocket
}

/**
 * The rocket as a GLB file.
 *
 * @return {Promise<Blob>} The file
 */
export async function sampleGlb() {
	const THREE = await import('three')
	const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
	const rocket = buildSampleModel(THREE)
	const buffer = await new GLTFExporter().parseAsync(rocket, { binary: true })
	return new Blob([buffer], { type: 'model/gltf-binary' })
}

/**
 * A file's id, or null when there is no such file.
 *
 * @param {string} userId - The logged-in user
 * @param {string} path - The file, from the root of their files
 * @return {Promise<number|null>} Its id
 */
async function fileIdOf(userId, path) {
	try {
		const response = await axios.request({
			method: 'PROPFIND',
			url: userFilesUrl(userId, path),
			headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
			data: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>',
			responseType: 'text',
		})
		const doc = new DOMParser().parseFromString(response.data, 'application/xml')
		const id = Number.parseInt(doc.getElementsByTagNameNS(OC, 'fileid')[0]?.textContent ?? '', 10)
		return Number.isFinite(id) ? id : null
	} catch (error) {
		if (error?.response?.status === 404) {
			return null
		}
		throw error
	}
}

/**
 * Save the sample into the user's files, unless it is there already, and say where.
 *
 * @param {string} userId - The logged-in user
 * @param {object} [options] - Options
 * @param {function(): Promise<Blob>} [options.makeFile] - Makes the file; the rocket's GLB
 * @return {Promise<{id: number, name: string, path: string, folder_path: string}>} The
 *   file, in the shape the file list gives, ready to open
 */
export async function ensureSampleModel(userId, { makeFile = sampleGlb } = {}) {
	const path = `${SAMPLE_FOLDER}/${SAMPLE_NAME}`
	let id = await fileIdOf(userId, path)
	if (id === null) {
		try {
			await axios.request({ method: 'MKCOL', url: userFilesUrl(userId, SAMPLE_FOLDER) })
		} catch (error) {
			// 405: the folder is there already
			if (error?.response?.status !== 405) {
				throw error
			}
		}
		try {
			await putFile(userId, SAMPLE_FOLDER, SAMPLE_NAME, await makeFile())
		} catch (error) {
			// 412: another tab saved it first, which is as good
			if (error?.response?.status !== 412) {
				throw error
			}
		}
		id = await fileIdOf(userId, path)
	}
	if (id === null) {
		throw new Error('The sample model was saved but cannot be found')
	}
	return { id, name: SAMPLE_NAME, path, folder_path: SAMPLE_FOLDER }
}

/**
 * What to tell the user when the sample cannot be saved or opened.
 *
 * @return {{title: string, message: string}} The toast's words
 */
export function sampleErrorToast() {
	return {
		title: t('threedviewer', 'Couldn’t open the sample model'),
		message: t('threedviewer', 'It could not be saved to your files. Check that you have space and can add files, then try again.'),
	}
}
