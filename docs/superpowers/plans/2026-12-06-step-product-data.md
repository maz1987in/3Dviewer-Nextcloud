# STEP Product Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Choosing a STEP part in Parts shows its product's number, description, revision and user-defined attributes, and the filter finds it by them.

**Architecture:** `src/loaders/stepProducts.js` reads the DATA section's product records from the STEP text and keeps each product's data, through `setFileProperties`, on the nodes OCCT named after it. `partProperties.js` describes a `step` kind.

**Tech Stack:** three.js, occt-import-js, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-step-product-data-design.md`

## Global Constraints

- A failure in reading products never fails the open; the model loads as before.
- A name two products share matches neither.
- Measures, validation properties and materials are not shown.
- `npm run lint` and `npm run stylelint` clean; bundle budgets hold.

## Review Focus

- An instance written over several lines, or with spaces around `=` and `(`. → Task 1 test.
- `#5=PRODUCT(` inside a string. → Task 1 test.
- Non-ASCII names (`\X2\`), which must match OCCT's decoded names. → Task 1 test.
- A huge file: the scan must stay linear and allocate nothing per geometry line. → Task 1 by construction (one regex over the text).
- The thumbnail worker runs the same loader: it must not break there (no DOM, no translations). → Task 2: the module has neither.

---

### Task 1: `stepProducts.js`

**Files:** Create `src/loaders/stepProducts.js`, `tests/unit/loaders/stepProducts.test.js`.

**Interfaces:** Produces `readStepProducts(text: string) → Map<string, {id, name, description, revision, groups: {name, properties: {name, value}[]}[]} | null>` (null = ambiguous) and `attachStepProducts(root: Object3D, buffer: ArrayBuffer|Uint8Array) → number` (nodes given data); the data kept is `{ kind: 'step', id, description, revision, groups }`.

- [ ] Tests (spec's list). Run → fail. Implement. Run → pass.

### Task 2: Loader and panel

**Files:** Modify `src/loaders/types/step.js`, `src/utils/partProperties.js`, `tests/unit/utils/partProperties.test.js`; create `tests/fixtures/cube-product.step`; modify `tests/playwright/parts-list.spec.ts`.

- [ ] `partProperties` test: a `step` node gives facts Part number, Description, Revision and its groups. Run → fail. Implement `describeStep`. Run → pass.
- [ ] `step.js` calls `attachStepProducts(group, arrayBuffer)` in a try/catch that logs a warning.
- [ ] Playwright: open `cube-product.step`, choose the part, see the facts and an attribute; the filter finds it by the attribute's value.
- [ ] Commit `feat(parts): show a STEP part's product data`.

### Task 3: Docs

- [ ] TECHNICAL, the part-properties spec's non-goal, the parts-list spec's follow-up, CHANGELOG [Unreleased], README's Parts line. Commit `docs(parts): STEP product data`.
