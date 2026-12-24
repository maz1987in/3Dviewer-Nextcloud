/**
 * What to ask before a note or a reply is deleted. The server deletes it for everyone, with
 * its thread, and keeps nothing to bring it back from, so losing what somebody else wrote
 * takes a yes. One's own note that nobody has replied to goes at once: it is most often one
 * placed by mistake.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t, translatePlural as n } from '@nextcloud/l10n'

/**
 * @param {{meta: ?object}} item - an annotation or a measurement
 * @param {?string} uid - who is deleting it
 * @return {?string} the question, or null when there is nothing to ask
 */
export function deletionQuestion({ meta }, uid) {
	if ((meta?.noteId ?? null) === null || meta.saveState === 'gone') {
		return null
	}
	const replies = meta.replies?.length ?? 0
	// An author who is not known may be anybody
	const others = meta.author?.uid !== uid
	if (!others && replies === 0) {
		return null
	}
	const question = others && meta.author
		? t('threedviewer', 'Delete this note by {author} for everyone who can open this model?', { author: meta.author.displayName }, undefined, { escape: false, sanitize: false })
		: t('threedviewer', 'Delete this note for everyone who can open this model?')
	return replies === 0 ? question : `${question}\n\n${n('threedviewer', 'Its reply will be deleted too.', 'Its %n replies will be deleted too.', replies)}`
}

/**
 * @param {{author: ?object}} reply - a reply to a note
 * @param {?string} uid - who is deleting it
 * @return {?string} the question, or null when there is nothing to ask
 */
export function replyDeletionQuestion({ author }, uid) {
	if (author && author.uid === uid) {
		return null
	}
	return author
		? t('threedviewer', 'Delete this reply by {author} for everyone who can open this model?', { author: author.displayName }, undefined, { escape: false, sanitize: false })
		: t('threedviewer', 'Delete this reply for everyone who can open this model?')
}
