/**
 * Align's fit saved with the model: asked for when a pair is compared and laid if there is
 * one; saved, replaced and forgotten by someone who may edit the model.
 */
import { ref, nextTick } from 'vue'
import { useSavedAlignment } from '../../../src/composables/useSavedAlignment.js'
import { fetchAlignment, saveAlignment, forgetAlignment } from '../../../src/utils/alignmentsApi.js'

jest.mock('../../../src/utils/alignmentsApi.js', () => ({
	...jest.requireActual('../../../src/utils/alignmentsApi.js'),
	fetchAlignment: jest.fn(),
	saveAlignment: jest.fn(),
	forgetAlignment: jest.fn(),
}))

const MATRIX = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 12.5, -3, 0.25, 1]
const OTHER = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 0, 1]

/** Compare as the viewer holds it, with a version or another file compared */
function fakeComparison({ source = 'version', versionId = '1765000000', fileId = null } = {}) {
	const comparison = {
		comparisonModel: ref({ name: 'compared' }),
		comparisonSource: ref(source),
		comparisonVersion: ref(source === 'version' ? { id: versionId } : null),
		comparisonFileId: ref(fileId),
		aligned: ref(false),
		alignmentFit: ref(null),
		// A version's fit is laid again in the unit chosen since, here twice the one saved in
		applyAlignment: jest.fn((root, { matrix, medianMm, sameUnit }) => {
			comparison.aligned.value = true
			comparison.alignmentFit.value = { matrix, medianMm: sameUnit ? medianMm * 2 : medianMm, openScale: 25.4 }
		}),
	}
	return comparison
}

function setup(comparison = fakeComparison(), { fileId = 7, isPublic = false } = {}) {
	const onApplied = jest.fn()
	const saved = useSavedAlignment({
		comparison,
		fileId: () => fileId,
		isPublic: () => isPublic,
		openRoot: () => ({ name: 'open' }),
		openMmPerUnit: () => 25.4,
		onApplied,
	})
	return { saved, comparison, onApplied }
}

beforeEach(() => jest.clearAllMocks())

test('a fit saved for the pair is laid, as Align would, and told as saved', async () => {
	fetchAlignment.mockResolvedValue({ canEdit: false, alignment: { matrix: MATRIX, medianMm: 0.12, openScale: 12.7 } })
	const { saved, comparison, onApplied } = setup()

	await saved.load()

	expect(fetchAlignment).toHaveBeenCalledWith(7, 'version-1765000000')
	// A version is in the open file's unit: its fit follows that unit
	expect(comparison.applyAlignment).toHaveBeenCalledWith({ name: 'open' }, { matrix: MATRIX, medianMm: 0.12, openScale: 12.7, sameUnit: true, openMmPerUnit: 25.4 })
	expect(onApplied).toHaveBeenCalledTimes(1)
	// Laid in today's unit, it is still the fit saved
	expect(saved.saved.value).toBe(true)
	expect(saved.canEdit.value).toBe(false)
	expect(saved.canSave.value).toBe(false)
})

test('another file is asked for by its id; none saved lays nothing', async () => {
	fetchAlignment.mockResolvedValue({ canEdit: true, alignment: null })
	const { saved, comparison } = setup(fakeComparison({ source: 'file', fileId: 42 }))

	await saved.load()

	expect(fetchAlignment).toHaveBeenCalledWith(7, 'file-42')
	expect(comparison.applyAlignment).not.toHaveBeenCalled()
	expect(saved.saved.value).toBe(false)
	expect(saved.canEdit.value).toBe(true)
})

test('another file\'s fit is laid in true millimetres, each file in its own unit', async () => {
	fetchAlignment.mockResolvedValue({ canEdit: true, alignment: { matrix: MATRIX, medianMm: 0.12, openScale: 1 } })
	const { saved, comparison } = setup(fakeComparison({ source: 'file', fileId: 42 }))

	await saved.load()

	expect(comparison.applyAlignment).toHaveBeenCalledWith({ name: 'open' }, { matrix: MATRIX, medianMm: 0.12, openScale: 1, sameUnit: false, openMmPerUnit: 25.4 })
	expect(saved.saved.value).toBe(true)
})

test('nothing is asked for a model from the computer, on a public page, or without an open file', async () => {
	await setup(fakeComparison({ source: 'file', fileId: null })).saved.load()
	await setup(fakeComparison(), { isPublic: true }).saved.load()
	await setup(fakeComparison(), { fileId: null }).saved.load()

	expect(fetchAlignment).not.toHaveBeenCalled()
})

