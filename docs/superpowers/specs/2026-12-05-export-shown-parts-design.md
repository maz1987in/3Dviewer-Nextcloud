# Export only the parts showing

**Status:** built on autopilot ("do as you recommend"); decisions recorded here
**Date:** 2026-12-05

## Why

The Parts panel can hide and isolate parts, but every export writes the whole model: the
panel shows its hidden parts again for the export (`2026-11-13-parts-list-design.md`,
"Exports and thumbnails"). That was chosen so a hidden part never goes missing from a file
by accident. It leaves no way to do the common job of pulling one part out of an assembly:
isolate the bolt in a STEP assembly, then export the bolt as an STL to print or to send.

## Goals

- In the Export section, a checkbox **"Only the parts showing"**, shown only while the
  Parts panel has hidden or isolated something, and not for ZIP (the source files). Off
  by default, so the whole model stays what an export writes unless asked.
- Ticked, Export, Save … next to the model, and Send to Slicer write what is on screen:
  parts the panel hid, parts the file itself hides, and the own geometry of a mesh drawn
  without it while a part inside it is isolated, are all left out.
- Every format (GLB, STL, OBJ, 3MF, PLY, USDZ) leaves out the same things.
- `withShownOnly` and a copy of the model are the only two ways it is done.
- When nothing that the format can hold is showing, no file is made and the toast says
  why (the existing "This model has no surfaces to save as {format}." message).

## Non-goals

- Choosing several parts (the other half of the follow-up), and exporting the chosen part
  rather than the shown ones. Both done: choosing several in
  `2026-12-05-parts-multi-select-design.md`, exporting them in
  `2026-12-07-export-chosen-parts-design.md`.
- Changing what an export writes with the box unticked. STL and OBJ still write parts the
  file itself hides, as they do today; GLB, USDZ, 3MF and PLY still leave them out.
- Remembering the box between models or sessions. It is panel state, like the format.
- A changed file name for a partial export.

## Anti-goals

- A thumbnail, the statistics, or anything else that reads the open model while an
  export runs seeing parts missing. Nothing is taken out of the model across an `await`.
- The screen changing during an export: today the hidden parts are shown for the length
  of a GLB, USDZ or 3MF export; ticked, they stay hidden.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Take the left-out nodes out of the model only for the synchronous call in which an exporter reads the scene, and put them back in `finally`. A mesh drawn without its own geometry is swapped for a plain `Object3D` with its transform and children for that call. Three.js's GLTFExporter and USDZExporter read the scene across `await`s, so for those two the synchronous call is a copy of the model (`SkeletonUtils.clone`, sharing geometry and materials, skinned meshes bound to the copied bones), made once and exported. | Nothing else can see the model while it is changed. STL, OBJ, PLY and 3MF need no copy; GLB and USDZ pay for one node copy per node, which is cheap beside writing the file. |
| B | Copy the drawn part of the model for every format. | The registries that put the model in its export state for STL, OBJ and PLY (own materials, parts together, the slicer's millimetres) are keyed by the live nodes, so the copy would have to be made inside each of them; the 3MF writer recomputes world matrices from the root, which a copy no longer in the scene would change. |
| C | Take the nodes out for the whole export, as `suspend` shows them today. | Simplest, but a thumbnail or the statistics read during a multi-second export would miss parts. |
| D | Teach each exporter a visibility filter. | STL and OBJ (three.js) and the 3MF writer each patched, and the isolate case (a mesh drawn without its geometry) still needs its own handling in all six. |

## Design

- **`utils/viewerHidden.js`** gains a second registry: `setOwnGeometryOff(node, off)` and
  `isOwnGeometryOff(node)`. The Parts panel's isolate (`partsTree.js`, which moves such a
  mesh to a layer no camera draws) records there.
- **`utils/shownForExport.js`** (new, plain module):
  - `planShownOnly(root)` lists, without changing anything, each top-most node under `root`
    that is not `visible`, and each mesh `isOwnGeometryOff`.
  - `withPlan(plan, fn)` takes those out (spliced from their parent's `children` at the
    same index; a geometry-off mesh replaced in place by an `Object3D` that takes its name,
    `matrix`, `matrixWorld`, position, rotation, scale and children), runs `fn`, and puts
    everything back in reverse order in `finally`. A null plan just runs `fn`.
  - `withShownOnly(root, fn)` is `withPlan(planShownOnly(root), fn)`.
  - The plan is made **before** `withExportState`, because `withViewerHiddenShown` inside it
    makes the panel's hidden nodes visible again; it is applied **innermost**, right
    around the exporter call, after Exploded view's parts are put together and the
    slicer's millimetres applied, so the stand-in copies matrices that are already final.
- **`useExport.js`**: every format function takes `shownOnly`. When set, the surface check
  runs inside the plan and throws `NothingToExportError` when nothing is left (STL and OBJ
  get the check too); STL, OBJ and PLY apply the plan inside `withExportState`; `build3MF`
  takes a `scope` function that wraps its synchronous read (`placements`). GLB and USDZ
  export `copyShown(root)` (`withShownOnly(root, () => SkeletonUtils.clone(root))`), made
  after the render mode and Exploded view are set aside, so it holds what they write today.
  A skinned mesh whose bones are hidden is a limit of the GLB export already (its
  `onlyVisible` skips the bones too) and is not handled here.
- **`ThreeViewer.handleExport(format, { save, shownOnly })`**: with `shownOnly` (never for
  ZIP), the Parts panel is not suspended, and the large-model triangle count is taken
  within the plan.
- **Send to Slicer**: the panel emits `send-to-slicer` with `{ shownOnly }`; `App.vue` hands
  it to `SlicerModal` as a prop. With it, the file is never sent as it is (`isPassthrough`
  is false) and `parseInMillimetres` and the surface check run within the plan.
- **Panel**: a switch under the export row, `v-if` parts are hidden or isolated
  (`parts.summary.hidden > 0 || parts.summary.isolated`) and the format is not ZIP.
  `startExport`, `saveExport` and Send to Slicer pass `shownOnly` only while it is shown
  and ticked. Its label is the control's name, so it needs no extra ARIA.

- **Loading.** `shownForExport.js` and three's `SkeletonUtils` load only when an export of
  the parts showing starts; the viewer, `useExport` and the slicer dialog pass the loaded
  module on. When the switch is offered is `shownOnlyOffer.js`, which the panel imports.
  The app chunk's gzip budget is raised from 117 KB to 118 KB for what stays: the switch,
  and the option carried to each format (403.6 → 406.1 KB raw, 114.1 → 115.1 KB gzip).
- **Panel control.** The switch is the panel's `ToggleSwitchRow` (role `switch`), as every
  other on/off setting in it is, rather than a bare checkbox.

## Left to the builder

The checkbox's styling within the panel's rows; test fixtures.
