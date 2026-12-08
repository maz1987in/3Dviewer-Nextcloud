/**
 * When Compare offers Changes: two meshes, two scans, or a scan against a mesh, each model
 * of one kind only; for an earlier version, or for another file once it is aligned.
 */
import { changesOffered } from '../../../src/compare/changesOffered.js'

const MESH = { points: 0, meshes: 3 }
const SCAN = { points: 5000, meshes: 0 }
const BOTH = { points: 5000, meshes: 1 }
const stats = (original, comparison) => ({ original, comparison })

test('two meshes, two scans, and a scan against a mesh either way are offered for a version', () => {
	for (const pair of [[MESH, MESH], [SCAN, SCAN], [SCAN, MESH], [MESH, SCAN]]) {
		expect(changesOffered(stats(...pair), { source: 'version', aligned: false })).toBe(true)
	}
})

test('another file is offered once it is aligned, and not before', () => {
	expect(changesOffered(stats(SCAN, MESH), { source: 'file', aligned: true })).toBe(true)
	expect(changesOffered(stats(SCAN, MESH), { source: 'file', aligned: false })).toBe(false)
	expect(changesOffered(stats(MESH, MESH), { source: 'file', aligned: false })).toBe(false)
})

test('a model holding both points and meshes is not offered, nor is nothing compared', () => {
	expect(changesOffered(stats(BOTH, MESH), { source: 'version', aligned: false })).toBe(false)
	expect(changesOffered(stats(SCAN, BOTH), { source: 'version', aligned: false })).toBe(false)
	expect(changesOffered(null, { source: 'version', aligned: false })).toBe(false)
	expect(changesOffered(stats(SCAN, MESH), { source: null, aligned: false })).toBe(false)
})
