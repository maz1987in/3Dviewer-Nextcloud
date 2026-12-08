# Export Each Chosen Part Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One Export writes each chosen part to a file of its own: a ZIP download, or each saved next to the model.

**Architecture:** `utils/eachPartExport.js` names the files and runs one export per part; `handleExport` runs the existing format export per part with `chosen: [node]` through its `onFile` hook, then zips or saves; the panel offers an "Each to its own file" switch.

**Tech Stack:** Vue 3.5, Three.js, fflate, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-export-each-part-design.md`

## Global Constraints

- Lint warnings must not increase versus main; run `npm run lint` and `npm run stylelint`.
- The bundle budgets hold (`[size-check] ✅`); `eachPartExport.js` loads only when used.
- New events are camelCase.

## Review Focus

- Parts with the same label, or labels of only forbidden characters.
- A part of lines or points in STL among parts with surfaces.
- A save that fails half-way: the files saved before it, and the toast.
- Exploded view on, or a render mode, during a set export: restored once, after the whole set.
- A chosen row inside another chosen row.

---

### Task 1: Names and the set

**Files:** `src/utils/eachPartExport.js`, `tests/unit/eachPartExport.test.js`, `src/composables/usePartsTree.js` (`chosenParts`), its test.

**Produces:** `partFileNames(labels: string[], base: string, ext: string): string[]`, `exportEach(parts, writeOne): Promise<{blob, name}[]>`, `chosenParts(): {node, label}[]`.

- [ ] Tests per the spec's list, watched failing; implement; commit.

### Task 2: Panel, App, viewer

**Files:** `src/utils/shownOnlyOffer.js` (`offersEachFile`), `src/components/SlideOutToolPanel.vue`, `src/App.vue`, `src/components/ThreeViewer.vue`, their tests, `tests/playwright/parts-list.spec.ts`.

- [ ] Tests for the offer, the panel's emit, the viewer's set export (ZIP with two files, save of two, no surface), watched failing.
- [ ] Implement; Playwright test; CHANGELOG, README, TECHNICAL, and the chosen-parts spec's non-goal marked done. Commit.
