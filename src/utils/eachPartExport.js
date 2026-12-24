/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Each chosen part written to a file of its own: the files' names, the set, and the set
 * zipped for one download (a browser stops a page that downloads many files at once).
 */

import { NothingToExportError } from './exportErrors.js'

// Characters a file name cannot hold on some system, and control characters
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[/\\:*?"<>|\u0000-\u001f\u007f]/g
const LONGEST_LABEL = 80

/**
 * The name of each part's file: `<base> - <label>.<ext>`, a label of nothing called by its
 * place in the set, and a name already given numbered, compared without case.
 *
 * @param {string[]} labels - The parts' labels, in order
 * @param {string} base - The model's name, without its extension
 * @param {string} ext - The format's extension
 * @return {string[]} The names, with the extension
 */
export function partFileNames(labels, base, ext) {
	const taken = new Set()
	return labels.map((label, i) => {
		const clean = String(label ?? '').replace(FORBIDDEN, '-').trim().slice(0, LONGEST_LABEL).trim()
		const stem = `${base} - ${clean || `part ${i + 1}`}`
		let name = stem
		for (let n = 2; taken.has(`${name}.${ext}`.toLowerCase()); n++) {
			name = `${stem} (${n})`
		}
		taken.add(`${name}.${ext}`.toLowerCase())
		return `${name}.${ext}`
	})
}

/**
 * Write each part's file, in order, the browser given a turn before each. A part the format
 * cannot hold is left out; with none left, the set fails as one export of them would. Any
 * other failure stops the set.
 *
 * @param {Array<{node: object, label: string}>} parts - The parts
 * @param {{base: string, ext: string}} naming - The model's name and the format's extension
 * @param {function({node: object, label: string}, string): Promise<{blob: Blob, name: string}>} writeOne -
 *   Writes one part under a name without extension; throws NothingToExportError when the
 *   part has nothing the format holds
 * @param {function(number): void} [onPart] - Told each part's place before it is written,
 *   ahead of the browser's turn, so the page can show it while the part is written
 * @return {Promise<Array<{blob: Blob, name: string}>>} The files written
 */
export async function exportEach(parts, { base, ext }, writeOne, onPart = () => {}) {
	const names = partFileNames(parts.map(({ label }) => label), base, ext)
	const files = []
	let nothing = null
	for (let i = 0; i < parts.length; i++) {
		onPart(i)
		// A turn for the browser before each part: STL and OBJ are written in one call each,
		// and without it the whole set would run in one task, the page frozen and the
		// export's progress never drawn
		await new Promise((resolve) => setTimeout(resolve, 0))
		try {
			files.push(await writeOne(parts[i], names[i].slice(0, -(ext.length + 1))))
		} catch (error) {
			if (error?.name !== 'NothingToExportError') {
				throw error
			}
			nothing = error
		}
	}
	if (files.length === 0 && nothing) {
		throw nothing
	}
	return files
}

/**
 * The files in one ZIP.
 *
 * @param {Array<{blob: Blob, name: string}>} files - The files
 * @return {Promise<Blob>} The ZIP
 */
export async function zipped(files) {
	const { zipSync } = await import('three/examples/jsm/libs/fflate.module.js')
	const entries = {}
	for (const { blob, name } of files) {
		entries[name] = new Uint8Array(await blob.arrayBuffer())
	}
	return new Blob([zipSync(entries, { level: 6 })], { type: 'application/zip' })
}

/**
 * Each part written by the format's own export with only that part chosen, then each file
 * handed to `onFile` (a save), or all of them downloaded as one ZIP, `<base>-parts.zip`.
 *
 * @param {Array<{node: object, label: string}>} parts - The parts
 * @param {{base: string, ext: string}} naming - The model's name and the format's extension
 * @param {function(string, {chosen: object[], onFile: function(Blob, string): Promise<void>}): Promise<void>} write -
 *   The format's export of the model under a name without extension
 * @param {object} deliver - Where the files go
 * @param {function(Blob, string): Promise<void>} [deliver.onFile] - Each file, in order
 * @param {function(Blob, string): void} deliver.download - The ZIP, without `onFile`
 * @param {function(object): void} [deliver.onProgress] - Told each step of the set:
 *   `{ step: 'part', index, total, label }` before each part is written,
 *   `{ step: 'save', index, total }` before each file is saved (`total` the files written),
 *   `{ step: 'zip' }` before the files are zipped, `{ step: 'done', total }` once they are
 *   saved or downloaded
 * @return {Promise<Array<{blob: Blob, name: string}>>} The files written
 * @throws {NothingToExportError} With no part that has anything the format holds
 * @throws {Error} A save's failure, with `saved` (how many were saved before it) and `total`
 */
export async function exportPartsEach(parts, naming, write, { onFile, download, onProgress = () => {} }) {
	const files = await exportEach(parts, naming, async (part, name) => {
		let file = null
		await write(name, {
			chosen: [part.node],
			onFile: async (blob, filename) => {
				file = { blob, name: filename }
			},
		})
		return file
	}, (index) => onProgress({ step: 'part', index, total: parts.length, label: parts[index].label }))
	// No part at all (the choice gone): nothing to write, as an export of nothing
	if (files.length === 0) {
		throw new NothingToExportError(naming.ext.toUpperCase())
	}
	if (onFile) {
		for (let saved = 0; saved < files.length; saved++) {
			onProgress({ step: 'save', index: saved, total: files.length })
			try {
				await onFile(files[saved].blob, files[saved].name)
			} catch (error) {
				// The files saved before it are in the folder: say how many
				error.saved = saved
				error.total = files.length
				throw error
			}
		}
	} else {
		onProgress({ step: 'zip' })
		download(await zipped(files), `${naming.base}-parts.zip`)
	}
	onProgress({ step: 'done', total: files.length })
	return files
}

// Of the set's bar: writing the parts fills it this far, saving or zipping the rest
const WRITTEN = 80

/**
 * The set's bar, from its step and the single export's own percentage: each part its
 * share of the first 80 %, moved by its export within that share; each file saved its
 * share of the rest; the ZIP halfway through the rest; the set done, all of it.
 *
 * @param {{step: string, index?: number, total?: number}} step - The step, as onProgress tells it
 * @param {number} inner - The single export's own percentage, 0–100
 * @return {number} The set's percentage, whole, at most 100
 */
export function eachPartPercentage({ step, index = 0, total = 1 }, inner) {
	const share = Math.min(Math.max(Number(inner) || 0, 0), 100) / 100
	if (step === 'done') {
		return 100
	}
	const done = step === 'part'
		? ((index + share) / total) * WRITTEN
		: step === 'save'
			? WRITTEN + (index / total) * (100 - WRITTEN)
			: (WRITTEN + 100) / 2
	return Math.min(100, Math.round(done))
}

// Each format's export in useExport
const WRITERS = {
	glb: 'exportAsGLB',
	stl: 'exportAsSTL',
	obj: 'exportAsOBJ',
	ply: 'exportAsPLY',
	'3mf': 'exportAs3MF',
	usdz: 'exportAsUSDZ',
}

/**
 * The viewer's export of each part to a file of its own, by the format's export in
 * `exporter` (useExport), downloaded through its `downloadFile` or each given to `onFile`.
 *
 * @param {object} exporter - From useExport
 * @param {object} root - The model
 * @param {Array<{node: object, label: string}>} parts - The parts
 * @param {object} options - How
 * @param {string} options.format - The format, as the panel names it
 * @param {string} options.base - The model's name, without its extension
 * @param {number} [options.millimetresPerUnit] - For GLB, STL, PLY, 3MF and USDZ
 * @param {string} [options.up] - `'z'` for a model whose Z axis is up, for STL, PLY and 3MF
 * @param {boolean} [options.shownOnly] - Only the parts showing in each
 * @param {function(Blob, string): Promise<void>} [options.onFile] - A save of each file
 * @param {function(object): void} [options.onProgress] - Each step of the set, as exportPartsEach tells it
 * @return {Promise<Array<{blob: Blob, name: string}>>} The files written
 */
export function writePartsEach(exporter, root, parts, { format, base, millimetresPerUnit, up, shownOnly, onFile, onProgress }) {
	const ext = format.toLowerCase()
	const writer = exporter[WRITERS[ext]]
	if (!writer) {
		return Promise.reject(new Error(`Unsupported export format: ${format}`))
	}
	return exportPartsEach(parts, { base, ext }, (name, options) => writer(root, name, { millimetresPerUnit, up, shownOnly, paced: false, ...options }), { onFile, download: exporter.downloadFile, onProgress })
}
