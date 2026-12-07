# Select all in Parts

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

Parts chooses several parts with Ctrl, ⌘ and Shift, or by holding a row on a touch screen
(`2026-12-05-parts-multi-select-design.md`, `2026-12-05-parts-touch-select-design.md`). Both
specs left out **Select all**. Its use is a filter's matches: type "bolt", choose every bolt,
then Isolate, Hide or Zoom to them, or export only them. Today that is a click on the first
match and a Shift-click on the last, which a keyboard user has to find. On a phone it is one
tap per match, and a filter can list hundreds.

## Behaviour

- **Ctrl+A** (⌘+A on a Mac) in the list chooses every row in it as it is shown: a filter's
  matches, or the rows of the tree that are open. A row inside another chosen row adds nothing
  to what Hide and Isolate do, as now. The page's text is not selected.
- **On a touch screen**, the "Tap parts to add or take them out" bar gets a **Select all**
  button beside Done.
- **What follows** is what choosing several does now: the tint, "N parts chosen" and the first
  ten names, and the buttons acting on every one.
- **Nothing listed:** nothing changes.
- The list does not scroll: no row is the one last chosen.

## Non-goals

- Choosing every part of the model, including the rows inside closed ones. Their row above
  them stands for them in Hide and Isolate, and choosing it is enough.
- Deselecting with a key. A plain click or Enter on a row chooses that row alone, as now.
- A Select all button for a mouse. Ctrl+A is the convention, and the bar under the list is
  full.

## Anti-goals

- Ctrl+A anywhere else on the page choosing parts: in the filter box it still selects its text.
- A choice of rows the person cannot see: rows inside closed ones, or beyond a filter.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | `selectAll()` in `usePartsTree` chooses `rows` as listed. | Matches the WAI-ARIA tree's "select all nodes" for the rows shown. A filter's matches are what someone means. |
| B | Choose every part in the model. | Rows the person never saw are tinted and acted on. It is no different from Isolate on the top row. |
| C | A "Select matches" button shown only while filtering. | Another button in a full bar, and no answer for the tree unfiltered. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Where | `usePartsTree.selectAll()`: `choose(rows ids, null)`, with the Shift anchor at the first row listed so a Shift-click after it runs from the top. |
| Key | In `PartsTree.vue`'s `onKeydown`, `a` or `A` with Ctrl or ⌘ and no Alt, handled like the tree's other keys (default prevented, not passed on). |
| Touch | A `Select all` button in `.parts-several-bar`, the panel's `parts-btn` style. |

## Testing

- `usePartsTree.test.js`:
  - selectAll chooses every row listed, opened children included, and not those inside closed rows;
  - with a filter, it chooses its matches;
  - with nothing listed, nothing changes;
  - a Shift choice afterwards runs from the first row.
- `partsMultiSelect.test.js`: the tree takes Ctrl+A and ⌘+A; the touch bar has Select all.
- Browser (`parts-list.spec.ts`): filter, press Ctrl+A in the list, and the count says how many
  parts are chosen; Isolate shows only them.
