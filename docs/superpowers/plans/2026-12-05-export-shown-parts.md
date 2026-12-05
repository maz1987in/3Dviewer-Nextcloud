# Export Only the Parts Showing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A ticked "Only the parts showing" box makes Export, Save next to the model and Send to Slicer write only what is on screen.

**Architecture:** `utils/shownForExport.js` plans which nodes to leave out (invisible, or meshes drawn without their own geometry) and takes them out only for the synchronous call in which an exporter reads the scene. `useExport`, the 3MF and USDZ writers, `ThreeViewer.handleExport` and `SlicerModal` take `shownOnly`; the tools panel shows the box.

**Tech Stack:** Vue 3, three.js exporters, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-export-shown-parts-design.md`

## Global Constraints

- Nothing is taken out of the model across an `await`; every change is undone in `finally`.
- The plan is made before `withExportState` and applied innermost, around the exporter call.
- Box unticked: every format writes exactly what it writes today.
- Copy: "Only the parts showing"; every string through `t('threedviewer', …)`.

## Review Focus

- A part isolated inside a mesh that has geometry of its own: the parent's geometry is not in any format. → Task 1 and Task 2 tests.
- Exploded view on and STL with the box ticked: parts written together, hidden ones absent. → Task 2 test.
- A throw inside the exporter: every node is back where it was, in order. → Task 1 test.
- Nothing showing that the format holds: `NothingToExportError`, no file. → Task 2 test.
- Send to Slicer for a file on the passthrough list with the box ticked: a copy is written, not the file. → Task 3 test.

---

### Task 1: The plan

**Files:** Modify `src/utils/viewerHidden.js`, `src/utils/partsTree.js`; Create `src/utils/shownForExport.js`; Test `tests/unit/utils/shownForExport.test.js`, existing partsTree tests.

**Interfaces — Produces:** `setOwnGeometryOff(node, off)`, `isOwnGeometryOff(node)`; `planShownOnly(root): {leftOut: Object3D[], standIns: Mesh[]}`; `withPlan(plan|null, fn)`; `withShownOnly(root, fn)`.

- [ ] Tests: invisible subtree absent from `root.traverse` inside `withPlan` and back after, at the same index; a visible node under an invisible one is not listed separately; a geometry-off mesh is replaced by an `Object3D` with the same name, matrices and children, and is back after; restored when `fn` throws; partsTree isolate marks the parent mesh `isOwnGeometryOff` and Show all clears it.
- [ ] Run — fail. Implement. Run — pass. Commit `feat(export): plan which nodes an export of the shown parts leaves out`.

### Task 2: Exports

**Files:** Modify `src/composables/useExport.js`, `src/utils/threeMFWriter.js`, `src/utils/usdz.js`, `src/components/ThreeViewer.vue`; Test `tests/unit/composables/useExport*.test.js` (new describe), `tests/unit/utils/threeMFWriter*.test.js`, `usdz` tests.

- [ ] Tests with real exporters: a model with parts A (shown), B (hidden), and a mesh P with own geometry and child C isolated — with `shownOnly` STL/OBJ/PLY/GLB/3MF/USDZ hold A (and C) only; without it, today's output. Exploded STL with `shownOnly` writes parts together. All parts hidden → `NothingToExportError`.
- [ ] Run — fail. Implement `shownOnly` per the spec; `handleExport` skips the parts suspend and counts triangles in the plan. Run — pass. Commit `feat(export): write only the parts showing when asked`.

### Task 3: Panel and slicer

**Files:** Modify `src/components/SlideOutToolPanel.vue`, `src/App.vue`, `src/components/SlicerModal.vue`, `src/utils/slicerExport.js`; Test panel and slicer unit tests, `tests/playwright/parts-list.spec.ts`.

- [ ] Tests: box absent until a part is hidden, absent for ZIP; Export emits `export-model` with `{ shownOnly: true }` only while shown and ticked; Save and Send to Slicer likewise; SlicerModal with `shownOnly` is not passthrough and leaves hidden parts out. Playwright: hide a part, tick, export STL, the download has fewer triangles than the unticked one.
- [ ] Run — fail. Implement. Run — pass. Commit `feat(parts): export only the parts showing`.

### Task 4: Docs and checks

- [ ] TECHNICAL.md Parts/Export bullet; parts-list spec follow-up line; CHANGELOG `[Unreleased]` Added; README export line. `npm run lint`, `npx jest`, `npm run build`, bundle size. Commit `docs(parts): export only the parts showing`.
