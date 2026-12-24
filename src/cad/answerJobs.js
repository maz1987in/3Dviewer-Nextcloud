/**
 * The worker's side of readCad.js: gets an engine ready, then reads one job at a time.
 *
 * In: `{ open, appWebRoot }`, the engine's name and where the app's files (its WASM) are
 * served; then `{ job }`, as often as there is something to read.
 * Out, to each: `{ result }`, null once the engine is ready, or `{ error: { name, message } }`.
 */
import { setAppWebRoot } from '../loaders/appAssetPath.js'

/**
 * @param {{postMessage: function(object, ArrayBuffer[]=): void}} scope - The worker
 * @param {Record<string, function(): Promise<function(object): {result: object, transfer: ArrayBuffer[]}>>} engines -
 *   By name, what gets each engine ready and gives the function that reads a job with it
 * @return {function(MessageEvent): Promise<void>} The worker's `onmessage`
 */
export function answerJobs(scope, engines) {
	let read = null
	return async ({ data }) => {
		try {
			if (data.open) {
				setAppWebRoot(data.appWebRoot)
				read = await engines[data.open]()
				scope.postMessage({ result: null })
				return
			}
			const { result, transfer } = read(data.job)
			scope.postMessage({ result }, transfer)
		} catch (error) {
			// OCCT may throw a bare number, and web-ifc's message may be a list
			scope.postMessage({ error: { name: String(error?.name ?? 'Error'), message: String(error?.message ?? error) } })
		}
	}
}
