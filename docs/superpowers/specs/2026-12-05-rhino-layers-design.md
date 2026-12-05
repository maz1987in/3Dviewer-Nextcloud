# Hide a Rhino model's parts by layer

**Status:** built on autopilot ("do as you recommend"); decisions recorded here
**Date:** 2026-12-05

## Why

Rhino users sort a model by layer: walls, glass, furniture, construction lines. Parts lists
a 3DM's objects as the file nests them, with each object's layer only in its properties,
so clearing the glass to see inside means one row at a time. The IFC types list
(`2026-12-05-ifc-type-visibility-design.md`) already does this for IFC element types; its
non-goals named Rhino layers as next.

## Goals

- For a Rhino model, Parts shows **Layers**, closed until opened, where IFC types show for
  an IFC: each layer that has objects, by its full path ("Furniture › Chairs"), sorted by
  that path, with how many objects and a switch that hides or shows them all. The labels,
  states and behaviour are the IFC types list's: "Glass, 24" or "Glass, 20 of 24 shown",
  hidden as Hide hides, Show all, view links, bookmarks and exports follow.
- A layer the file has hidden lists with its switch off, as Rhino shows it; switching it
  on shows its objects. Show all puts the file's own hidden layers back as the file had
  them, as it already does for each object.

## Non-goals

- A parent layer's switch covering its sub-layers. Each layer lists the objects on it; a
  parent with no objects of its own is not listed. A follow-up if asked for.
- Layers' colours, locking, or a layer tree.
- Layers of other formats (DXF, which the app does not open).

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | The IFC types list, given a Rhino model's layers instead: `rhinoLayersOf(root)` beside `ifcTypesOf`, the same `{ label, nodes }`, and a `typesKind` so the panel names the list. | One list, one set of switches and tests; nothing new to keep in step. |
| B | A separate Layers section with its own state. | Two copies of the same list. |

## Design

- **`partsTree.js`**: `rhinoLayersOf(root)` finds the node the 3DM loader marks
  `userData.objectType === 'File3dm'`, whose `userData.layers` is the file's layer table,
  and lists the outermost nodes under it with an integer `userData.attributes.layerIndex`
  by their layer (a block instance's objects carry their own layers). Label: the layer's
  `fullPath` (else `name`) with `::` shown as ` › `. A layer index the table does not have
  is left out. Sorted by label (`localeCompare`).
- **`usePartsTree`**: the list is `ifcTypesOf(root)`, or `rhinoLayersOf(root)` when that is
  empty; `typesKind` is `'ifc'`, `'layers'` or `null`.
- **`PartsTree.vue`**: the list's summary says "IFC types" or "Layers".

## Decided after review

- **Block instances.** Rhino3dmLoader builds each block instance as a bare `Object3D`, with
  none of the instance's attributes: its layer, and whether that layer is shown, are lost
  before Parts sees the model. A block's objects therefore count under their own layers,
  and a layer holding only block instances is not listed. Keeping the instance's layer
  needs the loader changed; a follow-up.
- **Lights and text dots** carry a layer too and are listed under it, though they are not
  parts; hiding a layer of text dots counts them as hidden parts. Left as it is.
- **Switching on a layer the file hides** is not kept by a view link when nothing else is
  hidden, as for any object the file hides.

## Left to the builder

The fixture (`tests/fixtures/layers.3dm`, written by rhino3dm, with its generator).
