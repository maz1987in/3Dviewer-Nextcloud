# A GLB Is the Model, Not the View

## Why

The viewer changes three things on the model's own materials while they show:

- **Wireframe** sets `wireframe`.
- **A cross-section** sets `side` to both sides.
- **G-code's single colour** sets `color` and `vertexColors`.

It records each change through `setForViewer` (viewerMaterialProps.js), so that the model's own values can be put back.

STL, OBJ and PLY are written inside `withExportState`, which puts the own values back for the length of the write. GLB and USDZ are written asynchronously, so that can't hold. three's GLTFExporter writes `mode = material.wireframe ? LINES : TRIANGLES`, so:

- With Wireframe on, a GLB held only lines, and Blender showed a tangle of edges.
- With a cross-section open, every GLB material was `doubleSided`.
- With G-code's single colour on, a GLB of the toolpath carried that colour instead of its own colours.

A USDZ is written the same way, but three's USDZExporter writes neither `wireframe` nor a material's sides (it warns on `DoubleSide`), and a toolpath has no surfaces for it to write. So in practice only a GLB was wrong; the fix covers both, since they share their input.

Wireframe is a saved preference, so it can be on without the person having touched it this visit.

## What changes

- **The input.** `exportInput` (useExport.js), which already copies the model for "only the parts showing", now also copies it whenever a material shows a value the viewer set (`showsViewerValues`).
- **The materials.** `giveOwnMaterialCopies` gives the copy a clone of each such material, with the material's own values. A material shared by several objects gets one clone, still shared, so the GLB keeps one material for them.
- **The model.** The model and its materials are not touched, so the viewer keeps showing what it showed during the export.
- **Unchanged.** A model the viewer has changed nothing on is written as before, without a copy. 3MF writes no materials and is unaffected.

## Approaches

- **Hold the own values across the asynchronous write (an async `withOwnMaterialProps`).** Rejected: the viewer would draw the model without Wireframe or the cut's back faces until the file is written. A toggle during the write would also be overwritten when the values are put back.
- **Copy the materials for the write (chosen).** The copy shares the geometry, so it costs a clone of the object tree and of the changed materials only.
