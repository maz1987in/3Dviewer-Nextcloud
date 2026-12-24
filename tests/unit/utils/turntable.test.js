/**
 * The pure parts of a turntable recording: which format the browser can record, where the
 * camera is at each frame, what size the video is, and what the file is called.
 */
import * as THREE from 'three'
import { TURNTABLE_DEFAULTS, TURNTABLE_SECONDS, pickRecordingFormat, canRecordVideo, saveFolder, frameCount, orbitPosition, outputSize, turntableFileName } from '../../../src/utils/turntable.js'

describe('pickRecordingFormat', () => {
	test('prefers MP4 with H.264, which plays on every device it may be sent to', () => {
		expect(pickRecordingFormat(() => true)).toEqual({ mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' })
		expect(pickRecordingFormat(() => true, { width: 3840, height: 2160 }).extension).toBe('mp4')
	})

	test('records WebM where there is no H.264 (Firefox, Chromium), though an MP4 of another codec could be', () => {
		expect(pickRecordingFormat((type) => type !== 'video/mp4;codecs=avc1')).toEqual({ mimeType: 'video/webm;codecs=vp9', extension: 'webm' })
	})

	test('records WebM for a window larger than H.264 encoders take', () => {
		const large = { width: 5120, height: 2880 }
		expect(pickRecordingFormat(() => true, large).extension).toBe('webm')
		expect(pickRecordingFormat((type) => type.startsWith('video/mp4'), large).extension).toBe('mp4')
	})

	test('records MP4 where there is no WebM (older Safari)', () => {
		expect(pickRecordingFormat((type) => type.startsWith('video/mp4'))).toEqual({ mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' })
	})

	test('where MP4 has failed, WebM, and MP4 only when there is nothing else', () => {
		expect(pickRecordingFormat(() => true, null, { mp4: false })).toEqual({ mimeType: 'video/webm;codecs=vp9', extension: 'webm' })
		expect(pickRecordingFormat((type) => type.startsWith('video/mp4'), null, { mp4: false }).extension).toBe('mp4')
	})

	test('pickRecordingFormat returns null when nothing is supported', () => {
		expect(pickRecordingFormat(() => false)).toBeNull()
	})
})

test('defaults and limits', () => {
	expect(TURNTABLE_DEFAULTS).toEqual({ seconds: 8, size: '720p', direction: 'cw', fps: 30 })
	expect(TURNTABLE_SECONDS).toEqual({ min: 4, max: 15 })
})

test('8 s at 30 fps is 240 frames', () => {
	expect(frameCount(8)).toBe(240)
	expect(frameCount(4, 30)).toBe(120)
})

describe('canRecordVideo', () => {
	const canvasWith = (captureStream) => ({ prototype: captureStream ? { captureStream() {} } : {} })
	const recorder = (supported) => Object.assign(function MediaRecorder() {}, { isTypeSupported: () => supported })

	test('true with a MediaRecorder that records a format and a canvas that streams', () => {
		expect(canRecordVideo({ MediaRecorder: recorder(true), HTMLCanvasElement: canvasWith(true) })).toBe(true)
	})

	test('false without MediaRecorder, without a format, or without canvas streams', () => {
		expect(canRecordVideo({ HTMLCanvasElement: canvasWith(true) })).toBe(false)
		expect(canRecordVideo({ MediaRecorder: recorder(false), HTMLCanvasElement: canvasWith(true) })).toBe(false)
		expect(canRecordVideo({ MediaRecorder: recorder(true), HTMLCanvasElement: canvasWith(false) })).toBe(false)
	})
})

describe('saveFolder', () => {
	test('the folder the viewer was given', () => {
		expect(saveFolder('/models', 'cube.stl')).toBe('/models')
	})

	test('a file at the root of the user\'s files, which comes with no folder, is saved at the root', () => {
		expect(saveFolder(null, 'cube.stl')).toBe('/')
		expect(saveFolder('', 'cube.stl')).toBe('/')
	})

	test('a filename that is a path names its folder', () => {
		expect(saveFolder(null, '/models/parts/cube.stl')).toBe('/models/parts')
	})

	test('a % in a name is part of the name, as Files gives it', () => {
		expect(saveFolder(null, '/100% scale/cube.stl')).toBe('/100% scale')
		expect(saveFolder(null, '/a%2Fb/cube.stl')).toBe('/a%2Fb')
	})

	test('no folder when the file itself is unknown', () => {
		expect(saveFolder(null, null)).toBeNull()
		expect(saveFolder(null, '')).toBeNull()
	})
})

describe('orbitPosition', () => {
	const target = new THREE.Vector3(0, 0, 0)
	const up = new THREE.Vector3(0, 1, 0)
	const start = new THREE.Vector3(0, 0, 10)

	test('fraction 0 and 1 return the start position; the model turns cw when the camera goes from +Z to +X', () => {
		expect(orbitPosition(start, target, up, 0, 'cw').distanceTo(start)).toBeLessThan(1e-9)
		expect(orbitPosition(start, target, up, 1, 'cw').distanceTo(start)).toBeLessThan(1e-9)
		// The direction is the model's, as on a turntable. Seen from above, +X is to the right
		// and +Z toward the bottom: for the model to turn clockwise, the camera goes the other
		// way round it, from the bottom to the right, +X
		const quarter = orbitPosition(start, target, up, 0.25, 'cw')
		expect(quarter.distanceTo(new THREE.Vector3(10, 0, 0))).toBeLessThan(1e-9)
		expect(orbitPosition(start, target, up, 0.25, 'ccw').distanceTo(new THREE.Vector3(-10, 0, 0))).toBeLessThan(1e-9)
	})

	test('distance to the target and height along up stay constant', () => {
		const from = new THREE.Vector3(3, 4, 5)
		const centre = new THREE.Vector3(1, 1, 1)
		for (const fraction of [0.1, 0.33, 0.5, 0.9]) {
			const at = orbitPosition(from, centre, up, fraction, 'cw')
			expect(at.distanceTo(centre)).toBeCloseTo(from.distanceTo(centre), 9)
			expect(at.y).toBeCloseTo(from.y, 9)
		}
	})

	test('turns about a Z up as well', () => {
		const at = orbitPosition(new THREE.Vector3(10, 0, 2), target, new THREE.Vector3(0, 0, 1), 0.5, 'cw')
		expect(at.distanceTo(new THREE.Vector3(-10, 0, 2))).toBeLessThan(1e-9)
	})
})

describe('outputSize', () => {
	test('fixed sizes', () => {
		expect(outputSize('720p', { width: 999, height: 555 })).toEqual({ width: 1280, height: 720 })
		expect(outputSize('1080p', { width: 999, height: 555 })).toEqual({ width: 1920, height: 1080 })
	})

	test('odd window sizes round to even', () => {
		expect(outputSize('window', { width: 1001, height: 577 })).toEqual({ width: 1000, height: 576 })
	})
})

describe('turntableFileName', () => {
	test('names the video after the model', () => {
		expect(turntableFileName('cube.stl', 'webm', [])).toBe('cube-turntable.webm')
		expect(turntableFileName('my.part.v2.obj', 'mp4', [])).toBe('my.part.v2-turntable.mp4')
	})

	test('name collisions count up to (3)', () => {
		expect(turntableFileName('model.glb', 'webm', ['model-turntable.webm', 'Model-Turntable (2).webm', 'other.webm'])).toBe('model-turntable (3).webm')
	})
})
