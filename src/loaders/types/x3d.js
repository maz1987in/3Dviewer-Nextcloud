import { BaseLoader, requestedFileNames } from '../BaseLoader.js'
import { GEOMETRY_NODES, numbersOf, readGeometry } from '../x3dGeometry.js'
import { noGeometry, unreadable } from '../../utils/error-handler.js'
import { decodeTextFromBuffer } from '../../utils/fileHelpers.js'
import { logger } from '../../utils/logger.js'

// Nodes a file's copies (`USE`) may add up to. Copies of copies multiply, so a file of a few
// lines could ask for billions
const MAX_COPIED_NODES = 100000

/**
 * X3D loader class — parses X3D/XML files into Three.js geometry
 */
class X3dLoader extends BaseLoader {

	constructor() {
		super('X3DLoader', ['x3d'])
	}

	/**
	 * Load X3D model
	 * @param {ArrayBuffer} arrayBuffer - File data
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadModel(arrayBuffer, context) {
		const { THREE, additionalFiles = [] } = context

		const text = decodeTextFromBuffer(arrayBuffer)
		const parser = new DOMParser()
		const doc = parser.parseFromString(text, 'application/xml')

		const parseError = doc.querySelector('parsererror')
		if (parseError) {
			throw unreadable('X3D', 'Invalid X3D file: XML parsing failed')
		}

		const sceneEl = doc.querySelector('Scene')
		if (!sceneEl) {
			throw noGeometry('X3D', 'No Scene element found in X3D file')
		}

		// Pre-convert texture files to data URIs (CSP-safe)
		const dataUriMap = new Map()
		for (const file of additionalFiles) {
			const fileName = file.name.split(/[/\\]/).pop().toLowerCase()
			if (/\.(jpg|jpeg|png|gif|bmp|webp)$/i.test(fileName)) {
				try {
					const dataUri = await new Promise((resolve, reject) => {
						const reader = new FileReader()
						reader.onload = () => resolve(reader.result)
						reader.onerror = reject
						reader.readAsDataURL(file)
					})
					dataUriMap.set(fileName, dataUri)
				} catch (e) {
					logger.warn('X3DLoader', 'Failed to convert texture to data URI', { fileName })
				}
			}
		}

		const file = {
			uses: this.findCopied(sceneEl),
			// Nodes read inside a copy, and how many copies deep the reading is
			copied: 0,
			copying: 0,
			// The nodes from the Scene to the one being read
			path: [],
			// What was made of a node, for its copies to share
			made: new Map(),
		}

		const rootGroup = new THREE.Group()
		this.parseChildren(sceneEl, rootGroup, THREE, dataUriMap, file)

		// Infinite, or no number at all, where the file's own numbers are
		const { min, max } = new THREE.Box3().setFromObject(rootGroup)
		if (![...min.toArray(), ...max.toArray()].every(Number.isFinite)) {
			throw noGeometry('X3D', 'No geometry found in X3D file')
		}

		// X3D uses Y-up by default (same as Three.js), no rotation needed

		logger.info('X3DLoader', 'X3D model loaded', { children: rootGroup.children.length })
		return this.processModel(rootGroup, context)
	}

	/**
	 * What each copy in the scene, a node with a `USE`, is a copy of: the last node before it
	 * with that `DEF`.
	 *
	 * @param {Element} sceneEl - The Scene
	 * @return {Map<Element, Element>} The nodes with a DEF, by their copies
	 */
	findCopied(sceneEl) {
		const named = new Map()
		const uses = new Map()
		const visit = (el) => {
			const use = el.getAttribute('USE')
			if (use && named.has(use)) {
				uses.set(el, named.get(use))
			}
			if (el.getAttribute('DEF')) {
				named.set(el.getAttribute('DEF'), el)
			}
			for (const child of el.children) {
				visit(child)
			}
		}
		visit(sceneEl)
		return uses
	}

