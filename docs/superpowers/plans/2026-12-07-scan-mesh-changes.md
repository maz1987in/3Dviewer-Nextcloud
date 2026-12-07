# Changes between a scan and a mesh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Compare's Changes colours a scan's points by their signed distance to a mesh's surface, whichever of the two is open.

**Architecture:** A new worker job measures each scan point against the mesh with the BVH and facing rule `measureChanges` uses. It returns only the coloured points, as added and removed, in the shape `measureCloudChanges` returns. `useVersionChanges` sends the scan and the mesh in the open root's space and draws the result with the scan Changes' overlay. The template's rule for when Changes is offered moves into a tested module.

**Tech Stack:** Vue 2.7 composables, three.js, three-mesh-bvh (worker only), Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-scan-mesh-changes-design.md`

## Global Constraints

- The sign is the open model's: positive where the open model has material the compared one does not. `sign: 1` when the scan is open, `-1` when the mesh is.
- Tolerance: `changeTolerance(mesh diagonal, millimetresPerUnit)`. Range: `max(4 × tolerance, 95th percentile)`, shared with `measureCloudChanges`.
- three-mesh-bvh stays in the worker only.
- Lint warnings must not increase versus main. Run `npm run lint` and `npm run stylelint`.

## Review Focus

- The mesh open and the scan compared: the colours' sign is reversed, and the points are placed on the open mesh by Align's placing.
- An exploded open mesh is measured with its parts together.
- Points far from the mesh do not fade the rest of the colours.
- Hovering a colour when the open model is a mesh still reads the change.
- A model holding both points and meshes is never measured.

---

### Task 1: When Changes is offered

**Files:**
- Create: `src/compare/changesOffered.js`
- Modify: `src/components/ThreeViewer.vue` (the Changes button's `v-if`)
- Test: `tests/unit/compare/changesOffered.test.js`

**Interfaces:**
- Produces: `changesOffered(stats, { source, aligned }) → boolean`, where `stats` is `diffStats` (`{ original: {points, meshes}, comparison: {points, meshes} }`) and `source` is `'version'` or `'file'`.

- [ ] Test: both meshes, both scans, and a scan against a mesh either way are offered for a version, and for a file only when it is aligned. A model with points and meshes is not offered, and neither is a missing `stats`.
- [ ] Run it and watch it fail (no module).
- [ ] Implement it, and use it in the template through a computed `changesAvailable`.
- [ ] Run it and watch it pass. Commit.

### Task 2: The measure, in the worker

**Files:**
- Modify: `src/compare/versionChanges.js` (extract the signed distance; add `measureSurfaceChanges`)
- Modify: `src/compare/cloudChanges.js` (export `colourRange(added, removed, tolerance)`)
- Modify: `src/printCheck/printCheck.worker.js` (`surfaceChanges` job)
- Modify: `src/printCheck/printCheckClient.js` (`measureSurfaceChanges(points, surfaces, { matrix, millimetresPerUnit, sign, signal, onProgress })`)
- Test: `tests/unit/compare/versionChanges.test.js`

**Interfaces:**
- Produces: `measureSurfaceChanges(points: Float32Array, surfaces: Array<{positions, index}>, { millimetresPerUnit = 1, sign = 1, onProgress }) → { tolerance, range, largestAdded, largestRemoved, added: {positions, change}, removed: {positions, change} }`, in the positions' units.
- The worker job: `{ type: 'surfaceChanges', parts: [{ positions }, ...surfaces], matrix, millimetresPerUnit, sign }`. It moves `parts[0]` by `matrix` first.

- [ ] Tests, against a 10-unit cube:
  - points on its faces are not coloured;
  - a point 1 outside a face is added at +1, and one 1 inside is removed at −1;
  - `sign: -1` swaps them;
  - points off a corner and an edge are added;
  - the tolerance is `changeTolerance` of the cube's diagonal with `millimetresPerUnit`, even when the points reach 1000 units away;
  - the range is the 95th percentile;
  - empty surfaces give Infinity, with every point added;
  - progress ends at the total.
- [ ] Run them and watch them fail.
- [ ] Implement them, then run them and the existing `measureChanges` and `cloudChanges` tests and watch them pass. Commit.

### Task 3: Measuring and drawing it

**Files:**
- Modify: `src/composables/useVersionChanges.js`
- Test: `tests/unit/composables/scanChanges.test.js` (the test "a scan against a mesh is not measured" becomes the new behaviour)

**Interfaces:**
- Consumes: `measureSurfaceChanges` from the client (Task 2).

- [ ] Tests:
  - an open scan against a compared mesh sends the scan's points (in the open root's space, through `matrix`) and the mesh's parts placed by the placing, with sign 1;
  - an open mesh against a compared scan sends sign −1, the scan's points moved by the placing, and the open mesh in its root's space, with its exploded parts together;
  - the key's state is in millimetres, and the overlay is in the scene following the open root;
  - hovering a colour with the mesh open reads the change;
  - a scan root that also holds a mesh is not measured.
- [ ] Run them and watch them fail.
- [ ] Implement `runScanAgainstMesh(openRoot, earlierRoot, started, placing)`, and make `pickScanChange` measure the threshold at the colours' own centre.
- [ ] Run them and watch them pass. Commit.

### Task 4: Browser test and docs

**Files:**
- Modify: `tests/playwright/version-comparison.spec.ts`
- Modify: `CHANGELOG.md` ([Unreleased] → Added), `docs/TECHNICAL.md` (Changes section), `README.md` (Compare bullet)
- Modify: `docs/superpowers/specs/2026-12-06-scan-changes-design.md` and `2026-12-06-scan-comparison-design.md` (mark the non-goal done)

- [ ] A Playwright test: open a PLY scan of the bracket's base with a bump and a dent, compare it with an earlier version that is the bracket as a PLY mesh, then Changes. The key says "Added, up to" and "Removed, up to", the coloured points are +2 and -1, and pressing Changes again takes them away.
- [ ] Run it and the affected comparison specs. Commit.
