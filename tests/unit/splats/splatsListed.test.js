/** @jest-environment node */
/**
 * The README, the app store text and the pictures name every splat format the viewer opens.
 */
import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'
import { SPLAT_EXTENSIONS } from '../../../src/splats/splatExtensions.js'
import { SUPPORTED_FORMATS } from '../../../src/config/viewer-config.js'

const root = resolve(__dirname, '../../..')
const text = (file) => readFileSync(resolve(root, file), 'utf8')
const line = (file, start) => text(file).split('\n').find((each) => each.startsWith(start)) ?? ''

test.each(SPLAT_EXTENSIONS)('.%s is in the README and in the app store text', (extension) => {
	expect(line('README.md', '- **Gaussian Splats**')).toContain(`\`.${extension}\``)
	expect(line('README.md', `| ${extension.toUpperCase()} `)).toContain(`\`.${extension}\``)
	expect(line('appinfo/info.xml', '- **Gaussian splats:**')).toContain(`.${extension}`)
})

test.each(SPLAT_EXTENSIONS)('.%s has a picture with its name', (extension) => {
	const file = `img/filetypes/${extension}.svg`
	expect(existsSync(resolve(root, file))).toBe(true)
	expect(text(file)).toContain(`>${extension.toUpperCase()}</`)
})

test('the texts count every extension the viewer opens', () => {
	const count = Object.keys(SUPPORTED_FORMATS).length
	expect(text('README.md')).toContain(`${count} extensions across`)
	expect(text('docs/README.md')).toContain(`${count} extensions across`)
	expect(text('appinfo/info.xml')).toContain(`${count} file extensions`)
})
