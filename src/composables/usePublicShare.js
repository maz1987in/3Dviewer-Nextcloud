/**
 * Public share context.
 *
 * On a public share page there is no session, so the authenticated
 * `/apps/threedviewer/api/file/{id}` endpoint returns 404. `PublicFileController`
 * serves the same bytes through an OCS route keyed by the share token instead.
 *
 * Everything that builds a model URL must go through here, so there is exactly one
 * place that knows which of the two endpoints applies.
 */

import { generateOcsUrl, generateUrl } from '@nextcloud/router'

let cached

/**
 * Read the share context injected by LoadPublicShareListener.
 *
 * Reads Nextcloud's initial-state element directly rather than pulling in
 * `@nextcloud/initial-state`: this app does not depend on that package, and the
 * element's shape — `<input id="initial-state-{app}-{key}" value="{base64 json}">`
 * — is a long-standing server contract written by `IInitialState`.
 *
 * @return {{token: string, fileId: (number|null), isSingleFile: boolean, canDownload: boolean}|null}
 *         null on ordinary authenticated pages.
 */
export function getPublicShareContext() {
	if (cached !== undefined) {
		return cached
	}

	cached = null
	const el = typeof document !== 'undefined'
		? document.getElementById('initial-state-threedviewer-publicShare')
		: null

	if (el?.value) {
		try {
			const parsed = JSON.parse(atob(el.value))
			// Guard against a malformed or half-written payload: without a token
			// there is nothing usable, and falling through to the authenticated
			// endpoint would 404 rather than fail loudly.
			if (parsed && typeof parsed.token === 'string' && parsed.token !== '') {
				cached = parsed
			}
		} catch (e) {
			console.warn('[ThreeDViewer] could not read public share state', e)
		}
	}

	return cached
}

/**
 * Set the context for a page that has no initial state to read it from: the embed page,
 * which learns its share from the server after loading. Nothing else sets it.
 *
 * @param {{token: string, fileId: number, isSingleFile: boolean, filename: string, mime: string, embed: object}} ctx - The share
 */
export function setPublicShareContext(ctx) {
	cached = ctx
}

/**
 * @return {boolean} whether the viewer is running on a public share page.
 */
export function isPublicShare() {
	return getPublicShareContext()?.token != null
}

/**
 * @return {boolean} Whether the viewer may offer a file to download here: not on a link, or
 *   in an embed of one, whose owner has hidden downloads.
 */
export function mayDownload() {
	const ctx = getPublicShareContext()
	return ctx?.embed ? Boolean(ctx.embed.downloadUrl) : ctx?.canDownload !== false
}

/**
 * URL for a model's bytes, valid in both contexts.
 *
 * @param {number|string} fileId - Nextcloud file id
 * @return {string} absolute URL
 */
export function buildFileUrl(fileId) {
	const ctx = getPublicShareContext()
	if (ctx?.token) {
		return generateOcsUrl('apps/threedviewer/public/file/{token}/{fileId}', {
			token: ctx.token,
			fileId,
		})
	}
	return generateUrl(`/apps/threedviewer/api/file/${fileId}`)
}

/**
 * URL for a companion file a model declares — its material, that material's textures,
 * or a glTF buffer — on a public share.
 *
 * Public-only by design. When signed in, the loader finds each dependency through the
 * file-listing API and fetches it by its own id via buildFileUrl. That listing is not
 * reachable anonymously, so the only handle left is the name written inside the model,
 * which is what PublicFileController resolves — against the model's own declarations,
 * so a name cannot reach files the share does not cover.
 *
 * Keyed by the model's file id rather than the share root: in a folder share the server
 * has to know whose declarations to check.
 *
 * @param {number|string} modelFileId - file id of the .obj or .gltf that names it
 * @param {string} name - dependency filename, as parsed out of the model
 * @return {string|null} absolute URL, or null when not on a public share
 */
export function buildPublicDepUrl(modelFileId, name) {
	const ctx = getPublicShareContext()
	if (!ctx?.token) {
		return null
	}
	return generateOcsUrl('apps/threedviewer/public/file/{token}/{fileId}/dep/{name}', {
		token: ctx.token,
		fileId: modelFileId,
		name,
	})
}

/**
 * Reset the memoised context. Test-only.
 */
export function __resetPublicShareContext() {
	cached = undefined
}
