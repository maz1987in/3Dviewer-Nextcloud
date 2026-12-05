# Choose several parts on a touch screen

**Status:** built on autopilot ("do as you recommend"); decisions recorded here
**Date:** 2026-12-05

## Why

Parts can choose several rows with Ctrl/⌘ and Shift (`2026-12-05-parts-multi-select-design.md`),
and Hide, Show only and Zoom to act on them all. A phone or tablet has neither key, so a touch
user can only ever choose one. That design left touch as a follow-up.

## Goals

- Press and hold a row to start choosing several. That row is chosen along with any already
  chosen, and from then on a tap adds a row or takes it out.
- A bar says so ("Tap parts to add or take them out") and has **Done**, which ends it: a tap
  chooses one row again. What is chosen stays chosen. Taking the last row out ends it too.
- The first time, on a touch screen, a line under the buttons says how: "Press and hold a
  part to choose several". It goes once a hold has been used, and stays gone
  (`localStorage`).
- Scrolling the list, or a finger that moves, is not a hold. A hold does not open the
  browser's menu or select text.

## Non-goals

- A mouse or pen hold: they have Ctrl and Shift. Only `pointerType === 'touch'` holds.
- A hold on the twisty or the eye, which keep their own taps.
- Select all, and dragging across rows to choose them.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Press and hold to start choosing several, taps toggle, Done ends it. | How phone file managers and photo apps work; nothing changes for a mouse or the keyboard. Found by a one-time hint. |
| B | A "Choose several" button in the panel header, shown on touch screens. | Easy to find, but one more control in a crowded panel. |
| C | A checkbox on every row. | Ruled out in the multi-select design: a column across trees of thousands of rows. |

## Design

- **`useLongPress({ delay = 500, slop = 10, onPress })`** (`src/composables/useLongPress.js`):
  `down(event, payload)` starts a timer for a touch pointer only; `move(event)` cancels past
  `slop` pixels; `cancel()` on up, cancel, leave and scroll; when the timer fires it calls
  `onPress(payload)`. `takeClick()` is true once after a hold fired (the click a hold
  leaves behind), and a new `down` forgets it.
- **`PartsTree.vue`**: rows listen for `pointerdown`, `pointermove`, `pointerup`,
  `pointercancel` and `contextmenu` (stopped only while a touch hold is under way); the
  tree's scroll cancels a hold. `choosingSeveral` is the mode: a hold sets it and adds the
  row (`select(id, 'toggle')` unless it is chosen already); a click in the mode toggles;
  Done, an empty choice or another model clears it. Rows get `-webkit-touch-callout: none`.
- No change to `usePartsTree`: `select(id, 'toggle')` already adds and takes out.

## Left to the builder

The hint's storage key, and where the bar sits (above the buttons).
