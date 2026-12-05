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
