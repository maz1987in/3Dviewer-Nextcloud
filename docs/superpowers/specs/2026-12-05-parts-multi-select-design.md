# Choose several parts

**Status:** built on autopilot ("do as you recommend"); decisions recorded here
**Date:** 2026-12-05

## Why

Parts chooses one part at a time, so hiding, isolating or framing a group of parts means
one row after another, and isolating two bolts in different sub-assemblies cannot be done
at all: Isolate shows one row. With "Only the parts showing" (export-shown-parts), choosing
several parts is also how a few parts are pulled out of an assembly into one STL or 3MF.
It is the last open follow-up of the Parts design.

## Goals

- **Choosing.** A click chooses one part, as now. Ctrl-click (⌘-click on a Mac) a row, or a
  part in the model, adds it to the chosen parts or takes it out. Shift-click a row chooses
  every row from the last one chosen to it, in the list as it is shown (a filter's matches
  included). Shift-click on the model adds, as Ctrl-click does.
- **Keyboard.** As the WAI-ARIA tree pattern's multi-select model: Shift+Down and Shift+Up
  move and add the row they reach, Shift+Space chooses from the last chosen row to this
  one, Ctrl+Space (⌘+Space where the system leaves it) adds or takes out this row. Enter
  and Space still choose just this row. The tree says `aria-multiselectable="true"`.
- **Acting on them.** The buttons under the list act on every chosen part:
  - **Hide** hides every chosen part; when all of them are hidden it is **Show**.
  - **Isolate** shows only the chosen parts, wherever they are in the tree. It is pressed
    while what is isolated is what is chosen, and pressing it again ends it.
  - **Zoom to** frames every chosen part that is shown.
  The keys H, I and Z still act on the row the keyboard is on, as now.
- **Seeing them.** Every chosen part is tinted, up to the tint's 400 meshes in all. With
  several chosen, the panel says how many ("3 parts chosen") and lists their names (the
  first 10, then "and 4 more") in place of one part's properties.
- **What follows.** Isolating several parts is kept by view links and bookmarks (they keep
  which parts are drawn, not which row was isolated) and by "Only the parts showing".

## Non-goals

- Choosing several on a touch screen, which has no Ctrl or Shift. Done in
  `2026-12-05-parts-touch-select-design.md`: press and hold a row, then tap.
- Select all, and properties of several parts side by side. (Select all is done in
  `2026-12-07-parts-select-all-design.md`: Ctrl+A or ⌘+A chooses every row listed.)
- Keeping which parts are chosen in a view link or a bookmark. Done for view links in
  `2026-12-07-chosen-parts-in-view-links-design.md`; a bookmark still keeps none.

## Anti-goals

- A plain click that does anything but choose one part: nobody gets a choice of several
  without asking for it.
- An Isolate that shows something outside what is chosen, beyond the rows they are inside.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | A list of chosen rows in `usePartsTree`; `createPartsVisibility.isolate` takes several rows and hides everything beside them and beside the rows they are inside. | One isolation, undone as one, as today; view links already keep the result. |
| B | Isolate several by hiding every row that is not chosen. | Not an isolation: Show all is the only way back, and the row says "hidden", not "isolated". |
| C | A "Choose several" mode with checkboxes on every row. | Works on a phone, but adds a mode and a column to a tree built for thousands of rows; left as the touch follow-up. |

## Design

- **`partsTree.js`.** `isolate(records)` takes one row or several. A row inside another
  chosen row adds nothing. The rows kept are the chosen ones and every row above them;
  every sibling of a kept row that is not kept is hidden, what a chosen row holds that the
  user hid comes back, and a mesh above a chosen row is drawn without its own geometry,
  each as one row's isolation does now. `isIsolated(record)` and `isolatedIds` replace
  reading one `isolatedId`; `isolatedId` stays for one row.
- **`usePartsTree`.** `selectedIds` (in the order chosen) beside `selectedId`, which is the
  last one chosen: the anchor for Shift and the row the list scrolls to. `select(id, mode)`
  with `mode` `'only'` (default), `'toggle'` or `'range'`. `selection` (one part's details)
  is there while exactly one part is chosen; `chosen` is `{ count, ids, names, more, hidden,
  covered, isolated }` for the buttons and the list of names. `toggleHidden`, `isolate` and
  `zoomToPart` take one id or several. A Ctrl-, ⌘- or Shift-click on the model toggles the
  part under it, and does nothing over empty space. Properties are read only for one part.
- **`PartsTree.vue`.** The clicks and keys above, the buttons on `chosen`, the list of names.
  The buttons' group is named "Selected parts" when several are chosen.

## Left to the builder

Styling of the list of names; fixtures.
