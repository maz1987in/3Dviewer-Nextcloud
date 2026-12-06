# Changes between two scans Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Compare's Changes colours what is new (orange) and what is gone (purple) between two scans.

**Architecture:** `compare/pointTree.js` (k-d tree) and `compare/cloudChanges.js` (both directions, tolerance, range, coloured points) run as a `cloudChanges` job in the print-check worker. `useVersionChanges` gathers the two clouds in the open root's space, runs the job, and draws the result with `compare/cloudChangesOverlay.js`. `ThreeViewer` offers Changes when both sides are scans.

**Tech Stack:** three.js, Vue 3, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-scan-changes-design.md`

## Global Constraints

- Leaf size 16; spacing sample at most 2,048 points; tolerance `max(changeTolerance(diagonal, mmPerUnit), 3 × spacing)`.
- Strength 0.35 → 0.85; range `max(4 × tolerance, 95th percentile of coloured distances)`.
- Colours `ADDED_COLOR` 0xe66100 and `REMOVED_COLOR` 0x9a6fd8, from `useVersionChanges`.
- No new strings in the key.
- CHANGELOG under [Unreleased] → Added.

## Review Focus

- Two surveys stored from origins hundreds of metres apart: the earlier points are placed by the shift, and an unchanged site is not coloured.
- A cloud of 20 million points: the tree's build is not recursive in a way that overflows the stack, and its arrays are typed.
- Many points at one place (duplicates): the median split ends, and the spacing passes over zero distances.
- Turning the open scan, or hiding it, while the colours are shown: they follow it.
- Cancelling mid-measure, then leaving comparison: no colours are left in the scene.

---

### Task 1: k-d tree and cloud changes

**Files:** Create `src/compare/pointTree.js`, `src/compare/cloudChanges.js`; tests `tests/unit/compare/pointTree.test.js`, `tests/unit/compare/cloudChanges.test.js`.

**Interfaces:**
- Produces: `buildPointTree(positions: Float32Array) → { count, nearestSq(x, y, z): number, nearestOtherSq(x, y, z): number }`.
- Produces: `measureCloudChanges(open: Float32Array, earlier: Float32Array, { millimetresPerUnit, onProgress }) → { tolerance, range, largestAdded, largestRemoved, added: {positions, change}, removed: {positions, change} }`, in the input's units. `change` is positive for added and negative for removed.

- [ ] Write the failing tests from the spec's Testing list, comparing the tree against brute force over seeded random clouds.
- [ ] Implement them. Run `npx jest tests/unit/compare`. Expected: PASS.

### Task 2: worker, client, overlay and useVersionChanges

**Files:** `src/printCheck/printCheck.worker.js`, `src/printCheck/printCheckClient.js`, create `src/compare/cloudChangesOverlay.js`, `src/composables/useVersionChanges.js`, `src/composables/useComparison.js` (export `originOf`); tests `tests/unit/composables/scanChanges.test.js`, `tests/unit/compare/cloudChangesOverlay.test.js`.

**Interfaces:**
- Produces: `measureCloudChanges(open, earlier, { matrices, millimetresPerUnit, signal, onProgress })` in `printCheckClient`. Each matrix (16 numbers) takes its cloud into the measuring space.
- Produces: `createCloudChangesOverlay(result, { size, clippingPlanes }) → THREE.Group` with `userData.viewerOverlay`, and `colourOf(change, tolerance, range) → [r, g, b, a]`.

- [ ] Failing tests:
  - the overlay's colours and strength;
  - `useVersionChanges.run` on two scans (with the client mocked): the matrices carry the origin shift, the state is in millimetres, the group follows the root's matrix and visibility on `sync`, and `clear` removes it;
  - a scan against a mesh leaves the state idle.
- [ ] Implement them. Run `npx jest tests/unit/composables tests/unit/compare`. Expected: PASS.

### Task 3: viewer, browser test and docs

**Files:** `src/components/ThreeViewer.vue`, `tests/playwright/version-comparison.spec.ts`, `CHANGELOG.md`, `docs/TECHNICAL.md`, `README.md`, and the scan comparison spec's non-goal.

- [ ] Changes is offered when neither side has points, or both have points and neither has meshes.
- [ ] Playwright: a LAS against an earlier version with points moved. Changes shows added and removed in its key, and pressing it again takes the colours away.
- [ ] Run lint, stylelint, `npm test`, the build, and the Playwright spec. Commit.
