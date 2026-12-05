# Hide IFC Elements by Type Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Parts lists an IFC model's element types, each with a switch that hides or shows all its elements.

**Architecture:** `ifcTypesOf(root)` groups the named IFC elements by type; `setNodesHidden` hides them through the panel's visibility; `usePartsTree` derives each type's state from its elements and `PartsTree.vue` draws a `<details>` of switches.

**Tech Stack:** Vue 3, three.js, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-ifc-type-visibility-design.md`

## Global Constraints

- No state of its own: a type's switch is read from its elements' `visible`.
- Every string through `t('threedviewer', …)`; the switches are `ToggleSwitchRow`.
- Nothing new runs when a model opens.

## Review Focus

- A type hidden, then Show all: every element back, the switch on. → Task 2 test.
- A type shown while its storey is hidden: the elements stay undrawn, the switch on. → Task 1 test.
- A multi-mesh element counted once, storeys not listed as a type. → Task 1 test.
- A model that is not IFC, and an IFC the file could not name: no list. → Task 2 test.
- A type toggled while a part is chosen: the tint follows. → Task 2 test.

---

### Task 1: Types and hiding them (`partsTree.js`)

- [ ] Tests (`tests/unit/utils/partsTree.test.js`, using `applyIfcStructure`'s real output): `ifcTypesOf` → `[{label:'Door', nodes:[…]}, {label:'Slab'…}, {label:'Wall', nodes: 2}]`, a multi-mesh element once, no 'Building Storey'; `setNodesHidden` hides and shows, Show all restores, a covered element stays covered.
- [ ] Run — fail. Implement. Run — pass. Commit `feat(parts): list an IFC model's element types and hide them together`.

### Task 2: Panel

- [ ] Tests (`usePartsTree.test.js`): `types` for an IFC model, `setTypeHidden` hides every element, `summary.hidden` counts them, Show all turns the switch back on, a non-IFC model has none. Panel source test: `<details>` with `ToggleSwitchRow` per type, label text. Playwright (`parts-list.spec.ts` IFC): open IFC types, "Wall, 3", switch off → every wall row hidden, Show all → on.
- [ ] Run — fail. Implement. Run — pass. Commit `feat(parts): hide an IFC model's elements by type`.

### Task 3: Docs and checks

- [ ] TECHNICAL.md Parts bullet; parts-list spec follow-up; CHANGELOG `[Unreleased]`; README. Lint, Jest, build, bundle size. Commit `docs(parts): hide IFC elements by type`.
