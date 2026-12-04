/**
 * The link that hands a model to a slicer. Each slicer reads its own link, and a link it
 * does not read does nothing at all, so the viewer sees no slicer open and downloads
 * the file instead. BambuStudio's reading is copied here from its source
 * (src/slic3r/GUI/GUI_App.cpp and Plater::import_model_id), so what is asserted is what
 * BambuStudio would make of the link.
 */
jest.mock('@nextcloud/router', () => ({
	imagePath: (app, file) => `/apps/${app}/img/${file}`,
}))

const { slicerLink, useSlicerIntegration } = require('../../../src/composables/useSlicerIntegration.js')

const FILE = 'https://cloud.example.org/index.php/s/AbC123/download?filename=1764868000_dragon_for_BambuStudio.3mf'
const NAME = '1764868000_dragon_for_BambuStudio.3mf'

const slicer = (id) => useSlicerIntegration().getSlicerById(id)

/**
 * What BambuStudio downloads and the name it gives the file, or null when it ignores the link.
 *
 * @param {string} link - The link the viewer opens
 * @param {boolean} mac - Whether BambuStudio runs on macOS
 * @return {?{url: string, name: string}}
 */
function bambuReads(link, mac) {
	let decoded
	if (mac) {
		// MacOpenURL: only bambustudioopen://, the rest decoded as a whole
		if (!link.startsWith('bambustudioopen://')) return null
		decoded = decodeURIComponent(link.slice('bambustudioopen://'.length))
	} else {
		// Windows and Linux get the link on the command line: bambustudio://open, decoded, after "file="
		if (!link.startsWith('bambustudio://open')) return null
		decoded = decodeURIComponent(link)
		const at = decoded.indexOf('file=')
		if (at < 0) return null
		decoded = decoded.slice(at + 'file='.length)
	}
	// import_model_id: the name after "&name=", or else the last part of the path
	const at = decoded.indexOf('&name=')
	if (at < 0) return { url: decoded, name: decoded.split('/').pop() }
	return { url: decoded.slice(0, at), name: decoded.slice(at + '&name='.length) }
}

test('BambuStudio on a Mac is sent the link it registers, and downloads the file under its 3MF name', () => {
	expect(bambuReads(slicerLink(slicer('bambu'), FILE, { filename: NAME, mac: true }), true)).toEqual({ url: FILE, name: NAME })
})

test('BambuStudio on Windows and Linux is sent its open link, and downloads the file under its 3MF name', () => {
	expect(bambuReads(slicerLink(slicer('bambu'), FILE, { filename: NAME, mac: false }), false)).toEqual({ url: FILE, name: NAME })
})

/**
 * What OrcaSlicer downloads (Downloader::start_download): the link after
 * `orcaslicer://open?file=`, decoded. It names the file from the server's
 * Content-Disposition, so the link carries no name.
 *
 * @param {string} link - The link the viewer opens
 * @return {?string}
 */
function orcaReads(link) {
	const match = link.match(/^(orcaslicer|prusaslicer|bambustudio|cura):\/\/open\/?\?file=/i)
	return match ? decodeURIComponent(link.slice(match[0].length)) : null
}

/**
 * What Cura downloads (CuraApplication._openUrl): the decoded `file` item of a
 * `cura://open` link.
 *
 * @param {string} link - The link the viewer opens
 * @return {?string}
 */
function curaReads(link) {
	const url = new URL(link)
	if (url.protocol !== 'cura:' || !['open', 'open/'].includes(url.host + url.pathname)) return null
	return url.searchParams.get('file')
}

/**
 * What eufyMake Studio downloads and the name it gives the file (WebDownload::Init): the
 * link must start `eufystudio://open`; decoded as a whole, the part after `file=` that is an
 * address, then the name after `&name=`.
 *
 * @param {string} link - The link the viewer opens
 * @return {?{url: string, name: string}}
 */
function eufyReads(link) {
	if (!link.startsWith('eufystudio://open')) return null
	const address = decodeURIComponent(link).split('file=').find((part) => /^https?:\/\//.test(part))
	if (!address) return null
	const at = address.indexOf('&name=')
	return at < 0 ? { url: address, name: address.split('/').pop() } : { url: address.slice(0, at), name: address.slice(at + '&name='.length) }
}

test('OrcaSlicer downloads the file the link names', () => {
	expect(orcaReads(slicerLink(slicer('orca'), FILE, { filename: NAME, mac: true }))).toBe(FILE)
})

test('Cura downloads the file the link names', () => {
	expect(curaReads(slicerLink(slicer('cura'), FILE, { filename: NAME, mac: true }))).toBe(FILE)
})

test('eufyMake Studio downloads the file the link names, under its name', () => {
	expect(eufyReads(slicerLink(slicer('eufystudio'), FILE, { filename: NAME, mac: true }))).toEqual({ url: FILE, name: NAME })
})

test('each slicer is sent only formats it opens from a link', () => {
	// Plater::import_model_id: nothing but a 3MF
	expect(slicer('bambu').linkFormats).toEqual(['3mf'])
	// Nextcloud names the file in `filename*=`, which Cura does not read: it saves every
	// download as <last part of the path>.stl and reads it as an STL
	expect(slicer('cura').linkFormats).toEqual(['stl'])
	// Plater::load_files takes these, and no PLY
	expect(slicer('orca').linkFormats).toEqual(['stl', '3mf', 'obj', 'amf', 'gcode', 'g'])
	// Plater::priv::on_download_complete opens .3mf, .stl and .obj
	expect(slicer('eufystudio').linkFormats).toEqual(['stl', '3mf', 'obj'])
})

test('PrusaSlicer and Simplify3D are given the file to download, as no link of theirs opens one from Nextcloud', () => {
	// Downloader::start_download refuses all but printables.com, thingiverse.com and cults3d.com;
	// Simplify3D documents no link at all
	expect(slicer('prusaslicer').supportLevel).toBe('download-only')
	expect(slicer('simplify3d').supportLevel).toBe('download-only')
	for (const id of ['bambu', 'cura', 'orca', 'eufystudio']) {
		expect(slicer(id).supportLevel).toBe('full')
	}
})
