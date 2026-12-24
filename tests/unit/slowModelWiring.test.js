/**
 * The viewer's side of a large model that draws slowly: it is measured while it is drawn,
 * once it is in, and a model before it leaves nothing behind. `useSlowModel.test.js` covers
 * what is measured and done; the 6,000-line viewer is read here rather than mounted.
 */

const { readFileSync } = require('fs')
const { join } = require('path')

const viewer = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'ThreeViewer.vue'), 'utf8')
const between = (from, to) => {
	const start = viewer.indexOf(from)
	expect(start).toBeGreaterThan(-1)
	return viewer.slice(start, viewer.indexOf(to, start))
}

test('a new model starts in the mode chosen, before its file is fetched', () => {
	expect(between('const loadModel = async (fileId) =>', 'fetch file info from backend')).toContain('slowModel.reset()')
})

test('a model is watched once it has been measured, and each drawn frame counts', () => {
	expect(between('const stats = modelStatsComposable.analyzeModel(', 'followPendingTextures')).toContain('slowModel.watch(stats?.faces')
	expect(between('const animate = (time) =>', 'const setupEventListeners')).toMatch(/camera\.render\([\s\S]*slowModel\.onFrame\(time\)/)
})

test('it is not measured while its textures are still arriving', () => {
	expect(between('const slowModel = useSlowModel({', 'notify,')).toContain('modelStatsComposable.texturesArriving()')
})

test('it is drawn at the full rate while it is measured, though nothing moves', () => {
	expect(between('const somethingMoves = () =>', 'const animate = (time) =>')).toContain('slowModel.measuring()')
})

test('nothing sets a mode from the number of faces', () => {
	expect(viewer).not.toMatch(/evaluatePerformanceScaling|strongThreshold/)
	expect(viewer).not.toMatch(/setPerformanceMode\('low'/)
})
