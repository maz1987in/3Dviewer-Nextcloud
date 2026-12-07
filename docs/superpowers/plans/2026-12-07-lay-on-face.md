# Lay on a face Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In Print check, a click on a face turns the model so that face lies on the bed, with Undo.

**Architecture:** `printCheck/layOnFace.js` does the turn on the model's root. `usePrintCheck` holds the asking state, the click and the undo list. `PrintCheckCard.vue` has the toggle, the note and Undo. `ThreeViewer.onCanvasClick` hands clicks to Print check while it asks.

**Tech Stack:** Vue 2.7, three.js, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-lay-on-face-design.md`

## Global Constraints

- Record the root's own transform as the gizmo's (`MOVED_BY.gizmo`) before the first turn.
- Lint warnings must not increase versus main. Run `npm run lint` and `npm run stylelint`.

## Review Focus

- A click while laying reaching Parts, measurement or notes.
- An exploded model, a model with a Print check repair shown, and the gizmo attached while laying.
- Undo after the model was moved some other way since the lay.
- A face hit from behind (a double-sided material seen from inside).
- Print check closed, or another model opened, while asking.

---

### Task 1: layOnFace

**Files:** `src/printCheck/layOnFace.js`, `tests/unit/printCheck/layOnFace.test.js`

**Produces:** `layOnFace(root, normal, axes) → {position, quaternion, scale}`, the transform it replaced.

- [ ] Tests (spec's list), watched failing. Implement, watch them pass, commit.

### Task 2: Print check asks for a face

**Files:** `src/composables/usePrintCheck.js`, `tests/unit/composables/printCheckLay.test.js`

**Produces:** `laying` (ref), `setLaying(on)`, `layAt(event, camera) → boolean` (true when it took the click), `undoLay()`, `canUndoLay` (ref).

- [ ] Tests: a click on a face lays the model and ends asking; a click on nothing keeps asking; Undo puts it back; closing forgets; the gizmo's own transform is recorded; G-code never asks. Watched failing.
- [ ] Implement, watch them pass, commit.

### Task 3: The card, the click, the browser test and docs

**Files:** `src/components/PrintCheckCard.vue`, `src/components/ThreeViewer.vue`, `tests/unit/printCheckCard.test.js` (or the card's existing test), a ThreeViewer source test, `tests/playwright/print-check*.spec.ts`, `CHANGELOG.md`, `docs/TECHNICAL.md`, `README.md`, and the viewer-tools spec's non-goal.

- [ ] Source tests for the card's toggle, note and Undo, and for the click going only to Print check while laying. Watched failing.
- [ ] Implement them.
- [ ] Browser test: a wedge lying on its side, Lay on a face, click its flat back. The overhang share changes, the lowest point stays, and Undo turns it back.
- [ ] Docs. Commit.
