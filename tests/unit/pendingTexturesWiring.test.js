/**
 * The viewer's side of textures that arrive after the model: they alone are read again, for
 * the model they belong to. `useModelStats.test.js` covers the reading; the 6,000-line
 * viewer is read here rather than mounted.
 */

const { readFileSync } = require('fs')
const { join } = require('path')

const viewer = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'ThreeViewer.vue'), 'utf8')

test('the viewer follows the textures of the model it shows, and measures it once a load', () => {
	expect(viewer).toMatch(/followPendingTextures\(shown, \(\) => modelRoot\.value === shown\)/)
	expect(viewer).not.toMatch(/setInterval\([\s\S]{0,300}analyzeModel/)
})
