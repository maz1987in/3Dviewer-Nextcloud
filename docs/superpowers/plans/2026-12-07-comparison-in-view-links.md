# A Comparison in a View Link Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A view link copied while comparing opens with the same comparison: version or file, Overlay, Changes and its sizes.

**Architecture:** `viewLink.js` encodes and checks `c`; `utils/linkedComparison.js` captures it from the comparison state and applies it through injected steps (find, load, place, overlay, sizes, Changes, camera), so its order is tested without the viewer; `ThreeViewer` supplies the steps.

**Tech Stack:** Vue 3.5, Three.js, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-comparison-in-view-links-design.md`

## Global Constraints

- Lint warnings must not increase versus main; `npm run lint`, `npm run stylelint`.
- The bundle budgets hold.
- A malformed `c` never fails the rest of a view.

## Review Focus

- A link opened before the model is placed, or a second link opened while the first comparison loads.
- A version no longer kept; a file the reader cannot read; a file deleted.
- Changes against another file without a saved fit: none, no error.
- The reader's own kept sizes untouched by the link's.
- The camera: the link's, not the comparison's fit.

---

### Task 1: The link field

**Files:** `src/utils/viewLink.js`, `tests/unit/utils/viewLink.test.js`.

**Produces:** `view.comparison: { source: 'version'|'file', id: string|number, overlay: boolean, changes: boolean, toleranceMm: ?number, farMm: ?number }`, encoded as `c`.

- [ ] Round trip and malformed cases, watched failing; implement; commit.

### Task 2: Capture and apply

**Files:** create `src/utils/linkedComparison.js` and its test; modify `src/components/ThreeViewer.vue`, `src/App.vue` (bookmark drops it), a wiring test, `tests/playwright/view-links.spec.ts`.

**Produces:** `linkedComparison(state): ?object`, `comparedPath(status): ?string`, `applyLinkedComparison(linked, steps): Promise<boolean>`.

- [ ] Tests, watched failing; implement; the browser test; CHANGELOG, README, TECHNICAL; the saved-alignment spec's non-goal marked done. Commit.
