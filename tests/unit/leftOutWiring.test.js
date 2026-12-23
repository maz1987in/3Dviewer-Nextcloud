/**
 * Both viewers say what a model's loader left out: the notice reaches the person only if
 * each hands it to its toasts, and the loaders that count it read one file, not several.
 */
import fs from 'node:fs'
import path from 'node:path'

const source = (file) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8')

test('the full viewer pushes the notice with its other warnings', () => {
	expect(source('src/components/ThreeViewer.vue')).toMatch(/const leftOut = leftOutToast\(loadedModel\.leftOut\)\s+if \(leftOut\) \{\s+warnings\.push\(leftOut\)/)
})

test('the light viewer pushes it when it loads a model of one file', () => {
	const single = source('src/views/ViewerComponent.vue').split('Model loaded successfully').at(-1)
	expect(single).toMatch(/const leftOut = leftOutToast\(result\.leftOut\)\s+if \(leftOut\) \{\s+this\.\$emit\('push-toast', leftOut\)/)
})
