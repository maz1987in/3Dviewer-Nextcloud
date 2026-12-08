# Choose Several Parts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Choose several parts in Parts (Ctrl/⌘-click, Shift-click, Shift+arrows) and hide, isolate and frame them together.

**Architecture:** `createPartsVisibility.isolate` takes several rows; `usePartsTree` keeps a list of chosen rows and passes it to the existing actions; `PartsTree.vue` maps clicks and keys to selection modes.

**Tech Stack:** Vue 3, three.js, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-parts-multi-select-design.md`

## Global Constraints

- A plain click, Enter or Space chooses one part, as now.
- The tint draws at most `MAX_TINTED` (400) meshes in all.
- Every string through `t`/`n`; the tree follows the WAI-ARIA tree pattern (`aria-multiselectable="true"`).
- The app chunk stays within `scripts/check-bundle-size.mjs`'s budget (the Parts code is its own chunk).

## Review Focus

- Isolating two rows in different storeys: both drawn, everything else hidden, Show all and ending the isolation put back exactly what was there. → Task 1 test.
- A chosen row inside another chosen row: Isolate shows the outer one whole; Hide hides the outer and the inner is covered; Show brings both back. → Task 1 and 2 tests.
- Shift-click with a filter typed: the range is over the matches as listed. → Task 2 test.
- Ctrl-click on empty space in the model keeps the chosen parts. → Task 2 test.
- A type switched or a row's eye clicked during a multi-row isolation: undone as one isolation is. → Task 1 test.

---

### Task 1: Isolate several rows

**Files:** Modify `src/utils/partsTree.js`, `src/utils/partsInView.js` (if it reads `isolatedId`); Test `tests/unit/utils/partsTree.test.js`.

**Interfaces:** Produces `visibility.isolate(record | record[])`, `visibility.isIsolated(record) → boolean`, `visibility.isolatedIds → string[]` (empty when none), `visibility.isolatedId` (the id while exactly one row is isolated, else null when none; the first id otherwise).

- [ ] Tests first (`describe('isolating several rows')`): two rows under different parents are drawn and every other row hidden, the rows above them shown and a mesh above drawn without its own geometry; `isIsolated` true for both; `unisolate` puts every node back; a row inside another chosen row is dropped; what the user hid inside a chosen row comes back; `setNodesHidden` during it is kept as switched once it ends.
- [ ] Run: `npx jest tests/unit/utils/partsTree.test.js` → the new tests fail.
- [ ] Implement in `isolate`: normalise to an array, drop rows with a chosen ancestor, collect kept ids (chosen and their ancestors), hide every non-kept sibling of each kept row, show kept chains, then own geometry off and the re-show inside each chosen row.
- [ ] Run the file and the full suite → pass. Commit `feat(parts): isolate several rows at once`.

### Task 2: Choose several parts

**Files:** Modify `src/composables/usePartsTree.js`, `src/components/PartsTree.vue`; Test `tests/unit/composables/usePartsTree.test.js`, new `tests/unit/partsMultiSelect.test.js` (source test of the template), `tests/playwright/parts-list.spec.ts`.

**Interfaces:** Consumes Task 1. Produces `parts.selectedIds`, `parts.select(id, mode = 'only' | 'toggle' | 'range')`, `parts.chosen` (`{ count, ids, names, more, hidden, covered, isolated }`), `toggleHidden(id | id[])`, `isolate(id | id[])`, `zoomToPart(id | id[])`; `handleClick(event, camera)` toggles on Ctrl/⌘/Shift.

- [ ] Tests first: toggle adds and removes and moves the anchor; range over the rows as listed, filter included; `selection` only while one is chosen; tint over every chosen mesh; Hide hides all then Show shows all (a chosen row inside another chosen one included); Isolate on several then again ends it, `chosen.isolated` true between; Zoom frames the union; a Ctrl-click on the model toggles, on empty space keeps the choice; properties read for one part only; `clear` empties the choice.
- [ ] Source test: `aria-multiselectable="true"`, row click passes the modifier mode, the buttons use `chosen.ids`, the list of names for several.
- [ ] Implement, then Playwright: Ctrl-click two parts in different sub-assemblies, Isolate → only those drawn; again → all drawn; "2 parts chosen" with their names.
- [ ] Run Jest, lint, build, `parts-list.spec.ts` → pass. Commit `feat(parts): choose several parts and act on them together`.

### Task 3: Docs

- [ ] `docs/TECHNICAL.md` Parts bullet; the parts-list spec's follow-up marked done (touch left); CHANGELOG [Unreleased] Added; README Parts Panel line. Commit `docs(parts): choose several parts`.
