#!/usr/bin/env node
/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Writes src/utils/metalRoom.js: the room metals reflect (metalReflections.js), ready made,
 * and the same for the pictures the server draws: lib/Service/Drawing/RoomLight.php.
 * It is three's RoomEnvironment as its PMREMGenerator blurs it, which takes many seconds on a
 * computer without a graphics card, so it is done here once instead of in every browser.
 *
 * Run it again only to change the room: node scripts/bake-metal-room.mjs
 */

import { Buffer } from 'node:buffer'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PAGE = '<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/":"/node_modules/three/"}}</script>'

/** Runs in the page: the room's light for each texel, sharpest level first. */
async function bake({ size, levels, blur }) {
	const THREE = await import('three')
	const { RoomEnvironment } = await import('three/examples/jsm/environments/RoomEnvironment.js')
	const renderer = new THREE.WebGLRenderer()
	const source = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), blur).texture
	if (source.mipmaps.length !== levels) throw new Error(`three now makes ${source.mipmaps.length} levels, not ${levels}`)

	// What a texel of each face looks at, as WebGL has it, with X turned as three turns it
	// for a cube that was not drawn by the renderer
	const ways = ['vec3(-1., -t, -s)', 'vec3(1., -t, s)', 'vec3(-s, 1., t)', 'vec3(-s, -1., -t)', 'vec3(-s, -t, 1.)', 'vec3(s, -t, -1.)']
	const light = []
	for (let level = 0; level < levels; level++) {
		const side = size >> level
		const target = new THREE.WebGLRenderTarget(side, side, { type: THREE.FloatType })
		for (const way of ways) {
			const material = new THREE.ShaderMaterial({
				glslVersion: THREE.GLSL3,
				uniforms: { room: { value: source } },
				vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
				fragmentShader: `uniform samplerCube room; out vec4 color;
					void main() {
						float sum = 0.;
						for (int i = 0; i < 16; i++) {
							vec2 at = (floor(gl_FragCoord.xy) + (vec2(i % 4, i / 4) + .5) / 4.) / ${side}. * 2. - 1.;
							float s = at.x, t = at.y;
							sum += textureLod(room, ${way}, ${level}.).r;
						}
						color = vec4(sum / 16.);
					}`,
			})
			const scene = new THREE.Scene().add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material))
			renderer.setRenderTarget(target)
			renderer.render(scene, new THREE.Camera())
			const pixels = new Float32Array(side * side * 4)
			renderer.readRenderTargetPixels(target, 0, 0, side, side, pixels)
			for (let i = 0; i < pixels.length; i += 4) light.push(pixels[i])
		}
	}
	return light
}

/** All the page may ask for */
const FILES = new Map([
	'/node_modules/three/build/three.module.js',
	'/node_modules/three/build/three.core.js',
	'/node_modules/three/examples/jsm/environments/RoomEnvironment.js',
].map((path) => [path, readFileSync(join(ROOT, path))]))

const server = createServer((request, response) => {
	if (request.url === '/') return response.setHeader('content-type', 'text/html').end(PAGE)
	const file = FILES.get(request.url)
	if (!file) return response.writeHead(404).end()
	response.setHeader('content-type', 'text/javascript').end(file)
}).listen(0, '127.0.0.1')

const SIZE = 64
const LEVELS = 6
const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto(`http://127.0.0.1:${server.address().port}/`)
const light = await page.evaluate(bake, { size: SIZE, levels: LEVELS, blur: 0.04 })
await browser.close()
server.close()

// A byte each, in equal steps of brightness as an eye has it
const [darkest, brightest] = light.reduce(([low, high], v) => [Math.min(low, v), Math.max(high, v)], [Infinity, 0])
const range = Math.log(brightest / darkest)
const room = Buffer.from(light.map((v) => Math.round(Math.log(v / darkest) / range * 255))).toString('base64')

writeFileSync(join(ROOT, 'src/utils/metalRoom.js'), `/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-FileCopyrightText: 2010-2026 three.js authors
 * SPDX-License-Identifier: AGPL-3.0-or-later AND MIT
 *
 * Written by scripts/bake-metal-room.mjs: do not edit.
 */

/** Texels along a face of the sharpest level, and how many levels there are, each half the one before. */
export const ROOM_SIZE = ${SIZE}
export const ROOM_LEVELS = ${LEVELS}

/** The light at byte 0 and at byte 255; between them the bytes are its logarithm. */
export const ROOM_DARKEST = ${darkest.toPrecision(6)}
export const ROOM_BRIGHTEST = ${brightest.toPrecision(6)}

/** Level by level, the faces +X, -X, +Y, -Y, +Z and -Z, row by row, a byte for each texel. */
// eslint-disable-next-line @stylistic/max-len
export const ROOM = '${room}'
`)
writeFileSync(join(ROOT, 'lib/Service/Drawing/RoomLight.php'), `<?php

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-FileCopyrightText: 2010-2026 three.js authors
 * SPDX-License-Identifier: AGPL-3.0-or-later AND MIT.
 *
 * Written by scripts/bake-metal-room.mjs: do not edit.
 */

declare(strict_types=1);

namespace OCA\\ThreeDViewer\\Service\\Drawing;

/**
 * The light of the room metals reflect, as src/utils/metalRoom.js has it for the browser.
 */
final class RoomLight
{
    /** Texels along a face of the sharpest level, and how many levels there are, each half the one before. */
    public const SIZE = ${SIZE};
    public const LEVELS = ${LEVELS};

    /** The light at byte 0 and at byte 255; between them the bytes are its logarithm. */
    public const DARKEST = ${darkest.toPrecision(6)};
    public const BRIGHTEST = ${brightest.toPrecision(6)};

    /** Level by level, the faces +X, -X, +Y, -Y, +Z and -Z, row by row, a byte for each texel, in base 64. */
    public const BYTES = '${room}';
}
`)
console.log(`${light.length} texels from ${darkest.toFixed(3)} to ${brightest.toFixed(1)}`)
