/**
 * The parts chosen in a view link, wired: the viewer's view carries them, a link's choice is
 * applied after its hidden parts so no hide covers it, and a bookmark's link, which is the
 * bookmark's view, carries none. Read out of the components' source, as the other wiring
 * tests are; what is captured and chosen is pinned in usePartsTree.test.js and the browser.
 */
const { readFileSync } = require('fs')
const { join } = require('path')

const read = (name) => readFileSync(join(__dirname, '..', '..', 'src', ...name.split('/')), 'utf8')
const APP = read('App.vue')
const VIEWER = read('components/ThreeViewer.vue')

test('the viewer\'s view carries the parts chosen', () => {
	expect(VIEWER).toContain('chosen: partsApi.value?.captureChosen?.() ?? null,')
})

test('a link\'s choice is applied once its hidden parts are, through the Parts panel', () => {
	expect(VIEWER).toMatch(/const hiding = view\.parts \? applyLinkedParts\(view\.parts, \{ announce: true \}\) : null/)
	expect(VIEWER).toMatch(/if \(view\.chosen\) \{\s*Promise\.resolve\(hiding\)\.then\(\(\) => applyLinkedChoice\(view\.chosen\)\)/)
	const apply = /const applyLinkedChoice = async \(chosen\) => \{[\s\S]*?\n\t\t\}\n/.exec(VIEWER)?.[0] ?? ''
	expect(apply).toContain('await loadParts()')
	expect(apply).toMatch(/if \(modelRoot\.value !== root \|\| !partsApi\.value\) \{\s*return null/)
	expect(apply).toContain('return partsApi.value.applyChosen(chosen)')
})

test('a bookmark\'s link carries no choice', () => {
	const copy = /async onCopyBookmarkLink\(index\) \{[\s\S]*?\n\t\t\},\n/.exec(APP)?.[0] ?? ''
	expect(copy).toMatch(/if \(view\) \{\s*delete view\.chosen/)
})
