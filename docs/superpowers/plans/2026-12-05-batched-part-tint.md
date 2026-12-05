# Batched Part Tint Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tint a chosen part with more than 400 meshes whole, as one BatchedMesh, or a box past 64 MB of copied shapes.

**Architecture:** `createPartHighlight(scene, { maxBatchedBytes })` keeps its copy-per-mesh path up to `MAX_TINTED` and adds a batch path and a box path past it.

**Tech Stack:** three.js 0.187 (`BatchedMesh`, `Box3Helper`), Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-batched-part-tint-design.md`

## Global Constraints

- Up to 400 meshes, the tint is unchanged.
- The tint is a `tdvHelper`, never picked.

## Review Focus

- Geometries stored differently (quantized, interleaved, unindexed) in one batch. → Task 1 test.
- A mesh moved after the tint is drawn. → Task 1 test.
- Hide and Show of the chosen part with a batch. → Playwright.
- The batch freed when another part is chosen. → Task 1 test, Playwright.
- What is drawn: no meshes left untinted. → Playwright colour count, shown to fail on the old tint.

---

### Task 1: The batch and the box

**Files:** Modify `src/utils/partHighlight.js`; Create `tests/unit/utils/partHighlight.test.js`; Modify `tests/playwright/parts-list.spec.ts`.

- [ ] Tests: up to the limit a copy each; past it one batch with each shape once and matrices from the meshes; follows a moved mesh in `onBeforeRender`; `refresh()` visibility; mixed storage; box past the budget, following `refresh()`; batch disposed on the next `show`; skinned and instanced skipped.
- [ ] Run → fail. Implement. Run → pass.
- [ ] Playwright: 450 red cubes in a group; choosing it leaves under 2% of the red (fails on the old tint); Hide and Show; another part chosen drops the batch.
- [ ] Jest, lint, stylelint, build, Playwright → pass. Commit `feat(parts): tint a whole part, however many meshes it has`.

### Task 2: Docs

- [ ] TECHNICAL, the Parts and IFC types specs' follow-ups, CHANGELOG [Unreleased]. Commit `docs(parts): tint a whole part, however many meshes it has`.
