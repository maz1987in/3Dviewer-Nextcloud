# A Rhino parent layer's switch covers its sub-layers

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-06

## Why

Parts' Layers list (`2026-12-05-rhino-layers-design.md`) gives each layer that has objects a
switch, by its full path. Rhino models nest layers: "Furniture" holds "Chairs", "Tables" and
"Lamps", and often nothing of its own. In Rhino, turning off Furniture turns off everything
under it; in Parts, Furniture is not listed at all, so clearing the furniture away means one
switch per sub-layer. That design left it as a follow-up: "A parent layer's switch covering
its sub-layers."

## Behaviour

- A layer lists every object on it and on any layer beneath it, at any depth: "Furniture, 30"
  counts its own objects and those of "Furniture › Chairs" and "Furniture › Tables".
- A parent layer with no objects of its own is listed when a layer beneath it has objects.
- Its switch hides or shows all of them, as a layer's switch does now, and is on while any is
  shown; its label says how many are shown ("Furniture, 24 of 30 shown").
- Sub-layers are listed right under their parent: the list is sorted by the path's layers one
  at a time, so "Furniture", "Furniture › Chairs", "Furniture › Tables", then "Glass", whatever
  characters the names hold.
- A sub-layer keeps its own switch. Switching Furniture off and then Chairs on shows the
  chairs; Furniture's switch is then on, since some of its objects are shown.

## Non-goals

- Rhino's separate "on" state for a sub-layer whose parent is off (turning Furniture back on
  restoring only the sub-layers that were on). Parts keeps visibility on objects, not layers:
  Furniture's switch shows every object under it, as Show all does. A layer state of its own
  would have to be kept in view links and bookmarks too.
- A layer tree with twisties or indents: the full path already says where a layer sits.
- Layers' colours or locking.

## Anti-goals

- A count that differs from the parts the switch hides.
- A change to what a view link, a bookmark or an export holds: they keep per-object state,
  which the switches set as before.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | `rhinoLayersOf` puts each object under its layer and every layer above it, from the full path's parts. | Nothing changes in the panel or the visibility code; a parent is just a layer with more nodes. An object is in several lists, which costs one array entry per level. |
| B | A parent's switch acts on its sub-layers' lists when switched. | The count and the "on" state would need working out from several lists; two kinds of entry where one does. |
| C | Indented tree of layers with twisties. | What Rhino's panel looks like, but a second tree beside Parts' own, for the few files with deep layers. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Where a parent comes from | The full path's parts (`Furniture::Chairs` → "Furniture", "Furniture › Chairs"), not the table's `parentLayerId`: the full path is what labels are made of already, and a parent named in it is listed even if the loader left it out of the table. A layer with only a `name` is split the same way, as its label already is (Rhino does not allow `::` in a name). |
| Order of nodes in a list | The file's order, as before, for each list: an object is added to its layer and each above it as it is met. |
| Sorting | Path part by part with `localeCompare`; a parent before what is beneath it. |
| A layer the file hides | Unchanged: its objects start hidden. A parent whose objects are all hidden lists off; one whose sub-layers are partly hidden lists on, with "n of m shown". |
| Block instances, lights and text dots | As now: each counts under its own layer, and now under that layer's parents too. |

## Testing

- Unit (`partsTree.test.js`): a parent with no objects of its own lists every object of its
  sub-layers, in the file's order; a parent with its own objects lists them and those
  beneath, at more than one level; a sub-layer is sorted right under its parent even when a
  sibling's name would sort between them by the whole label; the parent's nodes hidden by the visibility code hide the sub-layers'.
- Browser (`parts-list.spec.ts`, the layers fixture, whose Furniture holds only Chairs):
  Furniture is listed with Chairs' object; its switch hides the chair and turns Chairs'
  switch off too.
