/**
 * Whether Export, Save next to the model and Send to Slicer are offered for a model: not for
 * one received from a colleague who turned the share's download off, as Nextcloud has it.
 */
import { useDownloadAllowed } from '../../../src/composables/useDownloadAllowed.js'
import { mayDownload } from '../../../src/composables/usePublicShare.js'

jest.mock('../../../src/composables/usePublicShare.js', () => ({ mayDownload: jest.fn(() => true) }))
jest.mock('../../../src/utils/logger.js', () => ({ logger: { warn: jest.fn() } }))

const api = (answer) => ({ get: jest.fn(async () => answer) })

beforeEach(() => mayDownload.mockReturnValue(true))

it('says no for a model shared without download, and yes again for the next one', async () => {
	const { allowed, load } = useDownloadAllowed()
	expect(allowed.value).toBe(true)

	await load(api({ canDownload: false }))
	expect(allowed.value).toBe(false)

	await load(api({ canDownload: true }))
	expect(allowed.value).toBe(true)
})

it('drops the answer for a model since replaced', async () => {
	const { allowed, load } = useDownloadAllowed()
	let answer
	const slow = load({ get: () => new Promise((resolve) => { answer = resolve }) })
	await load(api({ canDownload: true }))
	answer({ canDownload: false })
	await slow

	expect(allowed.value).toBe(true)
})

it('leaves everything on when the server does not answer', async () => {
	const { allowed, load } = useDownloadAllowed()
	await load(api({ canDownload: false }))
	await load({ get: async () => { throw new Error('offline') } })

	expect(allowed.value).toBe(true)
})

it('stays off on a link that hides downloads', async () => {
	mayDownload.mockReturnValue(false)
	const { allowed, load } = useDownloadAllowed()
	await load(api({ canDownload: true }))

	expect(allowed.value).toBe(false)
})
