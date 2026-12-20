/**
 * Starts the OpenSCAD worker. Kept in a file of its own, as createPointCloudWorker is,
 * because Jest can't parse `import.meta`; tests mock this module.
 *
 * @return {Worker} A fresh worker, for one drawing of one design
 */
export function createScadWorker() {
	return new Worker(new URL('./scad.worker.js', import.meta.url), { type: 'module' })
}
