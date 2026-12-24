import { problemsToast } from '../../../src/openscad/problemsToast.js'

it('says how many problems OpenSCAD reported, and which, as it wrote it', () => {
	expect(problemsToast([])).toBeNull()
	expect(problemsToast(['Ignoring unknown module \'<b>lid</b>\''])).toMatchObject({
		type: 'warning',
		message: 'OpenSCAD reported a problem with this design, so part of it may be missing or wrong: Ignoring unknown module \'<b>lid</b>\'',
	})
	expect(problemsToast(['First', 'Second']).message).toBe('OpenSCAD reported 2 problems with this design, so parts of it may be missing or wrong. The first: First')
})
