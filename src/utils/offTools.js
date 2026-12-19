/**
 * The tools that are off for what is open, by key, and nothing else: the App and the
 * panel read these to gate their controls, and stay small. The words saying why live in
 * the async controls that list them (unavailable.js in pointclouds/, splats/ and drawings/),
 * under the same keys, in the same order (tests/unit/utils/offTools.test.js).
 */

/** A scan: no closed surface to check, colour by for shading, one cloud, only points, and no surface to stand in a room. */
export const POINT_CLOUD_OFF = Object.freeze(['printCheck', 'shading', 'exploded', 'parts', 'export', 'ar'])

/** A splat: no real surface, so every tool that needs one (View in AR too), and VR. */
export const SPLAT_OFF = Object.freeze(['shading', 'measure', 'notes', 'compare', 'crossSection', 'printCheck', 'exploded', 'parts', 'transform', 'export', 'vr', 'ar'])

/** A drawing: flat lines and text, so nothing to shade, print, pull apart, save as a mesh or stand in a room. */
export const DRAWING_OFF = Object.freeze(['shading', 'printCheck', 'exploded', 'export', 'ar'])

const NONE = Object.freeze([])

/**
 * @param {?{pointCloud?: object, splat?: object, drawing?: object}} meta - ThreeViewer's model-loaded meta
 * @return {readonly string[]} The keys of the tools that are off for it
 */
export function offToolsFor(meta) {
	if (meta?.pointCloud) {
		return POINT_CLOUD_OFF
	}
	if (meta?.splat) {
		return SPLAT_OFF
	}
	return meta?.drawing ? DRAWING_OFF : NONE
}
