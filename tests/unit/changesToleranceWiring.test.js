/**
 * The smallest change Changes colours, wired through the viewer: the key's field sets it,
 * Changes is measured with it, measured again when it changes while colours are shown, and
 * it goes back to automatic for another comparison. Read out of the component's source, as
 * the other wiring tests are; what the size does is pinned in the composable's and the key's
 * tests and the browser test.
 */
const { readFileSync } = require('fs')
const { join } = require('path')

const SOURCE = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'ThreeViewer.vue'), 'utf8')
const key = /<VersionChangesKey[\s\S]*?\/>/.exec(SOURCE)?.[0] ?? ''

test('the key shows the size chosen in the panel\'s unit, and sets it', () => {
	expect(key).toContain(':chosenMm="changesToleranceMm"')
	expect(key).toContain(':perMillimetre="changesPerMillimetre"')
	expect(key).toContain(':unitSuffix="changesUnitSuffix"')
	expect(key).toContain('@setTolerance="setChangesTolerance"')
	expect(SOURCE).toMatch(/const changesPerMillimetre = computed\(\(\) => diffLength\(1\)\)/)
})

test('Changes is measured with the size chosen', () => {
	expect(SOURCE).toContain('await changes.run(modelRoot.value, comparison.comparisonModel.value, comparison.placingOf(modelRoot.value), { toleranceMm: changesToleranceMm.value })')
})

test('a size set while Changes is shown or measuring measures again with it, and none while it is off', () => {
	const handler = /const setChangesTolerance = \(mm\) => \{[\s\S]*?\n\t\t\}\n/.exec(SOURCE)?.[0] ?? ''
	expect(handler).toContain('changesToleranceMm.value = mm')
	expect(handler).toMatch(/if \(!changes \|\| changes\.state\.value\.state === 'idle'\) \{\s*return\s*\}/)
	expect(handler).toMatch(/changes\.clear\(\)\s*changes\.run\(modelRoot\.value, comparison\.comparisonModel\.value, comparison\.placingOf\(modelRoot\.value\), \{ toleranceMm: mm \}\)/)
})

test('another comparison or model goes back to the automatic size', () => {
	expect(SOURCE).toMatch(/watch\(\(\) => \[comparison\.comparisonModel\.value, modelRoot\.value\], \(\) => \{\s*versionChanges\.value\?\.clear\(\)\s*changesToleranceMm\.value = null\s*\}\)/)
})

test('the key writes a change as its field does, with three figures under one of the unit', () => {
	const changeLength = /const changeLength = \(millimetres, signed = false\) => \{[\s\S]*?\n\t\t\}/.exec(SOURCE)?.[0] ?? ''
	expect(changeLength).toContain('changeDigits(size)')
})

test('the comparison\'s panel, the key in it, stands beside the tools panel while it is open', () => {
	const panel = /<div\s+v-if="isComparisonMode && hasComparisonModel && diffStats && showDiffOverlay"[\s\S]*?>/.exec(SOURCE)?.[0] ?? ''
	expect(panel).toContain("'is-offset': toolsPanelOpen && !isMobile")
	expect(SOURCE).toMatch(/\.comparison-diff-overlay\.is-offset \{\s*inset-inline-end: 352px;/)
})
