/**
 * Lay on a face, wired through the viewer: while Print check asks for a face, a click on
 * the canvas goes to it and to no other tool; the card's events reach Print check, and its
 * state reaches the card. Read out of the component's source, as the other wiring tests are;
 * what laying does is pinned in usePrintCheck.test.js and the browser test.
 */
const { readFileSync } = require('fs')
const { join } = require('path')

const SOURCE = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'ThreeViewer.vue'), 'utf8')
const onCanvasClick = /const onCanvasClick = \(event\) => \{[\s\S]*?\n\t\t\}\n/.exec(SOURCE)?.[0] ?? ''

test('while Print check asks for a face, a click goes to it before any other tool, and stops there', () => {
	expect(onCanvasClick).toMatch(/if \(printCheck\.value\?\.layAt\(event, camera\.camera\.value\)\) \{\s*return\s*\}/)
	const lay = onCanvasClick.indexOf('layAt')
	for (const other of ['handleMeshPickClick', 'measurement.handleClick', 'annotation.handleClick', 'partsApi.value.handleClick']) {
		expect(lay).toBeLessThan(onCanvasClick.indexOf(other))
	}
})

test('a press on the canvas reaches Print check, so a drag to turn the view lays nothing', () => {
	const onPointerDown = /const onCanvasPointerDown = \(event\) => \{[\s\S]*?\n\t\t\}\n/.exec(SOURCE)?.[0] ?? ''
	expect(onPointerDown).toContain('printCheck.value?.notePointerDown(event)')
})

test('the card\'s events reach Print check, and its state the card', () => {
	expect(SOURCE).toContain('@layFace="printCheck.setLaying"')
	expect(SOURCE).toContain('@undoLay="printCheck.undoLay()"')
	expect(SOURCE).toContain('laying: check.laying.value,')
	expect(SOURCE).toContain('canUndoLay: check.canUndoLay.value,')
	expect(SOURCE).toContain('@layBestSide="printCheck.layBestSide()"')
	expect(SOURCE).toContain('findingBestSide: check.findingBestSide.value,')
	expect(SOURCE).toContain('alreadyBest: check.alreadyBest.value,')
})

test('turning on another tool that takes clicks stops asking for a face, so its click is its own', () => {
	const stop = /watch\(\(\) => measurement\.isActive\.value \|\| annotation\.isActive\.value \|\| transformGizmo\.isActive\.value \|\| isPickingMesh\.value,\s*\(taken\) => \{\s*if \(taken\) \{\s*printCheck\.value\?\.setLaying\(false\)/
	expect(SOURCE).toMatch(stop)
})
