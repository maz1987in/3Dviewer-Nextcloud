/**
 * The files beside a model that a spec opens in the viewer: pictures made here, and the
 * answers to the viewer's lookups for them.
 */
import type { Page } from '@playwright/test'
import zlib from 'zlib'

/**
 * A square PNG.
 * @param size - pixels on a side
 * @param colour - every pixel's red, green, blue and perhaps alpha, or what gives a pixel's
 */
export function png(size: number, colour: number[] | ((x: number, y: number) => number[])): Buffer {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type), data])
		const out = Buffer.alloc(body.length + 8)
		out.writeUInt32BE(data.length, 0)
		body.copy(out, 4)
		out.writeUInt32BE(zlib.crc32(body), body.length + 4)
		return out
	}
	const at = typeof colour === 'function' ? colour : () => colour
	const header = Buffer.alloc(13)
	header.writeUInt32BE(size, 0)
	header.writeUInt32BE(size, 4)
	header.set([8, at(0, 0).length === 4 ? 6 : 2, 0, 0, 0], 8)
	const rows = Array.from({ length: size }, (_, y) => Buffer.from([0, ...Array.from({ length: size }, (_, x) => at(x, y)).flat()]))
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
}

/**
 * Answer the viewer's lookups for the files beside the model, and for no others.
 * @param page - the page
 * @param files - their contents, by name
 */
export async function serveCompanions(page: Page, files: Record<string, string | Buffer>) {
	const names = Object.keys(files)
	const found = (at: number) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 9500 + at }) })
	await page.route('**/apps/threedviewer/api/files/list*', (route) => route.fulfill({
		status: 200, contentType: 'application/json', body: JSON.stringify({ files: names.map((name, at) => ({ id: 9500 + at, name })), folders: [] }),
	}))
	await page.route('**/apps/threedviewer/api/files/find*', (route) => {
		const at = names.indexOf((new URL(route.request().url()).searchParams.get('path') ?? '').split('/').pop() ?? '')
		return route.fulfill(at === -1 ? { status: 404, contentType: 'application/json', body: '{}' } : found(at))
	})
	for (const [at, name] of names.entries()) {
		await page.route(`**/apps/threedviewer/api/file/${9500 + at}`, (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: files[name] }))
	}
}