test('an answer for a comparison since replaced, or after Align ran, is not laid', async () => {
	let answer
	fetchAlignment.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
	const { saved, comparison } = setup()
	const loading = saved.load()
	comparison.comparisonModel.value = { name: 'another' }
	answer({ canEdit: true, alignment: { matrix: MATRIX, medianMm: 0.1 } })
	await loading
	expect(comparison.applyAlignment).not.toHaveBeenCalled()
	expect(saved.canEdit.value).toBe(false)

	const second = setup()
	const again = second.saved.load()
	second.comparison.aligned.value = true
	answer({ canEdit: true, alignment: { matrix: MATRIX, medianMm: 0.1 } })
	await again
	expect(second.comparison.applyAlignment).not.toHaveBeenCalled()
	// Still told whether the fit in view may be saved
	expect(second.saved.canEdit.value).toBe(true)
})

test('an editor saves the fit in view; a new fit can be saved again; forgetting deletes it', async () => {
	fetchAlignment.mockResolvedValue({ canEdit: true, alignment: null })
	saveAlignment.mockImplementation((fileId, key, fit) => Promise.resolve({ canEdit: true, alignment: fit }))
	forgetAlignment.mockResolvedValue()
	const { saved, comparison } = setup()
	await saved.load()

	comparison.aligned.value = true
	comparison.alignmentFit.value = { matrix: MATRIX, medianMm: 0.12, openScale: 25.4 }
	await nextTick()
	expect(saved.canSave.value).toBe(true)

	await saved.save()
	expect(saveAlignment).toHaveBeenCalledWith(7, 'version-1765000000', { matrix: MATRIX, medianMm: 0.12, openScale: 25.4 })
	expect(saved.saved.value).toBe(true)
	expect(saved.canSave.value).toBe(false)

	// Align again: another fit, not the one saved
	comparison.alignmentFit.value = { matrix: OTHER, medianMm: 0.3 }
	await nextTick()
	expect(saved.saved.value).toBe(false)
	expect(saved.canSave.value).toBe(true)

	comparison.alignmentFit.value = { matrix: MATRIX, medianMm: 0.12 }
	await saved.forget()
	expect(forgetAlignment).toHaveBeenCalledWith(7, 'version-1765000000')
	expect(saved.saved.value).toBe(false)
})

test('a failed save or forget changes nothing and rejects, for the viewer to say so', async () => {
	fetchAlignment.mockResolvedValue({ canEdit: true, alignment: null })
	saveAlignment.mockRejectedValue(new Error('500'))
	const { saved, comparison } = setup()
	await saved.load()
	comparison.aligned.value = true
	comparison.alignmentFit.value = { matrix: MATRIX, medianMm: 0.12 }

	await expect(saved.save()).rejects.toThrow('500')
	expect(saved.saved.value).toBe(false)
	expect(saved.busy.value).toBe(false)
})

test('a failed ask still offers to save a fit once Align fits it, and rejects for the viewer to log', async () => {
	fetchAlignment.mockRejectedValue(new Error('Network Error'))
	const { saved, comparison } = setup()

	await expect(saved.load()).rejects.toThrow('Network Error')
	expect(comparison.applyAlignment).not.toHaveBeenCalled()

	comparison.aligned.value = true
	comparison.alignmentFit.value = { matrix: MATRIX, medianMm: 0.1, openScale: 25.4 }
	await nextTick()
	expect(saved.canSave.value).toBe(true)
})

test('a failed ask for a comparison since replaced offers nothing', async () => {
	let fail
	fetchAlignment.mockImplementation(() => new Promise((resolve, reject) => { fail = reject }))
	const comparison = fakeComparison()
	const { saved } = setup(comparison)

	const asked = saved.load()
	comparison.comparisonModel.value = { name: 'another' }
	fail(new Error('Network Error'))
	await expect(asked).rejects.toThrow('Network Error')
	expect(saved.canEdit.value).toBe(false)
})

test('reset forgets what was asked for the last comparison', async () => {
	fetchAlignment.mockResolvedValue({ canEdit: true, alignment: { matrix: MATRIX, medianMm: 0.12 } })
	const { saved } = setup()
	await saved.load()

	saved.reset()

	expect(saved.canEdit.value).toBe(false)
	expect(saved.saved.value).toBe(false)
})
