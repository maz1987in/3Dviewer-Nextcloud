/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { findVersions, newestPackaged, outputsOf, supportedRange } from './matrix.mjs'

/** How long one request may take, in milliseconds */
const PATIENCE = 10000

const warn = (text) => console.log(`::warning title=Version matrix::${text}`)

const get = async (url) => {
	const response = await fetch(url, { signal: AbortSignal.timeout(PATIENCE) })
	return { status: response.status, body: await response.text() }
}

const policy = (php) => {
	try {
		return execFileSync('apt-cache', ['policy', `php${php}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
	} catch {
		return ''
	}
}

try {
	const range = supportedRange(readFileSync('appinfo/info.xml', 'utf8'))
	const table = JSON.parse(readFileSync(new URL('./versions.json', import.meta.url), 'utf8'))
	const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
	const outputs = outputsOf(await findVersions({ range, table, get, warn, wait }))
	outputs['php-available'] = newestPackaged(outputs['php-versions'], policy) ?? outputs['php-max']

	for (const [name, value] of Object.entries(outputs)) {
		const line = `${name}=${typeof value === 'string' ? value : JSON.stringify(value)}`
		console.log(line)
		if (process.env.GITHUB_OUTPUT) {
			appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`)
		}
	}
} catch (error) {
	console.log(`::error title=Version matrix::${error.message}`)
	process.exitCode = 1
}
