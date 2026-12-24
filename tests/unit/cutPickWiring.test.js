/**
 * The hover readings and the statistics' pick read what is drawn with the cross-section on,
 * through modelScaleUtils' firstDrawn, as the clicks do. Read out of the source, as the other
 * wiring tests are; firstDrawn itself is in firstDrawn.test.js.
 */
const { readFileSync } = require('fs')
const { join } = require('path')

const src = (...path) => readFileSync(join(__dirname, '..', '..', 'src', ...path), 'utf8')
const VIEWER = src('components', 'ThreeViewer.vue')
const CHANGES = src('composables', 'useVersionChanges.js')

test('the statistics\' pick picks the first part drawn', () => {
	expect(VIEWER).toMatch(/const hit = firstDrawn\(raycaster\.intersectObjects\(targets, true\)\)\s*if \(hit\?\.object\?\.uuid\) \{\s*modelStatsComposable\.selectMesh\(hit\.object\.uuid\)/)
})

test('Print check\'s thickness reading is of the wall drawn', () => {
	expect(VIEWER).toContain('const hit = firstDrawn(hoverRaycaster.intersectObject(toRaw(root), true), (candidate) => candidate.object.isMesh)')
})

test('Changes reads the surface or the coloured point drawn', () => {
	expect(CHANGES).toContain('const hit = firstDrawn(raycaster.intersectObject(openRoot, true), (candidate) => candidate.object.isMesh && !candidate.object.userData?.viewerOverlay && !isDrafting(candidate.object))')
	expect(CHANGES).toContain('const hit = firstDrawn(raycaster.intersectObjects(coloured, false))')
})
