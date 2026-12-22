# DWG drawings

## Why

DWG is AutoCAD's own format and the one CAD drawings are most often kept and sent in. The app opens DXF, the exchange format, but a DWG gets "not supported", so a drawing someone shares as it was saved can't be looked at without AutoCAD or a converter.

## Goals

- `.dwg` files open in the viewer as DXF drawings do: flat, from the front, with their layers, line types, text (CJK included), dimensions, hatches and blocks, the unit their header names, measuring that snaps, and the statistics panel.
- They get thumbnails from the background worker, and are recognised by Files, the sidebar, link previews and public shares as the other formats are.
- AutoCAD R13 to 2018 files (the versions LibreDWG reads), since 2018 is still AutoCAD's current DWG version.
- A file LibreDWG can't read says "This DWG file couldn't be read. It may be damaged or incomplete.", as a damaged DXF does.

## Non-goals

- Writing or exporting DWG.
- Objects LibreDWG doesn't convert. They are left out, as dxf-viewer leaves out what it doesn't draw.
- A preview from the bitmap a DWG carries.
- 3D solids (ACIS), as for DXF.

## Anti-goals

- **Making every page pay for DWG.** The converter (7.9 MB of WebAssembly, 1.1 MB with brotli, 2.0 MB with gzip) loads only when a DWG is opened or its thumbnail drawn.
- **Breaking under Nextcloud's Content Security Policy.** The Emscripten glue builds its bindings with `new Function`. It gets the same rewrite as rhino3dm's glue, and the build fails if that rewrite stops matching.
- **A second drawing pipeline.** DWG differences would show up as bugs in one viewer and not the other.

## Approach

**Chosen: convert to DXF in memory, then read it as a DXF.** [`@mlightcad/libredwg-web`](https://github.com/mlightcad/libredwg-web) is LibreDWG compiled to WebAssembly (GPL-3.0, which the app's AGPL-3.0-or-later can combine with). Its `dwg_write_dxf` turns DWG bytes into DXF bytes in tens of milliseconds, and the existing `readDxf` and `buildDrawing` do the rest.
- LibreDWG's own DXF copies of its sample drawing read the same as the DWG once converted: same primitives, layers and extent, for both the 2000 and 2018 versions.
- Everything DXF learned (line types, CJK text, curve centres, units) applies at once.

**Considered and rejected:**
- **Reading the converted drawing's object model (`LibreDwg.convert`, about 300 KB more JavaScript) and mapping it to dxf-viewer's entities.** It is a second parser to keep in step with the first, for no visible gain.
- **Converting on the server.** That needs a binary on every Nextcloud host, which the app can't install.

### Parts

- **`src/drawings/libredwg.js`**: `dwgToDxf(buffer)`, with the module made once per thread, the way `lazPerf.js` loads laz-perf.
  - The glue is bundled from `@mlightcad/libredwg-web/wasm/libredwg-web.js`. The package exports only its own wrapper, so `vite.config.js` aliases that path to the file.
  - `locateFile` points at the app's `libredwg/` folder, through `appAssetPath`, so the worker finds it too.
- **`src/drawings/dwgConverter.js`**: `dwgConverter(create)` returns the converter. It imports nothing, so a test can run it with the real module in Node.
  - It writes the file to the module's in-memory file system, converts, reads the DXF and removes both files.
  - A critical error code (128 or more in LibreDWG), or no output, throws. Lesser codes, which LibreDWG returns for objects it skipped, don't. 8192 says it ran out of memory, in words the viewer reports as "too large".
  - Every file gets a module of its own, made from the WASM compiled once, so a module LibreDWG aborted in, or grew to a large heap for, goes with its file (found in review: a kept module held the most memory any file took for as long as the page was open).
  - A module that couldn't be made, as when its WASM can't be fetched, is thrown as it was, not as a damaged file, so the thumbnail worker tries the file again later.
- **`scripts/libredwg-memory.mjs`**: the published WASM starts with 1 GB of memory, which a phone or a 32-bit browser may fail to reserve (found in review). `copy-decoders.mjs` lowers the minimum to 16 MB; its data and stack end below 7.4 MB and the heap still grows to 4 GB.
- **`src/loaders/types/dwg.js`**: a `DxfLoader` for `dwg` that converts first and names the format "DWG" in its errors. `DxfLoader` takes the format's name from the subclass.
- **Registration**, wherever DXF is registered:
  - `SupportedFormats.php`: `dwg` → `application/acad`, also accepting `image/vnd.dwg`, `image/x-dwg` and `application/x-acad`. The IANA type is `image/vnd.dwg`, which picture apps would claim, so the primary type follows DXF's `application/dxf`.
  - `appinfo/mimetypemapping.json`, `src/viewer/mimes.js`, `viewer-config.js`, the loader registry, `UNITLESS_FORMATS`, `sourceUnits` (a DWG's unit is its header's, as for DXF), and `info.xml`'s format count.
- **Assets**:
  - `scripts/copy-decoders.mjs` copies the wasm to `libredwg/`, which is gitignored like the other decoders.
  - `libredwg/README.md` (version, source, checksum) and `libredwg/COPYING` (GPL-3.0, from the project's repository, since the npm package carries none) are committed.
  - `DECODER_DIRS` gains `libredwg`, so the thumbnail worker may fetch it.
- **Build**: a Vite plugin applies the rhino3dm rewrite to the glue in the page and worker builds, and fails the build if it was never applied. Bundle-size budgets gain an entry for the converter chunk.

## Testing

- **`dwgConverter.test.js`**: the error codes, the clean-up, and remaking the module, with a stand-in module.
- **`dwg.test.js`** (the real WebAssembly, in Node, with code from text forbidden):
  - LibreDWG's `sample_2000.dwg` and `sample_2018.dwg` read, through `readDxf`, the same as `sample_2018.dxf`, the DXF copy of the same drawing.
  - A file that isn't a DWG throws.
  - The file after a refused one still converts.
- **Loader**: a `.dwg` goes through the converter and is drawn as a DXF; a damaged one gives the DWG message.
- **No-eval rewrite**: it applies to the glue and leaves no `new Function`.
- **Registration**: the PHP format lists, the MIME registration integration test, and the file settings test for a unitless format.
- **Playwright**:
  - The viewer opens `sample_2018.dwg` with its layers, and nothing is refused by the CSP the test page sets.
  - The thumbnail worker renders it.
