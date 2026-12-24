/**
 * @jest-environment node
 */
/**
 * A scene that holds a splat gets a SparkRenderer of its own, beside the model rather than
 * in it, and a way to wait for the sort before drawing a frame it renders itself.
 */
import * as THREE from 'three'
import { SparkRenderer } from '@sparkjsdev/spark'
import { attachSpark } from '../../../src/splats/sparkHost.js'

jest.mock('@sparkjsdev/spark', () => {
	class SparkRenderer extends jest.requireActual('three').Mesh {

		static made = []

		constructor(options) {
			super()
			this.options = options
			this.updates = []
			this.disposed = false
			this.sorting = false
			this.sortDirty = false
			SparkRenderer.made.push(this)
		}

		update(args) {
			let finish
			const done = new Promise((resolve) => { finish = resolve })
			this.updates.push({ args, finish })
			return done
		}

		dispose() {
			this.disposed = true
		}

	}
	return { SparkRenderer }
})

beforeEach(() => {
	SparkRenderer.made = []
})

test('the SparkRenderer joins the scene, not the model', async () => {
	const scene = new THREE.Scene()
	const renderer = {}

	const host = await attachSpark(scene, renderer)

	expect(SparkRenderer.made).toHaveLength(1)
	expect(host.spark.parent).toBe(scene)
	expect(host.spark.options.renderer).toBe(renderer)
})

// What Spark holds on the graphics card, its sort with it, is gone with the context
test('a new SparkRenderer takes over when the browser gets its graphics back, until the splat goes', async () => {
	const scene = new THREE.Scene()
	const camera = new THREE.PerspectiveCamera()
	const domElement = new EventTarget()
	const host = await attachSpark(scene, { domElement })
	const [before] = SparkRenderer.made

	domElement.dispatchEvent(new Event('webglcontextrestored'))
	expect(SparkRenderer.made).toHaveLength(2)
	expect(before.disposed).toBe(true)
	expect(before.parent).toBeNull()
	expect(host.spark).toBe(SparkRenderer.made[1])
	expect(host.spark.parent).toBe(scene)
	expect(host.spark.name).toBe('tdv-spark')
	host.prepare(camera)
	expect(host.spark.updates).toHaveLength(1)

	host.dispose()
	expect(SparkRenderer.made[1].disposed).toBe(true)
	domElement.dispatchEvent(new Event('webglcontextrestored'))
	expect(SparkRenderer.made).toHaveLength(2)
})

test('prepare waits for the sort of that camera\'s view', async () => {
	const scene = new THREE.Scene()
	const camera = new THREE.PerspectiveCamera()
	const host = await attachSpark(scene, {})

	let done = false
	const preparing = host.prepare(camera).then(() => { done = true })
	await Promise.resolve()

	expect(host.spark.updates[0].args).toEqual({ scene, camera })
	expect(done).toBe(false)
	host.spark.updates[0].finish()
	await preparing
	expect(done).toBe(true)
})

// Spark's update returns at once while a sort is already running, and that sort is for the
// view it began with; a frame drawn on purpose waits for it and sorts again
test('prepare waits out a sort already running, then sorts for this view', async () => {
	const scene = new THREE.Scene()
	const camera = new THREE.PerspectiveCamera()
	const host = await attachSpark(scene, {})
	const spark = host.spark

	let done = false
	const preparing = host.prepare(camera).then(() => { done = true })
	await Promise.resolve()
	spark.sorting = true
	spark.updates[0].finish()
	await new Promise((resolve) => setTimeout(resolve, 60))
	expect(done).toBe(false)

	// The old sort ends with this view still to sort
	spark.sorting = false
	spark.sortDirty = true
	while (spark.updates.length < 2) {
		await new Promise((resolve) => setTimeout(resolve, 5))
	}
	expect(spark.updates[1].args).toEqual({ scene, camera })
	spark.sortDirty = false
	spark.updates.slice(1).forEach(({ finish }) => finish())
	await preparing
	expect(done).toBe(true)
})

test('prepare gives up waiting on a sort that never settles', async () => {
	const host = await attachSpark(new THREE.Scene(), {})
	host.spark.update = () => { host.spark.sortDirty = true; return Promise.resolve() }

	const started = Date.now()
	await host.prepare(new THREE.PerspectiveCamera())

	expect(Date.now() - started).toBeLessThan(5000)
})

test('dispose takes it out of the scene and frees it', async () => {
	const scene = new THREE.Scene()
	const host = await attachSpark(scene, {})

	host.dispose()

	expect(host.spark.parent).toBeNull()
	expect(host.spark.disposed).toBe(true)
})
