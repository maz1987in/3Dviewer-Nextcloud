/**
 * Model scale utilities
 * Shared functions for calculating visual scale based on model bounding box
 */

import * as THREE from 'three'
import { logError } from './error-handler.js'
import { MARKER_COLORS } from '../config/viewer-config.js'
import { cutPlanes, keptByCut } from './cutPlanes.js'
import { curvesOf } from '../drawings/curveCentres.js'
import { MOUSE_REACH, RIM_BEND, TOUCH_REACH, edgesUnder, snapOnSurfaces } from './surfaceSnap.js'
import { curveOf, pointsRound, rimOf, softRimOf, wallOf } from './roundFeature.js'

/**
 * True if an object is viewer furniture — a gizmo, a picker, a helper, or one of the
 * markers the measurement and annotation tools draw — rather than part of the loaded
 * model.
 *
 * Everything that sizes itself against "the model" has to ask this first. TransformControls
 * keeps an invisible picker plane in the scene, sized so a drag can never run off it: on a
 * real instance it measures 107,700 units across, beside a model of 0.4. A bounding box
 * taken over every mesh in the scene is therefore a bounding box of the picker, and a
 * marker at a fraction of a percent of it is still hundreds of units wide.
 *
 * This lived in three places and not in a fourth. The annotation composable carried it with
 * a comment naming the picker plane by size; the comparison composable carried a character-
 * for-character copy; `shouldExcludeMesh` below carried a name-list version that did not
 * know about gizmos at all. The measurement composable, which had the same scan inlined
 * three times, checked only for its own marker names — so the bug the other two had already
 * been fixed for was still live there, and drew a green wall across the viewport.
 *
 * @param {THREE.Object3D} obj - the object to test
 * @return {boolean} true if the object is not part of the model
 */
export function isHelperMesh(obj) {
	if (!obj) return false

	// A tint or an outline a tool draws over the model, marked as such by the tool
	if (obj.userData?.tdvHelper) return true

	const name = obj.name || ''
	if (name.startsWith('annotation') || name.startsWith('measurement')) return true

	const type = obj.type || ''
	if (type.startsWith('TransformControls')) return true
	if (type === 'AxesHelper' || type === 'GridHelper' || type === 'Box3Helper') return true

	// The picker plane's own type is checked above, but a gizmo's parts are ordinary
	// meshes — what marks them is the gizmo they hang from.
	for (let p = obj.parent; p; p = p.parent) {
		if ((p.type || '').startsWith('TransformControls')) return true
	}
	return false
}

/**
 * The largest dimension of the loaded model, in Three.js units.
 *
 * The single source for every marker size in the viewer. It returns the fallback when the
 * scene holds no model yet — measuring nothing gives zero, and a marker sized from zero is
 * invisible rather than merely wrong. The model is whatever a click can land on, so a scan
 * and a drawing made of lines alone are measured as a mesh is.
 *
 * @param {THREE.Scene} scene - the scene to measure
 * @param {number} fallback - what to report when there is no model in it
 * @return {number} the model's largest dimension
 */
export function getModelMaxDimension(scene, fallback) {
	if (!scene) return fallback

	const box = new THREE.Box3()
	let found = false
	scene.traverse((child) => {
		if (!isPickable(child) || isHelperMesh(child)) return
		found = true
		box.union(new THREE.Box3().setFromObject(child))
	})
	if (!found) return fallback

	const size = new THREE.Vector3()
	box.getSize(size)
	const maxDimension = Math.max(size.x, size.y, size.z)
	return maxDimension > 0 ? maxDimension : fallback
}

/**
 * Calculate visual scale based on model bounding box
 * Used for sizing annotations, measurements, and other visual elements
 *
 * @param {THREE.Scene} scene - The Three.js scene containing the model
 * @param {object} options - Configuration options
 * @param {number} options.percentage - Percentage of model size (default: 0.01 = 1%)
 * @param {number} options.minScale - Minimum scale value (default: 0.5)
 * @param {number} options.maxScale - Maximum scale value (default: 10)
 * @param {string[]} options.excludeNames - Mesh names to exclude from calculation
 * @return {number} Calculated scale factor
 */
