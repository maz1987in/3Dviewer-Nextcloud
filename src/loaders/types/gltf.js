// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { appAssetPath } from '../appAssetPath.js'
import { BaseLoader, requestedFileNames, unmatchedResourceUrl } from '../BaseLoader.js'
import { recordGltfExtras } from '../gltfExtras.js'
import { SpecularGlossiness } from '../gltfSpecularGlossiness.js'
import { ERROR_TYPES, modelError, unreadable } from '../../utils/error-handler.js'

/**
 * The asset version a .gltf's JSON declares. GLTFLoader says "Unsupported asset" for a 1.0
 * file and for one with no asset at all.
 *
 * @param {string|ArrayBuffer} content - What was parsed
 * @return {string} The version, or '' where there is none to read
 */
function declaredVersion(content) {
	try {
		const text = typeof content === 'string' ? content : new TextDecoder().decode(content)
		return String(JSON.parse(text)?.asset?.version ?? '')
	} catch {
		return ''
	}
}

/**
 * What a GLTFLoader failure tells the person.
 *
 * @param {Error} error - What GLTFLoader rejected with
 * @param {string} format - glTF or GLB
 * @param {string|ArrayBuffer} content - What was parsed
 * @return {Error} The error to show
 */
function parseError(error, format, content) {
	// A file the model names that could not be fetched: the model itself is not damaged
	if (/failed to load|fetch/i.test(error?.message)) {
		return error
	}
	// glTF 1.0: a binary one is "legacy"; a JSON one declares it
	if (/legacy binary/i.test(error?.message) || (/unsupported asset/i.test(error?.message) && declaredVersion(content).startsWith('1'))) {
		return modelError(ERROR_TYPES.FORMAT, t('threedviewer', 'glTF 1.0 files can\'t be opened here. Save the model as glTF 2.0 from Blender or another 3D tool.'), error)
	}
	return unreadable(format, error)
}

/**
 * What unpacks a file compressed with Meshopt (gltfpack, glTF-Transform), downloaded when
 * the first such file asks for it.
 */
const MESHOPT_DECODER = {
	supported: typeof WebAssembly === 'object',
	async decodeGltfBufferAsync(...args) {
		const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js')
		return MeshoptDecoder.decodeGltfBufferAsync(...args)
	},
}

/** For KTX2Loader in place of a renderer where there is none yet, as in the thumbnail worker: textures are unpacked whole, which every graphics card can draw. */
const NO_COMPRESSED_TEXTURES = { extensions: { has: () => false } }

/**
 * GLTF/GLB loader class
 */
class GltfLoader extends BaseLoader {

	constructor() {
		super('GLTFLoader', ['glb', 'gltf'])
		this.loader = null
	}

	/**
	 * Load GLTF/GLB model
	 * @param {ArrayBuffer} arrayBuffer - File data
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadModel(arrayBuffer, context) {
		const { renderer, hasDraco, hasKtx2, additionalFiles } = context

		// Detect if we're in modal viewer context (CSP restrictions)
		// Check if we're in an iframe or if blob: URLs are likely to be blocked
		const isModalContext = this.detectModalContext()

		// Patch texture loading to handle CSP restrictions in modal context
		// Must be done BEFORE creating the GLTFLoader
		let textureLoaderPatch = null
		if (isModalContext) {
			textureLoaderPatch = await this.patchTextureLoaderForCSP()
			this.logInfo('GLTFLoader', 'Modal context detected - texture loader patched for CSP compatibility')
		}

		// Create loader (after patching)
		this.loader = new GLTFLoader()
		this.loader.register((parser) => new SpecularGlossiness(parser))

		// Configure decoders
		await this.configureDecoders(renderer, hasDraco, hasKtx2)

		// Set up resource manager for multi-file loading. Also without companions: it is
		// what keeps an external URI the model names from being requested
		await this.setupResourceManager(additionalFiles ?? [], isModalContext)

		try {
			// Parse the model (pass extension for format detection)
			const extension = context.fileExtension || 'gltf'

			let contentToParse = arrayBuffer
			const isGlbInput = this.isGLBFormat(arrayBuffer, extension)
			if (isModalContext && isGlbInput) {
				contentToParse = this.embedGlbImages(arrayBuffer)
			}

			const gltf = await this.parseModel(contentToParse, extension)
			recordGltfExtras(gltf)
			// A thumbnail shows the file's own look, so it doesn't wait for the others
			if (gltf.parser?.json?.extensions?.KHR_materials_variants && !context.thumbnail) {
				const { loadVariants } = await import('../gltfVariants.js')
				await loadVariants(gltf)
			}

			// Process the result
			const result = this.processModel(gltf.scene, context)

			// Add animations if available
			if (gltf.animations && gltf.animations.length > 0) {
				result.animations = gltf.animations
				this.logInfo('GLTF animations extracted', {
					count: gltf.animations.length,
					names: gltf.animations.map(clip => clip.name || 'unnamed'),
				})
			}

			return result
		} finally {
			// Restore original texture loader if we patched it
			if (textureLoaderPatch && textureLoaderPatch.restore) {
				textureLoaderPatch.restore()
			}
			this.closeDecoders()
		}
	}

	/**
	 * Stop the decoders' workers, which would stay until the page closes. Everything has
	 * been unpacked by the time the model is parsed.
	 */
	closeDecoders() {
		const { dracoLoader, ktx2Loader } = this.loader
		dracoLoader?.dispose?.()
		// One that unpacked nothing started nothing, and three counts each that is closed
		if (ktx2Loader?.transcoderPending) {
			ktx2Loader.dispose()
		}
	}

