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
	const missing = [...(missingFiles ?? []), ...(missingTextures ?? [])]
	if (missing.length === 0) {
		return null
	}
	// The loader's textures are textures, whatever their URL looks like
	const allTextures = (missingFiles ?? []).every((name) => IMAGE.test(String(name).split(/[?#]/)[0]))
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
