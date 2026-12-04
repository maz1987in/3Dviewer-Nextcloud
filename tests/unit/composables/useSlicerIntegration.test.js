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

test('BambuStudio opens a link only to a 3MF', () => {
	expect(slicer('bambu').linkFormats).toEqual(['3mf'])
	expect(slicer('prusaslicer').linkFormats).toBeUndefined()
})

test('the other slicers are sent the links they were sent before', () => {
	expect(slicerLink(slicer('prusaslicer'), FILE, { filename: NAME, mac: true })).toBe(`prusaslicer://open?file=${encodeURIComponent(FILE)}`)
	expect(slicerLink(slicer('orca'), FILE, { filename: NAME, mac: true })).toBe(`orcaslicer://open?file=${encodeURIComponent(FILE)}`)
	expect(slicerLink(slicer('simplify3d'), FILE, { filename: NAME, mac: false })).toBe(`simplify3d://import?file=${encodeURIComponent(FILE)}`)
	expect(slicerLink(slicer('eufystudio'), FILE, { filename: NAME, mac: false }))
		.toBe(`eufystudio://open/?file=${encodeURIComponent(FILE)}&name=${encodeURIComponent(NAME)}`)
})
