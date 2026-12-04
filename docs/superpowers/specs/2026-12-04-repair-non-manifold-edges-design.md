# Repair non-manifold edges, and stop calling thin faces degenerate

Short design. Approved approach: A (extend our own repair), 2026-12-04.

## Why

On macOS Bambu Studio cannot repair a mesh, so it sends people to an online fixer such as
Formware. Print check already has a Repair, and it should give a file the slicer opens
cleanly, so nobody has to upload their model somewhere else.

The test case is a real model, "bone dragon 5" (245,322 triangles). Formware reported 27
non-manifold edges and 33 inverted normals. It fixed them by adding 93 vertices and 224
triangles. Our Repair left it worse off than Formware's result.

| | Formware | Our check today | After our Repair today |
|---|---|---|---|
| Non-manifold edges | 27, fixed | 27 | 27 left |
| Faces with no area | 0 | 18 | dropped, leaving 18 two-edge holes |
| Open edges | 0 | 36 | 36 left |

On Formware's own fixed file, our check reports 7 degenerate faces and 7 three-edge holes.
Repair then says "Filled 7 holes" but refills each hole with the same sliver, so the result
is unchanged.

## What we found

1. **Thin is not degenerate.** `usableTriangles` drops a face thinner than the *weld*
   tolerance (1 µm here). Those 18 and 7 faces are real, thin faces. Dropping them opens the
   holes. With a thinness threshold of 0.1 µm, our check matches Formware exactly: on the
   original it finds 0 open edges and 27 non-manifold edges (18 edges with 3 faces, 9 with
   4), and on Formware's file it finds nothing wrong at all.
2. **Non-manifold edges are reported but never repaired.** `orientFaces` also does not grow
   parts across them, which probably accounts for the 33 faces Formware turned that we do
   not see.

## Goals

- After Repair, a model whose only fault is non-manifold edges comes out with 0 open edges
  and 0 non-manifold edges. On the bone dragon this matches Formware's result.
- A face is degenerate only when it really has no area. A thin sliver is kept.
- The summary never claims a fill that did not change the mesh.

## Non-goals

- Self-intersections and overlapping parts. A deep repair (MeshFix in WebAssembly) is
  approach B, left for later if real models still fail.
- Remeshing, smoothing, or changing the vertex weld tolerance.
- Any new UI beyond the summary lines the card already shows, plus a line for the new step.

## Anti-goals

- Repair must not move or delete geometry that prints: no losing fine detail on small parts.
- Repair must not report "closed" when a slicer would still find errors.

## Approaches considered

- **A. Extend our own JavaScript repair (chosen).** Small, stays in the worker, no new
  dependency, and builds on tested code. It does not fix self-intersections, but this model
  needs no such fix.
- **B. MeshFix compiled to WebAssembly.** Handles self-intersections, but costs a 1–2 MB
  download and can smooth away detail. Deferred.
- **C. Repair on the server.** Needs a native binary on every Nextcloud server. Rejected.

## Design

1. **Degenerate threshold.** Give the thinness test in `usableTriangles` its own threshold,
   well below the weld tolerance (about 1/10 of it, or set by area relative to float
   precision). Faces whose welded corners repeat stay degenerate as today. Pin the threshold
   with a test of a thin but valid sliver next to a real zero-area face.
2. **Split non-manifold edges** (new step in `meshRepair.js`, with helpers in
   `meshTopology.js`). For each edge with three or more faces, sort its faces by angle around
   the edge. Pair neighbouring faces whose half-edges run in opposite directions, so each
   pair forms a proper fold of one solid. Give every pair but one its own copies of the
   edge's two vertices. Carry the copies to the faces fanned around those vertices on the
   same side, so the vertices do not become non-manifold in turn. A face left unpaired (an
   odd count) leaves an open edge. The hole fill that follows closes it.

   Found while planning: a slicer joins STL vertices by position, so copies left in the same
   place would be joined again on loading. Each copy therefore moves
   2 × max(weld tolerance, extent × 1e-6) (a few microns at most) into its own solid, along
   the bisector of its wedge. At the correct thinness, all 27 of the dragon's edges have
   four faces, with no endpoint shared between them, and some of those faces point the
   wrong way (Formware's 33 inverted normals). So edges with an odd number of faces are left
   and reported, not split.
3. **Order of steps.** Weld, drop truly degenerate and duplicate faces, split non-manifold
   edges, then orient faces and parts and fill holes (as today). Orientation runs after the
   split, so it reaches the faces it could not reach before.
4. **Fill guard.** `fillHole` rejects a patch whose triangles have no area. Such a loop is
   counted as unfillable, not filled.
5. **Report and wording.** Add `splitEdges` to the repair summary and a line for it in
   `repairText.js` ("Separated 27 edges shared by more than two faces"). `fixable` becomes
   true when there are non-manifold edges. Strings go through l10n as the others do.

## Testing

- Unit tests with small fixtures: two cubes sharing one edge (4 faces), a T-shaped fin on a
  box (3 faces), a thin valid sliver, and a true zero-area face. After repair each comes out
  closed and manifold, and the volume is unchanged where it should be.
- Manual check on the bone dragon STL (not committed: it is large, and its licence is
  unknown). Expect 0 open and 0 non-manifold edges, about +100 vertices and +200 triangles,
  and repair in under a second in Node. Then open the result in Bambu Studio and confirm no
  errors.
- The existing print-repair e2e test and the broken and inside-out cube fixtures still pass.

## Left to the builder

- The exact thinness threshold, provided the sliver test and the bone dragon both pass.
- How fans around a split vertex are walked, and which pair keeps the original vertices.
- Whether the angle sort uses the face normals or the third vertices projected around the
  edge.
