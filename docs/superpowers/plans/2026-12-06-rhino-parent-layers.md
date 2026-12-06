# Rhino parent layers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Rhino parent layer is listed in Parts' Layers with every object beneath it, and its switch hides or shows them all.

**Architecture:** `rhinoLayersOf` adds each object to its layer's list and to each ancestor's, taken from the layer's full path, and sorts the lists path part by part. The panel and visibility code are unchanged.

**Tech Stack:** three.js, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-rhino-parent-layers-design.md`

## Global Constraints

- Labels: the path's parts joined with ` › `, as now.
- Each list holds its nodes in the file's order.
- CHANGELOG entry under [Unreleased] → Added.

## Review Focus

- A model with thousands of objects on deep layers: one pass, no per-object sort.
- Two sibling layers whose whole-label order differs from part-by-part order ("Furniture - old" vs "Furniture › Chairs").
- A layer table entry with `name` only: split on `::` as its label is.
- An object whose layer index is not in the table: still left out, parents included.
- Show all after a parent switch: the file's hidden layers return to hidden.

---

### Task 1: parents in `rhinoLayersOf`

**Files:**
- Modify: `src/utils/partsTree.js` (`rhinoLayersOf`)
- Test: `tests/unit/utils/partsTree.test.js` (`a Rhino model's layers`)

- [ ] **Step 1: Write the failing tests**: the existing list test now expects `['Furniture', 'Furniture › Chairs', 'Glass', 'Walls']` with Furniture's nodes `[chair, blockChair]`; new tests for a parent with own objects and two levels (`A`, `A::B`, `A::B::C`), sorting part by part (`Furniture - old` after `Furniture › Chairs`), and hiding a parent's nodes.
- [ ] **Step 2: Run** `npx jest tests/unit/utils/partsTree.test.js -t "Rhino model"`. Expected: the new expectations fail.
- [ ] **Step 3: Implement**: for each object, the path's parts give the labels of the layer and every one above it; push the node onto each. Sort by comparing the parts arrays with `localeCompare`, a prefix first.
- [ ] **Step 4: Run** the same command. Expected: PASS; then `npm test`.
- [ ] **Step 5: Commit** `feat(parts): a Rhino parent layer lists and switches everything beneath it`.

### Task 2: browser test, docs

**Files:**
- Modify: `tests/playwright/parts-list.spec.ts` (Rhino layers), `tests/fixtures/layers.3dm.info.txt`, `CHANGELOG.md`, `docs/TECHNICAL.md` if it describes Layers, `README.md` if it does, the rhino-layers spec's non-goal.

- [ ] **Step 1:** The layers test expects five switches, `Furniture, 1` before `Furniture › Chairs, 1`; switching Furniture off hides Chair and turns Chairs' switch off.
- [ ] **Step 2:** Docs and CHANGELOG.
- [ ] **Step 3:** `npm run lint`, `npm run stylelint`, `npm test`; commit `docs(parts): parent layers`.
