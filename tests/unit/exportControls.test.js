/**
 * Choosing an export format does not start an export.
 *
 * The format select used to emit `export-model` from its `change` handler. A closed select
 * fires `change` on every ArrowDown in Chrome and Firefox on Windows and Linux, so a keyboard
 * user moving through the list wrote a GLB file with the first key (WCAG 3.2.2, On Input).
 * The select now only chooses, and an Export button exports.
 *
 * Read out of the component's source, as the other panel tests are, so the wiring checked is
 * the wiring that ships.
 */

const { readFileSync } = require('fs')
const { join } = require('path')
const { stripHtmlComments } = require('./helpers/stripHtmlComments.js')

const PANEL = readFileSync(
	join(__dirname, '..', '..', 'src', 'components', 'SlideOutToolPanel.vue'),
	'utf8',
)

const template = stripHtmlComments(PANEL.slice(PANEL.indexOf('<template>'), PANEL.indexOf('</template>\n\n<script>')))
const select = /<select\b[^>]*class="export-select"[\s\S]*?<\/select>/.exec(template)[0]
const button = /<button\b[^>]*class="export-btn"[^>]*>[\s\S]*?<\/button>/.exec(template)[0]

describe('the export format select', () => {
	it('only chooses: nothing listens to its change or input', () => {
		expect(select).not.toMatch(/@change|@input|v-on:/)
		expect(select).toContain('v-model="exportFormat"')
	})

	it('starts on GLB, with no placeholder entry to pass through', () => {
		expect(PANEL).toMatch(/const exportFormat = ref\('glb'\)/)
		expect(select).not.toMatch(/<option value="">/)
		expect(select.match(/<option\b/g).length).toBeGreaterThan(5)
	})

	it('keeps its name and is not editable while an export runs or without a model', () => {
		expect(select).toContain(':aria-label="t(\'threedviewer\', \'Export model format\')"')
		expect(select).toContain(':disabled="!modelLoaded || exporting"')
		expect(select).toContain(':aria-busy=')
	})
})

