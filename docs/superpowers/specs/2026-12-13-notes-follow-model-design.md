# Annotations and measurements move with the model

## Intent

Annotation and measurement markers live in groups under the scene, not under the model root.
The transform gizmo, Reset, Print check's "Lay on a face" (and its undo), a scan's "Which way is
up" and View in AR move the model root, so after any of them every marker stays where it was
drawn and the model moves away from it. The note is still saved in the right place (its place on
the model is kept since #399), but it is shown off the model, and a measurement's reading no
longer matches what it points at.

## Goals

- Every marker, label and measurement leg stays on the point of the model it was put on, however
  the root is moved, turned or scaled afterwards, and returns with Reset.
- A point being picked for a measurement (the first click of two) moves too.
- A distance reads what the model now shows: the same as a new measurement of the same two points
  would. Angles are unchanged by a move or a uniform scale.
- A note drawn or added just after a move is not moved twice.

## Non-goals

- Exploded view moves the parts inside the root, not the root; markers on a part do not follow
  it (they did not before either).
- Marker and label sizes are not recomputed for a scaled model.

## Approaches

1. **Move the items when the root moves (chosen).** Each tool keeps a follower: the root's world
   matrix when its items were last placed. `follow()` compares it with the root's world matrix
   now; when it differs, the change `D = now · before⁻¹` is applied to every item's points, their
   markers and labels are moved, readings are recalculated in place, and the follower takes the
   new matrix. `ThreeViewer` calls `follow()` on both tools each frame, and each tool calls it
   itself before it adds an item, so a note placed through the root as it is now (a stored note
   drawn after a scan's turn, a click after a gizmo drag in the same frame) is never moved by
   the change it was already placed after. Items keep their points in scene space, which every
   other part already reads (saving a note, the JSON export, focusing a note, readings).
2. **Parent the groups to the model root.** Markers would follow by themselves, but every item's
   point would become the root's local space: saving, focusing, export, readings and clicks would
   all have to convert, marker sizes would scale with a gizmo scale, and the root's own bounding
   box (centring, fit, Print check, exports) would include the markers.
3. **Give the groups the root's change since the notes were drawn.** Items drawn at different
   root placements need different corrections; one group transform cannot hold them.

## Design

- `src/utils/rootFollower.js`: `createRootFollower(getRoot)` returning `change()`: `null` when
  there is no root, when the root is a different object from the last one (a new model: take its
  matrix, move nothing), when its world matrix is unchanged, or when the matrix it last saw cannot
  be inverted; otherwise the change matrix, and the new matrix is taken. The root's world matrix
  is brought up to date first (`updateWorldMatrix(true, false)`).
- `useAnnotation.followModel(getRoot)` and `useMeasurement.followModel(getRoot)` set the follower;
  `follow()` applies a change. Annotation: the point and its marker move, the label moves by as
  much as its point (it stays the same height above it). Measurement: points, corner and the
  label's anchor move; each leg is set again from its two ends (position, direction, length via
  its y scale); the label moves by as much as its anchor; the pending picked points and their
  markers move; distances are recalculated in place (`Object.assign`, as #401), angles too.
- Adding an item (`addAnnotationPoint`, `finishMeasurement`, a picked point) calls `follow()`
  first.
- `ThreeViewer` sets both followers to the model root and calls `follow()` on both in its frame
  loop, before rendering.

## Left to the builder

The exact frame-loop placement and the Playwright check: a stored note drawn on a model whose root
is then moved and turned has its marker on the note's place on the model.
