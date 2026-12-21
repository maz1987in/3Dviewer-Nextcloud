/**
 * @jest-environment node
 */
/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A model with files beside it that is more than the browser can hold is not downloaded and
 * loaded again on its own: under the same memory it fails the same way, after the wait.
 */
import { useModelLoading } from '../../../src/composables/useModelLoading.js'
import { loadModelByExtension } from '../../../src/loaders/registry.js'
import { loadModelWithDependencies } from '../../../src/loaders/multiFileHelpers.js'
import { createErrorState, ERROR_TYPES } from '../../../src/utils/error-handler.js'

jest.mock('../../../src/loaders/registry.js', () => ({
	loadModelByExtension: jest.fn(),
	isSupportedExtension: () => true,
}))
jest.mock('../../../src/loaders/multiFileHelpers.js', () => ({ loadModelWithDependencies: jest.fn() }))
jest.mock('../../../src/composables/usePublicShare.js', () => ({ buildFileUrl: (id) => `http://localhost/file/${id}` }))

beforeEach(() => {
	loadModelByExtension.mockReset()
	global.fetch = jest.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-length': '3' } }))
	loadModelWithDependencies.mockResolvedValue({ mainFile: new Blob([new Uint8Array([1])]), dependencies: [] })
})

test.each([
	['an Error', Object.assign(new Error('Array buffer allocation failed'), { name: 'RangeError' })],
	['Firefox\'s bare words', 'out of memory'],
])('a multi-file model the browser cannot hold is not loaded again on its own: %s', async (_kind, thrown) => {
	loadModelByExtension.mockRejectedValue(thrown)

	const failure = await useModelLoading().loadModelFromFileId(1, 'scene.gltf', { dirPath: '/' }).catch((error) => error)

	expect(createErrorState(failure).type).toBe(ERROR_TYPES.MEMORY)
	expect(loadModelByExtension).toHaveBeenCalledTimes(1)
	expect(global.fetch).not.toHaveBeenCalled()
})

test('a multi-file model that fails another way is still tried on its own', async () => {
	loadModelByExtension.mockRejectedValueOnce(new Error('A companion could not be read'))
	loadModelByExtension.mockResolvedValueOnce({ object3D: { userData: {}, children: [] } })

	await useModelLoading().loadModelFromFileId(1, 'scene.gltf', { dirPath: '/' })

	expect(global.fetch).toHaveBeenCalledTimes(1)
})
