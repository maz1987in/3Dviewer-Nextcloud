# Rhino Layers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** List a Rhino model's layers in Parts, each with a switch that hides or shows its objects, as IFC types are listed for an IFC.

**Architecture:** `rhinoLayersOf(root)` beside `ifcTypesOf` in `partsTree.js` gives the same `{ label, nodes }` list; `usePartsTree` takes whichever the model has and says which (`typesKind`); `PartsTree.vue` names the list.

**Tech Stack:** Vue 3, three.js (Rhino3dmLoader), rhino3dm (fixture), Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-rhino-layers-design.md`

## Global Constraints

- The IFC types list's labels and behaviour, unchanged for IFC.
- Every string through `t`; `npm run lint` and `npm run stylelint` clean.

## Review Focus

- A layer the file hides: listed off, switched on shows it, Show all hides it again. → Task 1 and 2 tests.
- A sub-layer: listed by its full path, sorted under its parent. → Task 1 test.
- A block instance: its objects count under their own layers, once each. → Task 1 test.
- A model with no File3dm node, or an IFC: no layers. → Task 1 test.

---

### Task 1: Layers in the list

**Files:** Modify `src/utils/partsTree.js`, `src/composables/usePartsTree.js`, `src/components/PartsTree.vue`; Create `tests/fixtures/layers.3dm`, `tests/fixtures/layers.3dm.info.txt`, `scripts/make-layers-3dm.mjs`; Test `tests/unit/utils/partsTree.test.js`, `tests/unit/composables/usePartsTree.test.js`, `tests/unit/partsTypes.test.js`, `tests/playwright/parts-list.spec.ts`.

**Interfaces:** Produces `rhinoLayersOf(root) → { label, nodes }[]`; `parts.typesKind → 'ifc' | 'layers' | null`.

- [ ] Tests first: `rhinoLayersOf` on a File3dm-shaped tree (layers by full path with ` › `, sorted, the outermost object per node, a missing layer index left out, nothing without a File3dm node); `usePartsTree` lists layers with `typesKind` `'layers'`, and a hidden layer's switch state and Show all; the summary text in the source test.
- [ ] Run them → fail. Implement. Run → pass.
- [ ] Fixture from `scripts/make-layers-3dm.mjs`; Playwright: open `layers.3dm`, open Layers, "Construction, 1" off, "Walls, 2" off hides both walls, on shows them, "Furniture › Chairs, 1" listed.
- [ ] Jest, lint, stylelint, build, Playwright → pass. Commit `feat(parts): hide a Rhino model's objects by layer`.

### Task 2: Docs

- [ ] TECHNICAL Parts bullet, the IFC types spec's non-goal, CHANGELOG [Unreleased], README. Commit `docs(parts): hide Rhino objects by layer`.
