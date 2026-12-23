/**
 * What a model shared without download turns off, and that it says why: Export, Save next to
 * the model, Send to Slicer, a design's STL and Print check's repaired file.
 *
 * Read out of the components' source, as exportControls.test.js is; the print check card is
 * mounted in printCheckCard.test.js.
 */
const { readFileSync } = require('fs')
const { join } = require('path')

const read = (path) => readFileSync(join(__dirname, '..', '..', 'src', path), 'utf8')
const PANEL = read('components/SlideOutToolPanel.vue')
const APP = read('App.vue')
const VIEWER = read('components/ThreeViewer.vue')
const LIGHT = read('views/ViewerComponent.vue')

it('the panel turns off what exports, and describes it by the line that says why', () => {
	expect(PANEL).toMatch(/const off = \(key\) => props\.offTools\.includes\(key\) \|\| \(key === 'export' && props\.downloadOff\)/)
	expect(PANEL).toMatch(/<p v-if="downloadOff && !offTools\.includes\('export'\)" id="tdv-unavailable-export"[^>]*>\s*\{\{ t\('threedviewer', 'Whoever shared this model with you turned downloading off/)
	expect(PANEL).toContain(':can-download="!drawing && !downloadOff"')
})

it('the app passes it on, and opens no slicer dialog', () => {
	expect(APP).toContain(':download-off="downloadOff"')
	expect(APP).toContain('@download-allowed-changed="downloadOff = !$event"')
	expect(APP).toMatch(/return this\.offTools\.includes\(key\) \|\| \(key === 'export' && this\.downloadOff\)/)
})

it('the viewer asks for each model, and writes nothing while it is off', () => {
	expect(VIEWER).toContain('download.load(settingsApi)')
	const handleExport = VIEWER.slice(VIEWER.indexOf('const handleExport = async'))
	expect(handleExport.slice(0, 700)).toContain('!download.allowed.value')
	const downloadDesign = VIEWER.slice(VIEWER.indexOf('const downloadDesign = async'))
	expect(downloadDesign.slice(0, 300)).toContain('download.allowed.value')
	expect(VIEWER).toContain('canSave: canSaveExport.value && download.allowed.value')
	expect(VIEWER).toContain('downloadOff: !download.allowed.value')
})

it('the light viewer asks before it offers a design as an STL', () => {
	expect(LIGHT).toContain('this.offerDesignDownload(object)')
	expect(LIGHT.slice(LIGHT.indexOf('async offerDesignDownload('))).toMatch(/\.get\(\)\)\.canDownload/)
})
