# Each-part export progress — design

Date: 2026-12-07. Status: decided (autopilot; every call below is the builder's own).

## Why

Exporting each chosen part to a file of its own (#346, unreleased) runs the format's own
export once per part. Each of those runs turns the export overlay on and off, and runs its
bar from 0 to 100. On a set of twenty parts, the overlay blinks out twenty times, its icon's
animation starts over each time, and its bar jumps back to zero, with nothing saying how far
the set has come. After the last part, saving the files into the folder (one upload each) or
zipping them shows no overlay at all, though either can take seconds.

## Goals

- One overlay for the whole set, up from the first part until the files are saved or the
  ZIP is handed to the browser.
- The overlay says which step the set is on:
  - "Writing part {n} of {total}: {name}", the part's label as Parts shows it;
  - "Saving file {n} of {total}", while each file is saved next to the model;
  - "Packing the files into a ZIP", before the download;
  - "Export complete", once the files are saved or downloaded.
- One bar for the set. Writing the parts fills it to 80 %, each part its share, moved by
  that part's own export within its share; saving moves it from 80 % to 100 % file by file;
  the ZIP stands at 90 %. Once the set is done the bar is full, and it stays on screen for
  500 ms before it closes, as a single export's 100 % does. (Added later: before, the
  overlay closed at 90 % for a ZIP, and short of 100 % for files saved, so the set never
  looked finished.)

## Non-goals

- Cancelling the set part-way (no export has a cancel).
- Translating the single exports' own stage text ("Exporting geometry to STL...").
  It is not shown during a set: the set's own text replaces it.

## Design

- `exportPartsEach(parts, naming, write, { onFile, download, onProgress })`: `onProgress`
  is optional and called with `{ step: 'part', index, total, label }` before each part is
  written, `{ step: 'save', index, total }` before each file is saved, and
  `{ step: 'zip' }` before the files are zipped, and `{ step: 'done', total }` once they are
  saved or downloaded, never when the set fails. `index` counts from 0. `total` is the
  number of parts for `part`, the number of files for `save`. `writePartsEach` passes it
  through.
- `eachPartPercentage(step, inner)` in `utils/eachPartExport.js`: the set's percentage
  from the step and the single export's own percentage (0–100), rounded, never over 100.
- `ThreeViewer`:
  - `eachPartStep` (a ref, null outside a set) is set from `onProgress` and cleared in the
    export's `finally`.
  - The overlay shows while `isExporting || eachPartStep`.
  - `exportProgressShown` (computed) is the single export's progress outside a set, and
    during one the set's stage text with `eachPartPercentage`.
  - After the set is written, `handleExport` waits `SET_DONE_MS` (500 ms), the bar full and
    "Export complete" shown, before the success toast, as a single export holds its 100 %.
