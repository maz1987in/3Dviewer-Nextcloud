/**
 * The Parts panel's "IFC types": one switch per element type, in a list that is closed
 * until opened, shown only for an IFC model whose elements were named. Read out of the
 * component's source, as the other panel tests are, so what is checked is what ships;
 * what the switches do is pinned in usePartsTree.test.js and parts-list.spec.ts.
 */

const { readFileSync } = require('fs')
const { join } = require('path')
const { stripHtmlComments } = require('./helpers/stripHtmlComments.js')

const SOURCE = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'PartsTree.vue'), 'utf8')
const template = stripHtmlComments(SOURCE.slice(SOURCE.indexOf('<template>'), SOURCE.indexOf('</template>\n\n<script>')))
const script = SOURCE.slice(SOURCE.indexOf('<script>'))
// Up to the class: the v-if before it holds a ">"
const types = /<details\b[^\n]*class="parts-types"[\s\S]*?<\/details>/.exec(template)?.[0] ?? ''

describe('IFC types', () => {
	it('is a list closed until opened, there only when the model has types, between the filter and the tree', () => {
		expect(types).toContain('v-if="types.length > 0"')
		expect(types).not.toContain(' open')
		// An IFC's element types, or a Rhino model's layers
		expect(types).toMatch(/<summary>\s*\{\{ typesKind === 'layers' \? t\('threedviewer', 'Layers'\) : t\('threedviewer', 'IFC types'\) \}\}\s*<\/summary>/)
		expect(script).toContain("const typesKind = computed(() => props.parts?.typesKind ?? null)")
		expect(template.indexOf(types)).toBeGreaterThan(template.indexOf('class="parts-filter"'))
		expect(template.indexOf(types)).toBeLessThan(template.indexOf('class="parts-tree"'))
	})

	it('has one switch per type, on while any of its elements is shown, which hides them all or shows them all', () => {
		expect(types).toMatch(/<ToggleSwitchRow v-for="type in types"/)
		expect(types).toContain(':key="type.label"')
		expect(types).toContain(':checked="type.shown > 0"')
		expect(types).toContain(':label="typeText(type)"')
		expect(types).toContain('@toggle="parts.setTypeHidden(type.label, type.shown > 0)"')
		expect(script).toMatch(/components: \{[^}]*ToggleSwitchRow/)
	})

	it('names each switch by its type and count, and says how many are shown when only some are', () => {
		const typeText = /const typeText = \(type\) => [\s\S]*?\n\t\t\n|const typeText = \(type\) => [\s\S]*?\n\n/.exec(script)?.[0] ?? ''
		expect(typeText).toContain("t('threedviewer', '{type}, {count}', { type: type.label, count: type.count })")
		expect(typeText).toContain("t('threedviewer', '{type}, {shown} of {count} shown', { type: type.label, shown: type.shown, count: type.count })")
		expect(typeText).toMatch(/type\.shown > 0 && type\.shown < type\.count/)
	})
})
