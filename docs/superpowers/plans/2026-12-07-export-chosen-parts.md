# Export only the parts chosen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A switch in Export writes only the parts chosen in Parts.

**Architecture:** `shownForExport.js` gains `planExport(root, { shown, chosen })` and `exportScope(...)`; the exports take a scope where they took the module; a `chosen` option is threaded beside `shownOnly`.

**Tech Stack:** Vue 2.7, three.js, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-export-chosen-parts-design.md`

## Global Constraints

- Lint warnings must not rise above main's; run `npm run lint` and `npm run stylelint`.
- Bundle budgets must hold (`[size-check] ✅`).

## Review Focus

- A chosen part inside a mesh that draws geometry of its own.
- A chosen row and a row inside it, both chosen.
- Both switches ticked with a chosen part hidden.
- GLB of a skinned mesh whose bones are outside the choice.
- The choice changing while an export runs.

---

### Task 1: The plan and the scope

**Files:** `src/utils/shownForExport.js`, `tests/unit/utils/shownForExport.test.js`

**Produces:** `planExport(root, { shown = true, chosen = null }): ShownPlan`, `exportScope({ shown, chosen }): { planShownOnly(root), withPlan(plan, fn), withShownOnly(root, fn), copyShown(root, cloneTree) }`.

- [ ] Tests (spec's list), watched failing; implement; pass; commit.

### Task 2: Threading and the switch

**Files:** `src/composables/useExport.js`, `src/utils/slicerExport.js`, `src/composables/usePartsTree.js`, `src/utils/shownOnlyOffer.js`, `src/components/SlideOutToolPanel.vue`, `src/App.vue`, `src/components/ThreeViewer.vue`, `src/components/SlicerModal.vue`, their tests, `tests/playwright/parts-list.spec.ts`.

- [ ] Tests first for each file, watched failing; implement; pass.
- [ ] Docs: CHANGELOG [Unreleased] Added, TECHNICAL.md's export section, README's export bullet, the export-shown-parts spec's non-goal marked done. Commit.
