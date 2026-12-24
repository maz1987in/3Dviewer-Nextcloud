# Keep a Rhino block instance's layer

**Status:** built on autopilot ("do as you recommend"); decisions recorded here
**Date:** 2026-12-05

## Why

The Layers list (`2026-12-05-rhino-layers-design.md`) counts a block's objects under the
layers their definition puts them on, because Rhino3dmLoader builds each block instance as
a bare `Object3D`: the instance's own attributes, its layer among them, never reach the
model. A room of chairs placed as blocks on "Furniture" lists none of them under
Furniture, a block on a layer the file hides is drawn anyway, and the instance's name is
lost. That review left it as a follow-up.

## Goals

- A block instance carries its own attributes and type, as every other Rhino object does:
  it lists under its own layer in Layers, counted once, and its switch hides or shows the
  whole block.
- A block on a layer the file hides starts hidden, as Rhino draws it.
- A named block instance is named in Parts.

## Non-goals

- A block's objects listed under their own layers as well. Rhino draws a block by its
  instance's layer; what is inside goes with it.
- Instancing: the loader still clones a block's objects for each instance.
- Nested blocks. A block inside a block is placed as the loader places it now, on its
  own; it gets its attributes like any other instance.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Subclass Rhino3dmLoader and, after its `_createGeometry`, give each instance it built its attributes. The loader adds the instances last, in an order the worker's data fixes, so they can be matched up exactly. | Relies on the loader's order. Checked before anything is changed: on any mismatch nothing is, and a warning is logged, so a new three.js loses the feature rather than misplaces layers. |
| B | Copy `_createGeometry` into the app. | A private copy of 190 lines to keep in step with three.js. |
| C | Patch three.js. | A patch to carry through every upgrade, for one assignment. |

## Design

- **`src/loaders/rhinoBlocks.js`**: `keepInstanceAttributes(object, data) → boolean`. It
  lists the instances as the loader places them: for each `InstanceDefinition` in
  `data.objects`, each `InstanceReference` whose `geometry.parentIdefId` is the
  definition's `attributes.id`. These are the last children of `object`, in that order.
  It checks each is a plain `Object3D` without `userData.attributes` whose matrix is the
  reference's `geometry.xform.array` and whose children are all objects of that
  definition (`objectIds`), so a different order is caught even where instances stand at
  the same spot; if any is not, it changes nothing and returns false. Otherwise each gets
  `userData.attributes` and `userData.objectType` (`'InstanceReference'`), its name when
  the instance has one, and `visible` from its layer as the loader does for other objects
  (shown when the layer is not in the table). An instance with no children (a block of
  text, which the worker drops, or of other blocks, which the loader does not put inside
  it) draws nothing and is left bare, so Layers does not count it.
- **`threeDM.js`**: loads with a `Rhino3dmLoader` subclass whose `_createGeometry` calls
  the loader's own and then `keepInstanceAttributes`, logging a warning when it returns
  false.
- `rhinoLayersOf` is unchanged: it already lists the outermost node with a layer.
- **Properties** (`partPropertiesOf`): a block of one object is one row, whose innermost
  node is the object inside. A row holding a block instance is described by the instance
  (Type, its layer, its user text), as Rhino describes a block.

## Decided after review

- **A layer used only inside blocks** is no longer listed: the objects on it are inside
  instances, which list under their own layers. If the file hides that layer its objects
  stay hidden, and Show all keeps them so; a row's own eye still shows them. In Rhino,
  switching that layer off hides those objects in every instance; a switch for it would
  count them twice. Left as it is.
- **Nested blocks** get their attributes but stay where the loader puts them, on their
  own at their position inside the outer block's definition. *Changed since:* that lost
  every copy but one, and left that one in the wrong place. `RhinoLoader`
  (`src/loaders/rhinoLoader.js`) now keeps the instances from three.js's loader and
  `placeBlocks` (`rhinoBlocks.js`) places them itself, a block inside a block in each
  instance of the outer one, so nothing is matched up afterwards. The outer instance is
  still the one Layers lists.

## Left to the builder

The fixture (`tests/fixtures/blocks.3dm`, written by rhino3dm, with its generator).
