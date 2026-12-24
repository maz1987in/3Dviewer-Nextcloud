/**
 * An export of only the parts chosen, wired from the panel to the files: App hands the
 * panel's ask to the viewer and to the slicer dialog, the viewer turns it into the parts
 * Parts has chosen when the export starts and gives them to every format, and the slicer
 * dialog never sends the file as it is for them. Read out of the components' source, as
 * the other wiring tests are; what an export with `chosen` writes is pinned in
 * shownOnlyExport.test.js and the browser test.
 */
const { readFileSync } = require('fs')
const { join } = require('path')

const read = (name) => readFileSync(join(__dirname, '..', '..', 'src', ...name.split('/')), 'utf8')
const APP = read('App.vue')
const VIEWER = read('components/ThreeViewer.vue')
const SLICER = read('components/SlicerModal.vue')

describe('App', () => {
	test('hands Export and Save the ask for the parts chosen', () => {
		expect(APP).toMatch(/async onExportModel\(format, \{ save = false, shownOnly = false, chosenOnly = false, eachFile = false \} = \{\}\)/)
		expect(APP).toContain('handleExport?.(format, { save, shownOnly, chosenOnly, eachFile })')
		expect(APP).toMatch(/onSaveExport\(format, \{ shownOnly = false, chosenOnly = false, eachFile = false \} = \{\}\) \{\s*return this\.onExportModel\(format, \{ save: true, shownOnly, chosenOnly, eachFile \}\)/)
	})

	test('gives the slicer dialog the parts chosen when it opens, and nothing otherwise', () => {
		expect(APP).toMatch(/onSendToSlicer\(\{ shownOnly = false, chosenOnly = false \} = \{\}\)/)
		expect(APP).toContain('this.slicerChosen = chosenOnly ? markRaw(this.partsApi?.chosenNodes?.() ?? []) : null')
		expect(APP).toContain(':chosenParts="slicerChosen"')
		expect(APP).toMatch(/slicerChosen: null,/)
	})
})

describe('the viewer\'s export', () => {
	const handleExport = /const handleExport = async \(format, \{[^}]*\} = \{\}\) => \{[\s\S]*?\n\t\t\}\n/.exec(VIEWER)?.[0] ?? ''

	test('reads the parts chosen when the export starts, before Parts is set aside, never for a ZIP', () => {
		expect(handleExport).toMatch(/const handleExport = async \(format, \{ save = false, shownOnly = false, chosenOnly = false, eachFile = false \} = \{\}\)/)
		const read = handleExport.indexOf("const chosen = chosenOnly && format.toLowerCase() !== 'zip' ? (partsApi.value?.chosenNodes() ?? []) : null")
		expect(read).toBeGreaterThan(-1)
		expect(read).toBeLessThan(handleExport.indexOf('partsApi.value.suspend()'))
	})

	test('counts what will be written, and gives the parts chosen to every format', () => {
		expect(handleExport).toContain("const shown = onlyShown || chosen ? (await import('../utils/shownForExport.js')).exportScope({ shown: onlyShown, chosen }) : null")
		expect(handleExport.match(/shownOnly: onlyShown, chosen \}/g)).toHaveLength(3)
		expect(handleExport).toMatch(/shownOnly: onlyShown,\s*chosen,\s*\}\)/)
	})
})

describe('the slicer dialog', () => {
	test('takes the parts chosen, never sends the file as it is for them, and writes only them', () => {
		expect(SLICER).toMatch(/chosenParts: \{\s*type: Array,\s*default: null,\s*\}/)
		expect(SLICER).toContain('chosen: props.chosenParts,')
		expect(SLICER).toContain("(await import('../utils/shownForExport.js')).exportScope({ shown: props.shownOnly, chosen: props.chosenParts && toRaw(props.chosenParts).map((node) => toRaw(node)), drafting: false })")
	})
})

describe('the viewer\'s export of each part to its own file', () => {
	const handleExport = /const handleExport = async \(format, \{[^}]*\} = \{\}\) => \{[\s\S]*?\n\t\t\}\n/.exec(VIEWER)?.[0] ?? ''

	test('reads the parts, each with its label, when the export starts, before Parts is set aside', () => {
		const read = handleExport.indexOf('const eachParts = eachFile && chosen ? (partsApi.value?.chosenParts() ?? []) : null')
		expect(read).toBeGreaterThan(-1)
		expect(read).toBeLessThan(handleExport.indexOf('partsApi.value.suspend()'))
	})

	test('writes them with the format\'s own export, one part chosen at a time, downloaded as one ZIP or each saved', () => {
		expect(handleExport).toContain("const { writePartsEach, eachPartPercentage } = await import('../utils/eachPartExport.js')")
		expect(handleExport).toContain('await writePartsEach(exportComposable, modelRoot.value, eachParts, { format, base: baseFilename, millimetresPerUnit: modelMillimetresPerUnit.value, up: exportUp.value, shownOnly: onlyShown, onFile, onProgress })')
		// One file left of the set is "1 file"
		expect(handleExport).toContain("n('threedviewer', 'Saved {count} file next to the model', 'Saved {count} files next to the model', savedFiles, { count: savedFiles })")
		expect(handleExport).toContain("n('threedviewer', 'Model exported as {name} ({count} file)', 'Model exported as {name} ({count} files)', count, { name, count })")
		expect(handleExport).toContain('exported(`${baseFilename}-parts.zip`, files.length, save ? files.length : 0)')
	})
})

