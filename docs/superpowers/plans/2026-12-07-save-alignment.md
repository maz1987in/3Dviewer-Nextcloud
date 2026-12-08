# Save an Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save Align's fit for a pair (the open model and a Nextcloud file or version), lay it again when the pair is compared, and forget it.

**Architecture:** A `threedviewer_alignments` table, `AlignmentService`, routes under `/api/file-settings/{fileId}/alignments/{with}`; `src/utils/alignmentsApi.js`; `useComparison.applyAlignment` and `matrixMm`; the viewer's diff panel offers Save and Forget and asks for a saved fit when a comparison loads.

**Tech Stack:** PHP 8.1 (Nextcloud AppFramework), Vue 3, three.js, Jest, PHPUnit, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-save-alignment-design.md`

## Global Constraints

- Lint warnings must not increase versus main; `npm run lint`, `npm run stylelint`, `composer run cs:check`, `composer run psalm` where available.
- No other file ids given to a caller who did not ask for them.

## Review Focus

- A version key for a version since expired; a file key for a file moved or since unshared.
- A saved fit applied while Align runs, or the comparison replaced while it is asked for.
- The 100 cap racing; a concurrent first save (unique index).
- MySQL/Postgres/SQLite: float storage of the matrix (kept as text JSON).

---

### Task 1: The table and the service

**Files:** `lib/Migration/Version031600Date20261207000000.php`, `lib/Db/Alignment.php`, `lib/Db/AlignmentMapper.php`, `lib/Service/AlignmentService.php`, `lib/Cron/CleanupOrphanFileSettings.php`, `tests/unit/Service/AlignmentServiceTest.php`.

- [ ] Service tests (key, matrix, median, replace, delete, cap), watched failing; implement; commit.

### Task 2: The routes

**Files:** `lib/Controller/FileSettingsController.php` (or `AlignmentController.php`), its unit test, `tests/http/AlignmentHttpTest.php`.

- [ ] Controller tests (404, 403, the other file's access), watched failing; implement; integration test; commit.

### Task 3: The viewer

**Files:** `src/utils/alignmentsApi.js`, `src/composables/useComparison.js`, `src/components/ThreeViewer.vue`, their tests, `tests/playwright/version-comparison.spec.ts`.

- [ ] API and composable tests, watched failing; implement; wiring and browser tests; docs (CHANGELOG, README, TECHNICAL, the align spec's non-goal); commit.