describe('the Export button', () => {
	it('is a real button that does not submit anything', () => {
		expect(button).toContain('type="button"')
	})

	it('is named by its text, in the group the select shares', () => {
		expect(button).toContain("t('threedviewer', 'Export')")
		expect(template).toMatch(/class="tool-row" role="group" :aria-label="t\('threedviewer', 'Export Model'\)"/)
	})

	it('exports in the chosen format', () => {
		expect(button).toContain('@click="startExport"')
		expect(PANEL).toMatch(/emit\('export-model', exportFormat\.value, partsWritten\(\)\)/)
	})

	it('is off without a model and while an export runs, without dropping focus', () => {
		expect(button).toContain(':disabled="!modelLoaded"')
		// aria-disabled, not disabled, while running: a disabled button loses the keyboard's place
		expect(button).toMatch(/:aria-disabled="exporting (\|\| off\('export'\) )?\?/)
		expect(PANEL).toMatch(/if \(props\.exporting \|\| !props\.modelLoaded( \|\| off\('export'\))?\) return/)
	})

	it('shows no hover or pressed look while an export runs', () => {
		expect(PANEL).toMatch(/\.export-btn\.export-btn:hover:not\(:disabled, \[aria-disabled="true"\]\)\s*\{/)
		expect(PANEL).toMatch(/\.export-btn\.export-btn:active:not\(\[aria-disabled="true"\]\)\s*\{/)
	})
})

describe('the Record turntable button', () => {
	const record = /<button\b[^>]*@click="emit\('record-turntable'\)"[^>]*>[\s\S]*?<\/button>/.exec(template)[0]

	it('is a real button, named by its text', () => {
		expect(record).toContain('type="button"')
		expect(record).toContain("t('threedviewer', 'Record turntable')")
	})

	it('is disabled without a model, and where the browser cannot record video, with a title that says so', () => {
		expect(record).toContain(':disabled="!modelLoaded || !canRecordVideo"')
		expect(record).toContain(":title=\"canRecordVideo ? undefined : t('threedviewer', 'This browser can\\'t record video')\"")
	})
})

describe('the Save next to the model button', () => {
	const save = /<button\b[^>]*@click="saveExport"[^>]*>[\s\S]*?<\/button>/.exec(template)[0]
	const script = PANEL.slice(PANEL.indexOf('<script>'))

	it('is shown only to someone who may add files to the model\'s folder', () => {
		expect(save).toContain('v-if="canSaveExport"')
		expect(PANEL).toMatch(/canSaveExport: \{ type: Boolean, default: false \}/)
	})

	it('names the chosen format, and stays focusable while an export runs, as Export does', () => {
		expect(save).toContain('type="button"')
		expect(save).toContain("t('threedviewer', 'Save {format} next to the model', { format: exportFormat.toUpperCase() })")
		expect(save).toContain(':disabled="!modelLoaded"')
		expect(save).toContain(':aria-disabled="exporting || off(\'export\') ? \'true\' : null"')
	})

	it('asks for the chosen format, and nothing while an export runs, without a model, for a scan or without leave', () => {
		const handler = /const saveExport = \(\) => \{[\s\S]*?\n\t\t\}/.exec(script)[0]
		expect(handler).toContain("if (props.exporting || !props.modelLoaded || off('export') || !props.canSaveExport) return")
		expect(handler).toContain("emit('save-export', exportFormat.value, partsWritten())")
		expect(script).toMatch(/'save-export',/)
	})
})

describe('the "Only the parts showing" switch', () => {
	const script = PANEL.slice(PANEL.indexOf('<script>'))
	const row = /<ToggleSwitchRow\b[^>]*'Only the parts showing'[^>]*\/>/.exec(template)?.[0] ?? ''

	it('is the panel\'s switch row, under the export row, shown only while it is offered', () => {
		expect(row).toContain('v-if="shownOnlyOffered"')
		expect(row).toContain(':checked="exportShownOnly"')
		expect(row).toContain('@toggle="exportShownOnly = !exportShownOnly"')
		expect(template.indexOf(row)).toBeGreaterThan(template.indexOf('class="export-btn"'))
	})

	it('is offered while the Parts panel hides or isolates something, and not for a ZIP', () => {
		expect(script).toMatch(/const shownOnlyOffered = computed\(\(\) => offersShownOnly\(props\.parts\?\.summary, exportFormat\.value\)\)/)
		expect(script).toMatch(/const exportShownOnly = ref\(false\)/)
	})

	it('asks Export, Save and Send to Slicer for the parts showing only while it is offered and on', () => {
		expect(script).toMatch(/const shownOnly = \(\) => shownOnlyOffered\.value && exportShownOnly\.value/)
		expect(template).toContain("emit('send-to-slicer', partsWritten())")
		expect(script).toMatch(/const partsWritten = \(\) => \(\{ shownOnly: shownOnly\(\), chosenOnly: chosenOnly\(\), eachFile: eachFile\(\) \}\)/)
	})
})

describe('the "Only the parts chosen" switch', () => {
	const script = PANEL.slice(PANEL.indexOf('<script>'))
	const row = /<ToggleSwitchRow\b[^>]*'Only the parts chosen'[^>]*\/>/.exec(template)?.[0] ?? ''

	it('is the panel\'s switch row, under "Only the parts showing", shown only while it is offered', () => {
		expect(row).toContain('v-if="chosenOnlyOffered"')
		expect(row).toContain(':checked="exportChosenOnly"')
		expect(row).toContain('@toggle="exportChosenOnly = !exportChosenOnly"')
		expect(template.indexOf(row)).toBeGreaterThan(template.indexOf("'Only the parts showing'"))
	})

	it('is offered while Parts has parts chosen, and not for a ZIP', () => {
		expect(script).toMatch(/const chosenOnlyOffered = computed\(\(\) => offersChosenOnly\(props\.parts\?\.chosen, exportFormat\.value\)\)/)
		expect(script).toMatch(/const exportChosenOnly = ref\(false\)/)
	})

	it('asks Export, Save and Send to Slicer for the parts chosen only while it is offered and on', () => {
		expect(script).toMatch(/const chosenOnly = \(\) => chosenOnlyOffered\.value && exportChosenOnly\.value/)
	})
})

describe('the "Each to its own file" switch', () => {
	const script = PANEL.slice(PANEL.indexOf('<script>'))
	const row = /<ToggleSwitchRow\b[^>]*'Each to its own file'[^>]*\/>/.exec(template)?.[0] ?? ''

	it('is the panel\'s switch row, under "Only the parts chosen", shown only while it is offered', () => {
		expect(row).toContain('v-if="eachFileOffered"')
		expect(row).toContain(':checked="exportEachFile"')
		expect(row).toContain('@toggle="exportEachFile = !exportEachFile"')
		expect(template.indexOf(row)).toBeGreaterThan(template.indexOf("'Only the parts chosen'"))
	})

	it('is offered while only the parts chosen are written, two or more of them, and asked for only while offered and on', () => {
		expect(script).toMatch(/const eachFileOffered = computed\(\(\) => offersEachFile\(props\.parts\?\.chosen, exportFormat\.value, chosenOnly\(\)\)\)/)
		expect(script).toMatch(/const exportEachFile = ref\(false\)/)
		expect(script).toMatch(/const eachFile = \(\) => eachFileOffered\.value && exportEachFile\.value/)
	})
})
