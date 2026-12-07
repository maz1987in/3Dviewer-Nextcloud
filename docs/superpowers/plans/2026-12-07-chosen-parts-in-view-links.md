# The Parts Chosen in View Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A view link copied with parts chosen opens with them chosen in the full viewer.

**Architecture:** `partsInView.js` names each chosen row by its part numbers and finds the row again; `viewLink.js` carries them as `s`; `usePartsTree` captures and applies; the viewer's `getViewState` and `applyView` wire them.

**Tech Stack:** Vue 3.5, Three.js, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-chosen-parts-in-view-links-design.md`

## Global Constraints

- Lint warnings must not increase versus main; run `npm run lint` and `npm run stylelint`.
- The bundle budgets hold (`[size-check] ✅`).

## Review Focus

- A chosen row inside a hidden or isolated row: applied after the parts, so it stays chosen.
- A model of 250,000 parts with Select all: the link's length, and the time to find rows.
- A link opened while the model is still loading, or another model opened before it applies.
- A malformed `s` with a valid `p`: the parts still hidden.
- A row whose set is shared with its one child.

---

### Task 1: Naming and finding chosen rows, and the link field

**Files:** `src/utils/partsInView.js`, `src/utils/viewLink.js`, their tests.

**Produces:** `captureChosen(root, records, renderablesOf): ?{count, rows: number[][]}`, `rowsChosen(model, chosen): ?PartRecord[]`, `ViewState.chosen` as `s`.

- [ ] Tests from the spec, watched failing; implement; commit.

### Task 2: Parts panel and viewer

**Files:** `src/composables/usePartsTree.js`, `src/components/ThreeViewer.vue`, `src/App.vue`, tests, `tests/playwright/view-links.spec.ts`.

- [ ] Tests for `captureChosen`/`applyChosen` and the wiring, watched failing; implement; Playwright; CHANGELOG, README, TECHNICAL, the two earlier specs' non-goals marked done. Commit.
