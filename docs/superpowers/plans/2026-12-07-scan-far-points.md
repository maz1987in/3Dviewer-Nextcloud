# Leave Out Far Points Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In Changes between a scan and a mesh, a size typed in the key leaves out the points further than it from the mesh, and the key counts them.

**Architecture:** `measureSurfaceChanges` takes `farMm` and returns `leftOut`; the worker, client and `useVersionChanges.run` pass it; `VersionChangesKey` has the field; `ThreeViewer` keeps `changesFarMm`.

**Tech Stack:** Vue 3, three.js, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-scan-far-points-design.md`

## Global Constraints

- Lint warnings must not increase versus main; run `npm run lint` and `npm run stylelint`.
- Sizes are kept in millimetres; the key's fields read and write the panel's unit.

## Review Focus

- A far size at or under the smallest change: nothing is coloured, and the key must still be true.
- The compared model is the scan (sign −1): left out on both sides alike.
- A unit change or another comparison while a size is set.
- The second field while the first measures again: focus and drafts.

---

### Task 1: Measure with a far size

**Files:** `src/compare/versionChanges.js`, `src/printCheck/printCheck.worker.js`, `src/printCheck/printCheckClient.js`, `src/composables/useVersionChanges.js`, their tests.

**Produces:** `measureSurfaceChanges(points, surfaces, { farMm })` → `{ …, leftOut }`; `run(open, wrapper, placing, { toleranceMm, farMm })`; state `{ scanMesh, farMm, leftOut }`.

- [ ] Tests from the spec's Testing list for these files, watched failing.
- [ ] Implement, watch them pass, commit.

### Task 2: The field and the viewer

**Files:** `src/components/VersionChangesKey.vue`, `src/components/ThreeViewer.vue`, `tests/unit/versionChangesKey.test.js`, `tests/unit/changesToleranceWiring.test.js`, `tests/playwright/version-comparison.spec.ts` (or the scan-mesh spec).

- [ ] Key and wiring tests, watched failing; implement; browser test.
- [ ] CHANGELOG [Unreleased] Added, TECHNICAL.md, README, and the scan-mesh spec's non-goal marked done. Commit.