	/**
	 * Recursively parse child elements
	 *
	 * @param {Element} el - The node they are in
	 * @param {THREE.Object3D} parent - What they are added to
	 * @param {object} THREE - Three.js library instance
	 * @param {Map<string, string>} dataUriMap - Companion images by lowercased name
	 * @param {object} file - The file's copies, and what was made of its nodes
	 */
	parseChildren(el, parent, THREE, dataUriMap, file) {
		if (file.path.includes(el)) {
			// A node that holds a copy of itself
			return
		}
		file.path.push(el)
		for (const listed of el.children) {
			const child = file.uses.get(listed) ?? listed
			const tag = child.tagName
			if (child !== listed) {
				file.copying++
			}
			if (file.copying && ++file.copied > MAX_COPIED_NODES) {
				throw unreadable('X3D', `The copies in this X3D file add up to more than ${MAX_COPIED_NODES} nodes`)
			}

			if (tag === 'Transform' || tag === 'Group') {
				const group = new THREE.Group()
				if (child.getAttribute('DEF')) {
					group.name = child.getAttribute('DEF')
				}

				const inside = tag === 'Transform' ? this.applyTransform(child, group, THREE) : group

				this.parseChildren(child, inside, THREE, dataUriMap, file)

				if (inside.children.length > 0) {
					parent.add(group)
				}
			} else if (tag === 'Shape') {
				const mesh = this.parseShape(child, THREE, dataUriMap, file)
				if (mesh) {
					parent.add(mesh)
				}
			} else {
				// Recurse into other container elements
				this.parseChildren(child, parent, THREE, dataUriMap, file)
			}

			if (child !== listed) {
				file.copying--
			}
		}
		file.path.pop()
	}

