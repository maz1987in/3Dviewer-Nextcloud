# Remember the Changes Sizes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The sizes typed in Changes' key are kept per pair compared, in this browser, and used again when the pair is compared again.

**Architecture:** `utils/changesSizes.js` reads and writes `localStorage`; `ThreeViewer` names the pair with `alignmentKey`, loads the sizes in the watch that clears Changes, and saves them in the two setters.

**Tech Stack:** Vue 3.5, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-remember-changes-sizes-design.md`

## Global Constraints

- Lint warnings must not increase versus main; `npm run lint`, `npm run stylelint`.
- The bundle budgets hold.
- Storage key `threedviewer:changes-sizes`; at most 100 pairs.

## Review Focus

- The model set before the compared file's id: the sizes of the right pair, not the last one.
- Comparison ended, or another model opened: sizes back to none, nothing stored for a null key.
- Storage full or blocked.
- A tampered stored value (string, negative, Infinity, an array).
- A unit changed in the panel: sizes are millimetres, the field shows them in the unit.

---

### Task 1: The store and the wiring

**Files:** create `src/utils/changesSizes.js`, `tests/unit/utils/changesSizes.test.js`; modify `src/components/ThreeViewer.vue`, `tests/unit/changesToleranceWiring.test.js`, `tests/playwright/version-comparison.spec.ts`.

**Produces:** `changesSizesKey(openFileId, pair): ?string`, `readChangesSizes(key, storage?): {toleranceMm: ?number, farMm: ?number}`, `writeChangesSizes(key, sizes, storage?): void`, `MAX_CHANGES_PAIRS`.

- [ ] Tests per the spec, watched failing.
- [ ] Implement; the browser test; CHANGELOG, README, TECHNICAL; the tolerance spec's non-goal marked done. Commit.
