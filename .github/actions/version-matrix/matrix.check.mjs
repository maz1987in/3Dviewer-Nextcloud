/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { findVersions, newestPackaged, outputsOf, supportedRange } from './matrix.mjs'

// Not named *.test.mjs, which Jest would take for one of the app's
const listed = JSON.parse(readFileSync(new URL('./versions.json', import.meta.url), 'utf8'))
// A list of the tests' own, so that bringing versions.json up to date breaks none of them
const table = {
	nextcloud: {
		31: { branch: 'stable31', phpMin: '8.1', phpMax: '8.4' },
		32: { branch: 'stable32', phpMin: '8.1', phpMax: '8.4' },
		33: { branch: 'stable33', phpMin: '8.2', phpMax: '8.5' },
		34: { branch: 'stable34', phpMin: '8.2', phpMax: '8.5' },
		35: { branch: 'stable35', phpMin: '8.3', phpMax: '8.5' },
		36: { branch: 'master', phpMin: '8.3', phpMax: '8.6' },
	},
	php: ['8.1', '8.2', '8.3', '8.4', '8.5', '8.6'],
}
const infoXml = readFileSync(new URL('../../../appinfo/info.xml', import.meta.url), 'utf8')

const check = (min, below) => `<?php\nif (PHP_VERSION_ID < ${min}) {\n\texit(1);\n}\nif (PHP_VERSION_ID >= ${below}) {\n\texit(1);\n}\n`
const SERVERS = {
	stable31: check(80100, 80500),
	stable32: check(80100, 80500),
	stable33: check(80200, 80600),
	stable34: check(80200, 80600),
	stable35: check(80300, 80600),
	master: check(80300, 80700),
}

