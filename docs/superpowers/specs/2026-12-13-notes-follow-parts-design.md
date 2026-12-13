# Annotations and measurements move with the part they are on

## Intent

Since #412 every marker follows the model root. Exploded view moves the parts inside the root,
not the root, so a note on a part stayed where the part had been while the part moved away. A
stored note drawn while the parts were apart (Exploded view stays on for the next model) was put
where its point is on the assembled model, off its part.

## Goals

- A note's marker and label, and each point of a measurement, follow the part the point is on, as
  Exploded view spreads and gathers the parts. A distance between two parts reads the distance
  shown, as a new measurement of the same points would.
- A stored or imported note drawn while the parts are apart is drawn on its part where the part
  now is.
- A point on no part (an imported point off the model, a scan) keeps following the root.
- A model that is never exploded pays nothing.

## Non-goals

- Saving the part with the note. A note's saved place stays its place on the model as it was
  first saved or drawn; one taken on a part while the parts are apart is saved where it was
  clicked, as before.
- Animated models, whose parts move by themselves, keep following the root.

## Approaches

1. **Find each point's part when Exploded view first moves the parts (chosen).** Each point
   follows an object: the model root, or the part it is on. Exploded view tells the tools before it
   moves any part; each point not yet matched is matched then to the part whose surface it lies on
   (within a small tolerance), and a point drawn while the parts are apart is matched as it is
   added. A point on no part as the parts are now is matched against the parts as they are when
   assembled; such a point is moved onto its part where the part now is.
2. **Save the part with each note.** Exact, but it changes the stored note and the JSON file, a
   part has no stable id across versions of a file, and every note saved so far has none.
3. **Match each point to the nearest part by bounding box.** Cheap, but wrong wherever boxes
   overlap, which is the usual case for an assembly.

## Design

- `rootFollower.createRootFollower(getObject, getSpace)` already follows any object within the
  markers' space; each point gets one.
- `utils/closestPart.js`: `closestPart(point, parts, tolerance)` → the part whose surface is within
  `tolerance` of `point`, nearest first, or null. Parts are `{ mesh, placement }`, a world matrix;
  boxes first (a part whose box is further than the best found is skipped), then the triangles of
  the remaining parts, in the part's own space.
- `useExplodedView` gains `parts()` (each mesh with its placement now and assembled: its parent's
  world matrix times its own matrix with its original position) and `onBeforeMove(callback)`,
  called before any move of the parts (toggle, slider, a view link, a model opened with the view
  on).
- The tools gain `followParts(parts)`: `follow()` first, then every point not yet matched is
  matched (as the parts are, then assembled, moved by its part's change if so), and the parts are
  kept, so a point added afterwards is matched as it is added. `follow()` moves each point by its
  own object's change and sets its item's markers, legs and label again from its points.
- `ThreeViewer` passes `explodedView.parts()` to both tools from `onBeforeMove`.
- Tolerance: 0.1% of the parts' size together.

## Left to the builder

Where the matching lives (a helper both tools share). The cost of matching is one pass over the
triangles of the parts whose box holds the point, once per point.
