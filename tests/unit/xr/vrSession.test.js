/**
 * @jest-environment jsdom
 *
 * What someone in VR sees of the model, frame by frame, with stand-ins for the headset, its
 * controllers and three.js's renderer: the model in front of them at its size, where the
 * sticks take them, the way out, and a viewer left as it was. `useWebXR.test.js` covers
 * starting and ending; `tests/playwright/vr.spec.ts` runs three.js's own WebXR code.
 */
import * as THREE from 'three'
import { startVrSession } from '../../../src/xr/vrSession.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

let written

beforeEach(() => {
	written = []
	// jsdom draws nothing: what is written on the sign is kept instead
	jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
		measureText: (text) => ({ width: text.length * 20 }),
		fillRect: () => {},
		fillText: (text) => written.push(text),
	}))
})

afterEach(() => jest.restoreAllMocks())

/** A controller with a stick and B or Y. */
function controller(handedness, x = 0, y = 0) {
	return { handedness, gamepad: { mapping: 'xr-standard', axes: [0, 0, x, y], buttons: Array.from({ length: 6 }, () => ({ pressed: false })) } }
}

/** A headset's pose, as `XRFrame.getViewerPose` gives it. */
function poseAt(x, y, z, yaw = 0) {
  return {
	transform: { matrix: new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z).toArray() },
}
}

/**
 * The viewer with a model open, and VR started from it.
 *
 * @param {object} [options] - What is open
 * @param {number} [options.side] - The side of the cube, in scene units
 * @param {number} [options.millimetresPerUnit] - Millimetres a scene unit is
 * @param {number} [options.gridSize] - How wide the viewer's grid is, in scene units
 * @return {Promise<object>} The viewer's parts, and `tick` to run a frame of the headset
 */
async function enterVR({ side = 100, millimetresPerUnit = 1, gridSize = 10 } = {}) {
	const scene = new THREE.Scene()
	const cube = (size) => {
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size))
		mesh.position.set(30, size / 2, -20)
		scene.add(mesh)
		return mesh
	}
	const open = { model: cube(side), millimetresPerUnit }
	const guides = [new THREE.GridHelper(gridSize, 10), new THREE.AxesHelper(5)]
	scene.add(...guides)
	const camera = new THREE.PerspectiveCamera(45, 1.5, 1.23, 12300)
	camera.position.set(80, 60, 70)

	const sessionListeners = []
	const session = {
		inputSources: [],
		visibilityState: 'visible',
		addEventListener: (type, fn) => sessionListeners.push(fn),
		removeEventListener: () => {},
		end: jest.fn(async () => {
			renderer.xr.isPresenting = false
			renderer.xr.dispatchEvent({ type: 'sessionend' })
		}),
	}
	const eyes = Object.assign(new THREE.ArrayCamera(), { cameras: [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()] })
	const space = new EventTarget()
	const renderer = {
		xr: Object.assign(new THREE.EventDispatcher(), {
			isPresenting: false,
			setReferenceSpaceType: () => {},
			getReferenceSpace: () => space,
			getCamera: () => eyes,
			setSession: async () => {
				renderer.xr.isPresenting = true
			},
		}),
		setAnimationLoop: (fn) => {
			renderer.loop = fn
		},
	}
	const viewer = { scene, open, camera, session, space, eyes, cube, guides, onEnd: jest.fn(), drawn: null, draws: 0, time: 1000 }

	/** What the viewer draws in a frame, as big as it looks to someone whose eyes are 64 mm apart. */
	const frame = () => {
		viewer.draws++
		const seen = eyes.cameras.map((eye) => new THREE.Vector3().setFromMatrixPosition(eye.matrix))
		const metres = 0.064 / seen[0].distanceTo(seen[1])
		const toMetres = new THREE.Matrix4().makeScale(metres, metres, metres)
		const inverse = eyes.cameras[0].matrix.clone().invert()
		scene.updateMatrixWorld(true)
		viewer.drawn = {
			box: open.model && new THREE.Box3().setFromObject(open.model).applyMatrix4(inverse.premultiply(toMetres)),
			eyes: seen,
			near: camera.near,
			far: camera.far,
			guides: guides.map((guide) => guide.visible),
		}
	}
	/** Run a frame of the headset, 10 ms after the last, with the head at this pose. */
	viewer.tick = (pose = poseAt(0, 1.6, 0)) => {
		viewer.time += 10
		if (pose) {
			// As three.js's WebXRManager: the eyes are set from the pose, in metres, before the loop
			eyes.cameras.forEach((eye, i) => {
				eye.matrix.fromArray(pose.transform.matrix).multiply(new THREE.Matrix4().makeTranslation(i ? 0.032 : -0.032, 0, 0))
				eye.projectionMatrix.makePerspective(-0.05, 0.05, 0.05, -0.05, 0.05, 100)
			})
			eyes.matrix.copy(eyes.cameras[0].matrix)
		}
		renderer.loop?.(viewer.time, { session, getViewerPose: () => pose })
	}
	viewer.sign = () => scene.getObjectByName('vr-sign')
	viewer.started = await startVrSession({
		renderer,
		xr: { requestSession: async () => session },
		frame,
		camera,
		view: { scene, model: () => open.model, millimetresPerUnit: () => open.millimetresPerUnit, guides: () => [...guides, null] },
		onEnd: viewer.onEnd,
	})
	return viewer
}

