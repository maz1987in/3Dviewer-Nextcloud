/**
 * The Parts panel chooses several parts: the tree says so, a click passes on whether Ctrl,
 * ⌘ or Shift was held, the keys of the WAI-ARIA multi-select tree are there, and the
 * buttons act on every part chosen. Read out of the component's source, as the other
 * panel tests are; what choosing does is pinned in usePartsTree.test.js and
 * parts-list.spec.ts.
 */

const { readFileSync } = require('fs')
const { join } = require('path')
const { stripHtmlComments } = require('./helpers/stripHtmlComments.js')

const SOURCE = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'PartsTree.vue'), 'utf8')
const template = stripHtmlComments(SOURCE.slice(SOURCE.indexOf('<template>'), SOURCE.indexOf('</template>\n\n<script>')))
const script = SOURCE.slice(SOURCE.indexOf('<script>'), SOURCE.indexOf('</script>'))
const actions = /<div class="parts-actions"[\s\S]*?<\/div>/.exec(template)?.[0] ?? ''

describe('choosing several parts', () => {
	it('is a tree that says several rows can be chosen', () => {
		expect(template).toMatch(/role="tree"\s+aria-multiselectable="true"/)
		expect(template).toContain(':aria-selected="item.row.selected ? \'true\' : \'false\'"')
	})

	it('chooses a run of rows with Shift, adds or takes out one with Ctrl or ⌘, and otherwise one', () => {
		expect(template).toContain('@click="onRowClick(item.row, $event)"')
		const selectMode = /const selectMode = \(event\) => \{[\s\S]*?\n\t\t\}/.exec(script)?.[0] ?? ''
		expect(selectMode).toMatch(/if \(event\.shiftKey\) \{\s*return 'range'/)
		expect(selectMode).toContain("return event.ctrlKey || event.metaKey ? 'toggle' : 'only'")
		expect(script).toContain('props.parts.select(row.id, selectMode(event))')
	})

	it('takes Ctrl+Space, Shift+Space and Shift with the arrows, and leaves other Ctrl keys alone', () => {
		expect(script).toContain("if (event.altKey || (command && event.key !== ' ')) {")
		expect(script).toMatch(/case ' ':\s*if \(row\) \{\s*props\.parts\.select\(row\.id, selectMode\(event\)\)/)
		// Enter still chooses one
		expect(script).toMatch(/case 'Enter':\s*if \(row\) \{\s*props\.parts\.select\(row\.id\)\s*\}/)
		expect(script).toMatch(/case 'ArrowDown':\s*if \(event\.shiftKey\) \{\s*extendTo\(activeIndex\.value \+ 1\)/)
		expect(script).toMatch(/case 'ArrowUp':\s*if \(event\.shiftKey\) \{\s*extendTo\(activeIndex\.value - 1\)/)
	})

	it('has buttons that act on every part chosen', () => {
		expect(actions).toContain('@click="parts.toggleHidden(chosen.ids)"')
		expect(actions).toContain('@click="parts.isolate(chosen.ids)"')
		expect(actions).toContain('@click="parts.zoomToPart(chosen.ids)"')
		expect(actions).toContain(':aria-pressed="chosen.isolated ? \'true\' : \'false\'"')
		expect(actions).toContain(':disabled="chosen.count === 0 || chosen.covered"')
		expect(actions).toContain("t('threedviewer', 'Selected parts')")
		expect(actions).toContain("t('threedviewer', 'Show only these parts')")
	})

	it('says how many are chosen and lists their names, in place of one part\'s properties', () => {
		const list = /<div v-else-if="several" class="parts-detail">[\s\S]*?<\/div>/.exec(template)?.[0] ?? ''
		expect(list).toContain("n('threedviewer', '%n part chosen', '%n parts chosen', chosen.count)")
		expect(list).toMatch(/<li v-for="\(name, i\) in chosen\.names"/)
		expect(list).toContain("n('threedviewer', 'and %n more', 'and %n more', chosen.more)")
	})
})

describe('choosing several on a touch screen', () => {
	const row = /<div v-for="item in windowed"[\s\S]*?>\n/.exec(template)?.[0] ?? ''

	it('times a touch hold on each row, stops its menu, and lets a scroll end it', () => {
		expect(row).toContain('@pointerdown="onRowPointerDown(item.row, $event)"')
		expect(row).toContain('@pointermove="press.move($event)"')
		expect(row).toContain('@pointerup="press.up($event)"')
		expect(row).toContain('@pointercancel="press.cancel()"')
		expect(row).toContain('@contextmenu="onRowContextMenu($event)"')
		expect(script).toMatch(/const onScroll = \(event\) => \{[\s\S]*?press\.cancel\(\)/)
		// Not from the twisty or the eye, which keep their own taps
		expect(script).toContain("event.target.closest?.('.parts-twisty, .parts-eye')")
	})

	it('adds the row held, and in that mode a tap adds a row or takes it out', () => {
		expect(script).toMatch(/onPress: \(id\) => \{[\s\S]*?choosingSeveral\.value = true[\s\S]*?props\.parts\.select\(id, 'toggle'\)/)
		const onRowClick = /const onRowClick = \(row, event\) => \{[\s\S]*?\n\t\t\}/.exec(script)?.[0] ?? ''
		expect(onRowClick).toContain('if (press.takeClick()) {')
		expect(onRowClick).toContain("choosingSeveral.value && !event.shiftKey ? 'toggle' : selectMode(event)")
	})

	it('starts the hold when the browser\'s own does, and ends it with the panel or the model', () => {
		expect(script).toMatch(/const onRowContextMenu = \(event\) => \{\s*if \(press\.held\(\)\) \{\s*event\.preventDefault\(\)\s*press\.now\(\)/)
		expect(script).toMatch(/onBeforeUnmount\(\(\) => \{[\s\S]*?press\.cancel\(\)/)
		expect(script).toMatch(/watch\(\(\) => props\.parts, \(current, previous\) => \{[\s\S]*?press\.cancel\(\)/)
		// A row gone from the list by the time the hold fires is not chosen
		expect(script).toMatch(/onPress: \(id\) => \{\s*if \(!props\.parts \|\| !rows\.value\.some\(\(row\) => row\.id === id\)\) \{\s*return/)
		// The tree's own adding follows the mode, for a tap on the model
		expect(script).toMatch(/watch\(choosingSeveral, \(on\) => props\.parts\?\.setAdding\(on\)\)/)
	})

	it('says so with a bar and Done, ends with nothing chosen or another model, and hints once', () => {
		const bar = /<div v-if="choosingSeveral" class="parts-several-bar"[\s\S]*?<\/div>/.exec(template)?.[0] ?? ''
		expect(bar).toContain("t('threedviewer', 'Tap parts to add or take them out')")
		expect(bar).toContain('@click="choosingSeveral = false"')
		expect(bar).toContain("t('threedviewer', 'Done')")
		expect(script).toMatch(/watch\(\(\) => chosen\.value\.count, \(count\) => \{\s*if \(count === 0\) \{\s*choosingSeveral\.value = false/)
		expect(script).toMatch(/watch\(\(\) => props\.parts, \(current, previous\) => \{[\s\S]*?choosingSeveral\.value = false/)
		expect(template).toContain("t('threedviewer', 'Press and hold a part to choose several')")
		expect(script).toContain("'threedviewer.partsHoldLearned'")
	})
})

describe('choosing every row listed', () => {
	it('takes Ctrl+A and ⌘+A in the list, and keeps them from the page', () => {
		const onKeydown = /const onKeydown = \(event\) => \{[\s\S]*?\n\t\t\}\n/.exec(script)?.[0] ?? ''
		expect(onKeydown).toMatch(/if \(command && !event\.altKey && isSelectAllKey\(event\)\) \{\s*props\.parts\.selectAll\(\)\s*event\.preventDefault\(\)\s*event\.stopPropagation\(\)\s*return\s*\}/)
		// Before the guard that leaves other Ctrl keys to the page
		expect(onKeydown.indexOf('selectAll')).toBeLessThan(onKeydown.indexOf("if (event.altKey || (command && event.key !== ' ')) {"))
	})

	it('has Select all beside Done while choosing several by touch', () => {
		const bar = /<div v-if="choosingSeveral" class="parts-several-bar"[\s\S]*?<\/div>/.exec(template)?.[0] ?? ''
		expect(bar).toMatch(/<button type="button" class="parts-btn" @click="parts\.selectAll\(\)">\s*\{\{ t\('threedviewer', 'Select all'\) \}\}/)
	})
})

describe('the key that selects all', () => {
	// The function as the component has it, run on its own
	const body = /const isSelectAllKey = \(event\) => ([^\n]+)\n/.exec(script)?.[1] ?? 'false'
	// eslint-disable-next-line no-new-func
	const isSelectAllKey = new Function('event', `return ${body}`)

	it('is A on a Latin layout, with or without Caps Lock', () => {
		expect(isSelectAllKey({ key: 'a', code: 'KeyA' })).toBe(true)
		expect(isSelectAllKey({ key: 'A', code: 'KeyA' })).toBe(true)
	})

	it('is the A key on a layout whose letter there is not Latin, as the browser takes it', () => {
		expect(isSelectAllKey({ key: 'ش', code: 'KeyA' })).toBe(true)
		expect(isSelectAllKey({ key: 'ф', code: 'KeyA' })).toBe(true)
	})

	it('is not the key at A\'s place when it types another Latin letter, as Q on AZERTY', () => {
		expect(isSelectAllKey({ key: 'q', code: 'KeyA' })).toBe(false)
		expect(isSelectAllKey({ key: 'a', code: 'KeyQ' })).toBe(true)
	})
})

describe('saying how many are chosen', () => {
	it('is a status, read out when Select all chooses several', () => {
		const list = /<div v-else-if="several" class="parts-detail">[\s\S]*?<\/div>/.exec(template)?.[0] ?? ''
		expect(list).toMatch(/<p class="parts-detail-name" role="status">\s*\{\{ n\('threedviewer', '%n part chosen', '%n parts chosen', chosen\.count\) \}\}/)
	})
})

describe('a choice made before the list was shown, by a view link', () => {
	it('the list goes to the row chosen when it first shows, as it follows one chosen later', () => {
		expect(script).toMatch(/watch\(\(\) => props\.parts\?\.selectedId, async \(id\) => \{[\s\S]*?scrollTo\(rows\.value\.findIndex\(\(row\) => row\.id === id\)\)\s*\}, \{ immediate: true \}\)/)
	})
})