	/**
	 * Detect if we're in modal viewer context (where CSP might block blob URLs)
	 * @return {boolean} True if in modal context
	 */
	detectModalContext() {
		// No page at all: the thumbnail worker. Its blob: URLs fall under the worker's
		// own policy, not the viewer modal's, so there is nothing to patch.
		if (typeof document === 'undefined') {
			return false
		}

		// Always log detection attempt for debugging
		this.logInfo('GLTFLoader', 'Checking for modal context...', {
			isIframe: window.self !== window.top,
			hasWrapper: !!document.querySelector('.threedviewer-wrapper'),
			hasAppRoot: !!document.getElementById('threedviewer'),
			appRootHasFileId: !!(document.getElementById('threedviewer')?.dataset?.fileId),
			locationHref: window.location.href,
		})

		// Check if we're in an iframe (modal viewer is typically in an iframe)
		if (window.self !== window.top) {
			this.logInfo('GLTFLoader', 'Modal context detected: iframe detected')
			return true
		}

		// Check if ViewerComponent is present (modal viewer uses ViewerComponent)
		// ViewerComponent creates .threedviewer-wrapper but NOT #threedviewer
		// Standalone App.vue creates #threedviewer with data-fileId
		const hasWrapper = document.querySelector('.threedviewer-wrapper')
		const appRoot = document.getElementById('threedviewer')

		// Also check if we're in Nextcloud's viewer (URL contains /apps/files/files/)
		const isNextcloudViewer = window.location.href.includes('/apps/files/files/')

		if (hasWrapper && (!appRoot || !appRoot.dataset?.fileId)) {
			this.logInfo('GLTFLoader', 'Modal context detected: ViewerComponent present without standalone app root')
			return true
		}

		if (isNextcloudViewer) {
			this.logInfo('GLTFLoader', 'Modal context detected: Nextcloud viewer URL detected')
			return true
		}

		this.logInfo('GLTFLoader', 'Standalone context detected - CSP patch not needed')
		return false
	}

	/**
	 * Patch FileLoader to handle blob URLs that may be blocked by CSP
	 * GLTFLoader uses FileLoader internally, so we need to patch FileLoader
	 * The key insight: We need to intercept blob URLs BEFORE they're used,
	 * but since CSP blocks fetch/XHR to blob URLs, we need a different approach.
	 * Solution: Patch URL.createObjectURL to track blobs and their URLs,
	 * then when FileLoader tries to load a blob URL, we can get the original blob
	 * and convert it to a data URI.
	 * @return {object} Patch object with restore method
	 */
	async patchTextureLoaderForCSP() {
		this.logInfo('GLTFLoader', 'Modal viewer detected - patching texture loader to convert blob URLs to data URIs')

		// Store original methods and blob tracking
		const patches = {
			originalFileLoaderLoad: null,
			originalCreateObjectURL: null,
			originalFetch: null,
			originalXHROpen: null,
			originalXHRSend: null,
			originalImageSrcSetter: null,
			blobUrlMap: new Map(), // Map blob URLs to their original blobs
			dataURICache: new Map(), // Map blob URLs to their data URIs (for synchronous access)
		}

		// Patch URL.createObjectURL to track blob-to-URL mappings
		// Note: We can't make this async, so we'll track and convert later when the URL is used
		if (typeof URL !== 'undefined' && URL.createObjectURL) {
			patches.originalCreateObjectURL = URL.createObjectURL
			const self = this

			URL.createObjectURL = function(blob) {
				const url = patches.originalCreateObjectURL.call(URL, blob)
				// Store mapping so we can retrieve the blob later
				patches.blobUrlMap.set(url, blob)
				const isImage = blob.type && blob.type.startsWith('image/')
				self.logInfo('GLTFLoader', 'Tracking blob URL creation', {
					url: url.substring(0, 50),
					blobType: blob.type,
					blobSize: blob.size,
					isImage,
				})

				// Pre-convert blob to data URI asynchronously for synchronous access later
				// This allows Image.src setter to work synchronously
				if (isImage) {
					self.blobToDataURI(blob).then((dataURI) => {
						patches.dataURICache.set(url, dataURI)
						self.logInfo('GLTFLoader', 'Pre-cached data URI for blob URL', {
							url: url.substring(0, 50),
							dataURILength: dataURI.length,
						})
					}).catch((error) => {
						self.logWarning('GLTFLoader', 'Failed to pre-cache data URI for blob URL', {
							url: url.substring(0, 50),
							error: error.message,
						})
					})
				}

				return url
			}
		}

		// Patch Image.prototype.src setter to intercept blob URLs
		// THREE.js GLTFLoader uses Image objects directly for texture loading
		// This is the most critical patch for CSP compliance
		if (typeof Image !== 'undefined' && Image.prototype) {
			const self = this
			const imageSrcDescriptor = Object.getOwnPropertyDescriptor(Image.prototype, 'src')
			                           || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Image.prototype), 'src')

