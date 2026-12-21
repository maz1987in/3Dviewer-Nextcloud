/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { Group } from 'three'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { withExportState } from '../utils/ownDisplayState.js'

/**
 * A design's model as an STL, ready to print: in millimetres, with Z up, as OpenSCAD writes it.
 *
 * @param {THREE.Object3D} object - The model
 * @return {Blob} The file
 */
export function designStl(object) {
	// Turned as a copy, which shares its triangles: the model itself stays where it is
	const upright = new Group()
	upright.rotation.x = Math.PI / 2
	const bytes = withExportState(object, () => {
		upright.add(object.clone())
		upright.updateMatrixWorld(true)
		return new STLExporter().parse(upright, { binary: true })
	})
	return new Blob([bytes], { type: 'model/stl' })
}

/**
 * Hand a design's STL to the person, as a download.
 *
 * @param {THREE.Object3D} object - The model
 * @param {string} filename - The design's file name
 */
export function downloadDesignStl(object, filename) {
	const url = URL.createObjectURL(designStl(object))
	const link = document.createElement('a')
	link.href = url
	link.download = `${String(filename).split('/').pop().replace(/\.scad$/i, '') || 'model'}.stl`
	document.body.appendChild(link)
	link.click()
	link.remove()
	setTimeout(() => URL.revokeObjectURL(url), 1000)
}
