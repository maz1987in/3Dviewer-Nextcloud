import occtimportjs from 'occt-import-js'
import { appAssetPath } from '../loaders/appAssetPath.js'

let modulePromise = null

/**
 * Resolve the occt-import-js module, loading its WASM from the app's
 * bundled `occt/` directory so air-gapped installs work. The directory is
 * resolved against the app's web root, which is `custom_apps/` rather than
 * `apps/` on an App Store install (#188).
 *
 * The module is fetched once on first call and the returned promise is
 * memoized, so subsequent reads in the same thread reuse the WASM instance.
 *
 * @return {Promise<object>} the emscripten module with Read*File methods
 */
export function getOcct() {
	if (!modulePromise) {
		modulePromise = occtimportjs({
			locateFile(name) {
				if (name.endsWith('.wasm')) {
					return appAssetPath('occt', name)
				}
				return name
			},
		})
	}
	return modulePromise
}
