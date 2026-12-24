# CAD and IFC files read off the page's thread

## Why

STEP, IGES, BREP and FreeCAD files are read by OpenCascade, and IFC files by web-ifc. Both are WebAssembly and both read a file in one call, on the page's own thread. While that call runs, nothing else does: the progress bar stands still, Cancel loading can't be pressed, and after a while the browser offers to close the page.

Measured in the built app, in headless Chromium on a busy Mac mini, with files made of copies of the test fixtures:

| File | Page blocked in one piece |
|---|---|
| STEP, 700 solids, 4.9 MB | 4.7 s |
| STEP, 2,000 solids, 14.4 MB | 30 to 32 s |

IFC is quick for plain shapes and slow for walls with openings, which web-ifc cuts out one by one: 2,000 walls with two openings each (5.2 MB) take 17 s in Node.

Scans, OpenSCAD designs and background thumbnails already run in workers. Opening a CAD file is what is left.

## Goals

- The page stays usable while a STEP, IGES, BREP, FCStd or IFC file is read, in both viewers, in Compare and with an earlier version.
- Cancel loading ends the read at once, by ending the worker. A WebAssembly call can't be asked to stop.
- What is shown doesn't change: shapes, names, colours, STEP product data, FreeCAD placements and links, IFC element numbers (which picking, storeys, types and properties go by).
- Where the worker can't start, the file opens as it does now, on the page.

## Out of scope

- Progress inside the read. Neither library reports any.
- The IFC properties and storeys, which the Parts panel reads from the file itself when it is first opened.
- FreeCAD's XML, which needs the browser's `DOMParser` and stays on the page.
- Background thumbnails. They run in a worker of their own already and keep reading in it.

## Choices

**One protocol, two workers.** `src/cad/readCad.js` gives a loader `read(job)` and `close()`. The worker is started at the first read, says when its engine is ready, then answers one job at a time. FCStd sends each shape it draws as a job, so one worker does the whole document.

**OpenCascade gets a small worker** (`cad.worker.js`): the 63 KB glue and what prepares its results, without three.js. The 7 MB WASM is the file already shipped.

**IFC uses the thumbnail worker's script.** web-ifc's glue is 3.6 MB of JavaScript, bundled once for the page and once for the thumbnail worker. A worker is bundled on its own, so a dedicated one would add a third copy to the package. The thumbnail worker gets a second entry message instead, and the package grows by a few KB. The page then needs its own copy only when the Parts panel reads properties, or when it falls back.

**What crosses is typed arrays, transferred.** OCCT returns plain arrays of numbers. Copied as they are, they would block the page again, so the worker turns positions, normals and triangles into typed arrays and sorts the triangles by colour. The page only builds three.js objects. STEP products are read in the worker too, from the same bytes.

**The file is copied to the worker, not transferred.** The page still needs it for the ZIP export and the fallback.

**Falling back.** Only a worker that never became ready falls back: no `Worker`, a script that won't load, a policy that forbids it, an engine that won't start. An error while reading is the file's, and is shown as now. Reading it again on the page would freeze the page to fail the same way.

**A new worker for each file.** It compiles the WASM again, which the browser caches, and it gives back the memory OpenCascade grew to, which the page kept until it was closed.

## Testing

- Unit: the reader's protocol, abort ending the worker, when it falls back and when it doesn't, results the same through the typed arrays as from OCCT's own.
- Playwright: a STEP file that takes seconds is cancelled while it is read, in the built app, and the page keeps answering meanwhile. The same file opens with workers blocked. FCStd, IGES, BREP and IFC open through the worker with their colours, names and properties.
- The synthetic STEP and IFC files timed before and after.

## Result

The longest the page went without answering, from the download on, same files, same machine and browser. What is left is building the scene and drawing it for the first time, which takes the same as before.

| File | Before | After |
|---|---|---|
| STEP, 700 solids, 4.9 MB | 4.6 to 4.7 s | 0.2 to 0.3 s |
| STEP, 2,000 solids, 14.4 MB | 30 to 32 s | 0.3 to 0.4 s |
| IFC, 2,000 walls with two openings each, 5.2 MB | 8.8 to 9.1 s | 0.8 to 0.9 s |

The time until the model shows is about the same. The package grew by 89 KB, 76 KB of it the CAD worker.