export function calculateModelScale(scene, options = {}) {
	const {
		percentage = 0.005, // Reduced from 0.01 (1%) to 0.005 (0.5%) for smaller visual elements
		minScale = 0.3, // Reduced from 0.5
		maxScale = 3, // Reduced from 10 to prevent oversized elements on large models
		excludeNames = [
			'annotationPoint',
			'annotationText',
			'measurementPoint',
			'measurementLine',
		],
	} = options

	if (!scene) {
		return 1
	}

	try {
		// Find all meshes in the scene (excluding specified elements)
		const meshes = []
		scene.traverse((child) => {
			if (isPickable(child) && !isHelperMesh(child) && !shouldExcludeMesh(child, excludeNames)) {
				meshes.push(child)
			}
		})

		if (meshes.length === 0) {
			return 1
		}

		// Calculate bounding box
		const box = new THREE.Box3()
		meshes.forEach(mesh => {
			const meshBox = new THREE.Box3().setFromObject(mesh)
			box.union(meshBox)
		})

		// Get the size of the bounding box
		const size = new THREE.Vector3()
		box.getSize(size)

		// Use the maximum dimension as reference
		const maxDimension = Math.max(size.x, size.y, size.z)

		// Scale proportionally (percentage of model size, clamped to min/max)
		const scale = Math.max(minScale, Math.min(maxScale, maxDimension * percentage))

		return scale

	} catch (error) {
		logError('modelScaleUtils', 'Failed to calculate model scale', error)
		return 1
	}
}

/**
 * Check if a mesh should be excluded from scale calculation
 * @param {THREE.Mesh} mesh - The mesh to check
 * @param {string[]} excludeNames - Names/patterns to exclude
 * @return {boolean} True if mesh should be excluded
 */
function shouldExcludeMesh(mesh, excludeNames) {
	if (!mesh.name) return false

	return excludeNames.some(name => {
		// Exact match
		if (mesh.name === name) return true
		// Starts with pattern (for names like 'measurementLine1', 'measurementLine2', etc.)
		if (mesh.name.startsWith(name)) return true
		return false
	})
}

/**
 * Create a canvas texture for text labels
 * Shared function for consistent text rendering across annotations and measurements
 *
 * @param {string} text - The text to render
 * @param {object} options - Configuration options
 * @param {number} options.width - Canvas width (default: 512)
 * @param {number} options.height - Canvas height (default: 128)
 * @param {string} options.textColor - Text colour (default: the shared measurement accent)
 * @param {string} options.bgColor - Background colour (default: the shared label surface)
 * @param {number} options.fontSize - Font size in pixels (default: 48)
 * @param {string} options.fontFamily - Font family (default: the shared marker font)
 * @return {THREE.CanvasTexture} Canvas texture for use in materials
 */
export function createTextTexture(text, options = {}) {
	const {
		width = 512,
		height = 128,
		textColor = MARKER_COLORS.measurement,
		bgColor = MARKER_COLORS.labelSurface,
		fontSize = 48,
		fontFamily = MARKER_COLORS.font,
	} = options

	try {
		const canvas = document.createElement('canvas')
		const context = canvas.getContext('2d')
		const font = `bold ${fontSize}px ${fontFamily}`

		/*
		 * The pill is sized to the text rather than the text placed inside a fixed pill.
		 *
		 * Every label used a 512x128 canvas whatever it said, so "0.98 mm" was eight small
		 * characters in the middle of a wide black bar — and because the mesh is only a few
		 * pixels tall on screen, almost all of those pixels went to the bar. Measuring first
		 * spends them on the text instead.
		 *
		 * The caller's `width` becomes a floor, not the width: a label may not be narrower
		 * than the space the caller reserved for it, which keeps short labels from
		 * collapsing to a sliver.
		 */
		context.font = font
		const padding = fontSize * 0.6
		const measured = context.measureText(text).width + padding * 2
		canvas.width = Math.max(Math.ceil(measured), Math.ceil(width / 4))
		canvas.height = height

		// Setting canvas.width resets the context, so the font is applied again below.
		const radius = Math.min(canvas.height / 2, fontSize * 0.5)
		context.fillStyle = bgColor
		context.beginPath()
		if (typeof context.roundRect === 'function') {
			context.roundRect(0, 0, canvas.width, canvas.height, radius)
		} else {
			// jsdom's canvas, and browsers older than the label design.
			context.rect(0, 0, canvas.width, canvas.height)
		}
		context.fill()

		context.fillStyle = textColor
		context.font = font
		context.textAlign = 'center'
		context.textBaseline = 'middle'
		context.fillText(text, canvas.width / 2, canvas.height / 2)

		const texture = new THREE.CanvasTexture(canvas)
		texture.needsUpdate = true

		return texture

	} catch (error) {
		logError('modelScaleUtils', 'Failed to create text texture', error)
		return null
	}
}