/** GitHub with these branches and PHP releases; `broken` says which requests go wrong, and how */
function github({ servers = SERVERS, php = [], broken = () => null } = {}) {
	const asked = []
	const get = async (url) => {
		asked.push(url)
		const failure = broken(url, asked.filter((other) => other === url).length)
		if (failure instanceof Error) {
			throw failure
		}
		if (failure) {
			return failure
		}
		const branch = url.match(/nextcloud\/server\/([^/]+)\//)?.[1]
		const body = branch ? servers[branch] : (php.includes(url.match(/php-src\/php-(\d+\.\d+)\.0\//)?.[1]) ? 'ok' : undefined)
		return body === undefined ? { status: 404, body: '404: Not Found' } : { status: 200, body }
	}
	return { asked, get }
}

async function find(options = {}) {
	const warnings = []
	const waits = []
	const found = await findVersions({
		range: { min: 31, max: 36 },
		table,
		warn: (text) => warnings.push(text),
		wait: async (ms) => { waits.push(ms) },
		...options,
	})
	return { found, outputs: outputsOf(found), warnings, waits }
}

/** What icewind1991/nextcloud-version-matrix gave on 2026-12-26, and the server matrix, which is this action's own */
const TODAY = {
	'ocp-matrix': { include: [
		{ 'php-versions': '8.4', 'ocp-version': 'dev-stable31' },
		{ 'php-versions': '8.4', 'ocp-version': 'dev-stable32' },
		{ 'php-versions': '8.5', 'ocp-version': 'dev-stable33' },
		{ 'php-versions': '8.5', 'ocp-version': 'dev-stable34' },
		{ 'php-versions': '8.5', 'ocp-version': 'dev-stable35' },
		{ 'php-versions': '8.6', 'ocp-version': 'dev-master' },
	] },
	'server-matrix': { include: [
		{ server: 'stable31', php: '8.4' },
		{ server: 'stable32', php: '8.4' },
		{ server: 'stable33', php: '8.5' },
		{ server: 'stable34', php: '8.5' },
		{ server: 'stable35', php: '8.5' },
		{ server: 'master', php: '8.6' },
	] },
	'php-versions': ['8.1', '8.2', '8.3', '8.4', '8.5', '8.6'],
	'php-min': '8.1',
	'php-max': '8.6',
	'branches-max': 'master',
}

test('gives the list there was, from GitHub', async () => {
	const { outputs, warnings } = await find({ get: github().get })
	assert.deepEqual(outputs, TODAY)
	assert.deepEqual(warnings, [])
})

test('asks again when GitHub stumbles, and says nothing of it once it answers', async () => {
	const stumble = [new Error('socket hang up'), { status: 503, body: '' }, { status: 200, body: '' }]
	const { get } = github({ broken: (url, time) => stumble[time - 1] ?? null })
	const { outputs, warnings, waits } = await find({ get })
	assert.deepEqual(outputs, TODAY)
	assert.deepEqual(warnings, [])
	assert.ok(waits.length > 0)
})

test('uses the list in the repository when GitHub does not answer, and says so for each version', async () => {
	const { outputs, warnings } = await find({ get: github({ broken: () => ({ status: 429, body: '' }) }).get })
	assert.deepEqual(outputs, TODAY)
	assert.equal(warnings.length, 6)
	assert.match(warnings[0], /Nextcloud 31.*versions\.json.*stable31.*8\.1.*8\.4/)
})

test('says when it is the server that it cannot read, as with a limit of "below 9.0"', async () => {
	const servers = { ...SERVERS, master: check(80300, 90000) }
	const { outputs, warnings } = await find({ get: github({ servers }).get })
	assert.deepEqual(outputs, TODAY)
	assert.equal(warnings.length, 1)
	assert.match(warnings[0], /versioncheck\.php.*Nextcloud 36.*can't be read/)
	const range = { min: 31, max: 37 }
	await assert.rejects(find({ range, get: github({ servers: { ...servers, stable36: SERVERS.master } }).get }), /versioncheck\.php.*Nextcloud 37.*can't be read.*versions\.json/)
})

test('does not take a branch that cannot be found for one that never was: no stable version turns into master', async () => {
	const { stable33, ...servers } = SERVERS
	const { outputs, warnings } = await find({ get: github({ servers }).get })
	assert.deepEqual(outputs, TODAY)
	assert.equal(warnings.length, 1)
	assert.match(warnings[0], /Nextcloud 33/)
})

test('follows a release that got its branch, and asks for the list to be brought up to date', async () => {
	const { outputs, warnings } = await find({ get: github({ servers: { ...SERVERS, stable36: check(80300, 80700) } }).get })
	assert.equal(outputs['branches-max'], 'stable36')
	assert.equal(outputs['ocp-matrix'].include.at(-1)['ocp-version'], 'dev-stable36')
	assert.equal(warnings.length, 1)
	assert.match(warnings[0], /out of date.*Nextcloud 36.*stable36/)
})

test('fails rather than guess at a version the list does not know', async () => {
	const range = { min: 31, max: 37 }
	await assert.rejects(find({ range, get: github({ broken: () => new Error('offline') }).get }), /Nextcloud 37.*versions\.json/)
	// Two versions can't both be the one in development
	await assert.rejects(find({ range, get: github().get }), /36.*37.*master/)
	const servers = { ...SERVERS, stable36: check(80300, 80700) }
	const { outputs } = await find({ range, get: github({ servers }).get })
	assert.deepEqual(outputs['ocp-matrix'].include.map((row) => row['ocp-version']).slice(-2), ['dev-stable36', 'dev-master'])
})

test('lists a newer PHP once it is released, and fails when that cannot be found out', async () => {
	const servers = { ...SERVERS, master: check(80300, 80800) }
	assert.deepEqual((await find({ get: github({ servers }).get })).outputs['php-versions'], TODAY['php-versions'])
	const { outputs, warnings } = await find({ get: github({ servers, php: ['8.7'] }).get })
	assert.equal(outputs['php-max'], '8.7')
	assert.ok(warnings.some((text) => /out of date.*PHP 8\.7/.test(text)))
	const { get } = github({ servers, broken: (url) => (url.includes('php-src') ? new Error('offline') : null) })
	await assert.rejects(find({ get }), /PHP 8\.7/)
})

test('reads the range the app supports, and fails without one', () => {
	assert.deepEqual(supportedRange('<nextcloud min-version="31" max-version="36"/>'), { min: 31, max: 36 })
	assert.deepEqual(supportedRange('<nextcloud max-version="33"\n min-version="32" />'), { min: 32, max: 33 })
	assert.throws(() => supportedRange('<info><!-- <nextcloud min-version="1" max-version="2"/> --></info>'), /info\.xml/)
	assert.throws(() => supportedRange('<nextcloud min-version="33" max-version="32"/>'), /info\.xml/)
})

test('the list in the repository has every version the app supports', () => {
	const { min, max } = supportedRange(infoXml)
	for (let version = min; version <= max; version++) {
		const { branch, phpMin, phpMax } = listed.nextcloud[version] ?? {}
		assert.ok(branch, `Nextcloud ${version} is missing from versions.json`)
		assert.ok(listed.php.includes(phpMin) && listed.php.includes(phpMax), `versions.json does not list every PHP of Nextcloud ${version}`)
	}
})

test('takes the newest PHP the runner has a package of', () => {
	const policy = (php) => ({ '8.4': 'php8.4:\n  Candidate: 8.4.11', '8.5': 'php8.5:\n  Candidate: 8.5.2', '8.6': 'php8.6:\n  Candidate: (none)' })[php] ?? ''
	assert.equal(newestPackaged(['8.4', '8.5', '8.6'], policy), '8.5')
	assert.equal(newestPackaged(['8.4'], () => ''), null)
})
