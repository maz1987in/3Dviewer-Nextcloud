# Tint a whole part, however many meshes it has

**Status:** built on autopilot ("do as you recommend"); decisions recorded here
**Date:** 2026-12-05

## Why

Choosing a part tints it: a translucent accent-coloured copy of each of its meshes, sharing
the mesh's geometry. Past 400 meshes the copies stopped, so only the first 400 in file order
were tinted. In a building, choosing a storey or a large IFC type group often means
thousands of meshes: part of the storey lit up and the rest looked unchosen. The Parts and
IFC types designs both left this as a follow-up.

## Goals

- A chosen part of any number of meshes is tinted whole.
- Up to 400 meshes nothing changes: a copy per mesh.
- The tint still follows its meshes as Exploded view or an animation moves them, hides with
  a hidden part, and is never exported, measured, counted or picked.
- A phone does not pay a draw call per mesh.

## Non-goals

- Tinting skinned or instanced meshes, which stay untinted as before.
- Rebuilding the box fallback as parts move: see below.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Past 400 meshes, one `BatchedMesh`: a copy of each distinct shape once, an instance per mesh, drawn in one call where `WEBGL_multi_draw` is there. Each instance follows its mesh's world matrix as it is drawn. | Memory for the copy of the chosen shapes (12 bytes a point). Past 4 million points, C. |
| B | No limit on the copies. | Thousands of extra draw calls: a phone stutters, which is why the limit is there. |
| C | A box around the chosen part past 400. | Cheap and never misleading, but shows a region, not which shapes. Kept as A's fallback. |

## Design

- **`partHighlight.js`**: `show(nodes)` takes the meshes (not skinned or instanced, with a
  position attribute). Up to `MAX_TINTED` (400): a copy each, as before. Past it: a
  `BatchedMesh` sized to the distinct geometries' points and indices. Each geometry is
  handed over as points and an index only: positions stored otherwise (quantized integers,
  interleaved) are read out as floats, and a geometry without an index gets one in order, as
  `BatchedMesh` needs every geometry alike. Culling and sorting are off (the tint needs
  neither, and both would cost per frame); it is never picked. Its `onBeforeRender` copies
  each mesh's world matrix to its instance when it has changed. `refresh()` sets each
  instance's visibility from its mesh. The batch owns its copy, which is disposed with the
  tint.
- **Past `MAX_BATCHED_VERTICES` (4,000,000 points)**: a `Box3Helper` in the accent colour
  around what is drawn of the part, worked out again on `refresh()` (a part hidden or
  shown). It does not follow Exploded view; a part that large is rarely exploded.
- `show()` returns how many meshes are tinted; the batch and the box count every mesh.

## Left to the builder

The point budget's exact value; whether the box uses the tint's material colour.
