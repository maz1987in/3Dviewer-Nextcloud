/**
 * The Edges switch, wired: which models the viewers draw the edges of, what the switch and a
 * view link change, and what the app remembers. Read out of the components' source, as the
 * other wiring tests are; the lines themselves are pinned in edges/modelEdges.test.js and the
 * browser (tests/playwright/edges.spec.ts).
 */
const { readFileSync } = require('fs')
const { join } = require('path')

const read = (name) => readFileSync(join(__dirname, '..', '..', 'src', ...name.split('/')), 'utf8')
const APP = read('App.vue')
const VIEWER = read('components/ThreeViewer.vue')
const LIGHT = read('views/ViewerComponent.vue')
const method = (source, start) => new RegExp(`\\n\\t\\t${start}[\\s\\S]*?\\n\\t\\t\\},?\\n`).exec(source)?.[0] ?? ''

test('the viewer draws those of the open model and of the one compared, but not of the ghost', () => {
	expect(VIEWER).toMatch(/\(\) => \[props\.edges, modelRoot\.value, comparison\.comparisonModel\.value, comparison\.overlayActive\.value\],\s*\(\[on, root, compared, ghost\]\) => modelEdges\.show\(scene\.value, on && root \? \[root, ghost \? null : compared\] : \[\]\)/)
	expect(/onBeforeUnmount\(\(\) => \{[\s\S]*?\n\t\t\}\)/g[Symbol.match](VIEWER).join()).toContain('modelEdges.clear()')
})

test('the switch changes what files of its kind open with, and shows off when they are too large', () => {
	const toggle = method(APP, 'onToggleEdges\\(\\) \\{')
	expect(toggle).toMatch(/if \(this\.isOff\('shading'\)\) \{\s*return/)
	expect(toggle).toMatch(/if \(!this\.edgesFit\) \{\s*this\.pushToast\([^\n]*too large[^\n]*\s*return/)
	expect(toggle).toMatch(/\[edgesKind\(this\.currentFilename\)\]: !this\.edges \}\s*this\.viewEdges = null\s*saveEdgesChoice\(this\.edgesChoice\)/)
	expect(APP).toContain(':edges="edges && edgesFit"')
	expect(APP).toContain('@edgesFitChanged="edgesFit = $event"')
	expect(VIEWER).toContain('emit(\'edgesFitChanged\', withinEdgeLimits(outlinedMeshes(toRaw(root))))')
})

test('a view link and a bookmark show them without choosing them, for the file open only', () => {
	expect(VIEWER).toContain('edges: unshaded ? undefined : view.edges,')
	const applied = method(APP, 'onViewApplied\\(')
	expect(applied).toMatch(/if \(edges !== undefined\) \{\s*this\.viewEdges = edges/)
	expect(applied).not.toContain('edgesChoice')
	expect(method(APP, 'onViewerMounted\\(\\) \\{')).toContain('viewEdges: null,')
	expect(APP).toMatch(/if \(display\.edges !== undefined\) \{\s*this\.viewEdges = display\.edges/)
})

test('the light viewer draws them for a CAD file, or as the link says, and for a design drawn again', () => {
	expect(method(LIGHT, 'showEdges\\(\\) \\{')).toMatch(/this\.linkEdges \?\? \(edgesKind\(this\.effectiveFilename\) === 'cad' && readEdgesChoice\(\)\.cad\)/)
	expect(LIGHT.match(/this\.showEdges\(\)/g)).toHaveLength(2)
	expect(LIGHT).toContain('modelEdges: useModelEdges({ limits: LIGHT_EDGE_LIMITS })')
	expect(method(LIGHT, 'cleanup\\(\\) \\{')).toContain('this.modelEdges.clear()')
	expect(method(LIGHT, 'async copyViewLink\\(\\) \\{')).toMatch(/if \(this\.linkEdges !== null\) \{\s*view\.edges = this\.linkEdges/)
})
