# Colouring what changed between two versions

**Status:** built without a design discussion; decisions recorded here
**Date:** 2026-12-04

## Why

Version comparison (3.9.0) shows an earlier version beside the open model, with a table of
sizes, or as a see-through ghost over it. Either way the reader has to find what changed by
eye, and a small edit (a hole 0.4 mm wider, a fillet added) cannot be seen at all. The
viewer-tools design left "colouring exactly which surfaces changed" for later; this is it.

## Behaviour

- A **Changes** button sits beside Overlay in the comparison bar, offered when the
  comparison is an earlier version of the same file. Pressed, it colours the open model:
  **orange** where material was added, **purple** where it was taken away, nothing where the
  two agree. The larger the change, the stronger the colour.
- While it measures, the button reads "Changes 42%" and pressing it stops. Once the colours
  are shown, pressing it takes them away.
- The diff panel gains a key below its table: the largest change of each kind ("Nothing
  added" when there is none), the size under which nothing is coloured, and the change under
  the pointer ("Here: −0.42 mm"), in the statistics panel's unit.
- It works side by side and with Overlay on; the colours mean the same in both.
- When nothing changed by more than the tolerance, nothing is drawn and the key says
  "Nothing changed by more than 0.087 mm".

## Non-goals

- Colouring the earlier version. Material that was taken away shows on the open model's
  surface beneath it, and Overlay's ghost shows the old shape.
- Comparing with another file. Two files share no coordinates, so a distance between them
  means nothing without aligning them first, which is its own feature. Done:
  `2026-12-06-align-comparison-design.md`.
- Comparing scans or splats: Compare is off for them already.
- A setting for the tolerance or the colours. The tolerance is done in
  `2026-12-07-changes-tolerance-design.md`; the colours stay as they are.

## Decisions (my calls)

- **Measured per vertex of the open version, against the earlier surface.** A signed
  distance per vertex fills the model with colour through the GPU's interpolation and
  costs one nearest-point query each; per-triangle values would show as facets.
- **Aligned as Overlay aligns:** by the file's own coordinates, the open model's placing
  given to both, never by bounding boxes, for the reason Overlay gives.
- **Sign from angle-weighted corner normals on edges and corners.** A face's own normal is
  wrong beside a sharp edge; a ray-parity test would need a closed earlier mesh.
- **Tolerance: 0.05% of the diagonal, at least 0.01 mm.** Two exports of the same CAD model
  differ by about that much where curves are cut into triangles. A 100 mm part ignores
  changes under 0.09 mm.
- **Orange (#e66100) and purple (#9a6fd8).** Told apart with any colour vision, and neither is
  the ghost's blue. The purple was lightened from #5d3a9b after a screenshot showed it lost on
  a dark model.
- **In the print-check worker.** three-mesh-bvh is loaded only there; a second worker would
  ship it twice.
- **Lazily loaded.** The composable and the key are chunks of their own. What stays in the
  app chunk is the button, the loader and the watcher that clears the colours: 2.7 KB raw,
  for which the app budget is raised to 413 KB.

## Testing

- Jest: the distances and their sign (`tests/unit/compare/versionChanges.test.js`, with a
  blade whose sharp edge a face-normal sign gets wrong), the worker job and its client, and
  the composable: alignment side by side and after the gizmo, colours in the scene and not
  the model, the pointer reading, cancel, failure, clearing, and a run that settles late.
- Playwright (`version-comparison.spec.ts`): Changes colours a model and reports the
  largest change, the pointer reads one, and leaving comparison takes the colours away.
- Measured: 500,000 vertices against 1,000,000 earlier triangles in 1.3 s (Node, M-series).