/**
 * Create a marker sphere for annotations or measurements
 * Shared function for consistent point markers across the app
 *
 * @param {THREE.Vector3} position - Position for the marker
 * @param {object} options - Configuration options
 * @param {number} options.scale - Visual scale factor (default: 1)
 * @param {string} options.color - Sphere colour (default: the shared measurement accent)
 * @param {number} options.sizeMultiplier - Size multiplier (default: 2)
 * @param {number} options.opacity - Material opacity (default: 0.9)
 * @param {number} options.renderOrder - Render order (default: 999)
 * @param {string} options.name - Mesh name (default: 'markerSphere')
 * @return {THREE.Mesh} Sphere mesh ready to add to scene
 */
export function createMarkerSphere(position, options = {}) {
	const {
		scale = 1,
		color = MARKER_COLORS.measurement,
		sizeMultiplier = 2,
		opacity = 0.9,
		renderOrder = 999,
		name = 'markerSphere',
	} = options

	try {
		// Cap point size to prevent oversized markers on large models
		const pointSize = Math.min(scale * sizeMultiplier, 0.02) // Maximum 0.02 units radius (very small)
		const geometry = new THREE.SphereGeometry(pointSize, 16, 16)
		const material = new THREE.MeshBasicMaterial({
			color,
			transparent: true,
			opacity,
			depthTest: false, // Always render on top
		})
		const sphere = new THREE.Mesh(geometry, material)

		sphere.position.copy(position)
		sphere.name = name
		sphere.renderOrder = renderOrder

		return sphere

	} catch (error) {
		logError('modelScaleUtils', 'Failed to create marker sphere', error)
		return null
	}
}

/**
 * Create a text label mesh with texture
 * Shared function for creating 3D text labels
 *
 * @param {string} text - Text to display
 * @param {THREE.Vector3} position - Position for the label
 * @param {object} options - Configuration options
 * @param {number} options.scale - Visual scale factor (default: 1)
 * @param {number} options.heightMultiplier - Height multiplier (default: 7.5)
 * @param {number} options.yOffset - Y-axis offset multiplier (default: 0)
 * @param {string} options.textColor - Text colour (default: the shared measurement accent)
 * @param {string} options.bgColor - Background colour (default: the shared label surface)
 * @param {number} options.fontSize - Font size in pixels (default: 48)
 * @param {number} options.canvasWidth - Minimum canvas width (default: 512; the label
 *   is sized to its own text, and this is only a floor)
 * @param {number} options.canvasHeight - Canvas height (default: 128)
 * @param {number} options.renderOrder - Render order (default: 997)
 * @param {string} options.name - Mesh name (default: 'textLabel')
 * @return {THREE.Mesh} Text mesh ready to add to scene
 */
export function createTextMesh(text, position, options = {}) {
	const {
		scale = 1,
		heightMultiplier = 7.5,
		yOffset = 0,
		textColor = MARKER_COLORS.measurement,
		bgColor = MARKER_COLORS.labelSurface,
		fontSize = 48,
		canvasWidth = 512,
		canvasHeight = 128,
		renderOrder = 997,
		name = 'textLabel',
	} = options

	try {
		// Create text texture
		const texture = createTextTexture(text, {
			width: canvasWidth,
			height: canvasHeight,
			textColor,
			bgColor,
			fontSize,
		})

		if (!texture) return null

		/*
		 * Height comes from the caller; width follows the texture.
		 *
		 * The plane used to take both from the caller's multipliers while the canvas kept
		 * its own 4:1 shape, so any label whose text did not happen to fill that ratio was
		 * rendered stretched or squashed. Deriving one from the other means a label is
		 * whatever width its own text needs and never distorted.
		 */
		const textHeight = scale * heightMultiplier
		const textWidth = textHeight * (texture.image.width / texture.image.height)

		/*
		 * A floor on visibility, applied to both sides at once.
		 *
		 * Clamping width and height independently is what a minimum size usually looks like,
		 * and on a small model it reached the width floor long before the height one — so
		 * the smallest labels were the most stretched, by a factor of two and a half. Growing
		 * the whole label until it clears both floors keeps its shape.
		 */
		const growth = Math.max(1, 0.01 / textWidth, 0.0025 / textHeight)
		const finalWidth = textWidth * growth
		const finalHeight = textHeight * growth

		// Create plane geometry
		const geometry = new THREE.PlaneGeometry(finalWidth, finalHeight)
		const material = new THREE.MeshBasicMaterial({
			map: texture,
			transparent: true,
			alphaTest: 0.1,
			depthTest: false,
			depthWrite: false, // Don't write to depth buffer to ensure text renders on top
			side: THREE.DoubleSide,
			fog: false, // Disable fog for text labels
		})
		const textMesh = new THREE.Mesh(geometry, material)

		// Position text
		textMesh.position.copy(position)
		if (yOffset !== 0) {
			textMesh.position.y += scale * yOffset
		}
		textMesh.name = name
		textMesh.renderOrder = renderOrder
		// What updateTextMesh needs to rebuild the plane when the text changes length.
		textMesh.userData.labelHeight = finalHeight

		// Mark as billboard - will be updated to face camera in animation loop
		textMesh.userData.isBillboard = true

		return textMesh

	} catch (error) {
		logError('modelScaleUtils', 'Failed to create text mesh', error)
		return null
	}
}

