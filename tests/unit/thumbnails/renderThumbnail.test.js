import * as THREE from 'three'
import { renderThumbnail, EmptyModelError } from '../../../src/thumbnails/renderThumbnail.js'
import { THUMBNAIL_LIGHTS } from '../../../src/config/lightingPresets.js'
import { attachSpark } from '../../../src/splats/sparkHost.js'

jest.mock('../../../src/splats/sparkHost.js', () => ({ attachSpark: jest.fn() }))

const mockRenderers = []
const mockRoom = { isTexture: true }
const mockRoomGone = jest.fn()

jest.mock('../../../src/utils/metalReflections.js', () => ({
	createMetalReflections: jest.fn(() => ({
		apply: (object3D) => {
			const { material } = object3D
			const before = material?.envMap
			if (material) material.envMap = mockRoom
			return () => { if (material) material.envMap = before }
		},
		dispose: mockRoomGone,
	})),
}))

jest.mock('three', () => {
	const actual = jest.requireActual('three')
	return {
		...actual,
		WebGLRenderer: jest.fn().mockImplementation((params) => {
			const renderer = {
				params,
				setClearColor: jest.fn(),
				setPixelRatio: jest.fn(),
				setSize: jest.fn(),
				// Snapshot the children: the scene is emptied once the render is over
				render: jest.fn((scene) => { renderer.renderedChildren = scene.children.slice() }),
				dispose: jest.fn(),
				forceContextLoss: jest.fn(),
			}
			mockRenderers.push(renderer)
			return renderer
		}),
	}
})

const PNG = { type: 'image/png', size: 4 }

function domCanvas() {
	return { toBlob: jest.fn((cb, type) => cb(type === 'image/png' ? PNG : null)) }
}

function offscreenCanvas() {
	return { convertToBlob: jest.fn(async () => PNG) }
}

function cube() {
	const material = new THREE.MeshStandardMaterial({ color: 0x336699 })
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material)
	mesh.position.set(5, -3, 1)
	return mesh
}

