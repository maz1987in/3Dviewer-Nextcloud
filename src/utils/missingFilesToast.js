/**
 * The notice for a model that opened without some of the files it names: textures when they
 * all are, and otherwise files the model uses, since a missing material (.mtl) or buffer
 * (.bin) is no texture.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t, translatePlural as n } from '@nextcloud/l10n'

/** What a texture is saved as */
const IMAGE = /\.(png|jpe?g|gif|bmp|tga|tiff?|webp|avif|ktx2|dds|exr|hdr|psd)$/i

/**
 * @param {string[]} [missingFiles] - The files the model names that were not found
 * @param {string[]} [missingTextures] - The textures its loader could not load
 * @return {?{type: string, title: string, message: string, timeout: number}} The toast, or
 *   null when nothing is missing
 */
export function missingFilesToast(missingFiles, missingTextures) {
	// Each once: a texture its lookup missed, its loader misses too, perhaps in another case
	// and without the folder the model names it in
	const seen = new Set()
	const isNew = (key) => !seen.has(key) && seen.add(key)
	const bareName = (name) => String(name).toLowerCase().split(/[/\\]/).pop()
	const missing = (missingFiles ?? []).filter((name) => isNew(String(name).toLowerCase()))
	missing.forEach((name) => seen.add(bareName(name)))
	missing.push(...(missingTextures ?? []).filter((name) => isNew(bareName(name))))
	if (missing.length === 0) {
		return null
	}
	// The loader's textures are textures, whatever their URL looks like; a name may hold a
	// `#` or `?` of its own, or end a URL that has a query
	const isImage = (name) => IMAGE.test(String(name)) || IMAGE.test(String(name).split(/[?#]/)[0])
	const allTextures = (missingFiles ?? []).every(isImage)
	// A file name is shown as written, never read as HTML
	const plain = [undefined, { escape: false, sanitize: false }]
	let message
	if (allTextures) {
		message = missing.length === 1
			? t('threedviewer', 'A texture could not be loaded: {file}', { file: missing[0] }, ...plain)
			: n('threedviewer', '%n texture could not be loaded', '%n textures could not be loaded', missing.length)
	} else {
		message = missing.length === 1
			? t('threedviewer', 'A file the model uses could not be loaded: {file}', { file: missing[0] }, ...plain)
			: n('threedviewer', '%n file the model uses could not be loaded', '%n files the model uses could not be loaded', missing.length)
	}
	return {
		type: 'warning',
		title: t('threedviewer', 'Model loaded with warnings'),
		message,
		timeout: 8000,
	}
}
