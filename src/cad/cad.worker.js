/**
 * Reads STEP, IGES and BREP files, and the shapes of a FreeCAD document, off the page's
 * thread: OCCT reads a file in one call, which nothing can interrupt but ending the worker.
 * readCad.js starts it and ends it; answerJobs.js has the messages.
 */
import { answerJobs } from './answerJobs.js'
import { getOcct } from './occtModule.js'
import { readOcct } from './occtReader.js'

self.onmessage = answerJobs(self, {
	occt: async () => {
		const occt = await getOcct()
		return (job) => readOcct(occt, job)
	},
})