// Raycasting cache to avoid repeated scene traversal
const raycasterCache = new Map()
const raycaster = new THREE.Raycaster() // Reuse raycaster instance
const mouse = new THREE.Vector2() // Reuse mouse vector

/**
 * Clear raycasting cache (call when scene changes significantly)
 * @param {string} sceneId - Scene identifier (optional)
 */
export function clearRaycastCache(sceneId = null) {
	if (sceneId) {
		raycasterCache.delete(sceneId)
	} else {
		raycasterCache.clear()
	}
}

/**
 * Whether an object is drawn: it, and every node above it, is visible. A ray does not
 * ask: Raycaster tests every object it is given, so a part hidden in the Parts panel, or
 * inside a group that is, would still be picked unless the list is made without it.
 *
 * @param {THREE.Object3D} object - The object
 * @return {boolean} true if nothing hides it
 */
function isDrawn(object) {
	for (let node = object; node; node = node.parent) {
		if (!node.visible) {
			return false
		}
	}
	return true
}

/**
 * @param {THREE.Object3D} object - An object
 * @return {boolean} Whether it is a line of a drawing (drawings/buildDrawing.js). Other
 *   lines, a toolpath's or a helper's, are not clicked on
 */
export function isDrawingLine(object) {
	return object.isLineSegments === true && object.userData?.tdvDrawn === 'POLYLINE'
}

/**
 * @param {THREE.Object3D} object - An object
 * @return {boolean} Whether a click can land on it: a surface, a scan, a drawing's line
 */
function isPickable(object) {
	return object.isMesh === true || object.isPoints === true || isDrawingLine(object)
}

/**
 * Get cached intersectable objects for a scene
 * @param {THREE.Scene} scene - Scene to cache objects for
 * @param {Function} filterMesh - Filter function for meshes
 * @param {string} cacheKey - Cache key for this filter combination
 * @return {THREE.Object3D[]} Array of intersectable objects
 */
function getCachedIntersectableObjects(scene, filterMesh, cacheKey) {
	// Check cache first
	if (raycasterCache.has(cacheKey)) {
		const cached = raycasterCache.get(cacheKey)
		const now = Date.now()

		// Cache is valid for 5 seconds or until scene changes
		if (now - cached.timestamp < 5000 && cached.scene === scene) {
			return cached.objects
		}
	}

	// Build cache
	const intersectableObjects = []
	scene.traverse((child) => {
		// Early exit conditions for better performance. A scan is picked like a mesh.
		if (!isPickable(child) || !isDrawn(child) || !child.geometry || !child.material) {
			return
		}

		// Apply custom filter
		if (filterMesh(child)) {
			intersectableObjects.push(child)
		}
	})

	// Cache the result
	raycasterCache.set(cacheKey, {
		objects: intersectableObjects,
		scene,
		timestamp: Date.now(),
	})

	return intersectableObjects
}

/**
 * Replace a label's text.
 *
 * The label keeps the height it was built with and takes its width from the new text, so a
 * reading that changes from "0.98 mm" to "0.039 in" is redrawn rather than squeezed into
 * the shape of the old one.
 *
 * This exists because both callers had grown their own version, and both drew straight
 * into the existing canvas at its existing width — which meant a longer string was clipped
 * by the canvas it was drawn into, and a shorter one left the plane too wide. Each also
 * repeated the label's colours inline, so the two update paths had drifted from the two
 * creation paths and from each other.
 *
 * @param {THREE.Mesh} mesh - the label mesh to update
 * @param {string} text - the new text
 * @param {object} options - colour and font overrides, as for createTextTexture
 * @return {boolean} true if the label was updated
 */
