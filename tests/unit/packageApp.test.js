/**
 * @jest-environment node
 *
 * The package a release uploads. The App Store refuses one over 30 MB only once the release
 * is tagged and on GitHub, so the script that makes it refuses it first, and leaves out what
 * a server never reads.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const SCRIPT = resolve(__dirname, '../../scripts/package-app.sh')

let root
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'package-app-')) })
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** Write files under the fake checkout. */
const checkout = (files) => {
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(root, 'app', path)), { recursive: true })
		writeFileSync(join(root, 'app', path), content)
	}
}

const run = (...args) => spawnSync('sh', [SCRIPT, ...args], { cwd: join(root, 'app'), encoding: 'utf8' })

const packed = (archive) => execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' })
	.split('\n').filter((path) => path && !path.endsWith('/')).sort()

test('packs what a server needs, and none of what builds, tests or shows the app', () => {
	checkout({
		'appinfo/info.xml': 'x',
		'lib/A.php': 'x',
		'js/main.mjs': 'x',
		'js/main.mjs.map': 'x',
		'img/app.svg': 'x',
		'vendor/someone/src/B.php': 'x',
		'vendor/someone/tests/C.php': 'x',
		'src/main.js': 'x',
		'img/screenshots/01.png': 'x',
		'package-lock.json': 'x',
		'node_modules/a/index.js': 'x',
		'tests/a.test.js': 'x',
		'docs/README.md': 'x',
		'scripts/a.mjs': 'x',
		'.git/HEAD': 'x',
	})

	const result = run('threedviewer', 'app.tar.gz')

	expect(result.stderr).toBe('')
	expect(result.status).toBe(0)
	expect(packed(join(root, 'app', 'app.tar.gz'))).toEqual([
		'threedviewer/appinfo/info.xml',
		'threedviewer/img/app.svg',
		'threedviewer/js/main.mjs',
		'threedviewer/lib/A.php',
		'threedviewer/vendor/someone/src/B.php',
	])
})

test('refuses a package the App Store would refuse', () => {
	checkout({ 'js/big.wasm': randomBytes(31 * 1024 * 1024) })

	const result = run('threedviewer', 'app.tar.gz')

	expect(result.status).toBe(1)
	expect(result.stderr).toContain('30 MB')
	expect(existsSync(join(root, 'app', 'app.tar.gz'))).toBe(false)
})
