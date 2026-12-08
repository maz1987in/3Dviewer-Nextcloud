# Choosing the smallest change Changes colours Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The key to Changes has a field for the smallest change coloured, in every kind of Changes.

**Architecture:** A `toleranceMm` option threaded from the key through the viewer, `useVersionChanges.run`, the client and worker, to the three measures.

**Tech Stack:** Vue 2.7, three.js, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-changes-tolerance-design.md`

## Global Constraints

- Lint warnings must not rise above main's; run `npm run lint` and `npm run stylelint`.
- Bundle budgets hold.

## Review Focus

- A size typed in inches, or in the file's own unit.
- A size changed while a measure runs.
- A size far larger than the model (everything plain), or far smaller (everything coloured, a scan's noise).
- Changes off and on, and another version, with a size set.
- The field's accessibility: its label and the live region it sits in.

---

### Task 1: The measures take a size

**Files:** `src/compare/versionChanges.js`, `src/compare/cloudChanges.js`, `src/printCheck/printCheck.worker.js`, `src/printCheck/printCheckClient.js`, their tests.

- [ ] Tests first, watched failing; implement; pass; commit.

### Task 2: The composable, the key and the viewer

**Files:** `src/composables/useVersionChanges.js`, `src/components/VersionChangesKey.vue`, `src/components/ThreeViewer.vue`, their tests, `tests/playwright/version-comparison.spec.ts`, docs (CHANGELOG, TECHNICAL, README, the three specs' non-goal marked done).

- [ ] Tests first, watched failing; implement; pass; commit.
