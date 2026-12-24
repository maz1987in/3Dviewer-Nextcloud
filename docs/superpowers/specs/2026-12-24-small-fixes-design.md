# Five small fixes: exports from Compare, right-to-left numbers, links with Overlay, splat formats, turntable fallback

## Why

Five loose ends, each small, each something a person meets:

1. **Exporting while Compare is on** writes the model where Compare stands it: to the left of
   the middle, on the grid. The file no longer lies where the file it came from does. Hidden
   with the comparison bar's button, the model is not written at all by some formats.
2. **On a right-to-left page** (Arabic) a point reads `(z, y, x)` and the light viewer's size
   height × depth × width: numbers joined by commas or `×` are laid out right to left. A
   difference in Compare's table has its sign after it (`1.42+`).
3. **A view link with Overlay** shows Overlay's own framing first, and the sender's camera only
   two frames later, or, with Changes, only once all is measured. On a slow device that is a second
   or many, and a reader who has turned the model meanwhile is pulled away.
4. **`.ksplat` and `.sog` open, but nothing says so**: the README and the app store text list
   only the other two splat formats, and the four have no picture where the app names one.
5. **A turntable is lost when the browser cannot really record MP4.** `isTypeSupported()` says
   what the browser knows, not what the device's encoder can do; the recording then fails.

## Choices

### 1. Take Compare's layout off for the read, not on screen

- `compare/openPlace.js` already knows the shift Compare made, to undo it when Compare is left.
  It now remembers the place per model, and `withOwnPlace(root, fn)` runs one synchronous call
  with the model in its own place and showing. A move made with the transform tool is kept.
  Its Reset puts the model where it was loaded, off the layout: that is then its own place, for a
  file and for leaving Compare.
- `withExportState` runs inside it: STL, OBJ, PLY and Send to Slicer's copies. The 3MF writer and
  the USDZ one (AR Quick Look too) read the model in one synchronous step, which is wrapped. three's GLB
  exporter reads across `await`s, so it gets a copy, as it does for the parts showing.
- Rejected: moving the model back for as long as the export runs, as Exploded view does. The
  model would jump into the other one on screen, and leaving Compare meanwhile would need its
  own bookkeeping.

### 2. Say which way the numbers run

Left to right where a line of numbers has an order: a point's coordinates, the light viewer's
size (`<bdi dir="ltr">`, as the sidebar has it), the numbers of Compare's table and the change
under the pointer, for their sign. Elsewhere one number and its unit stay as they are: they
read well either way.

### 3. The link's camera at once, and nothing after it

- Fits asked for before the link's camera is set, and still waiting for their frame, are dropped.
  So the camera needs no frames to pass first, and no frame shows Overlay's framing.
- The fit is made once, in the same step, before the link's camera: a link does not hold how far
  an orthographic camera draws, and the fit sets it.
- It is set as soon as the compared model is laid out, since the answer about a saved fit may take
  long, and again after Overlay, unless the reader has moved it meanwhile. Changes, which comes last,
  moves no camera.
- A link whose camera cannot be used keeps the fit, as before.

### 4. The splat formats

`.ksplat` and `.sog` in the README and `appinfo/info.xml`, and pictures for the four splat formats like
those of the other types. The counts left them out: 50 extensions, 36 formats.

### 5. Again as WebM

- When recording as MP4 fails, or gives nothing, the turn is recorded again in the next format
  that is not MP4, and the page remembers it: the next video as large starts in that one. A
  smaller one tries MP4 again, since an encoder often fails for the size.
- Only for the recorder's own failures. One stopped by the reader or by hiding the page, or a
  frame that cannot be drawn, ends as before.
- Without WebM either, the error is shown as before.

## Out of scope

- Icons in the Files app itself: Nextcloud takes those from its own folder, not from apps.
- Icons for other formats without one; nothing shows them today.
- Exports of the compared model.
- Telling before recording whether the encoder works: `MediaCapabilities` answers by the same
  tables, and a trial recording costs every reader for the sake of a few.