export function updateTextMesh(mesh, text, options = {}) {
	if (!mesh || !mesh.material) return false

	try {
		const texture = createTextTexture(text, {
			width: mesh.userData?.originalCanvasWidth ?? 512,
			height: mesh.userData?.originalCanvasHeight ?? 128,
			fontSize: mesh.userData?.originalFontSize ?? 48,
			...options,
		})
		if (!texture) return false

		const previous = mesh.material.map
		mesh.material.map = texture
		mesh.material.needsUpdate = true
		if (previous && previous !== texture) previous.dispose()

		const height = mesh.userData?.labelHeight
		if (height) {
			const aspect = texture.image.width / texture.image.height
			mesh.geometry.dispose()
			mesh.geometry = new THREE.PlaneGeometry(
				Math.max(height * aspect, 0.01),
				Math.max(height, 0.0025),
			)
		}
		return true

	} catch (error) {
		logError('modelScaleUtils', 'Failed to update text mesh', error)
		return false
	}
}

/** How near a click must land to a scan's point to pick it, in CSS px. */
const POINT_PICK_PX = 5

/**
 * The same for a drawing's line, and for the end of one or the centre of a circle or arc,
 * which a click near it means.
 */
const LINE_PICK_PX = 6
const LINE_END_PICK_PX = 10

/**
 * @param {THREE.Points} cloud - A scan
 * @param {THREE.Camera} camera - The camera clicked through
 * @param {number} heightPx - The canvas's height, in CSS px
 * @return {number} How near a ray must pass a point to pick it: POINT_PICK_PX on screen,
 *   in world units at the scan's distance, so a click lands at any scan size or zoom
 */
function pickingRadius(cloud, camera, heightPx) {
	if (!cloud.geometry.boundingSphere) {
		cloud.geometry.computeBoundingSphere()
	}
	const centre = cloud.geometry.boundingSphere.center.clone().applyMatrix4(cloud.matrixWorld)
	const viewHeight = camera.isOrthographicCamera
		? (camera.top - camera.bottom) / camera.zoom
		: 2 * centre.distanceTo(camera.getWorldPosition(new THREE.Vector3())) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / camera.zoom
	return Math.max((viewHeight / Math.max(heightPx, 1)) * POINT_PICK_PX, Number.EPSILON)
}

/**
 * @param {THREE.Object3D} lines - Some of a drawing's lines
 * @param {THREE.Camera} camera - The camera clicked through
 * @param {number} heightPx - The canvas's height, in CSS px
 * @return {number} The size of a pixel at the drawing, in world units. By its depth, not its
 *   distance: close up on a corner, the middle of a large drawing is far off to the side
 */
function pixelAt(lines, camera, heightPx) {
	if (camera.isOrthographicCamera) {
		return (camera.top - camera.bottom) / camera.zoom / Math.max(heightPx, 1)
	}
	if (!lines.geometry.boundingSphere) {
		lines.geometry.computeBoundingSphere()
	}
	const centre = lines.geometry.boundingSphere.center.clone().applyMatrix4(lines.matrixWorld)
	const toCentre = centre.sub(camera.getWorldPosition(new THREE.Vector3()))
	const depth = Math.max(toCentre.dot(camera.getWorldDirection(new THREE.Vector3())), camera.near)
	return 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / camera.zoom / Math.max(heightPx, 1)
}

/**
 * The centre of a circle or arc nearest a click, within a few pixels of it: a hole's middle
 * has no line on it for a ray to meet. drawings/curveCentres.js found them.
 *
 * @param {THREE.Object3D[]} drawn - A drawing's lines, those drawn
 * @param {THREE.Ray} ray - The click's ray
 * @param {number} pixel - The size of a pixel at the drawing
 * @param {THREE.Plane[]} planes - The cross-section's, which may cut a centre away
 * @param {?object} surface - What the ray meets first that is no line, which hides a centre behind it
 * @return {?{hit: object, away: number, point: THREE.Vector3}} The centre, as a hit on its
 *   lines; null when none is near
 */
