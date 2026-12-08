# Hide IFC elements by type

**Status:** built on autopilot ("do as you recommend"); decisions recorded here
**Date:** 2026-12-05

## Why

Opening a building, people first clear what is in the way: every Space (which wraps each
room in a box), the Slabs over a floor, the Furnishing. Parts lists an IFC's elements by
storey, so a storey can already be hidden or isolated, but there is no way to hide every
element of one type. The filter matches types, but it lists at most 300 rows by substring
("wall" finds "Curtain Wall" too) and offers nothing to hide what it found.

## Goals

- For an IFC model, Parts shows **IFC types**, collapsed, between the filter and the tree:
  each type the model has elements of, alphabetical, with how many, and a switch that is
  on while any of them is shown. Off hides them all; on shows them all.
- A hidden element of a type is hidden as Hide hides it: its row says "hidden", Show all
  brings it back, view links and bookmarks keep it, "Only the parts showing" leaves it out.
- Partly hidden types say so: "Window, 118 of 120 shown".
- Nothing is read or counted when the model opens: the types come from the names Parts
  already reads from the file when it is first shown.
- The panel's standard: the keyboard, a screen reader, RTL, a phone, every string
  translatable.

## Non-goals

- Types for other formats (a Rhino layer, a glTF material). Rhino layers are done in
  `2026-12-05-rhino-layers-design.md`, through the same list.
- Hiding by storey: a storey is already a row with Hide and Isolate.
- Tinting a whole storey past the 400-mesh tint limit. Done in
  `2026-12-05-batched-part-tint-design.md`.
- Remembering which types are hidden apart from the elements: there is no state of its own.

## Anti-goals

- A type switch that says one thing while the model shows another. The switch is read
  from the elements' own visibility on every change, never kept beside it.
- A cost for every IFC user. The list is made once per model when Parts starts on it.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Derive each type's state from its elements' own `visible` flags; switching goes through the panel's visibility (`setNodesHidden`), which records what the file had, as Hide does. | Show all, view links, exports and the hidden count follow with no new state. Counting walks the IFC elements on each panel change, a few milliseconds for 30,000. |
| B | Keep a set of hidden types and apply it. | A second record of what is hidden that Show all, view links, isolate and the row eyes would all have to keep in step with. |
| C | A "Hide all matches" button on the filter. | Works for every format, but a substring is not a type, and the filter stops at 300. |

## Design

- **`partsTree.js`** gains `ifcTypesOf(root)`: the IFC elements under `root`, as
  `[{ label, nodes }]` sorted by label (`localeCompare`), types with no name left out. An
  element is a node whose `userData.ifc` has a `globalId` key, which `describe` gives
  every element and no container (storeys, buildings, spaces as containers); a
  multi-mesh element is its group, counted once.
- **`createPartsVisibility`** gains `setNodesHidden(nodes, hidden)`, through `setVisible`,
  returning whether anything changed. An element under a hidden storey or outside an
  isolated row is shown but stays covered, as a row's own Show leaves it.
- **`usePartsTree`** makes the list in `startModel` (empty for other formats), exposes
  `types` (computed on `revision`: `{ label, count, shown }`) and
  `setTypeHidden(label, hidden)`, which re-tints the chosen part and bumps the revision.
- **`PartsTree.vue`**: when `types` is not empty, a native `<details>` "IFC types" (its
  summary is a button to a screen reader and opens with Enter or Space) holding one
  compact `ToggleSwitchRow` per type, labelled "Wall, 312" or "Window, 118 of 120 shown".
  Toggling an on switch hides the type; an off one shows it.

## Decided after review

- **A type switched during an isolation.** Hiding a type hides what the isolation hid
  of it too, once the isolation ends; showing a type leaves what the isolation hid
  beside the isolated row hidden until it ends, then shows it. Before this, ending the
  isolation put those elements back as they were before it.
- **Isolating a row brings back what a type hid inside it**, as it brings back what a
  row's own Hide hid inside it: isolate means "show me this". Hiding a type after
  isolating keeps it hidden.
- **"Shown" counts an element's own flag.** An element of a shown type under a hidden
  storey, or outside an isolated row, counts as shown and is not drawn, as a row's own
  eye says "shown" under a hidden row.
- **A partly shown type's switch is on**, and turning it off hides the rest.

## Left to the builder

Styling inside the panel; fixtures.