describe('renderThumbnail', () => {
	beforeEach(() => {
		mockRenderers.length = 0
		THREE.WebGLRenderer.mockClear()
	})

	it('creates a transparent, antialiased renderer on the given canvas', async () => {
		const canvas = domCanvas()

		await renderThumbnail(cube(), { canvas })

		const [renderer] = mockRenderers
		expect(renderer.params).toEqual({
			canvas, alpha: true, preserveDrawingBuffer: true, antialias: true,
		})
		expect(renderer.setClearColor).toHaveBeenCalledWith(0x000000, 0)
		expect(renderer.setSize).toHaveBeenCalledWith(512, 512, false)
	})

	it('honours a custom size', async () => {
		await renderThumbnail(cube(), { canvas: domCanvas(), size: 128 })

		expect(mockRenderers[0].setSize).toHaveBeenCalledWith(128, 128, false)
	})

	it('encodes a PNG through toBlob on an HTMLCanvasElement', async () => {
		const canvas = domCanvas()

		const blob = await renderThumbnail(cube(), { canvas })

		expect(blob).toBe(PNG)
		expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png')
	})

	it('encodes a PNG through convertToBlob on an OffscreenCanvas', async () => {
		const canvas = offscreenCanvas()

		const blob = await renderThumbnail(cube(), { canvas })

		expect(blob).toBe(PNG)
		expect(canvas.convertToBlob).toHaveBeenCalledWith({ type: 'image/png' })
	})

	it('rejects when toBlob yields nothing', async () => {
		const canvas = { toBlob: (cb) => cb(null) }

		await expect(renderThumbnail(cube(), { canvas })).rejects.toThrow('PNG')
		expect(mockRenderers[0].dispose).toHaveBeenCalled()
	})

	it('renders with the viewer camera and the same lights for all, strong enough to show a surface in its own colour', async () => {
		await renderThumbnail(cube(), { canvas: domCanvas() })

		const camera = mockRenderers[0].render.mock.calls[0][1]
		const children = mockRenderers[0].renderedChildren
		expect(camera.fov).toBe(75)
		expect(camera.aspect).toBe(1)
		const { ambient: { intensity }, directional: main, point: back } = THUMBNAIL_LIGHTS
		expect([intensity, main, back.intensity]).toEqual([2, { intensity: 1, x: 10, y: 10, z: 5 }, 0.5])
		const ambient = children.find(c => c.isAmbientLight)
		const directional = children.find(c => c.isDirectionalLight)
		const point = children.find(c => c.isPointLight)
		expect(ambient.intensity).toBe(intensity * Math.PI)
		expect(directional.intensity).toBe(main.intensity * Math.PI)
		expect(directional.position.toArray()).toEqual([main.x, main.y, main.z])
		expect(point.intensity).toBe(back.intensity * Math.PI)
	})

	it('uses a custom field of view', async () => {
		await renderThumbnail(cube(), { canvas: domCanvas(), fovDegrees: 40 })

		expect(mockRenderers[0].render.mock.calls[0][1].fov).toBe(40)
	})

	it('looks at the model centre from the fitted position', async () => {
		await renderThumbnail(cube(), { canvas: domCanvas() })

		const camera = mockRenderers[0].render.mock.calls[0][1]
		const d = 2 / Math.sin(37.5 * Math.PI / 180) * 0.75
		expect(camera.position.x).toBeCloseTo(5 + 0.5 * d, 5)
		expect(camera.position.y).toBeCloseTo(-3 + 0.5 * d, 5)
		expect(camera.position.z).toBeCloseTo(1 + d, 5)
		expect(camera.near).toBeLessThan(d)
		expect(camera.far).toBeGreaterThan(d * 2)
	})

	it('disposes the renderer and drops the lights on success', async () => {
		await renderThumbnail(cube(), { canvas: domCanvas() })

		const [renderer] = mockRenderers
		expect(renderer.dispose).toHaveBeenCalledTimes(1)
		expect(renderer.forceContextLoss).toHaveBeenCalledTimes(1)
		const scene = renderer.render.mock.calls[0][0]
		expect(renderer.renderedChildren.some(c => c.isLight)).toBe(true)
		expect(scene.children).toEqual([])
	})

	it('rejects with EmptyModelError for an empty group and still disposes', async () => {
		await expect(renderThumbnail(new THREE.Group(), { canvas: domCanvas() }))
			.rejects.toBeInstanceOf(EmptyModelError)

		const [renderer] = mockRenderers
		expect(renderer.dispose).toHaveBeenCalledTimes(1)
		expect(renderer.forceContextLoss).toHaveBeenCalledTimes(1)
		expect(renderer.render).not.toHaveBeenCalled()
	})

	it('disposes the renderer when rendering throws', async () => {
		THREE.WebGLRenderer.mockImplementationOnce(() => {
			const renderer = {
				setClearColor: jest.fn(),
				setPixelRatio: jest.fn(),
				setSize: jest.fn(),
				render: jest.fn(() => { throw new Error('context lost') }),
				dispose: jest.fn(),
				forceContextLoss: jest.fn(),
			}
			mockRenderers.push(renderer)
			return renderer
		})

		await expect(renderThumbnail(cube(), { canvas: domCanvas() })).rejects.toThrow('context lost')

		expect(mockRenderers[0].dispose).toHaveBeenCalledTimes(1)
		expect(mockRenderers[0].forceContextLoss).toHaveBeenCalledTimes(1)
	})

	it('leaves the model transforms, material and parent untouched', async () => {
		const model = cube()
		const parent = new THREE.Group()
		parent.add(model)
		const material = model.material
		const colour = material.color.getHex()
		const before = model.position.toArray()
		const emissive = material.emissive.getHex()

		await renderThumbnail(model, { canvas: domCanvas() })

		expect(model.material).toBe(material)
		expect(material.color.getHex()).toBe(colour)
		expect(material.emissive.getHex()).toBe(emissive)
		expect(model.position.toArray()).toEqual(before)
		expect(model.parent).toBe(parent)
		expect(parent.children).toEqual([model])
	})

	it('puts an unparented model back with no parent', async () => {
		const model = cube()

		await renderThumbnail(model, { canvas: domCanvas() })

		expect(model.parent).toBeNull()
	})

	it('restores the original parent even when rendering fails', async () => {
		const model = cube()
		const parent = new THREE.Group()
		parent.add(model)
		THREE.WebGLRenderer.mockImplementationOnce(() => ({
			setClearColor() {},
			setPixelRatio() {},
			setSize() {},
			render() { throw new Error('boom') },
			dispose() {},
			forceContextLoss() {},
		}))

		await expect(renderThumbnail(model, { canvas: domCanvas() })).rejects.toThrow('boom')

		expect(model.parent).toBe(parent)
	})

	it('puts the model back under its parent before the asynchronous encode finishes', async () => {
		const model = cube()
		const parent = new THREE.Group()
		parent.add(model)
		let finishEncode
		const canvas = {
			convertToBlob: jest.fn(() => new Promise((resolve) => {
				finishEncode = () => resolve(PNG)
			})),
		}

		const pending = renderThumbnail(model, { canvas })
		// The encode has been requested synchronously after the render; it is not done yet
		await Promise.resolve()
		expect(canvas.convertToBlob).toHaveBeenCalledTimes(1)
		expect(model.parent).toBe(parent)
		expect(parent.children).toEqual([model])
		expect(mockRenderers[0].dispose).not.toHaveBeenCalled()

		finishEncode()
		await expect(pending).resolves.toBe(PNG)
		expect(mockRenderers[0].dispose).toHaveBeenCalledTimes(1)
		expect(model.parent).toBe(parent)
		expect(parent.children).toEqual([model])
	})

	it('returns the model to its original index and leaves siblings alone', async () => {
		const before = new THREE.Object3D()
		const model = cube()
		const after = new THREE.Object3D()
		const last = new THREE.Object3D()
		const parent = new THREE.Group()
		parent.add(before, model, after, last)

		await renderThumbnail(model, { canvas: domCanvas() })

		expect(parent.children).toEqual([before, model, after, last])
		expect(before.parent).toBe(parent)
		expect(after.parent).toBe(parent)
		expect(last.parent).toBe(parent)
	})

	it('does not duplicate the model in its parent when setup throws before it moves', async () => {
		const before = new THREE.Object3D()
		const model = cube()
		const parent = new THREE.Group()
		parent.add(before, model)
		THREE.WebGLRenderer.mockImplementationOnce(() => {
			const renderer = {
				setClearColor() {},
				setPixelRatio() {},
				setSize() { throw new Error('no size') },
				render: jest.fn(),
				dispose: jest.fn(),
				forceContextLoss: jest.fn(),
			}
			mockRenderers.push(renderer)
			return renderer
		})

		await expect(renderThumbnail(model, { canvas: domCanvas() })).rejects.toThrow('no size')

		expect(parent.children).toEqual([before, model])
		expect(model.parent).toBe(parent)
		expect(mockRenderers[0].dispose).toHaveBeenCalledTimes(1)
	})

	it('does not touch document or window', async () => {
		const documentSpy = jest.spyOn(document, 'createElement')

		await renderThumbnail(cube(), { canvas: offscreenCanvas() })

		expect(documentSpy).not.toHaveBeenCalled()
		documentSpy.mockRestore()
	})
})

