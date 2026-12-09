# When the Browser Can't Start 3D Graphics

## Why

A browser with WebGL turned off, or without a graphics driver it can use, can't create the viewer's renderer. three.js throws "Error creating WebGL context."

- **The 3D Viewer app.** The failure reached App as a raw error. It showed a toast in English for a few seconds, then an empty viewer.
- **The light viewer.** In Files, on a public link and in an embed, the failure was emitted as `error`. Files replaced the viewer with "Error loading {name}". A public link or an embed listened for nothing and stayed blank.

Neither said what was wrong, or that it is the browser's setting, not the file.

## What changes

- **The error.** A new error type, `GRAPHICS`, is added. Its headline is "This browser could not start 3D graphics." Its details say WebGL is turned off or not available. Its suggestions are to turn on hardware acceleration, try another browser, and restart the browser. It offers no Retry, since reloading the model can't start the renderer. `graphicsError(cause)` makes one, keeping three.js's message as its cause.
- **Where it is raised.** ThreeViewer and ViewerComponent raise it when `new THREE.WebGLRenderer` fails.
- **The 3D Viewer app.** A typed failure while the viewer starts goes into the error box, and App does not repeat it in a toast. That is the same path as a model that did not open (`showsError`). An untyped start-up failure is a toast, as before.
- **The light viewer.** Every failure to start goes into its message area (`.threedviewer-error`), as a model that did not open does. It is no longer emitted as `error`.

## Not changed

- The view cube and the circular controller create small renderers of their own. They fail on their own, after the main renderer has already failed.
- Thumbnails render on the server's request in a worker, and report through their own path.

## Approaches

- **Recognise three.js's message in `createErrorState`.** Rejected: it ties the message to three.js's English text, and every caller would need to know it.
- **Check for WebGL before starting (`WebGL.isWebGL2Available`).** Rejected: it is a second way to find out the same thing, and it can disagree with the renderer, which is what counts.
- **Wrap the renderer's creation and raise a typed error (chosen).** Each viewer already shows typed errors.