	/**
	 * Apply X3D Transform attributes to a Three.js group
	 * @param {Element} el - The Transform
	 * @param {THREE.Group} group - Its group
	 * @param {object} THREE - Three.js library instance
	 * @return {THREE.Group} What the Transform's children go in: the group, or one in it
	 */
	applyTransform(el, group, THREE) {
		const vector = (name, otherwise) => new THREE.Vector3(...(this.parseVec3(el.getAttribute(name)) ?? otherwise))
		const turn = (name) => {
			// X3D rotation is axis-angle: (x, y, z, angle)
			const [x, y, z, angle] = this.parseVec4(el.getAttribute(name)) ?? [0, 0, 1, 0]
			return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z).normalize(), angle)
		}
		const center = vector('center', [0, 0, 0])
		group.scale.copy(vector('scale', [1, 1, 1]))
		group.quaternion.copy(turn('rotation'))
		group.position.copy(vector('translation', [0, 0, 0])).add(center)

		// Stretched along axes of its own: turned to them, stretched, and turned back
		const along = turn('scaleOrientation')
		const { x, y, z } = group.scale
		if ((x === y && y === z) || along.angleTo(new THREE.Quaternion()) === 0) {
			// It turns and grows about its centre
			group.position.sub(center.multiply(group.scale).applyQuaternion(group.quaternion))
			return group
		}
		group.quaternion.multiply(along)
		const inside = new THREE.Group()
		inside.quaternion.copy(along).invert()
		inside.position.copy(center).negate().applyQuaternion(inside.quaternion)
		group.add(inside)
		return inside
	}

	/**
	 * The first node of some names inside another, in the file's order.
	 *
	 * @param {Element} el - The node to look in
	 * @param {string[]} names - What it may be
	 * @param {object} file - The file's copies
	 * @return {?Element} The node, or for a copy what it is a copy of
	 */
	find(el, names, file) {
		for (const child of el.children) {
			const found = names.includes(child.tagName)
				? file.uses.get(child) ?? child
				: this.find(child, names, file)
			if (found) {
				return found
			}
		}
		return null
	}

	/**
	 * What a node makes, made once and shared by its copies.
	 *
	 * @param {object} file - The file's copies
	 * @param {Element} el - The node
	 * @param {string} kind - What is made of it, as a node may make more than one thing
	 * @param {function(): object} make - Makes it
	 * @return {object} It
	 */
	once(file, el, kind, make) {
		const made = file.made.get(el) ?? {}
		file.made.set(el, made)
		if (!(kind in made)) {
			made[kind] = make()
		}
		return made[kind]
	}

	/**
	 * Parse a Shape element into a Three.js mesh
	 *
	 * @param {Element} shapeEl - The Shape
	 * @param {object} THREE - Three.js library instance
	 * @param {Map<string, string>} dataUriMap - Companion images by lowercased name
	 * @param {object} file - The file's copies, and what was made of its nodes
	 * @return {?THREE.Mesh} The mesh, or null for a Shape without triangles
	 */
	parseShape(shapeEl, THREE, dataUriMap, file) {
		const geometryEl = this.find(shapeEl, GEOMETRY_NODES, file)
		if (!geometryEl) {
			return null
		}

		const geometry = this.once(file, geometryEl, 'geometry', () => readGeometry(geometryEl, (el, names) => this.find(el, names, file)))
		if (!geometry) {
			return null
		}

		const appearance = this.find(shapeEl, ['Appearance'], file)
		const coloured = !!geometry.attributes.color
		const material = this.once(file, appearance ?? shapeEl, coloured ? 'coloured' : 'plain', () => {
			const made = this.parseMaterial(appearance, THREE, dataUriMap, file)
			if (coloured) {
				// In place of the material's own colour, as X3D has it
				made.vertexColors = true
				made.color.setRGB(1, 1, 1)
			}
			return made
		})
		return new THREE.Mesh(geometry, material)
	}

	/**
	 * Parse Appearance/Material into a Three.js material
	 *
	 * @param {?Element} appearance - The Appearance, if the Shape has one
	 * @param {object} THREE - Three.js library instance
	 * @param {Map<string, string>} dataUriMap - Companion images by lowercased name
	 * @param {object} file - The file's copies, and what was made of its nodes
	 * @return {THREE.Material} The material
	 */
	parseMaterial(appearance, THREE, dataUriMap, file) {
		if (!appearance) {
			return new THREE.MeshPhongMaterial({ color: 0xcccccc, side: THREE.DoubleSide })
		}

		const matEl = this.find(appearance, ['Material'], file)
		const props = { side: THREE.DoubleSide }

		if (matEl) {
			for (const [name, prop] of [['diffuseColor', 'color'], ['specularColor', 'specular'], ['emissiveColor', 'emissive']]) {
				const colour = this.parseVec3(matEl.getAttribute(name))
				if (colour) {
					props[prop] = new THREE.Color().setRGB(...colour, THREE.SRGBColorSpace)
				}
			}

			const shininess = parseFloat(matEl.getAttribute('shininess'))
			if (!isNaN(shininess)) {
				props.shininess = shininess * 128
			}

			const transparency = parseFloat(matEl.getAttribute('transparency'))
			if (!isNaN(transparency) && transparency > 0.01) {
				props.transparent = true
				props.opacity = 1 - transparency
				props.depthWrite = false
			}
		}

		const texEl = this.find(appearance, ['ImageTexture'], file)
		const urlAttr = texEl?.getAttribute('url')
		const texture = urlAttr
			? this.once(file, texEl, 'texture', () => this.loadX3dTexture(urlAttr, THREE, dataUriMap))
			: null
		if (texture) {
			props.map = texture
			props.color = new THREE.Color(1, 1, 1)
		}

		return new THREE.MeshPhongMaterial(props)
	}

	/**
	 * Load texture from X3D ImageTexture url attribute
	 * @param urlAttr
	 * @param THREE
	 * @param dataUriMap
	 */
	loadX3dTexture(urlAttr, THREE, dataUriMap) {
		// X3D url can be: '"path1" "path2" "path3"'
		const urls = urlAttr.match(/"([^"]+)"/g)
		if (!urls) return null

		for (let url of urls) {
			url = url.replace(/"/g, '').trim()
			// The bare name, raw or percent-decoded: a url may be a path on the author's
			// machine or a file: URL, and its companion was fetched by its decoded name
			const fileName = requestedFileNames(url).map(name => name.toLowerCase())
				.find(name => dataUriMap.has(name))

			const dataUri = fileName && dataUriMap.get(fileName)
			if (dataUri) {
				// Through three's loader rather than an <img> of our own: the thumbnail
				// worker has no Image, and decodes what TextureLoader asks for instead
				const texture = new THREE.TextureLoader().load(dataUri)
				texture.colorSpace = THREE.SRGBColorSpace

				logger.info('X3DLoader', 'Loaded texture', { fileName })
				return texture
			}
		}

		return null
	}

	/**
	 * Parse "x y z" string to [x,y,z]
	 *
	 * @param {?string} str - The attribute
	 * @return {?number[]} The numbers, or null when there are fewer
	 */
	parseVec3(str) {
		const parts = numbersOf(str)
		return parts.length >= 3 ? parts.slice(0, 3) : null
	}

	/**
	 * Parse "x y z w" string to [x,y,z,w]
	 *
	 * @param {?string} str - The attribute
	 * @return {?number[]} The numbers, or null when there are fewer
	 */
	parseVec4(str) {
		const parts = numbersOf(str)
		return parts.length >= 4 ? parts.slice(0, 4) : null
	}

}

export default X3dLoader