// A splat is drawn in the order of a sort Spark runs for the camera: the thumbnail is drawn
// once that sort has finished, by a SparkRenderer of the thumbnail's own renderer
test('a splat is drawn after its sort, and Spark is let go after', async () => {
	const order = []
	let finish
	const host = {
		prepare: jest.fn(() => new Promise((resolve) => { order.push('prepare'); finish = resolve })),
		dispose: jest.fn(() => order.push('dispose')),
	}
	attachSpark.mockResolvedValue(host)
	const root = cube()
	root.userData.tdvSplat = { count: 1000 }

	const rendering = renderThumbnail(root, { canvas: offscreenCanvas() })
	await new Promise((resolve) => setTimeout(resolve, 0))
	const renderer = mockRenderers.at(-1)
	renderer.render.mockImplementation(() => order.push('render'))
	expect(attachSpark).toHaveBeenCalledWith(expect.any(THREE.Scene), renderer)
	expect(renderer.render).not.toHaveBeenCalled()

	finish()
	await rendering
	expect(order).toEqual(['prepare', 'render', 'dispose'])
	expect(host.prepare.mock.calls[0][0]).toBeInstanceOf(THREE.PerspectiveCamera)
})

test('a mesh never asks for Spark', async () => {
	attachSpark.mockClear()

	await renderThumbnail(cube(), { canvas: offscreenCanvas() })

	expect(attachSpark).not.toHaveBeenCalled()
})

test('metals have a room to reflect while the model is drawn, and the viewer\'s again after', async () => {
	const viewerRoom = { isTexture: true }
	const model = cube()
	model.material.envMap = viewerRoom
	let drawnWith = null
	THREE.WebGLRenderer.mockImplementationOnce(() => {
		const renderer = {
			setClearColor: jest.fn(), setPixelRatio: jest.fn(), setSize: jest.fn(), dispose: jest.fn(), forceContextLoss: jest.fn(),
			render: jest.fn(() => { drawnWith = model.material.envMap }),
		}
		mockRenderers.push(renderer)
		return renderer
	})

	await renderThumbnail(model, { canvas: offscreenCanvas() })

	expect(drawnWith).toBe(mockRoom)
	expect(model.material.envMap).toBe(viewerRoom)
	expect(mockRoomGone).toHaveBeenCalled()
})

test('draws a drawing in its order: a fill once, and what is on it nine times, for wider lines', async () => {
	const fill = (order) => {
		const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial())
		mesh.renderOrder = order
		mesh.userData.tdvFill = true
		return mesh
	}
	const line = new THREE.LineSegments(new THREE.PlaneGeometry(2, 2), new THREE.LineBasicMaterial())
	line.renderOrder = 3
	line.layers.mask = 5
	const drawing = new THREE.Group().add(fill(5), line, fill(1))
	drawing.userData.tdvDrawing = { flat: true }
	const turns = []
	THREE.WebGLRenderer.mockImplementationOnce(() => ({
		setClearColor() {}, setPixelRatio() {}, setSize() {}, clear() {}, dispose() {}, forceContextLoss() {},
		render: (scene, camera) => scene.traverse((object) => { if (object.geometry && object.layers.test(camera.layers)) turns.push(object.renderOrder) }),
	}))

	await renderThumbnail(drawing, { canvas: domCanvas() })

	expect(turns).toEqual([1, ...Array(9).fill(3), 5])
	expect(line.layers.mask).toBe(5)
})
