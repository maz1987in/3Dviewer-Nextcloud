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
- Animated models are not treated apart: a point matched to a part (in Exploded view, or a stored note opened while it is on) follows that part, so it follows the part's animation too. A point matched to no part keeps following the root.

## Approaches

1. **Find each point's part when Exploded view first moves the parts (chosen).** Each point
   follows an object: the model root, or the part it is on. Exploded view tells the tools before it
   moves any part; each point not yet matched is matched then to the part whose surface it lies on
   (within a small tolerance), and a point drawn while the parts are apart is matched as it is
   added. A stored or imported point on no part as the parts are now is matched against the parts
   as they are when assembled; such a point is moved onto its part where the part now is. A click
   is where the user clicked, so it is only matched against the parts as they are.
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
  the remaining parts, in the part's own space. Of two parts as near, the first given wins; the
  search stops at a part the point is on.
- `useExplodedView` gains `parts()` (each mesh with its placement now and assembled: its parent's
  world matrix times its own matrix with its original position) and `onBeforeMove(callback)`,
  called before any move of the parts (toggle, slider, a view link, a model opened with the view
  on).
- `utils/pointFollowers.js`: the follower of each point, its part if any, and the parts. The
  parts are kept as a getter, not a list, and read when a point is matched, so a point is matched
  to the parts where they are then, not where they were when the getter was given. A point on no
  part is tried again once per model, not on every move of the slider, so a point on no part is
  not caught by a part passing through it.
- The tools gain `followParts(getParts)`: `follow()` first, then every point not yet matched or
  tried is matched, and the getter is kept, so a point added afterwards is matched as it is added.
  `follow()` moves each point by its own object's change and sets its item's markers, legs and
  label again from its points.
- `ThreeViewer` passes `explodedView.parts` to both tools from `onBeforeMove`.
- A note stored before 3.6 is converted from its stored point, not from the point it was drawn at,
  which may have moved with its part.
- Tolerance: 0.1% of the parts' size together.

## Left to the builder

Where the matching lives (a helper both tools share). The cost of matching is one pass over the
triangles of the parts whose box holds the point, once per point.
