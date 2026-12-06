# STEP measures Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A STEP part's attributes written as measures show their number and unit.

**Architecture:** `statementReader` keeps complex instances whose first part names a unit or a measure item. `parseParameters` parses a complex instance into its parts. `readStepProducts` reads `MEASURE_REPRESENTATION_ITEM`s with a unit symbol worked out from SI, conversion-based, context-dependent and derived units. `partProperties` writes `{number, unit}`.

**Tech Stack:** Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-step-measures-design.md`

## Global Constraints

- Symbols, prefixes and conversion names exactly as the spec's Decisions table lists them.
- A measure whose unit cannot be read is left out.
- CHANGELOG: change the [Unreleased] STEP entry's "Measures with units … are not shown yet".

## Review Focus

- A complex instance split across the reader's pieces after `#n=(`: it must not be taken as no instance.
- A file with tens of thousands of complex B-spline instances: none parsed.
- A derived unit referring to itself: ends, and is unreadable.
- A simple `SI_UNIT(*,.MILLI.,.METRE.)`: its dimensions parameter dropped.
- An existing measure item whose unit is not a unit (the old test's `#1`): still left out.

---

### Task 1: measures in `readStepProducts`

**Files:** Modify `src/loaders/stepProducts.js`; test `tests/unit/loaders/stepProducts.test.js`.

- [ ] Write the failing tests listed in the spec's Testing section (one `describe('measures')`), including a reader test that feeds `#5=(` and the rest in two pieces.
- [ ] Run `npx jest tests/unit/loaders/stepProducts.test.js`. Expected: the new tests fail.
- [ ] Implement it: `headOf` reads a complex instance's first part, `wanted(type, first)`, `parseParameters(text, {complex: true})`, and `unitSymbol(id, depth)`.
- [ ] Run the same command; then `npm test`. Expected: PASS.
- [ ] Commit `feat(parts): show a STEP part's measures with their units`.

### Task 2: panel, browser test, docs

**Files:** Modify `src/utils/partProperties.js`, `tests/unit/utils/partProperties.test.js`, `tests/fixtures/cube-product.step`, `tests/playwright/parts-list.spec.ts`, `CHANGELOG.md`, `docs/TECHNICAL.md`, and the product-data spec's non-goal.

- [ ] Failing `partProperties` test for `{number, unit}`; implement `formatStepValue`; then make it pass.
- [ ] Fixture: add `MEASURE_REPRESENTATION_ITEM('Mass',MASS_MEASURE(0.00785),#164)` and a kilogram unit. Playwright: the attributes show "Mass" and "0.00785 kg", and the filter finds the part by "0.00785 kg".
- [ ] Docs, then `npm run lint`, `npm run stylelint`, `npm test`, and the STEP Playwright test.
- [ ] Commit `docs(parts): STEP measures`.
