# Rhino Block Layers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each Rhino block instance its own attributes, so it lists under its own layer and starts hidden on a hidden layer.

**Architecture:** `keepInstanceAttributes(object, data)` in `src/loaders/rhinoBlocks.js` matches the instances Rhino3dmLoader built to the worker's references and gives them their attributes; `threeDM.js` calls it from a loader subclass.

**Tech Stack:** three.js (Rhino3dmLoader), rhino3dm (fixture), Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-rhino-block-layers-design.md`

## Global Constraints

- Nothing changed when the instances cannot be matched; a warning logged.
- `npm run lint` and `npm run stylelint` clean.

## Review Focus

- Several definitions, each placed more than once: each instance gets its own reference's attributes. → Task 1 test.
- A reference whose definition is missing is not placed by the loader and must not shift the match. → Task 1 test.
- A loader that builds instances differently: nothing changed, false returned. → Task 1 test.
- A block on a hidden layer: hidden at load, Show all keeps it hidden. → Task 1 Playwright.

---

### Task 1: Instances keep their attributes

**Files:** Create `src/loaders/rhinoBlocks.js`, `tests/unit/loaders/rhinoBlocks.test.js`, `scripts/make-blocks-3dm.mjs`, `tests/fixtures/blocks.3dm`, `tests/fixtures/blocks.3dm.info.txt`; Modify `src/loaders/types/threeDM.js`, `tests/playwright/parts-list.spec.ts`.

**Interfaces:** Produces `keepInstanceAttributes(object: Object3D, data: object) → boolean`.

- [ ] Tests first, on the real `Rhino3dmLoader.prototype._createGeometry` fed a worker-shaped `data`: two definitions placed twice and once, attributes, type, name and hidden layer per instance; a reference with no definition; a mismatch (an extra child) leaves everything as built and returns false; `rhinoLayersOf` counts each instance once under its layer.
- [ ] Run → fail. Implement. Run → pass.
- [ ] Fixture from `scripts/make-blocks-3dm.mjs`; Playwright: open `blocks.3dm`, Layers lists "Furniture, 3" and "Stored, 1" off; Furniture off hides the chairs.
- [ ] Jest, lint, stylelint, build, Playwright → pass. Commit `feat(parts): keep a Rhino block instance's layer`.

### Task 2: Docs

- [ ] TECHNICAL, the rhino-layers spec's block note, CHANGELOG [Unreleased]. Commit `docs(parts): a Rhino block lists under its own layer`.
