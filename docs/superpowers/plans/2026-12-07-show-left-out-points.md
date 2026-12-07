# Show the Points Left Out Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In Changes between a scan and a mesh, the points left out as far are drawn grey, and the key's count has a grey swatch.

**Architecture:** `measureSurfaceChanges` returns the left-out points' positions; the worker transfers them; `createCloudChangesOverlay` draws them as a third grey cloud; `useVersionChanges` draws the overlay whenever any point is left out.

**Tech Stack:** Three.js, Vue 3.5, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-show-left-out-points-design.md`

## Global Constraints

- Lint warnings must not increase versus main; run `npm run lint` and `npm run stylelint`.
- The bundle budgets hold (`[size-check] ✅`).
- The grey is `0x77767b`, at `STRONGEST`.

## Review Focus

- A scan with every point left out: nothing coloured, all grey, and the key's text.
- The compared scan over an open mesh: the grey placed where the changes are, and following the mesh.
- The pointer over a grey point beside a coloured one.
- Clear, a new run, and a far size emptied: no grey left behind.
- Two scans compared (no far result): unchanged.

---

### Task 1: The points left out, measured and drawn

**Files:** `src/compare/versionChanges.js`, `src/printCheck/printCheck.worker.js`, `src/compare/changeColours.js`, `src/compare/cloudChangesOverlay.js`, `src/composables/useVersionChanges.js`, `src/components/VersionChangesKey.vue`, their tests, `tests/playwright/version-comparison.spec.ts`.

**Produces:** `measureSurfaceChanges(...).far: { positions: Float32Array }`; `LEFT_OUT_COLOR`; a `tdv-scan-changes-left-out` child of the `tdv-scan-changes` group.

- [ ] Tests per the spec's list, watched failing.
- [ ] Implement; the browser test; CHANGELOG, README, TECHNICAL, and the far-points spec's non-goal marked done. Commit.
