# A note keeps its place on the model after the model is moved

## Intent

Shared notes (annotations, distances, angles) are stored in model space. Their markers are
drawn in groups that hang off the scene, not the model root. The transform gizmo, its
Reset, Print check's "Lay on a face" and a scan's "Which way is up" move the root; the
markers stay where they were. A later save converted the marker's scene point through the
moved root: changing an annotation's text after a move, or retrying a measurement's failed
first save, stored the note somewhere else on the model, for everyone, because the server
replaces the whole payload on update.

## Goals

- A save after the model moved keeps the note where it was made, or where it was stored.
- Nothing else about saving changes: same api, generation and model per item.

## Non-goals

- Markers following the model on screen while it moves. That is a separate change (the
  groups under the root, or redrawn on every move); this one makes sure nothing stored goes
  wrong meanwhile.

## Approaches

1. **Keep each item's model-space place (chosen).** Taken once, on the first save of a new
   item or when a stored note is drawn, beside the api, generation and root `useSharedNotes`
   already keeps per item. Every later save sends that place with the current text. Small,
   and right however the root moves.
2. **Parent the marker groups to the model root.** Fixes the display as well, but the
   markers' sizes, labels and the clipping and exploded-view code all assume scene space;
   a much larger change, left for its own design.
3. **Undo the root's move before converting.** Needs the root's matrix at the time the
   item was made, which is approach 1 with more steps.

## Decisions

- A stored model-space note keeps the server's numbers exactly; a pre-3.6 scene-space one
  is converted once, through the model it is drawn on, as before.
- `retry` sends text again only for an annotation; a saved measurement has nothing more to
  send. It used to reach `saveText`, which failed before sending anything.