			if (imageSrcDescriptor && imageSrcDescriptor.set) {
				patches.originalImageSrcSetter = imageSrcDescriptor.set

				Object.defineProperty(Image.prototype, 'src', {
					set(value) {
						if (typeof value === 'string' && value.startsWith('blob:')) {
							self.logInfo('GLTFLoader', 'Intercepting blob URL in Image.src setter', { url: value.substring(0, 50) })

							// Check if we have a cached data URI (for synchronous access)
							const cachedDataURI = patches.dataURICache.get(value)
							if (cachedDataURI) {
								// Use cached data URI synchronously - this maintains THREE.js's expected behavior
								self.logInfo('GLTFLoader', 'Using cached data URI for Image.src (synchronous)', {
									url: value.substring(0, 50),
									dataURILength: cachedDataURI.length,
								})
								patches.originalImageSrcSetter.call(this, cachedDataURI)
								return
							}

							// If not cached, try to convert asynchronously (fallback for edge cases)
							const originalBlob = patches.blobUrlMap.get(value)
							if (originalBlob) {
								// Convert blob to data URI asynchronously
								self.blobToDataURI(originalBlob).then((dataURI) => {
									// Cache it for future use
									patches.dataURICache.set(value, dataURI)
									self.logInfo('GLTFLoader', 'Converted blob URL to data URI for Image.src (async fallback)', {
										url: value.substring(0, 50),
										dataURILength: dataURI.length,
									})
									// Set the data URI instead
									patches.originalImageSrcSetter.call(this, dataURI)
								}).catch((error) => {
									self.logWarning('GLTFLoader', 'Failed to convert blob to data URI for Image.src', {
										url: value.substring(0, 50),
										error: error.message,
									})
									// Don't set the blob URL as it will be blocked by CSP
									patches.originalImageSrcSetter.call(this, '')
									if (this.onerror) {
										this.onerror(new Error('Failed to convert blob URL - CSP violation prevented'))
									}
								})
								return
							} else {
								self.logWarning('GLTFLoader', 'Blob not found in tracking map for Image.src - cannot convert, will not set blob URL to prevent CSP violation', { url: value.substring(0, 50) })
								// Don't set the blob URL as it will be blocked by CSP
								// Set an empty src or trigger an error to indicate failure
								patches.originalImageSrcSetter.call(this, '')
								// Trigger error event to notify the loader
								if (this.onerror) {
									this.onerror(new Error('Blob URL not tracked - CSP violation prevented'))
								}
								return
							}
						}
						// For non-blob URLs, use original setter
						patches.originalImageSrcSetter.call(this, value)
					},
					get: imageSrcDescriptor.get || function() {
						return this._src || ''
					},
					configurable: true,
					enumerable: true,
				})
			} else {
				// Fallback: patch using __defineSetter__ if available
				if (Image.prototype.__defineSetter__) {
					Image.prototype.__defineSetter__('src', function(value) {
						if (typeof value === 'string' && value.startsWith('blob:')) {
							self.logInfo('GLTFLoader', 'Intercepting blob URL in Image.src (fallback)', { url: value.substring(0, 50) })

							// Check if we have a cached data URI (for synchronous access)
							const cachedDataURI = patches.dataURICache.get(value)
							if (cachedDataURI) {
								// Use cached data URI synchronously
								self.logInfo('GLTFLoader', 'Using cached data URI for Image.src (fallback, synchronous)', {
									url: value.substring(0, 50),
									dataURILength: cachedDataURI.length,
								})
								this._src = cachedDataURI
								return
							}

							// If not cached, try to convert asynchronously (fallback for edge cases)
							const originalBlob = patches.blobUrlMap.get(value)
							if (originalBlob) {
								self.blobToDataURI(originalBlob).then((dataURI) => {
									// Cache it for future use
									patches.dataURICache.set(value, dataURI)
									self.logInfo('GLTFLoader', 'Converted blob URL to data URI for Image.src (fallback, async)', {
										url: value.substring(0, 50),
										dataURILength: dataURI.length,
									})
									this._src = dataURI
								}).catch((error) => {
									self.logWarning('GLTFLoader', 'Failed to convert blob to data URI for Image.src (fallback)', {
										url: value.substring(0, 50),
										error: error.message,
									})
									// Don't set the blob URL as it will be blocked by CSP
									this._src = ''
									if (this.onerror) {
										this.onerror(new Error('Failed to convert blob URL - CSP violation prevented'))
									}
								})
								return
							} else {
								self.logWarning('GLTFLoader', 'Blob not found in tracking map for Image.src (fallback) - cannot convert, will not set blob URL', { url: value.substring(0, 50) })
								// Don't set the blob URL as it will be blocked by CSP
								this._src = ''
								if (this.onerror) {
									this.onerror(new Error('Blob URL not tracked - CSP violation prevented'))
								}
								return
							}
						}
						this._src = value
					})

					Image.prototype.__defineGetter__('src', function() {
						return this._src || ''
					})
				} else {
					this.logWarning('GLTFLoader', 'Cannot patch Image.prototype.src - property descriptor not available')
				}
			}
		}

		// Also patch fetch and XHR to intercept blob URLs at a lower level
		// This catches cases where THREE.js uses fetch/XHR directly
		if (typeof fetch !== 'undefined') {
			patches.originalFetch = window.fetch
			const self = this

			window.fetch = async function(input, init) {
				const url = typeof input === 'string' ? input : (input?.url || '')

				// Handle blob URLs
				if (typeof url === 'string' && url.startsWith('blob:')) {
					self.logInfo('GLTFLoader', 'Intercepting blob URL in fetch', { url: url.substring(0, 50) })

					const originalBlob = patches.blobUrlMap.get(url)
					if (originalBlob) {
						// Convert blob to data URI and return as Response
						return self.blobToDataURI(originalBlob).then((dataURI) => {
							const { buffer, type } = self.dataURIToArrayBuffer(dataURI)
							return new Response(buffer, {
								status: 200,
								statusText: 'OK',
								headers: {
									'Content-Type': type || originalBlob.type || 'application/octet-stream',
								},
							})
						}).catch((error) => {
							self.logWarning('GLTFLoader', 'Failed to convert blob to data URI in fetch', {
								url: url.substring(0, 50),
								error: error.message,
							})
							// Return error response instead of falling through to original fetch
							return Promise.reject(new Error('Failed to convert blob URL - CSP violation prevented'))
						})
					} else {
						self.logWarning('GLTFLoader', 'Blob not found in tracking map for fetch - cannot convert, will not fetch to prevent CSP violation', { url: url.substring(0, 50) })
						// Return rejected promise instead of falling through to original fetch
						return Promise.reject(new Error('Blob URL not tracked - CSP violation prevented'))
					}
				}

				// Handle data URIs - CSP blocks fetch() on data URIs, so we need to decode them manually
				if (typeof url === 'string' && url.startsWith('data:')) {
					self.logInfo('GLTFLoader', 'Intercepting data URI in fetch (CSP workaround)', { url: url.substring(0, 50) })

					try {
						// Parse data URI: data:[<mediatype>][;base64],<data>
						const dataUriMatch = url.match(/^data:([^;]*)?(;base64)?,(.*)$/)
						if (dataUriMatch) {
							const contentType = dataUriMatch[1] || 'application/octet-stream'
							const isBase64 = !!dataUriMatch[2]
							const data = dataUriMatch[3]

							let arrayBuffer
							if (isBase64) {
								// Decode base64
								const binaryString = atob(data)
								const bytes = new Uint8Array(binaryString.length)
								for (let i = 0; i < binaryString.length; i++) {
									bytes[i] = binaryString.charCodeAt(i)
								}
								arrayBuffer = bytes.buffer
							} else {
								// URL-encoded data
								const decoded = decodeURIComponent(data)
								const bytes = new Uint8Array(decoded.length)
								for (let i = 0; i < decoded.length; i++) {
									bytes[i] = decoded.charCodeAt(i)
								}
								arrayBuffer = bytes.buffer
							}

							self.logInfo('GLTFLoader', 'Decoded data URI to ArrayBuffer', {
								url: url.substring(0, 50),
								contentType,
								size: arrayBuffer.byteLength,
							})

							return new Response(arrayBuffer, {
								status: 200,
								statusText: 'OK',
								headers: {
									'Content-Type': contentType,
								},
							})
						}

						// If parsing fails, fall through to original fetch (will likely fail)
						self.logWarning('GLTFLoader', 'Failed to parse data URI', { url: url.substring(0, 50) })
					} catch (error) {
						self.logWarning('GLTFLoader', 'Error decoding data URI', {
							url: url.substring(0, 50),
							error: error.message,
						})
					}
				}

				return patches.originalFetch.call(window, input, init)
			}
		}

		// Patch XMLHttpRequest to intercept blob URLs
		// We need to patch both open() and send() because open() is synchronous
		if (typeof XMLHttpRequest !== 'undefined') {
			patches.originalXHROpen = XMLHttpRequest.prototype.open
			patches.originalXHRSend = XMLHttpRequest.prototype.send
			const self = this

			XMLHttpRequest.prototype.open = function(method, url, ...args) {
				// Store the URL for later processing in send()
				if (typeof url === 'string' && url.startsWith('blob:')) {
					this._blobUrlToConvert = url
					this._xhrMethod = method
					this._xhrArgs = args
					self.logInfo('GLTFLoader', 'XHR open() called with blob URL, will convert in send()', { url: url.substring(0, 50) })
					// Call original open with a placeholder - we'll change it in send()
					return patches.originalXHROpen.call(this, method, url, ...args)
				}
				return patches.originalXHROpen.call(this, method, url, ...args)
			}

			XMLHttpRequest.prototype.send = function(...sendArgs) {
				// Check if we need to convert a blob URL
				if (this._blobUrlToConvert) {
					const blobUrl = this._blobUrlToConvert
					const method = this._xhrMethod
					const args = this._xhrArgs
					const originalBlob = patches.blobUrlMap.get(blobUrl)

					// Clear the flag
					this._blobUrlToConvert = null
					this._xhrMethod = null
					this._xhrArgs = null

					if (originalBlob) {
						self.logInfo('GLTFLoader', 'Converting blob URL to data URI in XHR send()', { url: blobUrl.substring(0, 50) })

						// Convert to data URI asynchronously
						self.blobToDataURI(originalBlob).then((dataURI) => {
							// Create a new XHR with the data URI
							const newXHR = new XMLHttpRequest()
							patches.originalXHROpen.call(newXHR, method, dataURI, ...args)

							// Copy over event handlers and properties
							if (this.onload) newXHR.onload = this.onload
							if (this.onerror) newXHR.onerror = this.onerror
							if (this.onprogress) newXHR.onprogress = this.onprogress
							if (this.ontimeout) newXHR.ontimeout = this.ontimeout
							newXHR.responseType = this.responseType

							// Replace this XHR's methods with the new one's
							Object.setPrototypeOf(this, newXHR)

							// Send the new XHR
							patches.originalXHRSend.call(newXHR, ...sendArgs)
						}).catch((error) => {
							self.logWarning('GLTFLoader', 'Failed to convert blob to data URI in XHR', {
								url: blobUrl.substring(0, 50),
								error: error.message,
							})
							// Don't send with blob URL as it will be blocked by CSP
							// Trigger error event instead
							if (this.onerror) {
								this.onerror(new Error('Failed to convert blob URL - CSP violation prevented'))
							}

						})
						return
					} else {
						// Blob not found in tracking map - cannot convert
						self.logWarning('GLTFLoader', 'Blob not found in tracking map for XHR - cannot convert, will not send request to prevent CSP violation', {
							url: blobUrl.substring(0, 50),
						})
						// Trigger error event instead of sending the request
						if (this.onerror) {
							this.onerror(new Error('Blob URL not tracked - CSP violation prevented'))
						}
						return
					}
				}

				// Normal send (for non-blob URLs)
				return patches.originalXHRSend.call(this, ...sendArgs)
			}
		}

		// Patch THREE.js FileLoader to intercept blob URLs and convert to data URIs
		if (typeof THREE !== 'undefined' && THREE.FileLoader) {
			const FileLoader = THREE.FileLoader
			const originalLoad = FileLoader.prototype.load
			const self = this

			patches.originalFileLoaderLoad = originalLoad

			FileLoader.prototype.load = function(url, onLoad, onProgress, onError) {
				// Check if URL is a blob URL
				if (typeof url === 'string' && url.startsWith('blob:')) {
					self.logInfo('GLTFLoader', 'Intercepting blob URL in FileLoader, converting to data URI', { url: url.substring(0, 50) })

					// Try to get the original blob from our tracking map
					const originalBlob = patches.blobUrlMap.get(url)

					if (originalBlob) {
						// We have the original blob - convert it to data URI directly
						self.blobToDataURI(originalBlob).then((dataURI) => {
							self.logInfo('GLTFLoader', 'Converted blob URL to data URI using tracked blob', {
								url: url.substring(0, 50),
								dataURILength: dataURI.length,
							})
							// Call original load with data URI
							originalLoad.call(this, dataURI, onLoad, onProgress, onError)
						}).catch((error) => {
							self.logWarning('GLTFLoader', 'Failed to convert tracked blob to data URI', {
								url: url.substring(0, 50),
								error: error.message,
							})
							// Fallback: try to use original load with blob URL (might work if CSP allows)
							try {
								originalLoad.call(this, url, onLoad, onProgress, onError)
							} catch (fallbackError) {
								if (onError) onError(fallbackError)
							}
						})
						return
					}

					// Blob not in our map - try to fetch it (might fail due to CSP)
					self.logInfo('GLTFLoader', 'Blob URL not in tracking map, attempting fetch', { url: url.substring(0, 50) })

					// Try fetch first
					fetch(url).then(async (response) => {
						if (response.ok) {
							const blob = await response.blob()
							const dataURI = await self.blobToDataURI(blob)
							originalLoad.call(this, dataURI, onLoad, onProgress, onError)
						} else {
							throw new Error('Fetch response not OK')
						}
					}).catch((fetchError) => {
						// Fetch failed - likely CSP blocking
						self.logWarning('GLTFLoader', 'Fetch failed for blob URL (likely CSP), trying XHR', {
							url: url.substring(0, 50),
							error: fetchError.message,
						})

						// Try XHR as fallback
						try {
							const xhr = new XMLHttpRequest()
							xhr.open('GET', url)
							xhr.responseType = 'blob'

							xhr.onload = async () => {
								try {
									const blob = xhr.response
									const dataURI = await self.blobToDataURI(blob)
									originalLoad.call(this, dataURI, onLoad, onProgress, onError)
								} catch (conversionError) {
									self.logWarning('GLTFLoader', 'Failed to convert blob to data URI', {
										url: url.substring(0, 50),
										error: conversionError.message,
									})
									if (onError) onError(conversionError)
								}
							}

							xhr.onerror = () => {
								// Both fetch and XHR failed - CSP is blocking
								self.logWarning('GLTFLoader', 'Blob URL blocked by CSP, cannot convert to data URI', {
									url: url.substring(0, 50),
								})
								if (onError) onError(new Error('CSP blocked blob URL and conversion failed'))
							}

							xhr.send()
						} catch (xhrError) {
							// XHR setup failed
							self.logWarning('GLTFLoader', 'Failed to setup XHR for blob URL', {
								url: url.substring(0, 50),
								error: xhrError.message,
							})
							if (onError) onError(xhrError)
						}
					})
					return
				}

				// For non-blob URLs, use original load
				return originalLoad.call(this, url, onLoad, onProgress, onError)
			}
		} else {
			this.logWarning('GLTFLoader', 'THREE.FileLoader not available, cannot patch texture loading')
		}

		// Return restore function
		return {
			restore: () => {
				if (patches.originalFileLoaderLoad && typeof THREE !== 'undefined' && THREE.FileLoader) {
					THREE.FileLoader.prototype.load = patches.originalFileLoaderLoad
				}
				if (patches.originalCreateObjectURL && typeof URL !== 'undefined') {
					URL.createObjectURL = patches.originalCreateObjectURL
				}
				if (patches.originalFetch && typeof fetch !== 'undefined') {
					window.fetch = patches.originalFetch
				}
				if (patches.originalXHROpen && typeof XMLHttpRequest !== 'undefined') {
					XMLHttpRequest.prototype.open = patches.originalXHROpen
				}
				if (patches.originalXHRSend && typeof XMLHttpRequest !== 'undefined') {
					XMLHttpRequest.prototype.send = patches.originalXHRSend
				}
				if (patches.originalImageSrcSetter && typeof Image !== 'undefined' && Image.prototype) {
					// Restore Image.prototype.src setter
					try {
						Object.defineProperty(Image.prototype, 'src', {
							set: patches.originalImageSrcSetter,
							get() {
								return this._src || ''
							},
							configurable: true,
							enumerable: true,
						})
					} catch (error) {
						this.logWarning('GLTFLoader', 'Failed to restore Image.prototype.src', { error: error.message })
					}
				}
				patches.blobUrlMap.clear()
				this.logInfo('GLTFLoader', 'Texture loader patches restored')
			},
		}
	}

	/**
	 * Set up resource manager for multi-file loading
	 * @param {Array<File>} additionalFiles - Array of dependency files
	 * @param {boolean} useDataURIs - Whether to use data URIs for images (buffers always use blob URLs)
	 */
	async setupResourceManager(additionalFiles, useDataURIs = false) {
		try {
			// Create a map of URLs (blob URLs or data URIs) for each file
			const resourceMap = new Map()

			// Convert each File to a blob URL or data URI
			for (const file of additionalFiles) {
				let url
				const isImage = file.type && file.type.startsWith('image/')
				const isBuffer = file.type === 'application/octet-stream'
				                 || file.name.endsWith('.bin')
				                 || file.name.endsWith('.draco')
				                 || !file.type

				// In modal context (CSP restrictions), use data URIs for both images and buffers
				// Data URIs are allowed by CSP, blob URLs are not
				if (useDataURIs) {
					// Convert to data URI for CSP compatibility (both images and buffers)
					const blob = new Blob([file], { type: file.type || 'application/octet-stream' })
					url = await this.blobToDataURI(blob)
					this.logInfo('Created data URI for resource:', file.name, {
						type: file.type,
						size: file.size,
						isBuffer,
						isImage,
					})
				} else {
					// Use blob URL when not in modal context (more efficient for large files)
					const blob = new Blob([file], { type: file.type || 'application/octet-stream' })
					url = URL.createObjectURL(blob)
					this.logInfo('Created blob URL for resource:', file.name, {
						type: file.type,
						size: file.size,
						isBuffer,
						isImage,
					})
				}
				resourceMap.set(file.name, url)
			}

			// Create a custom LoadingManager with URL modifier
			const manager = new THREE.LoadingManager()

			manager.setURLModifier((url) => {
				// The loader's own: embedded data, a GLB's images
				if (/^(data|blob):/i.test(String(url))) {
					return url
				}

				// By name: as written and percent-decoded (the companion was fetched by its
				// decoded name), and without a query, as glTF URIs sometimes carry one
				const names = [...new Set([
					...requestedFileNames(url),
					...requestedFileNames(String(url).split('?')[0]),
				])]
				const filename = names.find((name) => resourceMap.has(name)) ?? names[0]

				// Check if we have this file
				if (resourceMap.has(filename)) {
					const resourceUrl = resourceMap.get(filename)
					this.logInfo('Resolving resource:', filename, { useDataURI: useDataURIs })
					return resourceUrl
				}

				// Not one of the files: nothing is requested on the page, and the worker's
				// resolver refuses anything the job was not handed (see unmatchedResourceUrl)
				this.logWarning('Resource not found in map:', filename)
				return unmatchedResourceUrl(url)
			})

			// Set the custom manager on the loader
			this.loader.manager = manager

			// A KTX2 image (KHR_texture_basisu) is loaded through the KTX2 loader's own
			// manager, which also loads the Basis transcoder from the app. Its transcoder
			// stays as it is; any other URL goes through the manager above, so a KTX2
			// image URI is mapped or not requested like any other
			const ktx2Loader = this.loader.ktx2Loader
			if (ktx2Loader) {
				const transcoderPath = ktx2Loader.transcoderPath || null
				const ktx2Manager = new THREE.LoadingManager()
				ktx2Manager.setURLModifier((url) => (transcoderPath && String(url).startsWith(transcoderPath)
					? url
					: manager.resolveURL(url)))
				ktx2Loader.manager = ktx2Manager
			}

			this.logInfo('Resource manager setup complete', {
				resources: additionalFiles.length,
				files: Array.from(resourceMap.keys()),
				useDataURIs,
			})
		} catch (error) {
			this.logWarning('Failed to setup resource manager', {
				error: error.message,
			})
		}
	}

	/**
	 * Convert a Blob to a data URI
	 * @param {Blob} blob - Blob to convert
	 * @return {Promise<string>} Data URI string
	 */
	blobToDataURI(blob) {
		return new Promise((resolve, reject) => {
			const reader = new FileReader()
			reader.onloadend = () => resolve(reader.result)
			reader.onerror = reject
			reader.readAsDataURL(blob)
		})
	}

	/**
	 * Configure decoders for compressed formats
	 * @param {THREE.WebGLRenderer} renderer - WebGL renderer
	 * @param {boolean} hasDraco - Whether DRACO is available
	 * @param {boolean} hasKtx2 - Whether KTX2 is available
	 */
	async configureDecoders(renderer, hasDraco, hasKtx2) {
		// Tune worker pool size to physical core count, capped at 4 to keep headroom
		// for the main thread and competing tabs. Falls back to 2 on browsers that
		// report navigator.hardwareConcurrency === 0 (very old or locked-down devices).
		const hw = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 0
		const workerLimit = Math.max(2, Math.min(4, hw - 1 || 2))

		// Configure DRACO loader
		if (hasDraco) {
			try {
				const { DRACOLoader } = await import('three/examples/jsm/loaders/DRACOLoader.js')
				const dracoLoader = new DRACOLoader()
				const dracoPath = appAssetPath('draco')
				dracoLoader.setDecoderPath(dracoPath)
				if (typeof dracoLoader.setWorkerLimit === 'function') {
					dracoLoader.setWorkerLimit(workerLimit)
				}
				this.loader.setDRACOLoader(dracoLoader)
				this.logInfo('DRACO loader configured', { path: dracoPath, workerLimit })
			} catch (error) {
				this.logWarning('DRACO loader unavailable', { error: error.message })
			}
		}

		// Configure KTX2 loader
		if (hasKtx2) {
			try {
				const { KTX2Loader } = await import('three/examples/jsm/loaders/KTX2Loader.js')
				const ktx2Loader = new KTX2Loader()
				const basisPath = appAssetPath('basis')
				ktx2Loader.setTranscoderPath(basisPath)
				if (typeof ktx2Loader.setWorkerLimit === 'function') {
					ktx2Loader.setWorkerLimit(workerLimit)
				}
				ktx2Loader.detectSupport(renderer ?? NO_COMPRESSED_TEXTURES)
				this.loader.setKTX2Loader(ktx2Loader)
				this.logInfo('KTX2 loader configured', { path: basisPath, workerLimit })
			} catch (error) {
				this.logWarning('KTX2 loader unavailable', { error: error.message })
			}
		}

		this.loader.setMeshoptDecoder(MESHOPT_DECODER)
	}

	/**
	 * Parse the GLTF model
	 * @param {ArrayBuffer} arrayBuffer - File data
	 * @param content
	 * @param {string} extension - File extension (glb or gltf)
	 * @return {Promise<object>} Parsed GLTF
	 */
	async parseModel(content, extension = null) {
		return new Promise((resolve, reject) => {
			const failed = (error) => reject(parseError(error, String(extension).toLowerCase() === 'glb' ? 'GLB' : 'glTF', content))
			try {
				const isGLB = (content instanceof ArrayBuffer) && this.isGLBFormat(content, extension)

				if (isGLB) {
					this.logInfo('Detected GLB binary format', { size: content.byteLength })
				} else {
					const size = typeof content === 'string' ? content.length : (content?.byteLength || 0)
					this.logInfo('Detected GLTF JSON format', { size })
				}

				this.loader.parse(content, '', (gltf) => {
					this.logInfo('GLTF model parsed successfully', {
						scenes: gltf.scenes?.length || 0,
						animations: gltf.animations?.length || 0,
						materials: gltf.materials?.length || 0,
					})
					resolve(gltf)
				}, (error) => {
					this.logError('Failed to parse GLTF model', error)
					failed(error)
				})
			} catch (error) {
				this.logError('Error in parseModel', error)
				failed(error)
			}
		})
	}

	/**
	 * A GLB whose images held in its binary chunk are data: URIs instead, for where blob: URLs
	 * are refused: three makes one for each such image. The binary chunk stays bytes, as three
	 * reads it straight from the buffer; written out as base64 text, a large file was more than
	 * a browser would allocate (Firefox: "allocation size overflow").
	 *
	 * @param {ArrayBuffer} arrayBuffer - The GLB
	 * @return {ArrayBuffer} The GLB itself when it holds no image, else a new one
	 */
	embedGlbImages(arrayBuffer) {
		try {
			return this.glbWithImagesAsDataUris(arrayBuffer)
		} catch (error) {
			throw unreadable('GLB', error)
		}
	}

	glbWithImagesAsDataUris(arrayBuffer) {
		const view = new DataView(arrayBuffer)
		// Only a glTF 2.0 GLB is in chunks. Anything else (glTF 1.0, JSON text named .glb) goes
		// to the loader as it is, which says what it is or opens it
		if (arrayBuffer.byteLength < 20 || view.getUint32(0, true) !== 0x46546C67 || view.getUint32(4, true) !== 2) {
			return arrayBuffer
		}
		const totalLength = Math.min(view.getUint32(8, true), arrayBuffer.byteLength)
		let offset = 12
		let jsonText = null
		let bin = null

		const JSON_TYPE = 0x4E4F534A
		const BIN_TYPE = 0x004E4942
		while (offset + 8 <= totalLength) {
			const chunkLength = view.getUint32(offset, true)
			const chunkType = view.getUint32(offset + 4, true)
			offset += 8
			if (chunkType === JSON_TYPE && jsonText === null) {
				jsonText = new TextDecoder('utf-8').decode(new Uint8Array(arrayBuffer, offset, chunkLength))
			} else if (chunkType === BIN_TYPE && bin === null) {
				bin = new Uint8Array(arrayBuffer, offset, Math.min(chunkLength, arrayBuffer.byteLength - offset))
			}
			offset += chunkLength
		}

		const json = JSON.parse(jsonText)
		const embedded = (Array.isArray(json.images) && Array.isArray(json.bufferViews) && bin)
			// The binary chunk is the first buffer's: an image in another (a .bin beside the
			// model) is left to three
			? json.images.filter((image) => typeof image?.bufferView === 'number' && (json.bufferViews[image.bufferView]?.buffer ?? 0) === 0 && json.bufferViews[image.bufferView])
			: []
		if (embedded.length === 0) {
			return arrayBuffer
		}

		const toBase64 = (u8) => {
			// In pieces: one call with every byte as an argument overflows the stack
			const piece = 0x8000
			let binary = ''
			for (let i = 0; i < u8.length; i += piece) {
				binary += String.fromCharCode.apply(null, u8.subarray(i, i + piece))
			}
			return btoa(binary)
		}
		const detectMime = (u8) => {
			if (u8[0] === 0x89 && u8[1] === 0x50) return 'image/png'
			if (u8[0] === 0xFF && u8[1] === 0xD8) return 'image/jpeg'
			if (u8[0] === 0x52 && u8[8] === 0x57) return 'image/webp'
			return 'image/png'
		}

		for (const image of embedded) {
			const { byteOffset = 0, byteLength } = json.bufferViews[image.bufferView]
			const bytes = bin.subarray(byteOffset, byteOffset + byteLength)
			image.uri = `data:${image.mimeType || detectMime(bytes)};base64,${toBase64(bytes)}`
			delete image.bufferView
			delete image.mimeType
		}

		// The JSON chunk is padded with spaces and the binary chunk with zeros, to 4 bytes
		const text = new TextEncoder().encode(JSON.stringify(json))
		const jsonLength = Math.ceil(text.length / 4) * 4
		const binLength = Math.ceil(bin.length / 4) * 4
		const total = 12 + 8 + jsonLength + 8 + binLength
		const out = new Uint8Array(total)
		const outView = new DataView(out.buffer)
		outView.setUint32(0, view.getUint32(0, true), true)
		outView.setUint32(4, view.getUint32(4, true), true)
		outView.setUint32(8, total, true)
		outView.setUint32(12, jsonLength, true)
		outView.setUint32(16, JSON_TYPE, true)
		out.fill(0x20, 20, 20 + jsonLength)
		out.set(text, 20)
		outView.setUint32(20 + jsonLength, binLength, true)
		outView.setUint32(24 + jsonLength, BIN_TYPE, true)
		out.set(bin, 28 + jsonLength)

		this.logInfo('GLTFLoader', 'Embedded the GLB\'s images as data URIs for CSP', { images: embedded.length })
		return out.buffer
	}

	/**
	 * Detect if arrayBuffer is GLB format (binary) or GLTF format (JSON)
	 * @param {ArrayBuffer} arrayBuffer - File data
	 * @param {string} extension - File extension hint
	 * @return {boolean} True if GLB (binary), false if GLTF (JSON)
	 */
	isGLBFormat(arrayBuffer, extension = null) {
		// Check file extension first
		if (extension) {
			return extension.toLowerCase() === 'glb'
		}

		// Check magic number: GLB files start with 0x46546C67 ("glTF" in ASCII)
		if (arrayBuffer.byteLength < 4) {
			return false
		}

		const view = new DataView(arrayBuffer)
		const magic = view.getUint32(0, true) // Little-endian
		const GLB_MAGIC = 0x46546C67 // "glTF" in ASCII

		return magic === GLB_MAGIC
	}

}

export { GltfLoader }
