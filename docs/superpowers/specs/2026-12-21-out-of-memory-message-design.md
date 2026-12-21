# Say when a model is too large for the browser

## Why

#466 showed what a person reads when the browser runs out of room for a model: Firefox's
"allocation size overflow" reached the error box untyped, so it said "An unexpected error
occurred. Please try again." Trying again fails the same way. Where a loader wraps a parse
failure in `unreadable()`, the same error said the file "may be damaged or incomplete", which
sends the person looking for a fault in a good file. The error types already have MEMORY,
with a headline ("Not enough memory to load this file…") and suggestions (close other tabs,
a smaller file, restart the browser), but nothing gave a browser's own error that type.

## Behaviour

- `outOfMemory(error)` recognises what browsers throw when they cannot allocate, on the error
  or its causes: "allocation size overflow" and "out of memory" (Firefox, Safari), "Array
  buffer allocation failed" and "Invalid string length" (Chromium), "could not allocate
  memory" (WebAssembly) and emscripten's "OOM" abort.
- `createErrorState` gives such an untyped error the MEMORY type, headline and suggestions,
  keeping its own message as the details. MEMORY still offers Try again: after closing tabs
  it can work.
- `unreadable()` and `noGeometry()` give back a MEMORY error instead when their cause is one.
- The standalone viewer's toast says the MEMORY headline for one.

## Approaches

1. **One strict recogniser, used where errors are worded** (chosen).
2. Match "memory" or "allocation" anywhere, as the older `handleLoaderError` does: a model's
   own message ("allocation of materials failed") would be misread.
3. Catch in each loader: twenty places to keep in step.

"Invalid typed array length" and "Invalid array length" are left out: a damaged header with
a huge or negative count throws them too, and that file is damaged.
