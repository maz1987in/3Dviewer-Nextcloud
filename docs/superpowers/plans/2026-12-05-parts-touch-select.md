# Choose Several on Touch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a touch screen, press and hold a row to start choosing several parts; taps then add or take out rows until Done.

**Architecture:** `useLongPress` times a touch hold; `PartsTree.vue` keeps a `choosingSeveral` mode in which a tap is `select(id, 'toggle')`, with a bar and Done, and a one-time hint.

**Tech Stack:** Vue 3, Jest (fake timers), Playwright (pointer events).

**Spec:** `docs/superpowers/specs/2026-12-05-parts-touch-select-design.md`

## Global Constraints

- Every string through `t`; `npm run lint` and `npm run stylelint` clean.
- A mouse, pen and the keyboard behave exactly as before.

## Review Focus

- A scroll of the list that starts on a row: no hold. → useLongPress cancel test; Playwright.
- The click after a hold: does not undo the hold's toggle. → useLongPress takeClick test; Playwright.
- A hold on a row already chosen: stays chosen. → Playwright.
- Taking the last row out ends the mode. → Playwright.
- A mouse hold: nothing. → useLongPress test.

---

### Task 1: The hold

**Files:** Create `src/composables/useLongPress.js`, `tests/unit/composables/useLongPress.test.js`.

- [ ] Tests: fires after `delay` for touch with the payload; not for mouse or pen; not after moving past `slop`; not after `cancel()`; `takeClick()` true once after firing, false otherwise, reset by `down`.
- [ ] Run → fail. Implement. Run → pass. Commit `feat(parts): time a touch hold`.

### Task 2: Choosing several by touch

**Files:** Modify `src/components/PartsTree.vue`; Test `tests/unit/partsMultiSelect.test.js`, `tests/playwright/parts-list.spec.ts`.

- [ ] Source test: rows bind the pointer events and `contextmenu`; the bar with Done; the hint; `onRowClick` toggles in the mode.
- [ ] Playwright (touch pointer events dispatched on rows): hold chooses a second row; tap adds a third; tap takes one out; Done, then a tap chooses one; a hold then moving does nothing; Hide acts on all chosen; the hint shows on a coarse pointer and is gone after a hold.
- [ ] Jest, lint, stylelint, build, Playwright → pass. Commit `feat(parts): choose several parts on a touch screen`.

### Task 3: Docs

- [ ] TECHNICAL Parts bullet, multi-select spec non-goal, Parts design follow-up, CHANGELOG [Unreleased], README. Commit `docs(parts): choose several parts on a touch screen`.
