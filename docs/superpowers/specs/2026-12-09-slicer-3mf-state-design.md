# Send to Slicer's 3MF Is the Whole Model, Parts Together

## Why

Send to Slicer writes its own copy of the model. For an STL, OBJ or PLY it writes inside `withExportState`, which puts Exploded view's parts back together and shows the parts the Parts panel hid. A 3MF is written across `await`s, so that can't hold, and nothing else set the view aside. Export's own 3MF does this with `explodedView.suspend()` and `partsApi.suspend()` (`handleExport`).

So a 3MF sent to a slicer:

- **With Exploded view on,** held the parts pulled apart, as they were on screen.
- **With a part hidden in Parts** (and "Only the parts showing" not ticked), left that part out, since the 3MF writer walks only visible nodes.

BambuStudio opens only a 3MF from a link, so every model sent to it took this path.

## What changes

- **The viewer.** `ThreeViewer.holdModelForSlicer({ shownOnly })` suspends the explosion, and the Parts panel unless only the parts showing are sent, as `handleExport` does for a 3MF. It returns a function that resumes both, once.
- **App** hands it to the slicer dialog as `holdModel`.
- **The slicer dialog** holds it around `build3MF` and releases it in `finally`.
- **Unchanged.** The render mode is not set aside: a 3MF writes no materials, as for Export.

## Approaches

- **Route Send to Slicer's 3MF through `handleExport`, with an `onFile` hook.** Rejected: `handleExport` also owns the progress overlay, toasts and file names, which the dialog has its own versions of.
- **A hold from the viewer (chosen).** It is what View in AR already does (`holdModelAsExported`). The dialog stays the writer, and the viewer keeps its tokens.
