/**
 * Every slider in Personal Settings for the size of markers and labels sets something the
 * viewer reads. The two for the labels' width went on being offered after a label's width
 * came to follow its text, and moved nothing.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { VISUAL_SIZING_SETTINGS } from '../../src/config/viewer-config.js'

const source = (file) => readFileSync(join(__dirname, '../../src', file), 'utf8')

const offered = [...source('views/PersonalSettings.vue').matchAll(/'visualSizing\.(\w+)\.(\w+)'/g)].map(([, tool, key]) => [tool, key])

test('markers, lines and labels can be set', () => {
	expect(offered).toEqual(expect.arrayContaining([['annotation', 'labelHeightPercent'], ['measurement', 'labelHeightPercent']]))
})

test.each(offered)('%s: %s has a default, and is read where the marker is drawn', (tool, key) => {
	expect(VISUAL_SIZING_SETTINGS[tool][key]).toEqual(expect.any(Number))
	expect(source(`composables/use${tool[0].toUpperCase()}${tool.slice(1)}.js`)).toContain(`_SIZING.${key}`)
})
