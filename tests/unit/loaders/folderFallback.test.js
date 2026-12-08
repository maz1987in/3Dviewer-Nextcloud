/**
 * Signed in, a COLLADA, X3D, FBX or 3DS model whose declared textures resolve to nothing
 * falls back to listing its folder, and its subfolders, and downloading every image there.
 * That rescues a model whose texture names the parsers miss, but a model that names no
 * image at all has nothing those images could stand in for: it opened with every photo
 * in its folder downloaded alongside. The fallback now runs only for a model that names
 * an image file.
 */

jest.mock('@nextcloud/router', () => ({
	generateUrl: (p) => `/index.php${p}`,
	imagePath: (app, p) => `/apps/${app}/img/${p}`,
	generateOcsUrl: (p) => `/ocs/v2.php/${p}`,
}))

jest.mock('../../../src/utils/dependencyCache.js', () => ({
	getCached: jest.fn(),
	setCached: jest.fn(),
	generateCacheKey: jest.fn(),
	isCacheAvailable: () => false,
}))

if (typeof Blob.prototype.text !== 'function') {
	Blob.prototype.text = function () {
		return new Promise((resolve, reject) => {
			const reader = new FileReader()
			reader.onload = () => resolve(reader.result)
			reader.onerror = reject
			reader.readAsText(this)
		})
	}
}

const bytes = (text) => {
	const buffer = Buffer.from(text, 'latin1')
	return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
}

/**
 * Smallest 3DS that names one texture map: main > editor > material > map > name, as text
 * whose characters are its bytes.
 *
 * @param {string} name - The map name
 * @return {string} The document
 */
function threeDs(name) {
	const chunk = (id, body) => {
		const length = 6 + body.length
		const word = (n, size) => String.fromCharCode(...Array.from({ length: size }, (_, i) => (n >> (8 * i)) & 0xff))
		return word(id, 2) + word(length, 4) + body
	}
	return chunk(0x4d4d, chunk(0x3d3d, chunk(0xafff, chunk(0xa200, chunk(0xa300, `${name}\u0000`)))))
}

/** @type {string[]} */
let requested

/**
 * A signed-in server: the model is served by id, a name lookup finds nothing, and the
 * folder holds two photos.
 *
 * @param {string} model - The model's bytes, as latin1 text
 */
function serve(model) {
	requested = []
	global.fetch = jest.fn(async (url) => {
		requested.push(url)
		if (url.includes('/api/files/find')) {
			return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({}) }
		}
		if (url.includes('/api/files/list')) {
			return {
				ok: true,
				status: 200,
				json: async () => ({ files: [{ id: 8, name: 'holiday.jpg' }, { id: 9, name: 'cat.png' }], folders: [] }),
			}
		}
		const body = url.includes('/8') || url.includes('/9') ? bytes('JPEG') : bytes(model)
		return { ok: true, status: 200, statusText: 'OK', headers: { get: () => 'application/octet-stream' }, arrayBuffer: async () => body }
	})
}

async function helpers() {
	document.body.replaceChildren()
	jest.resetModules()
	const share = await import('../../../src/composables/usePublicShare.js')
	share.__resetPublicShareContext()
	return import('../../../src/loaders/multiFileHelpers.js')
}

const listed = () => requested.some((url) => url.includes('/api/files/list'))

describe('a model that names an image file', () => {
	it.each([
		['a COLLADA image', '<init_from>maps/Wood.PNG</init_from>'],
		['an X3D texture', '<ImageTexture url=\'"brick.jpg"\'/>'],
		['an FBX file name, absolute, in binary', 'Kaydara FBX Binary\u0000\u0000FileName\u0000C:\\maps\\Bark.tga\u0000'],
		['a 3DS map in 8.3 form', 'MM\u0000\u0000BRICK.BMP\u0000'],
		['a TIFF', 'url="scan.tiff"'],
	])('is recognised: %s', async (_, text) => {
		const { namesAnImage } = await helpers()
		expect(namesAnImage(text)).toBe(true)
		expect(namesAnImage(new Uint8Array(bytes(text)))).toBe(true)
	})

	it.each([
		['a COLLADA model with colours only', '<COLLADA><effect><color>0.8 0.2 0.2 1</color></effect></COLLADA>'],
		['an X3D model with a material only', '<Shape><Appearance><Material diffuseColor="1 0 0"/></Appearance></Shape>'],
		['a word that starts like an extension', 'name="settings.pngfile" id="jpgs"'],
		['an empty file', ''],
	])('is not seen in %s', async (_, text) => {
		const { namesAnImage } = await helpers()
		expect(namesAnImage(text)).toBe(false)
		expect(namesAnImage(new Uint8Array(bytes(text)))).toBe(false)
	})

	// An FBX compresses its vertex arrays, and compressed data is close to random: about
	// nine times a GiB it holds a dot and an image extension by chance
	it('is not seen in a chance ".jpg" among binary data, which no name reads as', async () => {
		const { namesAnImage } = await helpers()
		expect(namesAnImage(new Uint8Array(bytes('\u008f\u00a4\u0003.JpEG\u00c1')))).toBe(false)
		expect(namesAnImage(new Uint8Array(bytes('\u0012\u00f0x.png\u0000')))).toBe(false)
	})

	it('is seen across the boundary of the slices a large file is read in', async () => {
		const { namesAnImage } = await helpers()
		for (const at of [(1 << 20) - 6, (1 << 20) - 3, (1 << 20) + 1]) {
			const data = new Uint8Array(3 << 20)
			data.set(Buffer.from('wood.png', 'latin1'), at)
			expect(namesAnImage(data)).toBe(true)
		}
	})
})

describe('the folder fallback, signed in', () => {
	it.each([
		['dae', '<COLLADA><effect><color>0.8 0.2 0.2 1</color></effect></COLLADA>'],
		['x3d', '<X3D><Scene><Shape><Appearance><Material diffuseColor="1 0 0"/></Appearance></Shape></Scene></X3D>'],
		['fbx', 'Kaydara FBX Binary\u0000\u0000Geometry\u0000Vertices\u0000'],
		['3ds', 'MM\u0000\u0000\u0000\u0000'],
	])('does not list the folder for a %s model that names no image', async (extension, model) => {
		serve(model)
		const { loadModelWithDependencies } = await helpers()

		const { dependencies } = await loadModelWithDependencies(42, `untextured.${extension}`, extension, '/Photos')

		expect(listed()).toBe(false)
		expect(dependencies).toEqual([])
	})

	it.each([
		['dae', '<COLLADA><library_images><image id="a"><init_from>holiday.jpg</init_from></image></library_images></COLLADA>'],
		['fbx', 'Kaydara FBX Binary\u0000\u0000FileName\u0000C:\\old\\machine\\holiday.jpg\u0000'],
		// The parser reads the map name, which the folder may hold under another case or path
		// A one-letter name, too short for the scan of a binary's bytes: the parser names it
		['3ds', threeDs('A.JPG')],
	])('still lists the folder for a %s model whose named image was not found by name', async (extension, model) => {
		serve(model)
		const { loadModelWithDependencies } = await helpers()

		await loadModelWithDependencies(42, `textured.${extension}`, extension, '/Photos')

		expect(listed()).toBe(true)
		// Once, though the lookup by name listed it before the fallback did
		expect(requested.filter((url) => url.includes('/api/files/list'))).toHaveLength(1)
	})
})
