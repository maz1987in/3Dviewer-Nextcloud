/**
 * A comparison in a view link, wired through the viewer: captured into the link, dropped from
 * a bookmark's, and put back when a link names one. Read out of the
 * components' source, as the other wiring tests are; the order is pinned in
 * linkedComparison.test.js and the whole in the browser test.
 */
const { readFileSync } = require('fs')
const { join } = require('path')

const VIEWER = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'ThreeViewer.vue'), 'utf8')
const APP = readFileSync(join(__dirname, '..', '..', 'src', 'App.vue'), 'utf8')
const block = (start) => {
	const from = VIEWER.indexOf(start)
	return from < 0 ? '' : VIEWER.slice(from, VIEWER.indexOf('\n\t\t}\n', from) + 4)
}

test('a link copied while comparing names the comparison', () => {
	expect(VIEWER).toContain('comparison: linkedComparisonNow(),')
	const now = block('function linkedComparisonNow()')
	expect(now).toContain('source: comparison.comparisonSource.value')
	expect(now).toContain('fileId: comparison.comparisonFileId.value')
	expect(now).toContain('version: comparison.comparisonVersion.value')
	expect(now).toContain('overlay: comparison.overlayActive.value')
	expect(now).toContain("changesShown: ['running', 'done'].includes(changesState.value.state)")
	expect(now).toContain('toleranceMm: changesToleranceMm.value')
	expect(now).toContain('farMm: changesFarMm.value')
})

test('a bookmark\'s link holds no comparison', () => {
	expect(APP).toMatch(/if \(view\) \{\s*delete view\.chosen\s*delete view\.comparison\s*\}/)
})

test('a link naming a comparison opens it, in the full viewer for someone signed in', () => {
	const apply = block('const applyLinkedView = (view, cameraFromUrl) => {')
	expect(apply).toContain('if (view.comparison) {')
	expect(apply).toContain('openLinkedComparison(view)')
	const open = block('function openLinkedComparison(view) {')
	expect(open).toContain('getPublicShareContext()')
	expect(open).toContain('getCurrentUser()?.uid')
	expect(open).toContain('applyLinkedComparison(view.comparison, {')
	// A version among the file's; another file where the reader keeps it, if they can read it
	expect(open).toContain('listVersions({ userId, fileId: props.fileId })')
	expect(open).toContain("await import('../thumbnails/thumbnailApi.js')")
	expect(open).toContain('comparedPath(')
	// The link's camera, after the fits loading and Overlay make
	expect(open).toContain('applyLinkedCamera(view,')
	// The link's sizes are for this comparison, not kept as the reader's own
	expect(open).not.toContain('keepChangesSizes')
	expect(open).not.toContain('setChangesTolerance')
})

test('placing a compared model settles once it is fitted, so a link can wait for it', () => {
	const add = block('const addLoadedComparisonModel = () => {')
	expect(add).toContain('return new Promise((resolve) => {')
	expect(add).toMatch(/renderPaused\.value = false\s*resolve\(\)/)
})

test('the ask for a saved fit can be waited for', () => {
	expect(VIEWER).toContain('savedAlignmentAsked = loadSavedAlignment()')
	const open = block('function openLinkedComparison(view) {')
	expect(open).toMatch(/savedFit: async \(\) => \{\s*await nextTick\(\)\s*await savedAlignmentAsked\s*\}/)
})

test('Overlay from a link only for a pair it is offered for, as its button is', () => {
	const open = block('function openLinkedComparison(view) {')
	expect(open).toContain("overlayOffered: () => comparison.comparisonSource.value === 'version' || comparison.aligned.value,")
})

test('the link\'s camera is put at once, after one fit, drops the fits still waiting for a frame, and leaves a camera the reader moved', () => {
	const open = block('function openLinkedComparison(view) {')
	expect(open).toMatch(/camera: \(\) => \{(?:\s*\/\/[^\n]*\n)*\s*linkCameraPlaced\+\+\s*if \(linkedCameraMoved\(\)\) \{\s*return\s*\}(?:\s*\/\/[^\n]*\n)*\s*fitCameraToModels\([^\n]*\{ now: true \}\)\s*applyLinkedCamera\(view,[^\n]*\s*linkedCameraMoved = cameraMoved\(camera\)/)
	const fit = block('const fitCameraToModels = (model1, model2, { now = false } = {}) => {')
	expect(fit).toMatch(/const placed = linkCameraPlaced\s*const frame = \(\) => \{(?:\s*\/\/[^\n]*\n)*\s*if \(!comparison\.comparisonModel\.value \|\| placed !== linkCameraPlaced\) \{\s*return/)
})

test('a size from a link is never kept as the reader\'s own: only the size typed is', () => {
	const open = block('function openLinkedComparison(view) {')
	expect(open).toContain('linkedSizesKey = changesPairKey.value')
	expect(VIEWER).toMatch(/const keepChangesSizes = \(typed\) => \{\s*const key = changesPairKey\.value\s*const sizes = key !== null && key === linkedSizesKey \? \{ \.\.\.readChangesSizes\(key\), \[typed\]: changesSizes\(\)\[typed\] \} : changesSizes\(\)\s*writeChangesSizes\(key, sizes\)\s*\}/)
	expect(VIEWER).toMatch(/const setChangesTolerance = \(mm\) => \{\s*changesToleranceMm\.value = mm\s*keepChangesSizes\('toleranceMm'\)/)
	expect(VIEWER).toMatch(/const setChangesFar = \(mm\) => \{\s*changesFarMm\.value = mm\s*keepChangesSizes\('farMm'\)/)
})

test('a comparison started meanwhile is left as it is: the link opens none of its own', () => {
	const open = block('function openLinkedComparison(view) {')
	expect(open).toMatch(/const notComparing = \(\) => \{\s*stillOpen\(\)\s*if \(comparison\.isComparisonMode\.value\) \{\s*throw new DOMException\('Compare was started meanwhile', 'AbortError'\)/)
	expect(open.match(/notComparing\(\)\s*comparison\.toggleComparisonMode\(\)/g)).toHaveLength(2)
	expect(open).not.toMatch(/stillOpen\(\)\s*comparison\.toggleComparisonMode\(\)/)
})

test('a link\'s choice or comparison that fails is logged, not left unhandled', () => {
	const apply = block('const applyLinkedView = (view, cameraFromUrl) => {')
	expect(apply).toMatch(/Promise\.resolve\(hiding\)\.then\(\(\) => applyLinkedChoice\(view\.chosen\)\)\s*\.catch\(\(error\) => logger\.warn\('ThreeViewer', 'Could not choose the parts in a view link', error\)\)/)
	expect(apply).toMatch(/openLinkedComparison\(view\)\?\.catch\(\(error\) => logger\.warn\('ThreeViewer', 'Could not open the comparison in a view link', error\)\)/)
})

test('a link that fails while the reader compares, or after another model came, leaves theirs alone', () => {
	const open = block('function openLinkedComparison(view) {')
	expect(open).toMatch(/let entered = false/)
	expect(open.match(/comparison\.toggleComparisonMode\(\)\s*entered = true/g)).toHaveLength(2)
	expect(open).toMatch(/\} catch \(error\) \{\s*\/\/[^\n]*\n\s*if \(!entered\) \{\s*notComparing\(\)\s*\}\s*stillOpen\(\)\s*throw error/)
	expect(open).toMatch(/fail: \(error\) => \{[\s\S]*?if \(entered && comparison\.isComparisonMode\.value\) \{\s*comparison\.clearComparison\(\)\s*comparison\.toggleComparisonMode\(\)/)
})
