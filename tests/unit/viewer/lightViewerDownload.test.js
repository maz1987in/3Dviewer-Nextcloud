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
const loadModel = between('async loadModel(THREE)', 'this.updateProgress(true, 0, this.t(\'threedviewer\', \'Downloading model...\')')

it('has something to stop before the download starts, and hands it over', () => {
	const made = loadModel.indexOf('this.loadController = controller')
	expect(made).toBeGreaterThan(-1)
	expect(made).toBeLessThan(loadModel.indexOf('await loadModelWithDependencies('))
	expect(loadModel).toMatch(/signal: controller\.signal/)
	// One for the load: a second, made for the loader, would leave the first's downloads be
	expect(between('async loadModelWithFiles(', 'async loadModel(THREE)')).not.toContain('new AbortController')
})

it('says how much has arrived', () => {
	expect(loadModel).toMatch(/onModelBytes: \(loaded, total\) => this\.showDownload\(loaded, total\)/)
	expect(loadModel).toMatch(/onCompanionBytes: /)
})

it('stops when it is closed, and when Files goes on to another file before it is done', () => {
	expect(between('beforeUnmount()', 'removeEventListener')).toContain('this.loadController?.abort()')
	expect(between('} else if (!newActive && oldActive) {', '// Watch for file changes')).toMatch(/if \(!this\.settled\) \{\s*this\.loadController\?\.abort\(\)/)
	// Closed while the thumbnail's status is awaited, it downloads nothing
	expect(loadModel).toMatch(/if \(this\.loadingCancelled\) \{\s*return null/)
})

it('is not started again as a single file once it is stopped', () => {
	expect(loadModel).toMatch(/if \([^{]*controller\.signal\.aborted\) \{\s*throw error/)
})
