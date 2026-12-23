import { deletionQuestion, replyDeletionQuestion } from '../../../src/utils/noteDeletion.js'

jest.mock('@nextcloud/l10n', () => ({
	translate: (app, text, vars = {}) => text.replace(/\{(\w+)\}/g, (all, key) => vars[key] ?? all),
	translatePlural: (app, one, many, count) => (count === 1 ? one : many).replace('%n', count),
}))

const anna = { uid: 'anna', displayName: 'Anna' }
const me = { uid: 'me', displayName: 'Me' }
const note = (meta) => ({ meta: { noteId: 4, author: me, replies: [], ...meta } })

describe('deleting a note asks', () => {
	test('nothing for one\'s own that nobody has replied to, so a misplaced note goes with one click', () => {
		expect(deletionQuestion(note(), 'me')).toBeNull()
		expect(deletionQuestion(note({ replies: undefined }), 'me')).toBeNull()
	})

	test('nothing for one the server never had', () => {
		expect(deletionQuestion(note({ noteId: null, author: null }), 'me')).toBeNull()
	})

	test('for somebody else\'s, by name', () => {
		expect(deletionQuestion(note({ author: anna }), 'me')).toBe('Delete this note by Anna for everyone who can open this model?')
	})

	test('for one whose author is not known', () => {
		expect(deletionQuestion(note({ author: null }), 'me')).toBe('Delete this note for everyone who can open this model?')
	})

	test('for one with replies, and says they go too', () => {
		expect(deletionQuestion(note({ replies: [{}, {}] }), 'me')).toBe('Delete this note for everyone who can open this model?\n\nIts 2 replies will be deleted too.')
		expect(deletionQuestion(note({ author: anna, replies: [{}] }), 'me')).toMatch(/by Anna[^]*Its reply will be deleted too\.$/)
	})
})

describe('deleting a reply asks', () => {
	test('only for somebody else\'s', () => {
		expect(replyDeletionQuestion({ author: me }, 'me')).toBeNull()
		expect(replyDeletionQuestion({ author: anna }, 'me')).toBe('Delete this reply by Anna for everyone who can open this model?')
		expect(replyDeletionQuestion({ author: null }, 'me')).toBe('Delete this reply for everyone who can open this model?')
	})
})
