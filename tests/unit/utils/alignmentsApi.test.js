/**
 * The routes for Align's fits saved with a model, one pair at a time.
 */
import axios from '@nextcloud/axios'
import { alignmentKey, fetchAlignment, saveAlignment, forgetAlignment } from '../../../src/utils/alignmentsApi.js'

jest.mock('@nextcloud/axios')
jest.mock('@nextcloud/router')

beforeEach(() => jest.clearAllMocks())

const MATRIX = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 12.5, -3, 0.25, 1]
const URL = '/index.php/apps/threedviewer/api/file-settings/7/alignments/file-42'

test('a pair is named by the other file, or by the version of this one', () => {
	expect(alignmentKey({ source: 'file', fileId: 42 })).toBe('file-42')
	expect(alignmentKey({ source: 'version', versionId: '1765000000' })).toBe('version-1765000000')
	// A model from the computer, or nothing to name it by, has no saved fit
	expect(alignmentKey({ source: 'file', fileId: null })).toBeNull()
	expect(alignmentKey({ source: 'file', fileId: 'comparison' })).toBeNull()
	expect(alignmentKey({ source: 'version', versionId: 'x' })).toBeNull()
	expect(alignmentKey({ source: null })).toBeNull()
})

test('reads the fit saved for a pair, with the caller\'s rights', async () => {
	axios.get.mockResolvedValue({ data: { canEdit: true, alignment: { matrix: MATRIX, medianMm: 0.12, openScale: 25.4, updatedBy: 'alice', updatedAt: 1 } } })

	expect(await fetchAlignment(7, 'file-42')).toEqual({ canEdit: true, alignment: { matrix: MATRIX, medianMm: 0.12, openScale: 25.4 } })
	expect(axios.get).toHaveBeenCalledWith(URL)
})

test('none saved, a pair the caller cannot open, or an answer that is not a fit: no fit', async () => {
	axios.get.mockResolvedValueOnce({ data: { canEdit: false, alignment: null } })
	expect(await fetchAlignment(7, 'file-42')).toEqual({ canEdit: false, alignment: null })

	axios.get.mockRejectedValueOnce(Object.assign(new Error('404'), { response: { status: 404 } }))
	expect(await fetchAlignment(7, 'file-42')).toEqual({ canEdit: false, alignment: null })

	axios.get.mockResolvedValueOnce({ data: { canEdit: true, alignment: { matrix: [1, 2], medianMm: 0.1, openScale: 1 } } })
	expect(await fetchAlignment(7, 'file-42')).toEqual({ canEdit: true, alignment: null })

	// Without the scale it was saved in, a version's fit could not follow the file's unit
	axios.get.mockResolvedValueOnce({ data: { canEdit: true, alignment: { matrix: MATRIX, medianMm: 0.1, openScale: 0 } } })
	expect(await fetchAlignment(7, 'file-42')).toEqual({ canEdit: true, alignment: null })

	// Any other failure is the caller's to report
	axios.get.mockRejectedValueOnce(Object.assign(new Error('500'), { response: { status: 500 } }))
	await expect(fetchAlignment(7, 'file-42')).rejects.toThrow('500')
})

test('saves a fit and forgets one', async () => {
	axios.put.mockResolvedValue({ data: { canEdit: true, alignment: { matrix: MATRIX, medianMm: 0.12, openScale: 2 } } })
	axios.delete.mockResolvedValue({ data: { canEdit: true, alignment: null } })

	expect(await saveAlignment(7, 'file-42', { matrix: MATRIX, medianMm: 0.12, openScale: 2 })).toEqual({ canEdit: true, alignment: { matrix: MATRIX, medianMm: 0.12, openScale: 2 } })
	expect(axios.put).toHaveBeenCalledWith(URL, { matrix: MATRIX, medianMm: 0.12, openScale: 2 })

	await forgetAlignment(7, 'file-42')
	expect(axios.delete).toHaveBeenCalledWith(URL)
})
