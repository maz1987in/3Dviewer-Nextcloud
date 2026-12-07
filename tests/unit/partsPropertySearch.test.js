/**
 * The Parts filter searches properties: a row found by one shows it, a screen reader hears
 * it, and the count says when an IFC model's properties are still being read or could not
 * be. Read out of the component's source, as the other panel tests are; what is found is
 * pinned in partSearch.test.js, usePartsTree.test.js and parts-list.spec.ts.
 */

const { readFileSync } = require('fs')
const { join } = require('path')
const { stripHtmlComments } = require('./helpers/stripHtmlComments.js')

const SOURCE = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'PartsTree.vue'), 'utf8')
const template = stripHtmlComments(SOURCE.slice(SOURCE.indexOf('<template>'), SOURCE.indexOf('</template>\n\n<script>')))
const script = SOURCE.slice(SOURCE.indexOf('<script>'), SOURCE.indexOf('</script>'))

describe('searching properties in the Parts panel', () => {
	it('names the filter and its empty list for both names and properties', () => {
		expect(template).toContain(":aria-label=\"t('threedviewer', 'Filter parts by name or property')\"")
		expect(template).toContain("t('threedviewer', 'No part has that name or property.')")
	})

	it('shows the property a row was found by in place of where it is', () => {
		expect(template).toMatch(/<span v-if="item\.row\.matched" class="parts-secondary">\{\{ propertyText\(item\.row\.matched\) \}\}<\/span>\s*<span v-else-if="item\.row\.path"/)
	})

	it('writes the property as text, which Vue escapes as it draws it', () => {
		// Neither escaped nor sanitised as HTML: "Doors & Windows" would show as "&amp;", and
		// DOMPurify would drop a value such as "<Unnamed>"
		expect(script).toContain("t('threedviewer', '{name}: {value}', { name: property.name, value: property.value }, undefined, { escape: false, sanitize: false })")
	})

	it('says the property, then where the row is, to a screen reader', () => {
		const rowName = /const rowName = \(row\) => \{[\s\S]*?\n\t\t\}/.exec(script)?.[0] ?? ''
		expect(rowName).toMatch(/const said = \[row\.label\]\s*if \(row\.matched\) \{\s*said\.push\(propertyText\(row\.matched\)\)\s*\}\s*if \(row\.path\)/)
	})

	it('says how many parts match, and how many of them are listed, when not all are', () => {
		const countText = /const countText = computed\(\(\) => \{[\s\S]*?\n\t\t\}\)/.exec(script)?.[0] ?? ''
		expect(countText).toMatch(/summary\.value\.truncated\s*\? n\('threedviewer', '%n match, the first \{listed\} listed', '%n matches, the first \{listed\} listed', summary\.value\.matches, \{ listed: summary\.value\.listed \}\)/)
		expect(countText).not.toContain('The first {count} matches')
	})

	it('says when an IFC model\'s properties are being read, or could not be', () => {
		const countText = /const countText = computed\(\(\) => \{[\s\S]*?\n\t\t\}\)/.exec(script)?.[0] ?? ''
		expect(countText).toMatch(/propertySearch === 'reading'\) \{\s*return t\('threedviewer', '\{matches\}, searching properties…', \{ matches \}\)/)
		expect(countText).toMatch(/propertySearch === 'failed'\) \{\s*return t\('threedviewer', '\{matches\}, properties could not be searched', \{ matches \}\)/)
	})
})