function nearestCentre(drawn, ray, pixel, planes, surface) {
	let nearest = null
	const centre = new THREE.Vector3()
	for (const object of drawn) {
		const centres = curvesOf(object)?.centres
		for (let i = 0; centres && i < centres.length; i += 3) {
			centre.fromArray(centres, i).applyMatrix4(object.matrixWorld)
			const away = ray.distanceToPoint(centre)
			if (away > LINE_END_PICK_PX * pixel || (nearest && away >= nearest.away)) {
				continue
			}
			const distance = ray.origin.distanceTo(centre)
			if ((planes.length && !keptByCut(centre, planes)) || (surface && distance > surface.distance + LINE_END_PICK_PX * pixel)) {
				continue
			}
			nearest = { hit: { object, distance, point: centre.clone() }, away, point: centre.clone() }
		}
	}
	return nearest
}

/**
 * The point of a drawing that a click means. Its lines lie in one plane, all as near to the
 * camera, so the first one a ray meets is any of them; and what is measured is mostly from
 * corner to corner, or from the middle of a hole. So: the nearest end of a line or centre
 * of a curve within a few pixels of the click, or else the nearest line.
 *
 * @param {object[]} hits - A raycaster's hits on lines, which are drawn
 * @param {THREE.Ray} ray - The click's ray
 * @param {number} pixel - The size of a pixel at the drawing
 * @param {?object} [centre] - The nearest centre of a curve (nearestCentre)
 * @param {boolean} [ends] - Whether an end is meant by a click near it
 * @return {?object} The hit, its `point` moved to the end it means; null when the click is
 *   not near enough to any
 */
function nearestOnLines(hits, ray, pixel, centre = null, ends = true) {
	let end = centre
	let line = null
	const vertex = new THREE.Vector3()
	for (const hit of hits) {
		const away = ray.distanceToPoint(hit.point)
		if (away <= LINE_PICK_PX * pixel && (!line || away < line.away)) {
			line = { hit, away, point: hit.point }
		}
		const positions = hit.object.geometry.getAttribute('position')
		// A point along a curve is where it was drawn from, and no end of anything
		const inner = curvesOf(hit.object)?.inner
		for (const index of [hit.index, hit.index + 1]) {
			if (!ends || inner?.[index]) {
				continue
			}
			vertex.fromBufferAttribute(positions, index).applyMatrix4(hit.object.matrixWorld)
			const distance = ray.distanceToPoint(vertex)
			if (distance <= LINE_END_PICK_PX * pixel && (!end || distance < end.away)) {
				end = { hit, away: distance, point: vertex.clone() }
			}
		}
	}
	const meant = end ?? line
	return meant && { ...meant.hit, point: meant.point }
}

/**
 * Cast a ray through a mouse click and return the nearest thing it meets.
 * Optimized version with caching and early exit conditions
 *
 * @param {MouseEvent} event - Mouse click event
 * @param {THREE.Camera} camera - Camera for raycasting
 * @param {THREE.Scene} scene - Scene to raycast against
 * @param {object} options - Configuration options
 * @param {Function} options.filterMesh - Optional filter function (mesh => boolean)
 * @param {boolean} options.recursive - Recursive intersection (default: true)
 * @param {boolean} options.useCache - Whether to use object caching (default: true)
 * @param {boolean} options.ends - Whether the end of a drawing's line, or the centre of a curve,
 *   is meant by a click near it (default: true); else it is the line that was clicked
 * @param {number} options.maxDistance - Maximum raycast distance (default: none). It was 1000
 *   units once, which a model over a metre, in millimetres, is seen from farther than
 * @return {THREE.Intersection|null} The nearest intersection or null if there is none
 */
