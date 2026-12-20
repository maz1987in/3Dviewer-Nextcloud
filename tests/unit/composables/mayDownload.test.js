import { mayDownload, setPublicShareContext } from '../../../src/composables/usePublicShare.js'

afterEach(() => setPublicShareContext(null))

it.each([
	['a user\'s own files', null, true],
	['a link that offers downloads', { token: 't', canDownload: true }, true],
	['a link that hides them', { token: 't', canDownload: false }, false],
	['an embed of a link that offers them', { token: 't', embed: { downloadUrl: 'https://x' } }, true],
	['an embed of one that hides them', { token: 't', embed: { downloadUrl: null } }, false],
])('%s', (_, context, may) => {
	setPublicShareContext(context)
	expect(mayDownload()).toBe(may)
})
