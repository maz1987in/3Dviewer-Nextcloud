# Aligning a compared model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Align button finds where a compared model fits the open one, so Overlay and Changes work for another file.

**Architecture:** `compare/align.js` (PCA starts, trimmed ICP, Horn's method) runs as an `align` job in the print-check worker. `compare/samplePoints.js` samples each model in its root's space. `useComparison` holds the alignment matrix and uses it in `placeOver`, through `placingOf(open)`. `useVersionChanges.run` takes that placing. `ThreeViewer` adds the button and the panel's line, and offers Overlay and Changes for an aligned file.

**Tech Stack:** three.js, Vue 3, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-align-comparison-design.md`

## Global Constraints

- Values as in the spec:
  - 20,000 samples each;
  - 170 starts, screened for 8 rounds on 500 points;
  - the best 8 for 20 rounds on 2,000 points;
  - the best for up to 60 rounds, stopping when the median changes by less than 1e-4 of itself;
  - trim pairs past 2.5 × the median after round 3;
  - rank fits by the share within 2 % of the diagonal, then by the median;
  - refuse below half within 2 %.
- Rigid only: no scale fitted. The units' ratio is applied from the files' units.
- New strings:
  - "Align";
  - "Align {percent}%";
  - "Stop aligning";
  - "Find where the compared model fits this one";
  - "Take the alignment away";
  - "Aligned: half the points within {size}";
  - "Couldn't find where these models match".
- CHANGELOG under [Unreleased] → Added.

## Review Focus

- A symmetric part, such as a plain block: a start turned half a turn fits as well, which is acceptable, and the fit is reported as close.
- The open model moved with the gizmo, or a scan turned, after aligning: the ghost stays on it, since the placing is in the roots' spaces.
- Files in different units (inches against millimetres): the ratio is in the alignment, and Changes reads true millimetres.
- Stopping mid-fit, or the compared model replaced mid-fit: nothing is applied.
- Large meshes (millions of triangles): sampling stays fast.

---

### Task 1: the fit

**Files:** Create `src/compare/align.js`; test `tests/unit/compare/align.test.js`.

**Interfaces:**
- Produces: `alignPoints(source: Float32Array, target: Float32Array, { onProgress, diagonal }) → { matrix: number[16], median: number, inliers: number, refused: boolean }`. Both inputs are in millimetres; the matrix maps source to target (column-major); `inliers` is the share of the source within 2 % of `diagonal`.
- Produces: `symmetricEigen(m: number[][]) → { values, vectors }` (Jacobi).

- [ ] Write the failing tests from the spec's `align.test.js` list.
- [ ] Implement them. Run `npx jest tests/unit/compare/align.test.js`. Expected: PASS.
- [ ] Commit.

### Task 2: sampling, worker, comparison, Changes

**Files:** Create `src/compare/samplePoints.js`; modify `src/printCheck/printCheck.worker.js`, `src/printCheck/printCheckClient.js`, `src/composables/useComparison.js`, `src/composables/useVersionChanges.js`. Tests: `tests/unit/compare/samplePoints.test.js`, `tests/unit/composables/comparisonAlign.test.js`, and `tests/unit/composables/scanChanges.test.js` / `useVersionChanges.test.js` for the placing.

**Interfaces:**
- Produces:
  - `samplePoints(root, count, seed) → Float32Array` (root space);
  - `alignModels(source, target, { diagonal, signal, onProgress })` in the client;
  - `comparison.align(openRoot, { openMmPerUnit, signal, onProgress }) → Promise<{median, refused}>`;
  - `comparison.clearAlignment()`;
  - `comparison.aligned` (readonly ref);
  - `comparison.alignMedianMm` (readonly ref);
  - `comparison.placingOf(open) → THREE.Matrix4`;
  - `useVersionChanges.run(openRoot, wrapper, placing?)`.

- [ ] Write the failing tests.
- [ ] Implement them. Run `npx jest tests/unit/compare tests/unit/composables`. Expected: PASS.
- [ ] Commit.

### Task 3: viewer, browser test, docs

**Files:** `src/components/ThreeViewer.vue`, `tests/playwright/version-comparison.spec.ts` (or a comparison spec), `CHANGELOG.md`, `docs/TECHNICAL.md`, `README.md`, and the non-goals of the two specs.

- [ ] Align button, its state and stopping; the panel's line; Overlay and Changes offered for an aligned file; the toast on refusal; Changes cleared when the alignment changes.
- [ ] Playwright: two STLs of one part, one turned and moved. Align puts the ghost on the model, the line shows, Changes is offered, and pressing Align again takes it away.
- [ ] Run lint, stylelint, `npm test`, the build, and the Playwright specs. Commit.