describe('the export overlay while each part is written', () => {
	const handleExport = /const handleExport = async \(format, \{[^}]*\} = \{\}\) => \{[\s\S]*?\n\t\t\}\n/.exec(VIEWER)?.[0] ?? ''
	const overlay = /<!-- Export progress overlay -->[\s\S]*?\n\t\t<\/div>\n/.exec(VIEWER)?.[0] ?? ''
	const shown = /const exportProgressShown = computed\(\(\) => \{[\s\S]*?\n\t\t\}\)\n/.exec(VIEWER)?.[0] ?? ''

	test('stays up for the whole set, from the first part until the files are saved or zipped', () => {
		expect(overlay).toContain('<div v-if="isExporting || eachPartStep"')
		// Each step of the set kept, with the set's bar for it
		expect(handleExport).toContain('const onProgress = (step) => {\n\t\t\t\t\t\teachPartStep.value = { ...step, bar: (inner) => eachPartPercentage(step, inner) }\n\t\t\t\t\t}')
		const cleared = handleExport.lastIndexOf('eachPartStep.value = null')
		expect(cleared).toBeGreaterThan(handleExport.lastIndexOf('} finally {'))
		expect(VIEWER).toMatch(/\n\t\t\teachPartStep,\n/)
	})

	test('shows the set\'s step and its one bar, and a single export\'s own progress otherwise', () => {
		expect(overlay).toContain("{{ exportProgressShown.stage || t('threedviewer', 'Preparing export...') }}")
		expect(overlay).toContain('{{ exportProgressShown.percentage }}%')
		expect(overlay).toContain(':value="exportProgressShown.percentage"')
		expect(overlay).not.toMatch(/exportProgress\./)
		expect(shown).toContain('if (!step) {\n\t\t\t\treturn single\n\t\t\t}')
		// A part's name as it is, not escaped for HTML: the overlay's text is not HTML
		expect(shown).toContain("t('threedviewer', 'Writing part {n} of {total}: {name}', { n: step.index + 1, total: step.total, name: step.label }, undefined, { escape: false, sanitize: false })")
		expect(shown).toContain("t('threedviewer', 'Writing part {n} of {total}', { n: step.index + 1, total: step.total })")
		expect(shown).toContain("t('threedviewer', 'Saving file {n} of {total}', { n: step.index + 1, total: step.total })")
		expect(shown).toContain("t('threedviewer', 'Packing the files into a ZIP')")
		// The part's own export moves the bar only while it runs: between two parts, the last
		// one's 100 % is not the next one's
		expect(shown).toContain('step.bar(exportComposable.exporting.value ? single.percentage : 0)')
		expect(VIEWER).toMatch(/\n\t\t\texportProgressShown,\n/)
	})

	test('shows the set complete, its bar full, for a moment before the overlay closes, as a single export does', () => {
		expect(shown).toMatch(/\} else if \(step\.step === 'done'\) \{\s*stage = t\('threedviewer', 'Export complete'\)/)
		const written = handleExport.indexOf('await writePartsEach(')
		const held = handleExport.indexOf('await new Promise((resolve) => setTimeout(resolve, SET_DONE_MS))')
		expect(held).toBeGreaterThan(written)
		expect(held).toBeLessThan(handleExport.indexOf('exported(`${baseFilename}-parts.zip`'))
		expect(VIEWER).toContain('const SET_DONE_MS = 500')
	})

	test('a part\'s long name with no spaces wraps inside the card, not past its edge', () => {
		const rule = /\n\.export-stage \{[^}]*\}/.exec(VIEWER)?.[0] ?? ''
		expect(rule).toContain('overflow-wrap: anywhere;')
	})
})

test('the viewer says how many of a set were saved when a save stops part-way', () => {
	expect(VIEWER).toContain('? exportSaveErrorMessage(error)')
	expect(VIEWER).not.toContain('exportSaveFailure(error.cause)')
})
