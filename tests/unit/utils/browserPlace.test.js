/**
 * The list changed on the server while the file browser was open: the place the person is
 * at is kept, with what is in it now.
 */
import { refreshPlace } from '../../../src/utils/browserPlace.js'

const file = (name) => ({ id: name.length, name })
const NOWHERE = { browserPath: null, browserType: null, browserDate: null, browserFolders: null, browserTypes: null, browserDates: null, browserFiles: [] }

const deep = { name: 'deep', path: 'lib/parts/deep', children: [], files: [file('pin.stl')] }
const alpha = { name: 'alpha', path: 'lib/parts/alpha', children: [], files: [file('a.stl')] }
const parts = { name: 'parts', path: 'lib/parts', children: [deep, alpha], files: [file('new.stl')] }
const folders = [
	{ name: 'li', path: 'li', children: [], files: [file('other.stl')] },
	{ name: 'lib', path: 'lib', children: [parts], files: [] },
]
const home = [file('home.stl')]

test('the folders view shows the new folders and files', () => {
	const place = { ...NOWHERE, sort: 'folders', browserFolders: [], browserFiles: [file('old.stl')] }

	expect(refreshPlace(place, { sort: 'folders', folders, files: home })).toEqual({ ...place, browserFolders: folders, browserFiles: home })
})

test('an open folder stays open, with its own folders in order and its files', () => {
	const place = { ...NOWHERE, sort: 'folders', browserPath: 'lib/parts', browserFiles: [file('old.stl')] }

	expect(refreshPlace(place, { sort: 'folders', folders, files: home })).toEqual({ ...place, browserFolders: [alpha, deep], browserFiles: parts.files })
})

test('an open folder with no folders in it has none, as when it is opened', () => {
	const place = { ...NOWHERE, sort: 'folders', browserPath: 'lib/parts/deep', browserFolders: [alpha] }

	expect(refreshPlace(place, { sort: 'folders', folders, files: home })).toMatchObject({ browserFolders: null, browserFiles: deep.files })
})

test('a folder that is gone gives way to the folders view', () => {
	const place = { ...NOWHERE, sort: 'folders', browserPath: 'lib/gone', browserFiles: [file('old.stl')] }

	expect(refreshPlace(place, { sort: 'folders', folders, files: home })).toEqual({ ...place, browserPath: null, browserFolders: folders, browserFiles: home })
})

test('types: the overview, an open type, and one that is gone', () => {
	const types = [{ extension: 'stl', name: 'STL', files: [file('new.stl')] }]
	const place = { ...NOWHERE, sort: 'type' }
	const list = { sort: 'type', types, files: [] }

	expect(refreshPlace({ ...place, browserTypes: [] }, list)).toEqual({ ...place, browserTypes: types })
	expect(refreshPlace({ ...place, browserType: 'stl' }, list)).toEqual({ ...place, browserType: 'stl', browserFiles: types[0].files })
	expect(refreshPlace({ ...place, browserType: 'obj' }, list)).toEqual({ ...place, browserTypes: types })
})

test('dates: the overview, an open year, an open month, and one that is gone', () => {
	const month = { name: 'May 2026', files: [file('new.stl')] }
	const dates = [{ year: 2026, months: [month] }]
	const place = { ...NOWHERE, sort: 'date', browserDates: [] }
	const list = { sort: 'date', dates, files: [] }
	const at = (year, name) => refreshPlace({ ...place, browserDate: { year, month: name } }, list)

	expect(refreshPlace(place, list)).toEqual({ ...place, browserDates: dates })
	expect(at(2026, null)).toEqual({ ...place, browserDate: { year: 2026, month: null }, browserDates: dates })
	expect(at(2026, 'May 2026')).toEqual({ ...place, browserDate: { year: 2026, month: 'May 2026' }, browserDates: dates, browserFiles: month.files })
	expect(at(2026, 'June 2026')).toEqual({ ...place, browserDates: dates })
	expect(at(2025, null)).toEqual({ ...place, browserDates: dates })
})

test('favorites are a list of files', () => {
	expect(refreshPlace({ ...NOWHERE, sort: 'favorites' }, { sort: 'favorites', files: home })).toMatchObject({ browserFiles: home })
})
