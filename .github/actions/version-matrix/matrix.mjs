/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Which Nextcloud branches and PHP versions CI tests: every version info.xml says the app
 * supports, with the PHP that server allows.
 *
 * GitHub is asked first, so a release that gets its branch is followed at once. When it does not
 * answer, after a few tries, versions.json beside this file is used, with a warning on the run.
 * A version neither knows fails the run: nothing is left out or replaced by a guess.
 */

/** The waits before asking again, in milliseconds */
const WAITS = [1000, 3000, 8000]

const RAW = 'https://raw.githubusercontent.com'

/**
 * @param {string} infoXml - appinfo/info.xml
 * @return {{min: number, max: number}} The Nextcloud versions it supports
 */
export function supportedRange(infoXml) {
	// Comments are matched too, to be passed over with what is in them
	const tag = infoXml.match(/<!--[\s\S]*?-->|<nextcloud\s[^>]*>/g)?.find((match) => match.startsWith('<nextcloud')) ?? ''
	const read = (name) => Number(tag.match(new RegExp(`\\s${name}="(\\d+)`))?.[1])
	const range = { min: read('min-version'), max: read('max-version') }
	if (!(range.min <= range.max)) {
		throw new Error('appinfo/info.xml has no <nextcloud min-version="…" max-version="…"/> to take the versions from')
	}
	return range
}

const parts = (php) => php.split('.').map(Number)
const byVersion = (a, b) => parts(a)[0] - parts(b)[0] || parts(a)[1] - parts(b)[1]

/**
 * @param {string} code - A server's lib/versioncheck.php
 * @return {?{phpMin: string, phpMax: string}} The PHP versions it runs on; null when it does not say
 */
function phpRange(code) {
	const id = (operator) => code.match(new RegExp(`PHP_VERSION_ID ${operator} (\\d+)(\\d\\d)\\d\\d\\b`))?.slice(1).map(Number)
	const from = id('<')
	const below = id('>=')
	// "Below 9.0" does not say which 8.x is the last
	if (!from || !below || below[1] === 0) {
		return null
	}
	return { phpMin: from.join('.'), phpMax: `${below[0]}.${below[1] - 1}` }
}

/**
 * Ask until there is an answer.
 *
 * @param {function(): Promise<*>} ask - Gives the answer, or undefined or an error for none
 * @param {function(number): Promise<void>} wait - Waits some milliseconds
 * @return {Promise<*>} The answer; undefined when there is none after the last try
 */
async function persist(ask, wait) {
	for (let attempt = 0; ; attempt++) {
		const answer = await ask().catch(() => undefined)
		if (answer !== undefined || attempt === WAITS.length) {
			return answer
		}
		await wait(WAITS[attempt])
	}
}

/**
 * @param {object} options - Options
 * @param {{min: number, max: number}} options.range - The Nextcloud versions to test
 * @param {{nextcloud: object, php: string[]}} options.table - versions.json
 * @param {function(string): Promise<{status: number, body: string}>} options.get - Fetches a page
 * @param {function(string): void} options.warn - Puts a warning on the run
 * @param {function(number): Promise<void>} options.wait - Waits some milliseconds
 * @return {Promise<{servers: Array<{branch: string, phpMin: string, phpMax: string}>, php: string[]}>}
 *   Each server version's branch and PHP, oldest first, and the PHP versions they span
 */