export function raycastHit(event, camera, scene, options = {}) {
	const {
		filterMesh = (mesh) => mesh.isMesh && mesh.visible,
		recursive = true,
		useCache = true,
		ends = true,
		maxDistance = Infinity,
	} = options

	try {
		// Early exit if no scene or camera
		if (!scene || !camera) {
			return null
		}

		// Calculate mouse position in normalized device coordinates
		const rect = event.target.getBoundingClientRect()
		mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
		mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1

		// Set up raycaster with distance limit for performance
		raycaster.setFromCamera(mouse, camera)
		raycaster.far = maxDistance

		// Get intersectable objects (cached if enabled)
		let intersectableObjects
		if (useCache) {
			const cacheKey = `${scene.id || 'default'}_${filterMesh.toString().slice(0, 50)}`
			intersectableObjects = getCachedIntersectableObjects(scene, filterMesh, cacheKey)
		} else {
			intersectableObjects = []
			scene.traverse((child) => {
				if (isPickable(child) && isDrawn(child) && child.geometry && child.material && filterMesh(child)) {
					intersectableObjects.push(child)
				}
			})
		}

		// Early exit if no objects to test
		if (intersectableObjects.length === 0) {
			return null
		}

		// A ray meets a point only within a distance of it: a few pixels on screen
		const cloud = intersectableObjects.find((object) => object.isPoints)
		if (cloud) {
			raycaster.params.Points.threshold = pickingRadius(cloud, camera, rect.height)
		}

		const lines = intersectableObjects.find(isDrawingLine)
		const pixel = lines ? pixelAt(lines, camera, rect.height) : 0
		if (lines) {
			raycaster.params.Line.threshold = LINE_END_PICK_PX * pixel
		}

		// Perform raycasting
		const intersects = raycaster.intersectObjects(intersectableObjects, recursive)
		if (!lines) {
			return firstDrawn(intersects)
		}

		// A drawing's lines before its areas, unless the lines are behind something
		const surface = firstDrawn(intersects, (hit) => !isDrawingLine(hit.object))
		const planes = cutPlanes()
		const onLines = intersects.filter((hit) => isDrawingLine(hit.object)
			&& isDrawn(hit.object)
			&& (!planes.length || keptByCut(hit.point, planes))
			&& (!surface || hit.distance <= surface.distance + LINE_END_PICK_PX * pixel))
		const drawn = intersectableObjects.filter((object) => isDrawingLine(object) && isDrawn(object))
		const centre = ends ? nearestCentre(drawn, raycaster.ray, pixel, planes, surface) : null
		return nearestOnLines(onLines, raycaster.ray, pixel, centre, ends) ?? surface

	} catch (error) {
		logError('modelScaleUtils', 'Failed to perform raycasting', error)
		return null
	}
}

/**
 * Where a hit is: on a scan, the point itself rather than where the ray passed it.
 *
 * @param {object} hit - A raycaster intersection
 * @return {THREE.Vector3} The point in world space
 */
function hitPoint(hit) {
	if (hit.object.isPoints && hit.index !== undefined) {
		return new THREE.Vector3().fromBufferAttribute(hit.object.geometry.getAttribute('position'), hit.index).applyMatrix4(hit.object.matrixWorld)
	}
	return hit.point.clone()
}

/**
 * The first of a raycaster's hits that is drawn: a part hidden, and what the cross-section
 * cuts away (utils/cutPlanes.js), are passed through, as the eye does. A hit reached past an
 * accepted one cut away says so (`throughCut`): it is seen from the inside.
 *
 * @param {object[]} intersects - A raycaster's hits, nearest first
 * @param {function(object): boolean} [accept] - Which hits count at all
 * @return {?object} The hit, with `throughCut`; null when none is drawn
 */
export function firstDrawn(intersects, accept = () => true) {
	const planes = cutPlanes()
	let throughCut = false
	for (const hit of intersects) {
		// A raycaster tests what it is given whether it is drawn: a part hidden in Parts, or
		// inside a group that is, is passed through as the eye passes it
		if (!accept(hit) || !isDrawn(hit.object)) {
			continue
		}
		if (!planes.length || keptByCut(hitPoint(hit), planes)) {
			hit.throughCut = throughCut
			return hit
		}
		throughCut = true
	}
	return null
}

/**
 * Perform raycasting to find 3D intersection point from mouse click
 *
 * @param {MouseEvent} event - Mouse click event
 * @param {THREE.Camera} camera - Camera for raycasting
 * @param {THREE.Scene} scene - Scene to raycast against
 * @param {object} options - See `raycastHit`
 * @return {THREE.Vector3|null} Intersection point or null if no intersection
 */
export function raycastIntersection(event, camera, scene, options = {}) {
	const hit = raycastHit(event, camera, scene, options)
	if (!hit) {
		return null
	}
	return hitPoint(hit)
}

/**
 * How the surfaces of a scene are seen from a click, for surfaceSnap.js.
 *
 * @param {MouseEvent} event - Mouse event over the canvas
 * @param {THREE.Camera} camera - The camera it is seen through
 * @param {THREE.Scene} scene - The scene
 * @param {function(THREE.Object3D): boolean} filterMesh - What may be picked, as for `raycastHit`
 * @return {{meshes: THREE.Mesh[], drawing: boolean, view: object}} The surfaces drawn, whether
 *   it is a drawing, and the view
 */
