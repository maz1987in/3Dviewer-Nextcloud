/**
 * Starts the CAD worker. Kept in a file of its own, as createPointCloudWorker is, because
 * Jest can't parse `import.meta`; tests mock this module.
 *
 * @return {Worker} A fresh worker, for one file
 */
export function createCadWorker() {
	return new Worker(new URL('./cad.worker.js', import.meta.url), { type: 'module' })
}
