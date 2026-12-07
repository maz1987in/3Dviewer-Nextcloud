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
- Select all, and dragging across rows to choose them. (Select all is done in
  `2026-12-07-parts-select-all-design.md`: a button in the bar while choosing several.)

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Press and hold to start choosing several, taps toggle, Done ends it. | How phone file managers and photo apps work; nothing changes for a mouse or the keyboard. Found by a one-time hint. |
| B | A "Choose several" button in the panel header, shown on touch screens. | Easy to find, but one more control in a crowded panel. |
| C | A checkbox on every row. | Ruled out in the multi-select design: a column across trees of thousands of rows. |

## Design

- **`useLongPress({ delay = 500, slop = 10, onPress })`** (`src/composables/useLongPress.js`):
  `down(event, payload)` starts a timer for a touch pointer only; `move(event)` cancels past
  `slop` pixels; `cancel()` on up, cancel and scroll (a touch stays with the row it started
  on, so it never leaves); when the timer fires it calls `onPress(payload)`. `now()` fires a
  pending hold at once: the row's `contextmenu` is the browser's own hold, which Android
  Chrome sends at about 400 ms and follows with no click. `takeClick()` is true once after a hold fired (the click a hold
  leaves behind), and a new `down` forgets it.
- **`PartsTree.vue`**: rows listen for `pointerdown`, `pointermove`, `pointerup`,
  `pointercancel` and `contextmenu` (stopped only while a touch hold is under way); the
  tree's scroll cancels a hold. `choosingSeveral` is the mode: a hold sets it and adds the
  row (`select(id, 'toggle')` unless it is chosen already); a click in the mode toggles;
  Done, an empty choice or another model clears it. Rows get `-webkit-touch-callout: none`.
- **`usePartsTree.setAdding(on)`**, set while the mode is on: a tap on the model adds the
  part or takes it out, as a Ctrl-click does, and a tap on nothing keeps the choice.
- A hold whose row is gone from the list by the time it fires (a model changed, a filter
  typed) does nothing; the timer is stopped with the panel and with the model.

## Left to the builder

The hint's storage key, and where the bar sits (above the buttons).
