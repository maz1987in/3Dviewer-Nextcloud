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

test('Changes is measured with the sizes chosen', () => {
	expect(SOURCE).toMatch(/const changesSizes = \(\) => \(\{ toleranceMm: changesToleranceMm\.value, farMm: changesFarMm\.value \}\)/)
	expect(SOURCE).toContain('await changes.run(modelRoot.value, comparison.comparisonModel.value, comparison.placingOf(modelRoot.value), changesSizes())')
})

test('a size set while Changes is shown or measuring measures again with it, and none while it is off', () => {
	const again = /const measureChangesAgain = \(\) => \{[\s\S]*?\n\t\t\}\n/.exec(SOURCE)?.[0] ?? ''
	expect(again).toMatch(/if \(!changes \|\| changes\.state\.value\.state === 'idle'\) \{\s*return\s*\}/)
	expect(again).toMatch(/changes\.clear\(\)\s*changes\.run\(modelRoot\.value, comparison\.comparisonModel\.value, comparison\.placingOf\(modelRoot\.value\), changesSizes\(\)\)/)
})

test('the key shows the far size chosen and sets it', () => {
	expect(key).toContain(':farMm="changesFarMm"')
	expect(key).toContain('@setFar="setChangesFar"')
})

test('another comparison or model takes the sizes kept for its pair, or none', () => {
	// The compared file's id is set after its model: the pair's key is watched too
	expect(SOURCE).toMatch(/watch\(\(\) => \[comparison\.comparisonModel\.value, modelRoot\.value, changesPairKey\.value\], \(\) => \{\s*versionChanges\.value\?\.clear\(\)\s*const kept = readChangesSizes\(changesPairKey\.value\)\s*changesToleranceMm\.value = kept\.toleranceMm\s*changesFarMm\.value = kept\.farMm\s*\}\)/)
})

test('the pair is the open file and the file or version compared, and none on a public share', () => {
	const pair = /const changesPairKey = computed\(\(\) => [\s\S]*?\)\)\n/.exec(SOURCE)?.[0] ?? ''
	expect(pair).toContain('getPublicShareContext()')
	expect(pair).toContain('changesSizesKey(props.fileId, changesPairName({')
	expect(pair).toContain('source: comparison.comparisonSource.value')
	expect(pair).toContain('fileId: comparison.comparisonFileId.value')
	expect(pair).toContain('versionId: comparison.comparisonVersion.value?.id ?? null')
})

test('a size typed is kept for the pair', () => {
	expect(SOURCE).toMatch(/const keepChangesSizes = \(typed\) => \{[\s\S]*?writeChangesSizes\(key, sizes\)/)
	expect(SOURCE).toMatch(/const setChangesTolerance = \(mm\) => \{\s*changesToleranceMm\.value = mm\s*keepChangesSizes\('toleranceMm'\)\s*measureChangesAgain\(\)\s*\}/)
	expect(SOURCE).toMatch(/const setChangesFar = \(mm\) => \{\s*changesFarMm\.value = mm\s*keepChangesSizes\('farMm'\)\s*measureChangesAgain\(\)\s*\}/)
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
