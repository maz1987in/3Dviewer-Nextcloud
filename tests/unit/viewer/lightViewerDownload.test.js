/**
 * The light viewer's side of a model that names other files: its download can be stopped
 * from its start, which it could not while the files arrived. `modelLoadingCompanions.test.js`
 * covers the downloads themselves; the viewer is read here rather than mounted.
 */

const { readFileSync } = require('fs')
const { join } = require('path')

const viewer = readFileSync(join(__dirname, '..', '..', '..', 'src', 'views', 'ViewerComponent.vue'), 'utf8')
const between = (from, to) => {
	const start = viewer.indexOf(from)
	expect(start).toBeGreaterThan(-1)
	return viewer.slice(start, viewer.indexOf(to, start))
}
const initViewer = between('async initViewer() {', 'async loadModelWithFiles(')
const loadModel = between('async loadModel(THREE, controller)', 'this.updateProgress(true, 0, this.t(\'threedviewer\', \'Downloading model...\')')

it('has something to stop before the download starts, and hands it over', () => {
	const made = initViewer.indexOf('this.loadController = new AbortController()')
	expect(made).toBeGreaterThan(-1)
	expect(made).toBeLessThan(initViewer.indexOf('await this.loadModel(THREE, controller)'))
	expect(loadModel).toMatch(/const \{ signal \} = controller/)
	expect(loadModel).toMatch(/await loadModelWithDependencies\([^;]*\{\s*signal,/)
	// One for the load: a second, made for the loader, would leave the first's downloads be
	expect(between('async loadModelWithFiles(', 'async loadModel(THREE, controller)')).not.toContain('new AbortController')
	expect(loadModel).not.toContain('new AbortController')
})

it('says how much has arrived', () => {
	expect(loadModel).toMatch(/onModelBytes: \(loaded, total\) => this\.showDownload\(loaded, total\)/)
	expect(loadModel).toMatch(/onCompanionBytes: /)
})

it('stops when it is closed, and when Files goes on to another file before it is done', () => {
	expect(between('beforeUnmount()', 'removeEventListener')).toContain('this.loadController?.abort()')
	expect(between('} else if (!newActive && oldActive) {', '// Watch for file changes')).toMatch(/if \(!this\.settled\) \{\s*this\.loadController\?\.abort\(\)/)
	// Closed while the thumbnail's status is awaited, it downloads nothing
	const awaited = loadModel.indexOf('await awaitStatusBeforeDownload(')
	const stopped = loadModel.indexOf('signal.throwIfAborted()', awaited)
	expect(stopped).toBeGreaterThan(awaited)
	expect(stopped).toBeLessThan(loadModel.indexOf('await loadModelWithDependencies('))
})

it('is not started again as a single file once it is stopped', () => {
	expect(loadModel).toMatch(/if \([^{]*\bsignal\.aborted\) \{\s*throw error/)
})