export async function findVersions({ range, table, get, warn, wait }) {
	// The branches whose PHP versions came, but could not be made out
	const unread = new Set()
	// null when there is no such branch, undefined when there is no answer
	const versionCheck = (branch, isKnown) => persist(async () => {
		const { status, body } = await get(`${RAW}/nextcloud/server/${branch}/lib/versioncheck.php`)
		// A branch the list has does not go away, so then "not found" is no answer
		if (status === 404 && !isKnown) {
			return null
		}
		const php = status === 200 ? phpRange(body) : null
		if (status === 200 && !php) {
			unread.add(branch)
		}
		return php ?? undefined
	}, wait)
	const lookUp = async (version, known) => {
		const own = await versionCheck(`stable${version}`, known?.branch === `stable${version}`)
		if (own) {
			return { branch: `stable${version}`, ...own }
		}
		// No branch of its own yet: it is the one in development
		const master = own === null && await versionCheck('master', true)
		return master ? { branch: 'master', ...master } : undefined
	}

	const versions = Array.from({ length: range.max - range.min + 1 }, (_, i) => range.min + i)
	const servers = await Promise.all(versions.map(async (version) => {
		const known = table.nextcloud[version]
		const say = ({ branch, phpMin, phpMax }) => `${branch}, PHP ${phpMin} to ${phpMax}`
		const found = await lookUp(version, known)
		const why = unread.has(`stable${version}`) || (unread.has('master') && known?.branch !== `stable${version}`)
			? `The PHP versions in lib/versioncheck.php of Nextcloud ${version} can't be read (see phpRange in matrix.mjs)`
			: `GitHub did not say which branch and PHP versions Nextcloud ${version} has`
		if (!found && !known) {
			throw new Error(`${why}, and versions.json does not have it. Run this again, or add it there.`)
		}
		if (!found) {
			warn(`${why}, so versions.json was used: ${say(known)}.`)
		} else if (!known || say(found) !== say(known)) {
			warn(`versions.json is out of date: Nextcloud ${version} is ${say(found)}. This run uses that; please update the file.`)
		}
		return found ?? known
	}))

	const inDevelopment = versions.filter((_, i) => servers[i].branch === 'master')
	if (inDevelopment.length > 1) {
		throw new Error(`Nextcloud ${inDevelopment.join(' and ')} can't all be on master: info.xml names a version that is not in development yet.`)
	}

	const phpMin = servers.map((server) => server.phpMin).sort(byVersion)[0]
	const phpMax = servers.map((server) => server.phpMax).sort(byVersion).at(-1)
	return { servers, php: await phpVersions(phpMin, phpMax, { table, get, warn, wait }) }
}

/**
 * The PHP versions released in a range. A server may allow one that is still to come.
 *
 * @param {string} from - The oldest
 * @param {string} to - The newest
 * @param {object} options - As for findVersions
 * @return {Promise<string[]>} Them, oldest first
 */
async function phpVersions(from, to, { table, get, warn, wait }) {
	const known = [...table.php].sort(byVersion)
	const php = known.filter((version) => byVersion(version, from) >= 0 && byVersion(version, to) <= 0)
	if (php[0] !== from) {
		throw new Error(`versions.json does not list PHP ${from}, the oldest one to test.`)
	}
	let [major, minor] = parts(known.at(-1))
	const [lastMajor, lastMinor] = parts(to)
	while (major < lastMajor || (major === lastMajor && minor < lastMinor)) {
		const next = `${major}.${++minor}`
		const released = await persist(async () => {
			const { status } = await get(`${RAW}/php/php-src/php-${next}.0/main/php_version.h`)
			return { 200: true, 404: false }[status]
		}, wait)
		if (released === undefined) {
			throw new Error(`Could not find out whether PHP ${next} is released, and versions.json does not list it. Run this again, or add it there.`)
		}
		if (released) {
			php.push(next)
			warn(`versions.json is out of date: PHP ${next} is released. This run tests it; please update the file.`)
		} else if (major === lastMajor) {
			break
		} else {
			// The last of its major version was the one before
			major++
			minor = -1
		}
	}
	return php
}

/**
 * @param {{servers: Array<{branch: string, phpMax: string}>, php: string[]}} found - From findVersions
 * @return {object} The step's outputs, before they are written as text
 */
export function outputsOf({ servers, php }) {
	return {
		'ocp-matrix': { include: servers.map(({ branch, phpMax }) => ({ 'php-versions': phpMax, 'ocp-version': `dev-${branch}` })) },
		'server-matrix': { include: servers.map(({ branch, phpMax }) => ({ server: branch, php: phpMax })) },
		'php-versions': php,
		'php-min': php[0],
		'php-max': php.at(-1),
		'branches-max': servers.at(-1).branch,
	}
}

/**
 * @param {string[]} php - PHP versions, oldest first
 * @param {function(string): string} policy - What `apt-cache policy` says of one's package
 * @return {?string} The newest the runner's distribution has; null for none
 */
export function newestPackaged(php, policy) {
	return php.findLast((version) => /Candidate: (?!\(none\))\S/.test(policy(version))) ?? null
}
