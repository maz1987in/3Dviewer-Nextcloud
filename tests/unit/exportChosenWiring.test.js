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
		expect(SLICER).toContain("(await import('../utils/shownForExport.js')).exportScope({ shown: props.shownOnly, chosen: props.chosenParts && toRaw(props.chosenParts).map((node) => toRaw(node)) })")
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
		expect(handleExport).toContain("const { writePartsEach } = await import('../utils/eachPartExport.js')")
		expect(handleExport).toContain('await writePartsEach(exportComposable, modelRoot.value, eachParts, { format, base: baseFilename, millimetresPerUnit: modelMillimetresPerUnit.value, shownOnly: onlyShown, onFile })')
		// One file left of the set is "1 file"
		expect(handleExport).toContain("n('threedviewer', 'Saved {count} file next to the model', 'Saved {count} files next to the model', savedFiles, { count: savedFiles })")
		expect(handleExport).toContain("n('threedviewer', 'Model exported as {name} ({count} file)', 'Model exported as {name} ({count} files)', count, { name, count })")
		expect(handleExport).toContain('exported(`${baseFilename}-parts.zip`, files.length, save ? files.length : 0)')
	})
})

test('the viewer says how many of a set were saved when a save stops part-way', () => {
	expect(VIEWER).toContain('? exportSaveErrorMessage(error)')
	expect(VIEWER).not.toContain('exportSaveFailure(error.cause)')
})