const middle = (box) => box.getCenter(new THREE.Vector3())
const longest = (box) => Math.max(...box.getSize(new THREE.Vector3()).toArray())

describe('the model in VR', () => {
	it('is in front of the person at its real size, not a thousand times it round them', async () => {
		const viewer = await enterVR({ side: 100, millimetresPerUnit: 1 })
		viewer.tick()

		expect(longest(viewer.drawn.box)).toBeCloseTo(0.1, 6)
		expect(middle(viewer.drawn.box).z).toBeCloseTo(-0.7, 6)
		expect(viewer.drawn.box.min.y).toBeCloseTo(0.9 - 1.6, 6)
	})

	it('leaves the scene as it is, for the tools that work in it on every frame', async () => {
		const viewer = await enterVR()
		viewer.tick()

		expect(viewer.scene.matrixWorld.equals(new THREE.Matrix4())).toBe(true)
		expect(viewer.open.model.position.toArray()).toEqual([30, 50, -20])
	})

	it('is seen with two eyes as far apart as theirs, in the scene\'s units', async () => {
		const viewer = await enterVR()
		viewer.tick()
		expect(viewer.drawn.eyes[0].distanceTo(viewer.drawn.eyes[1])).toBeCloseTo(64, 6)
		// three.js culls by the first of them
		expect(viewer.eyes.matrix.equals(viewer.eyes.cameras[0].matrix)).toBe(true)
	})

	it('is drawn from close by to far off, in metres, and the camera\'s own range is only lent for the frame', async () => {
		const viewer = await enterVR()
		viewer.tick()
		expect([viewer.drawn.near, viewer.drawn.far]).toEqual([0.05, 100])
		expect([viewer.camera.near, viewer.camera.far]).toEqual([1.23, 12300])
	})

	it('stays where it is as the head moves, and when the headset loses where it is', async () => {
		const viewer = await enterVR()
		viewer.tick()
		viewer.tick(poseAt(0, 1.6, -0.2))
		expect(middle(viewer.drawn.box).z).toBeCloseTo(-0.5, 6)
		viewer.tick(null)
		expect(middle(viewer.drawn.box).z).toBeCloseTo(-0.5, 6)
		expect(viewer.drawn.near).toBe(0.05)
	})

	it('is in front of the person again after they recentre the headset', async () => {
		const viewer = await enterVR()
		viewer.tick()
		viewer.space.dispatchEvent(new Event('reset'))
		viewer.tick(poseAt(1, 1.6, 2, 2))
		expect(middle(viewer.drawn.box).x).toBeCloseTo(0.032, 6)
		expect(middle(viewer.drawn.box).z).toBeCloseTo(-0.7, 6)
	})

	it('is in front of the person again once they have the headset on, and not each time after', async () => {
		const viewer = await enterVR()
		// VR was started with the mouse, the headset still on the desk
		viewer.session.visibilityState = 'visible-blurred'
		viewer.tick(poseAt(0.6, 0.75, -0.8, 2))
		viewer.session.visibilityState = 'visible'
		viewer.tick(poseAt(0, 1.6, 0.5))
		expect(middle(viewer.drawn.box).x).toBeCloseTo(0.032, 6)
		expect(middle(viewer.drawn.box).z).toBeCloseTo(-0.7, 6)

		// The headset's menu, opened and closed
		viewer.session.visibilityState = 'visible-blurred'
		viewer.tick(poseAt(0, 1.6, 0.5))
		viewer.session.visibilityState = 'visible'
		viewer.tick(poseAt(0, 1.6, 0.3))
		expect(middle(viewer.drawn.box).z).toBeCloseTo(-0.5, 6)
	})

	it('is placed once it is in, when VR starts while it loads', async () => {
		const viewer = await enterVR()
		const { model } = viewer.open
		viewer.open.model = null
		viewer.tick()
		expect(viewer.draws).toBe(1)
		expect(viewer.sign()).toBeUndefined()

		viewer.open.model = model
		viewer.tick(poseAt(1, 1.6, 0, 1))
		expect(middle(viewer.drawn.box).z).toBeCloseTo(-0.7, 6)
		expect(viewer.sign()).toBeDefined()
	})

	it('is measured again when another file is opened', async () => {
		const viewer = await enterVR()
		viewer.tick()
		viewer.scene.remove(viewer.open.model)
		viewer.open.model = viewer.cube(2)
		viewer.open.millimetresPerUnit = 1000
		viewer.tick()
		expect(longest(viewer.drawn.box)).toBeCloseTo(2, 6)
		expect(viewer.drawn.box.max.z).toBeCloseTo(-1.5, 6)
	})
})

