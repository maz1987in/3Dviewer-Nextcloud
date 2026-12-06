# Comparing scans Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A scan can be compared with an earlier version or another model, side by side and in Overlay, with a points table.

**Architecture:** Turn `compare` on for scans. Give the scan loader a `pointBudget` override. `useComparison` reads a scan comparison as a Blob at a quarter budget, turns it upright, aligns Overlay by origins, ghosts Points with a `PointsMaterial`, and counts points. `ThreeViewer` shows the points rows and hides Changes for scans.

**Tech Stack:** three.js, Vue 3, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-scan-comparison-design.md`

## Global Constraints

- Splats keep `compare` off.
- The comparison budget is `Math.floor(currentBudget() / 4)`.
- The scan ceiling is `SCAN_CEILING_BYTES` from `pointclouds/limits.js`.
- The scan modules are imported dynamically in `useComparison`, so the app chunk does not grow by them.
- CHANGELOG under [Unreleased] → Added.

## Review Focus

- Overlay of two scans whose origins differ by survey-scale coordinates (hundreds of thousands of metres): the shift is a difference, so it stays in range.
- A scan turned by the user (`up` changed), then compared: the version is turned the same way, side by side and in Overlay.
- Cancelling a scan version while it is read: the worker stops, and nothing is left in the scene.
- A PLY that turns out to be a mesh: it is fetched as a Blob and loaded as a mesh as before.
- Leaving comparison with Overlay on: the scan's own material is back before it is disposed.

---

### Task 1: gate and loader

**Files:** `src/utils/offTools.js`, `src/pointclouds/unavailable.js`, `src/loaders/types/pointCloud.js`, `src/utils/fileVersions.js`; tests `tests/unit/utils/offTools.test.js`, `tests/unit/pointclouds/unavailable.test.js`, the scan loader test, the file versions test.

- [ ] Failing tests:
  - `offToolsFor({pointCloud})` has no `compare`, and the note list has no `compare`;
  - `loadPointCloud` passes `context.pointBudget` as the budget;
  - `fetchVersion(v, {responseType: 'blob'})` asks axios for a blob.
- [ ] Implement them, and run the tests. Expected: PASS.
- [ ] Commit `feat(compare): turn comparison on for scans`.

### Task 2: `useComparison` for points

**Files:** `src/composables/useComparison.js`; test `tests/unit/composables/comparisonScans.test.js`.

- [ ] Write the failing tests in the spec's Testing list for `comparisonScans.test.js`.
- [ ] Implement:
  - `isScanFile(extension)`: a scan extension or `ply`;
  - in `loadComparisonModelFromVersion`: the ceiling check, a blob fetch, and passing `abortController`;
  - in `loadComparisonModelFromArrayBuffer`: `pointBudget`, and after the load, `applyUp` with `context.scanUp`, then recolouring;
  - `originOf(root)`, used by `placeOver`;
  - the points ghost in `setOverlay`, and restoring it in `removeGhost`;
  - `points` in `collectModelStats` and `computeDiffStats`.
- [ ] Run `npx jest tests/unit/composables`. Expected: PASS.
- [ ] Commit.

### Task 3: viewer, picker, browser test, docs

**Files:** `src/components/ThreeViewer.vue`, `useComparison.js` (the picker's MIME list), `tests/playwright/point-clouds.spec.ts`, `tests/playwright/version-comparison.spec.ts`, `CHANGELOG.md`, `docs/TECHNICAL.md`, `README.md` if it says scans can't be compared, and the scans spec's non-goal.

- [ ] In ThreeViewer:
  - pass `scanUp` in both contexts;
  - show the table's Points row when either side has points, and Vertices, Faces and Meshes when either has meshes;
  - show Changes only when neither side is a scan.
- [ ] Playwright: a LAS against an earlier version, with the table, Overlay and no Changes. Comparison is no longer `aria-disabled` for a scan.
- [ ] Run lint, stylelint, Jest, and the two Playwright specs. Commit.
