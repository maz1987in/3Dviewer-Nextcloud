# Searching Property Values Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Parts filter matches a part's property names and values as well as its name, names first.

**Architecture:** `searchParts` in `src/utils/partSearch.js` runs the name search and then a property pass over the tree through a `propertiesOf(record)` callback. `usePartsTree` supplies it: non-IFC rows from `partPropertiesOf`, IFC rows from an index the IFC reader builds (`index(expressIDs)`) on the first search.

**Tech Stack:** Vue 3, three.js, web-ifc, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-search-property-values-design.md`

## Global Constraints

- Name matches first; together at most `SEARCH_LIMIT` (300).
- A property matches when the lower-cased query is in "name: value", lower-cased.
- No IFC reading until text is typed; reading yields every 200 relations and stops once closed.
- `npm run lint` and `npm run stylelint` clean; the app chunk does not grow.

## Review Focus

- A model replaced while its IFC index is read: the old index must not reach the new model. → Task 3 test.
- A query typed, cleared and typed again: the index is asked for once. → Task 3 test.
- A row matched by name must not be listed again for a property. → Task 1 test.
- An IFC set shared by thousands of elements must be read once. → Task 2 test.
- The limit reached by names alone: no property pass, `truncated` true. → Task 1 test.

---

### Task 1: `searchParts`

**Files:** Create `src/utils/partSearch.js`, `tests/unit/utils/partSearch.test.js`.

**Interfaces:** Produces `searchParts(model, query, propertiesOf, limit = SEARCH_LIMIT) → {matches: {record, property: ?{name, value}}[], truncated}`; `searchable(name, value) → {name, value, text}`; `propertiesOf(record) → ?Array<{name,value,text} | Array<{name,value,text}>>` (lists may be nested one level, for shared IFC sets).

- [ ] Tests: names first then properties in tree order; no duplicate; limit and `truncated` across both; name-only, value-only and "name: value" match; case ignored; nested lists searched; null skipped; names alone filling the limit skip the property pass.
- [ ] Run → fail. Implement. Run → pass. Commit `feat(parts): search a part's properties as well as its name`.

### Task 2: IFC index

**Files:** Modify `src/loaders/ifcProperties.js`, `tests/unit/loaders/ifcProperties.test.js`.

**Interfaces:** Produces `reader.index(expressIDs: Iterable<number>) → Promise<Map<number, Array<Array<{name,value,text}>>>>`.

- [ ] Tests (fake api with `GetLineIDsWithType`): instance set, type set (`HasPropertySets`) and attributes reach the element; a shared set is the same list for both elements; IFC4's list-valued `RelatingPropertyDefinition` read; a closed reader returns an empty map; a reader closed mid-way stops.
- [ ] Run → fail. Implement. Run → pass. Commit with Task 3.

### Task 3: The panel

**Files:** Modify `src/composables/usePartsTree.js`, `src/components/PartsTree.vue`, `tests/unit/composables/usePartsTree.test.js`, `tests/unit/components/partsMultiSelect.test.js` (if it asserts the strings), `tests/playwright/parts-list.spec.ts`.

**Interfaces:** Consumes Tasks 1–2. Produces option `indexIfcProperties(expressIDs) → Promise<Map>`; row field `matched: ?{name, value}`; summary fields `propertySearch: 'idle'|'reading'|'ready'|'failed'`.

- [ ] Tests: glTF extras found by value with `matched`; IFC index asked once on first search, not on init; summary `reading` then property match listed; failure → `failed`, names still match; model replaced mid-read ignores it; Global ID found without the index.
- [ ] Panel: row shows `matched` as "name: value" in place of the path; `rowName` says label, property, path; count text while reading / after failure; label "Filter parts by name or property"; empty text "No part has that name or property."
- [ ] Playwright: open the glTF with `extras`, type "B-12", the Bolt row shows "partNumber: B-12".
- [ ] Jest, lint, stylelint, build, bundle check, Playwright → pass. Commit `feat(parts): search a part's properties as well as its name`.

### Task 4: Docs

- [ ] TECHNICAL, the part-properties spec's non-goal, CHANGELOG [Unreleased], README if it lists the filter. Commit `docs(parts): the filter searches properties`.