describe('the grid and the axes in VR', () => {
	it('are not drawn round someone at table height, and are the viewer\'s own between frames', async () => {
		// A 10 cm mug in metres: the grid is 10 m wide, the axes 5 m long
		const viewer = await enterVR({ side: 0.1, millimetresPerUnit: 1000 })
		viewer.guides[1].visible = false
		viewer.tick()
		expect(viewer.drawn.guides).toEqual([false, false])
		expect(viewer.guides.map((guide) => guide.visible)).toEqual([true, false])
	})

	it('are drawn on the table when they end short of the person', async () => {
		const viewer = await enterVR({ side: 100, millimetresPerUnit: 1, gridSize: 150 })
		viewer.tick()
		expect(viewer.drawn.guides).toEqual([true, true])
	})

	it('are judged at the scale the model is shown at', async () => {
		// 4 mm at 100:1, on a grid of 10 mm and one of 20 mm: 1 m and 2 m wide
		const near = await enterVR({ side: 4, gridSize: 20 })
		near.tick()
		expect(near.drawn.guides).toEqual([false, true])
		const short = await enterVR({ side: 4, gridSize: 10 })
		short.tick()
		expect(short.drawn.guides).toEqual([true, true])
	})

	it('are the floor under a larger model', async () => {
		const viewer = await enterVR({ side: 1, millimetresPerUnit: 1000 })
		viewer.tick()
		expect(viewer.drawn.guides).toEqual([true, true])
	})
})

describe('the controllers in VR', () => {
	it('walk with the left stick, at a walk', async () => {
		const viewer = await enterVR({ side: 1, millimetresPerUnit: 1000 })
		viewer.session.inputSources = [controller('left'), controller('right')]
		viewer.tick()
		const before = middle(viewer.drawn.box)
		viewer.session.inputSources[0].gamepad.axes[3] = -1
		for (let i = 0; i < 50; i++) { viewer.tick() }

		// Half a second
		expect(middle(viewer.drawn.box).z - before.z).toBeCloseTo(0.75, 6)
		expect(middle(viewer.drawn.box).y).toBeCloseTo(before.y, 6)
	})

	it('turn with the right stick, 30 degrees a push', async () => {
		const viewer = await enterVR({ side: 1, millimetresPerUnit: 1000 })
		viewer.session.inputSources = [controller('left'), controller('right')]
		viewer.tick()
		viewer.session.inputSources[1].gamepad.axes[2] = 1
		for (let i = 0; i < 20; i++) { viewer.tick() }

		// What was ahead is now 30 degrees to the left, seen from between the eyes
		const { x, z } = middle(viewer.drawn.box)
		expect(Math.atan2(-(x - 0.032), -z)).toBeCloseTo(Math.PI / 6, 6)
	})

	it('leave with B or Y, and the page is as it was', async () => {
		const viewer = await enterVR()
		const children = [...viewer.scene.children]
		viewer.session.inputSources = [controller('left'), controller('right')]
		viewer.tick()
		viewer.session.inputSources[1].gamepad.buttons[5].pressed = true
		viewer.tick()

		expect(viewer.session.end).toHaveBeenCalledTimes(1)
		expect(viewer.onEnd).toHaveBeenCalledTimes(1)
		expect(viewer.scene.children).toEqual(children)
		expect(viewer.camera.position.toArray()).toEqual([80, 60, 70])
		expect([viewer.camera.near, viewer.camera.far]).toEqual([1.23, 12300])
	})
})

describe('the sign in VR', () => {
	it('says how big the model is shown, and only what the controllers in hand can do', async () => {
		const viewer = await enterVR()
		viewer.tick()
		expect(written).toEqual(['Shown at its real size.'])

		written = []
		viewer.session.inputSources = [controller('left'), controller('right')]
		viewer.tick()
		viewer.tick()
		expect(written).toEqual(['Shown at its real size.', 'Left stick: move. Right stick: turn.', 'Press B or Y to leave VR.'])
		expect(viewer.scene.children.filter((child) => child.name === 'vr-sign')).toHaveLength(1)

		written = []
		viewer.session.inputSources = [controller('right')]
		viewer.tick()
		expect(written).toContain('Stick: move and turn.')
	})

	it('says the scale of a model too small to look at', async () => {
		const viewer = await enterVR({ side: 4 })
		viewer.tick()
		expect(longest(viewer.drawn.box)).toBeCloseTo(0.4, 6)
		expect(written.join(' ')).toBe('Not shown at its real size: the scale is 100:1.')
	})
})
