/**
 * Align's fit saved with the model, wired through the viewer: asked for when a pair is
 * compared, laid as Align lays a fit, and saved or forgotten from the diff panel. Read out
 * of the component's source, as the other wiring tests are; what it does is pinned in
 * useSavedAlignment's and useComparison's tests and the browser test.
 */
const { readFileSync } = require('fs')
const { join } = require('path')

const SOURCE = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'ThreeViewer.vue'), 'utf8')
const line = /<p v-if="aligned && alignMedianMm !== null" class="diff-aligned">[\s\S]*?<\/p>/.exec(SOURCE)?.[0] ?? ''

test('the diff panel says a saved fit is the one in view, and offers Save and Forget', () => {
	expect(line).toContain('Aligned as saved: half the points within {size}')
	expect(line).toMatch(/<button v-if="alignmentCanSave"[\s\S]*?@click="saveAlignmentOfPair">\s*\{\{ t\('threedviewer', 'Save alignment'\) \}\}/)
	expect(line).toMatch(/<button v-if="alignmentSaved && alignmentCanEdit"[\s\S]*?@click="forgetAlignmentOfPair">\s*\{\{ t\('threedviewer', 'Forget'\) \}\}/)
})

test('the saved fit is the open file\'s, signed in, and is laid as Align lays a fit', () => {
	const setup = /savedAlignment\.value = markRaw\(useSavedAlignment\(\{[\s\S]*?\}\)\)/.exec(SOURCE)?.[0] ?? ''
	expect(setup).toContain('fileId: () => props.fileId')
	expect(setup).toContain('isPublic: () => Boolean(getPublicShareContext())')
	expect(setup).toContain('openMmPerUnit: () => modelMillimetresPerUnit.value')
	expect(setup).toContain('onApplied: () => showAlignment(modelRoot.value)')
	// Align's own success goes the same way
	expect(SOURCE).toMatch(/if \(result\.refused\) \{[\s\S]*?return\s*\}\s*showAlignment\(root\)/)
})

// Asked for once the compared model is laid out beside the open one, wrapped: a fit laid
// before then is under Overlay when Fit Both comes, which leaves the model unwrapped
test('another pair forgets what was asked for the last, and asks for its own once laid out', () => {
	expect(SOURCE).toMatch(/watch\(\(\) => \[comparison\.comparisonModel\.value, modelRoot\.value\], \(\[compared, root\]\) => \{\s*alignController\?\.abort\(\)\s*comparison\.clearAlignment\(\)[\s\S]*?savedAlignment\.value\?\.reset\(\)\s*if \(compared && root && toRaw\(compared\)\.userData\?\.comparisonWrapper\) \{\s*savedAlignmentAsked = loadSavedAlignment\(\)\s*\.then\(\(saved\) => \(toRaw\(comparison\.comparisonModel\.value\) === toRaw\(compared\) \? saved\.load\(\) : null\)\)/)
})

test('the code for saved fits is loaded with the first comparison, not with the viewer', () => {
	expect(SOURCE).not.toMatch(/^import .*useSavedAlignment/m)
	expect(SOURCE).toContain("import('../composables/useSavedAlignment.js')")
})
