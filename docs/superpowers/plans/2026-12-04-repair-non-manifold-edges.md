# Repair Non-Manifold Edges Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Print check's Repair keeps real thin faces, never claims a fill that changed nothing, and separates edges where two solids touch, so a model like "bone dragon 5" comes out with 0 open and 0 non-manifold edges.

**Architecture:** Three changes in the plain-JS print-check modules that run in the worker:
1. The degenerate test gets its own thinness threshold, one tenth of the weld tolerance.
2. `fillHole` refuses patches that are that thin.
3. A new `meshSplit.js` pairs the faces round each even non-manifold edge into solid wedges, gives each wedge's fan its own copy of the edge's vertices, and nudges each copy a few weld tolerances into its own solid. A slicer welds STL vertices by position, so separating the parts only in the mesh's connectivity would be undone on loading.

`repairMesh` runs the split after weld and face cleanup, then orients and fills on the split mesh.

**Tech Stack:** Plain ES modules on typed arrays, Jest (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-04-repair-non-manifold-edges-design.md`

## Global Constraints

- The modules stay plain: no DOM and no three.js, so the print-check worker can import them.
- Typed arrays only. No object per vertex or triangle except for the few vertices on non-manifold edges.
- Weld tolerance is unchanged (`meshWeld.weldTolerance`: at most 1 µm, 1e-5 of the extent).
- Thinness threshold = weld tolerance × 0.1.
- A vertex copy moves at most `separation` = 2 × max(weld tolerance, extent × 1e-6). This is never more than a few microns, and is beyond both our weld and `closedMesh.edgeReport`'s quantising step.
- Edges with an odd number of faces (3, 5, …) are left as they are and reported. They are not in scope.
- User-facing lines go through `n('threedviewer', singular, plural, count, vars)` as in `repairText.js`. Plural strings are not added to `l10n/en.json`.
- Commit types are linted (`feat:`, `fix:`, `test:`, `docs:`). No Co-Authored-By trailer. Do not push.
- CHANGELOG entries go under `## [Unreleased]`.

## Review Focus

1. **A face next to the shared edge points the wrong way** (directions `+--+` around the edge, as in the dragon). The split must still pair the faces into the two real solids, and orientation then turns the stray face. Test in Task 3.
2. **One vertex on several non-manifold edges** (three cubes touching pairwise along three edges that meet at one corner). Each fan round that vertex gets one copy, and the result is three closed parts. Test in Task 3.
3. **Repair must not visibly move geometry.** No output vertex is further than `separation` from where it was. Test in Task 3.
4. **A model whose only fault is non-manifold edges must offer Repair** (`fixable` true). With only odd-count edges it must not. Test in Task 4.
5. **The `after` check re-welds the result.** Copies must not merge back, so `after.nonManifoldEdges` is 0 and `after.closed` is true. Asserted in every Task 3 and Task 4 test via `repairMesh(...).after`.

---

### Task 1: A thin face is not a face with no area

**Files:**
- Modify: `src/printCheck/meshTopology.js` (`usableTriangles`, new exports `THIN_SHARE_OF_TOLERANCE` and `isThin`)
- Modify: `src/printCheck/meshAnalysis.js:35-50` (`inspectMesh` passes the thinness)
- Test: `tests/unit/printCheck/meshAnalysis.test.js`, `tests/unit/printCheck/meshRepair.test.js`, `tests/unit/printCheck/meshFixtures.js`

**Interfaces:**
- Produces: `export const THIN_SHARE_OF_TOLERANCE = 0.1`
- Produces: `export function isThin(points, a, b, c, thinness): boolean`. `points` is a flat xyz array, `a, b, c` are vertex ids (×3 offsets taken inside), and the result is true when the height over the longest edge is ≤ `thinness`. This is the existing cross-product test moved out of `usableTriangles`.
- Produces: `usableTriangles(positions, index, weld, thinness)`. The fourth argument is now the thinness, not the weld tolerance. `inspectMesh` passes `tol * THIN_SHARE_OF_TOLERANCE` and adds `thinness` to its returned object.

- [ ] **Step 1: Add the fixture and write the failing tests**

In `meshFixtures.js`:

```js
/**
 * A 10 mm cube whose top is a fan round a point `offset` in from one edge, so one top face is a sliver that height thin.
 * @param {number} offset - How far the point is from the edge, in mm
 * @return {number[][][]} Its triangles, facing out
 */
export function cubeWithSliver(offset)
// Corners as in cube(10). Replace the top pair [4,5,6],[4,6,7] with the fan
// (4,5,q),(5,6,q),(6,7,q),(7,4,q), where q = [5, offset, 10].
```

In `meshAnalysis.test.js`:

```js
test('a sliver thinner than the weld tolerance but with real area is a face, and the cube stays closed', () => {
	// 10 mm cube: tolerance 1e-4 mm, thinness 1e-5 mm; the sliver is 5e-5 mm high
	const report = analyze(cubeWithSliver(5e-5))
	expect(report.degenerateFaces).toBe(0)
	expect(report.openEdges).toBe(0)
	expect(report.closed).toBe(true)
	expect(report.fixable).toBe(false)
})
```

In `meshRepair.test.js`:

```js
test('a thin sliver is kept, and the cube comes out as it went in', () => {
	const result = repair(cubeWithSliver(5e-5))
	expect(result.summary.removedDegenerateFaces).toBe(0)
	expect(result.index.length / 3).toBe(14)
	expect(result.after.closed).toBe(true)
	expect(volumeOf(result)).toBeCloseTo(1000, 3)
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest tests/unit/printCheck/meshAnalysis.test.js tests/unit/printCheck/meshRepair.test.js -t "sliver"`
Expected: FAIL. `degenerateFaces` is 1, `openEdges` is 3, and `removedDegenerateFaces` is 1.

- [ ] **Step 3: Implement it**

Make the change described in Interfaces. Update the JSDoc of `usableTriangles` ("thinner than the thinness") and the comment in `meshRepair.js`'s header.

- [ ] **Step 4: Run the whole print-check suite**

Run: `npx jest tests/unit/printCheck`
Expected: PASS, including the existing "zero-area faces are counted: a repeated vertex, three on a line, and a broken coordinate" and "duplicate and zero-area faces are left out, and counted".

- [ ] **Step 5: Commit**

```bash
git add src/printCheck/meshTopology.js src/printCheck/meshAnalysis.js tests/unit/printCheck
git commit -m "fix(print-check): keep thin faces that have real area instead of calling them faces with no area"
```

### Task 2: A hole only a face with no area could close is left, not counted as filled

**Files:**
- Modify: `src/printCheck/meshRepair.js` (`fillHole`, `repairMesh`)
- Test: `tests/unit/printCheck/meshRepair.test.js`

**Interfaces:**
- Consumes: `isThin`, and `inspected.thinness` from Task 1.
- Produces: `fillHole(loop, points, edges, nextVertex, thinness = 0)`. It returns null when any face it would make, ear or fan, is `isThin(…, thinness)`. `repairMesh` passes `inspected.thinness`, so a refused hole counts in `leftUnfillable`.

- [ ] **Step 1: Write the failing tests**

```js
// in describe('fillHole')
test('refuses a loop that only a face thinner than the thinness could close', () => {
	const points = Float64Array.from([0, 0, 0, 10, 0, 0, 5, 1e-6, 0])
	const edges = buildEdges(new Int32Array(0))
	expect(fillHole(Int32Array.from([0, 1, 2]), points, edges, 3, 1e-5)).toBeNull()
	expect(fillHole(Int32Array.from([0, 1, 2]), points, edges, 3, 0)).not.toBeNull()
})

test('a hole that only a face with no area could close is left, and not counted as filled', () => {
	// The sliver is 5e-6 mm high, under the 1e-5 mm thinness: it is dropped, and the three-edge hole it leaves is not refilled with it
	const result = repair(cubeWithSliver(5e-6))
	expect(result.summary).toMatchObject({ removedDegenerateFaces: 1, filledHoles: 0, leftUnfillable: 1 })
	expect(result.changed).toBe(true)
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest tests/unit/printCheck/meshRepair.test.js -t "thinness|no area could close"`
Expected: FAIL. `fillHole` returns a triangle, and `filledHoles` is 1.

- [ ] **Step 3: Implement it**

Make the change described in Interfaces. Check each ear in `earClip` and each fan face with `isThin` before accepting it.

- [ ] **Step 4: Run the whole print-check suite**

Run: `npx jest tests/unit/printCheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/printCheck/meshRepair.js tests/unit/printCheck/meshRepair.test.js
git commit -m "fix(print-check): do not count a hole as filled when only a face with no area would close it"
```

### Task 3: Split the faces round a non-manifold edge into their solids

**Files:**
- Create: `src/printCheck/meshSplit.js`
- Test: `tests/unit/printCheck/meshSplit.test.js`

**Interfaces:**
- Consumes: `usableTriangles`, `buildEdges` from `meshTopology.js`; `inspectMesh` (for its `points`, `tri`, `edges`, `tolerance`, `bounds`) in tests.
- Produces: `export function splitNonManifoldEdges(points, tri, edges, separation)`, which returns `{ points: Float64Array, tri: Int32Array, split: number, left: number }`. `points` is the input with any copies appended. `tri` is a new array with corners re-pointed at the copies. `split` counts the edges separated, and `left` counts the odd-count edges left as they were. When `split` is 0 it returns the inputs unchanged.

**Algorithm (the part the signature doesn't determine):**
1. For each edge with `count > 2` and an even count, collect its half-edges by scanning `edges.edgeOf`. Odd counts go to `left`. Saturated counts (255) count as odd.
2. Let the edge run u→v and d = unit(v − u). For each face, take its third vertex w, project w − u perpendicular to d, and measure the angle θ round d from the first face's projection, using the right-hand rule about d. Sort the faces by θ. A face is `+` when its half-edge runs u→v, otherwise `-`.
3. Out of k sorted faces there are two candidate pairings: (0,1)(2,3)… and (1,2)(3,4)…(k−1,0).
   - Prefer the one with more pairs of opposite direction (+ with −).
   - On a tie, prefer the one whose every pair is (+ at the lower θ, − at the next θ). A `+` face's outward normal is d × r̂, so its solid lies towards decreasing θ. Check the rule against the two-cube test and flip it if that test shows it is the other way round.
   - Each pair is one solid wedge. Its bisector b is the unit vector perpendicular to d at θ_first + span/2, where span is the angle from the first face to the second going the way θ increases.
4. For each endpoint x of every split edge, find the fans of faces round x:
   - Faces at x are connected across an edge at x shared by exactly two faces.
   - Across a split non-manifold edge, two faces connect only if they are a pair from step 3.
   - Boundary edges connect nothing. Unsplit (odd) edges connect all their faces, as now.

   Each fan gets its own vertex: the first keeps x, and the others get new ids appended to `points`. Every vertex of every fan, the first included, is placed at x + separation × unit(sum of the bisectors b of that fan's pairs at x).
5. Rewrite the corners of `tri` that use x to their fan's vertex.

- [ ] **Step 1: Write the failing tests**

Use `inspectMesh` on fixtures built with `cube`, `together` and `flipped` from `meshFixtures.js`, then call `splitNonManifoldEdges(m.points, m.tri, m.edges, 2 * m.tolerance)` and check the result with `buildEdges` and `orientFaces`. The helper `splitOf(triangles)` returns the result together with `m`.

```js
test('two cubes touching along an edge come apart into two closed solids', () => {
	// cube(10) and cube(10, [10, 10, 0]) share the edge x = 10, y = 10
	const { result } = splitOf(together(cube(10), cube(10, [10, 10, 0])))
	const edges = buildEdges(result.tri)
	expect(result).toMatchObject({ split: 1, left: 0 })
	expect(edges.nonManifold).toBe(0)
	expect(edges.boundary).toBe(0)
	expect(orientFaces(result.tri, edges).parts).toBe(2)
	expect(result.points.length / 3).toBe(16)
})

test('a face the wrong way beside the edge still pairs each face with its own cube', () => {
	const triangles = together(cube(10), cube(10, [10, 10, 0]))
	// Turn one of cube A's faces on the shared edge (its right face, [1,2,6])
	triangles[6] = flipped(triangles[6])
	const { result } = splitOf(triangles)
	const edges = buildEdges(result.tri)
	expect(edges.nonManifold).toBe(0)
	expect(orientFaces(result.tri, edges)).toMatchObject({ parts: 2, flipped: 1 })
})

test('three cubes touching pairwise along three edges that meet at a corner give three solids', () => {
	const { result } = splitOf(together(cube(10), cube(10, [10, 10, 0]), cube(10, [10, 0, 10])))
	const edges = buildEdges(result.tri)
	expect(result.split).toBe(3)
	expect(edges.nonManifold).toBe(0)
	expect(edges.boundary).toBe(0)
	expect(orientFaces(result.tri, edges).parts).toBe(3)
})

test('no vertex moves further than the separation, and each copy moves into its own cube', () => {
	const { result, m } = splitOf(together(cube(10), cube(10, [10, 10, 0])))
	const separation = 2 * m.tolerance
	for (let v = 0; v < m.points.length / 3; v++) {
		expect(Math.hypot(...[0, 1, 2].map((k) => result.points[v * 3 + k] - m.points[v * 3 + k]))).toBeLessThanOrEqual(separation * (1 + 1e-9))
	}
	// Each part's vertices lie inside its own cube: [0,10]³ for one, [10,20]×[10,20]×[0,10] for the other
	const boxes = [[[0, 0, 0], [10, 10, 10]], [[10, 10, 0], [20, 20, 10]]]
	for (let t = 0; t < result.tri.length / 3; t++) {
		for (let k = 0; k < 3; k++) {
			const v = result.tri[t * 3 + k] * 3
			const inside = boxes.some(([lo, hi]) => [0, 1, 2].every((a) => result.points[v + a] >= lo[a] - 1e-9 && result.points[v + a] <= hi[a] + 1e-9))
			expect(inside).toBe(true)
		}
	}
	// And the two copies of the shared corner (10,10,0) are apart by more than the weld tolerance
	const corners = []
	for (let v = 0; v < result.points.length / 3; v++) {
		if (Math.hypot(result.points[v * 3] - 10, result.points[v * 3 + 1] - 10, result.points[v * 3 + 2]) < 1e-3) corners.push(v)
	}
	expect(corners).toHaveLength(2)
	const [p, q] = corners.map((v) => [0, 1, 2].map((k) => result.points[v * 3 + k]))
	expect(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])).toBeGreaterThan(m.tolerance)
})

test('an edge with three faces is left, and counted', () => {
	const spine = [[0, 0, 0], [0, 0, 1]]
	const page = (x, y) => [spine[0], spine[1], [x, y, 0.5]]
	const { result } = splitOf([page(1, 0), page(-1, 1), page(-1, -1)])
	expect(result).toMatchObject({ split: 0, left: 1 })
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest tests/unit/printCheck/meshSplit.test.js`
Expected: FAIL with "Cannot find module '../../../src/printCheck/meshSplit.js'".

- [ ] **Step 3: Implement `splitNonManifoldEdges` in `src/printCheck/meshSplit.js`**

Add the same SPDX header and "Plain module" note as its neighbours. Build the per-vertex face lists only for the endpoints of split edges.

- [ ] **Step 4: Run the tests and see them pass**

Run: `npx jest tests/unit/printCheck/meshSplit.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/printCheck/meshSplit.js tests/unit/printCheck/meshSplit.test.js
git commit -m "feat(print-check): split the faces round an edge shared by two solids into their own solids"
```

### Task 4: Repair separates non-manifold edges, and says so

**Files:**
- Modify: `src/printCheck/meshAnalysis.js` (factor out the topology half of `inspectMesh`; `fixable`)
- Modify: `src/printCheck/meshRepair.js` (`repairMesh` order, summary, `changed`, header comment)
- Modify: `src/printCheck/meshReport.js` (`combineSummaries` gains `splitEdges`)
- Modify: `src/printCheck/repairText.js` (`doneLines`)
- Test: `tests/unit/printCheck/meshRepair.test.js`, `tests/unit/printCheck/meshAnalysis.test.js`, `tests/unit/printCheckCard.test.js`

**Interfaces:**
- Consumes: `splitNonManifoldEdges` (Task 3), `inspected.thinness` (Task 1).
- Produces: `export function topologyOf(points, tri, extent, vertexCount, maxHoleEdges)` in `meshAnalysis.js`, which returns `{ edges, orientation, volumes, turned, holes }`. This is the part of `inspectMesh` after `usableTriangles`, so repair can run it again on the split mesh.
- Produces: `report.fixable` is also true when `report.splittableEdges > 0`. This is a new report field counting non-manifold edges with an even count below 255. `combineReports` sums it.
- Produces: the summary gains `splitEdges: number`, and `combineSummaries` sums it.
- Produces: `doneLines` adds, after "Turned … parts right side out" and before "Filled …": `n('threedviewer', 'Separated {count} edge where two parts touched', 'Separated {count} edges where two parts touched', summary.splitEdges, { count: formatCount(summary.splitEdges) })`.

`repairMesh` order becomes:
1. `inspectMesh` (giving `before`)
2. `splitNonManifoldEdges(points, tri, edges, 2 * Math.max(tolerance, bounds.extent * 1e-6))` when `before.splittableEdges > 0`
3. `topologyOf` on the split mesh
4. Fill holes and renumber, as now, using the split `points` and `tri`

`turnedFaces` and `turnedParts` come from the post-split topology. `changed` also becomes true when `splitEdges > 0`.

- [ ] **Step 1: Write the failing tests**

Replace the existing `test('edges shared by more than two faces are left, and reported', …)` in `meshRepair.test.js`. It becomes the odd-count case: same fixture, same assertions, renamed "an edge three faces share is left, and reported". Then add:

```js
test('two cubes touching along an edge come out as two closed cubes, and the repair says it separated the edge', () => {
	const result = repair(together(cube(10), cube(10, [10, 10, 0])))
	expect(result.summary.splitEdges).toBe(1)
	expect(result.changed).toBe(true)
	expect(result.after).toMatchObject({ nonManifoldEdges: 0, openEdges: 0, closed: true, parts: 2 })
	expect(volumeOf(result)).toBeCloseTo(2000, 2)
})

test('a face the wrong way beside a touching edge is turned as well', () => {
	const triangles = together(cube(10), cube(10, [10, 10, 0]))
	triangles[6] = flipped(triangles[6])
	const result = repair(triangles)
	expect(result.summary).toMatchObject({ splitEdges: 1, turnedFaces: 1 })
	expect(result.after.closed).toBe(true)
	expect(volumeOf(result)).toBeCloseTo(2000, 2)
})
```

In `meshAnalysis.test.js`:

```js
test('cubes touching along an edge can be repaired; three faces on one edge cannot', () => {
	expect(analyze(together(cube(10), cube(10, [10, 10, 0])))).toMatchObject({ nonManifoldEdges: 1, splittableEdges: 1, fixable: true })
	const spine = [[0, 0, 0], [0, 0, 1]]
	const page = (x, y) => [spine[0], spine[1], [x, y, 0.5]]
	expect(analyze([page(1, 0), page(-1, 1), page(-1, -1)])).toMatchObject({ nonManifoldEdges: 1, splittableEdges: 0, fixable: false })
})
```

In `printCheckCard.test.js`, add `splitEdges: 0` to `SUMMARY`. Add a test that mounts a finished repair with `{ ...SUMMARY, splitEdges: 27 }` and expects the line `'Separated 27 edges where two parts touched'` between "Turned 36 faces the right way" and "Filled 3 holes".

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest tests/unit/printCheck tests/unit/printCheckCard.test.js`
Expected: the new tests FAIL (`splitEdges` undefined, `after.nonManifoldEdges` 1, `splittableEdges` undefined). Everything else passes.

- [ ] **Step 3: Implement it**

Make the changes described in Interfaces. Rewrite `meshRepair.js`'s header: the order now includes "separate edges where two parts touch", and it says only odd-count shared edges and self-intersections are left.

- [ ] **Step 4: Run the full unit suite and lint**

Run: `npm test && npx eslint src/printCheck tests/unit/printCheck`
Expected: PASS, including `meshRepairPerformance.test.js` and `printCheckWorker.test.js`, and no lint errors.

- [ ] **Step 5: Check the bone dragon by hand (not committed)**

Run: `node /private/tmp/claude-501/s/671778420971/scratchpad/run.mjs "/Users/mazin/Downloads/bone dragon 5 (1).stl"`
Expected:
- The analysis line shows `degenerateFaces: 0`, `openEdges: 0` and `nonManifoldEdges: 27`.
- The summary shows `splitEdges: 27` and `removedDegenerateFaces: 0`.
- The after line shows `nonManifoldEdges: 0`, `openEdges: 0` and `closed: true`.
- Repair takes under a second.

Record the numbers in the PR description.

- [ ] **Step 6: Commit**

```bash
git add src/printCheck tests/unit
git commit -m "feat(print-check): repair edges where two parts touch, so slicers see a closed model"
```

### Task 5: Docs

**Files:**
- Modify: `CHANGELOG.md` (under `## [Unreleased]`)
- Modify: `docs/TECHNICAL.md:2063-2065` (Mesh problems, Repair)

- [ ] **Step 1: Write the entries**

- **CHANGELOG, under `### Fixed`:** a face thinner than the weld tolerance but with real area is no longer reported as having no area and removed, which opened holes the repair could not fill; and Repair no longer says it filled a hole when the only patch was a face with no area.
- **CHANGELOG, under `### Added`:** Repair now separates edges where two parts of a model touch (four faces on one edge), moving each part's vertices there a couple of microns into the part, so Bambu Studio, PrusaSlicer and others read the model as closed. Edges shared by an odd number of faces are still left and reported. Write it in the existing entries' plain-words style.
- **TECHNICAL.md:** the thinness rule (one tenth of the weld tolerance); the split step and where it sits in the repair order; the pairing rule; the separation (2 × max(tolerance, extent × 1e-6)); and why the move is needed (slicers weld STL vertices by position). Replace "and neither is an edge shared by more than two faces" accordingly.

- [ ] **Step 2: Commit**

```bash
git add CHANGELOG.md docs/TECHNICAL.md
git commit -m "docs: describe separating touching parts in Print check's repair"
```

- [ ] **Step 3: Hand the final check to the user**

Extend `/private/tmp/claude-501/s/671778420971/scratchpad/run.mjs` to write `repairMesh`'s `positions`/`index` as a binary STL. Write it to `/Users/mazin/Downloads/bone dragon 5 (1) (repaired).stl`, then ask the user to open it in Bambu Studio and confirm it reports no errors.
