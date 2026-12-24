/**
 * Print check's Z up, wired to every file written with an up of its own: the viewer hands it
 * to the exports and says it to the App, which passes it to Send to Slicer and to the panel,
 * whose Export section says so. Read out of the components' source, as the other wiring
 * tests are; what the files hold is pinned in printExportAxes.test.js.
 */
const { readFileSync } = require('fs')
const { join } = require('path')

const source = (...path) => readFileSync(join(__dirname, '..', '..', 'src', ...path), 'utf8')
const VIEWER = source('components', 'ThreeViewer.vue')
const APP = source('App.vue')
const PANEL = source('components', 'SlideOutToolPanel.vue')
const SLICER = source('components', 'SlicerModal.vue')

test('Export writes STL, PLY and 3MF, and each part to its own file, with it', () => {
	expect(VIEWER).toMatch(/const exportUp = computed\(\(\) => printCheck\.value\?\.chosenUp\.value \?\? 'y'\)/)
	expect(VIEWER).toMatch(/exportAsSTL\(modelRoot\.value, baseFilename, \{[^}]*up: exportUp\.value/)
	expect(VIEWER).toMatch(/exporters\[ext\]\(modelRoot\.value, baseFilename, \{[^}]*up: exportUp\.value/)
	expect(VIEWER).toMatch(/writePartsEach\([^)]*up: exportUp\.value/)
})

test('it reaches Send to Slicer and the panel', () => {
	expect(VIEWER).toContain("watch(exportUp, (up) => emit('exportUpChanged', up), { immediate: true })")
	expect(APP).toContain('@exportUpChanged="exportUp = $event"')
	expect(APP.match(/:exportUp="exportUp"/g)).toHaveLength(2)
	expect(SLICER).toMatch(/const upSent = .*props\.exportUp/)
	expect(SLICER.match(/up: upSent\(\)/g)).toHaveLength(4)
})

test('the Export section says so, only then, and not where nothing can be exported', () => {
	expect(PANEL).toMatch(/<p v-if="exportUp === 'z' && !off\('export'\)"[^>]*>\s*\{\{ t\('threedviewer', 'STL, PLY and 3MF files, and Send to Slicer, have Z up, as chosen in Print check\.'\) \}\}/)
})