function surfacesUnder(event, camera, scene, filterMesh) {
	const objects = getCachedIntersectableObjects(scene, filterMesh, `${scene.id || 'default'}_${filterMesh.toString().slice(0, 50)}`)
	const { left, top, width, height } = event.target.getBoundingClientRect()
	const pointer = new THREE.Vector2((event.clientX - left) / width * 2 - 1, 1 - (event.clientY - top) / height * 2)
	return {
		meshes: objects.filter((object) => object.isMesh && isDrawn(object)),
		drawing: objects.some(isDrawingLine),
		view: { camera, pointer, width, height },
	}
}

/**
 * The corner or edge of a surface, or the marked centre, that a click near it means
 * (surfaceSnap.js). Not on a drawing, whose lines are what is picked there.
 *
 * @param {MouseEvent} event - Mouse event over the canvas
 * @param {THREE.Camera} camera - The camera it is seen through
 * @param {THREE.Scene} scene - The scene
 * @param {object} options - Options
 * @param {function(THREE.Object3D): boolean} options.filterMesh - What may be picked, as for `raycastHit`
 * @param {boolean} [options.touch] - Whether a finger made the click
 * @param {THREE.Vector3[]} [options.centres] - Points marked over the model, reached as corners are
 * @return {?{point: THREE.Vector3, kind: 'corner'|'edge'|'centre'}} What it means; null when
 *   nothing is near
 */
export function snapToSurface(event, camera, scene, { filterMesh, touch = false, centres = [] }) {
	try {
		const { meshes, drawing, view } = surfacesUnder(event, camera, scene, filterMesh)
		return drawing ? null : snapOnSurfaces(meshes, view, { reach: touch ? TOUCH_REACH : MOUSE_REACH, centres })
	} catch (error) {
		logError('modelScaleUtils', 'Failed to find a corner or edge', error)
		return null
	}
}

/**
 * The round hole or shaft a click is on, by its rim when the click is near one, or else by its
 * wall; on a drawing, the circle or arc (roundFeature.js).
 *
 * @param {MouseEvent} event - Mouse click event
 * @param {THREE.Camera} camera - The camera it is seen through
 * @param {THREE.Scene} scene - The scene
 * @param {object} options - Options
 * @param {function(THREE.Object3D): boolean} options.filterMesh - What may be picked, as for `raycastHit`
 * @param {boolean} [options.touch] - Whether a finger made the click
 * @return {?THREE.Vector3[]} Three points on its circle, the first two opposite each other;
 *   null when nothing round is there
 */
export function roundAt(event, camera, scene, { filterMesh, touch = false }) {
	try {
		const { meshes, drawing, view } = surfacesUnder(event, camera, scene, filterMesh)
		const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld)
		if (camera.isOrthographicCamera) {
			// Seen from everywhere alike: from far away is the same
			eye.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2), camera.far * 1000)
		}
		const reach = (touch ? TOUCH_REACH : MOUSE_REACH).edge
		const [edge] = drawing ? [] : edgesUnder(meshes, view, reach)
		let round = edge && rimOf(edge)
		if (!round) {
			const hit = raycastHit(event, camera, scene, { filterMesh, ends: false })
			if (hit && isDrawingLine(hit.object)) {
				round = curveOf(hit)
			} else if (hit?.object.isMesh) {
				round = wallOf(hit, eye)
			}
		}
		if (!round && !drawing) {
			// After the wall, whose sides bend as much where it is cut into few
			round = softRimOf(edgesUnder(meshes, view, reach, { most: 3, bend: RIM_BEND }))
		}
		return round && pointsRound(round, eye)
	} catch (error) {
		logError('modelScaleUtils', 'Failed to find a round hole or shaft', error)
		return null
	}
}

/**
 * Perform raycasting to find which object a mouse click lands on
 *
 * @param {MouseEvent} event - Mouse click event
 * @param {THREE.Camera} camera - Camera for raycasting
 * @param {THREE.Scene} scene - Scene to raycast against
 * @param {object} options - See `raycastHit`
 * @return {THREE.Object3D|null} The nearest mesh the click lands on, or null
 */
export function raycastObject(event, camera, scene, options = {}) {
	return raycastHit(event, camera, scene, options)?.object ?? null
}
