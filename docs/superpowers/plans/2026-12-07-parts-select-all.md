# Select all in Parts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ctrl/⌘+A in the Parts list, and a Select all button while choosing by touch, choose every row listed.

**Architecture:** `usePartsTree.selectAll()` chooses `rows` as listed. `PartsTree.vue` calls it from its key handler and from the touch bar.

**Tech Stack:** Vue 2.7, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-parts-select-all-design.md`

## Global Constraints

- Lint warnings must not increase versus main. Run `npm run lint` and `npm run stylelint`.
- Ctrl+A in the filter box is left to the browser.

## Review Focus

- Ctrl+A with a filter that is still searching properties, or with its results truncated.
- A Shift choice right after Select all.
- Select all on an IFC model with thousands of rows listed (the tint batches past 400 meshes).

---

### Task 1: selectAll in usePartsTree

**Files:** `src/composables/usePartsTree.js`, `tests/unit/composables/usePartsTree.test.js`

**Produces:** `selectAll(): void` on the panel's API.

- [ ] Tests (spec's Testing list), watched failing.
- [ ] Implement, watch them pass, commit.

### Task 2: The key and the touch button

**Files:** `src/components/PartsTree.vue`, `tests/unit/partsMultiSelect.test.js`, `tests/playwright/parts-list.spec.ts`

- [ ] Source tests: `onKeydown` handles `a` with Ctrl or ⌘ by `props.parts.selectAll()`, and `.parts-several-bar` has a button calling it. Watch them fail.
- [ ] Implement it, and a Playwright test: filter, focus the list, press Control+A, and check the chosen count and Isolate.
- [ ] CHANGELOG [Unreleased] Added, TECHNICAL.md's Parts section, README's Parts bullet, and the two specs' non-goals marked done. Commit.
