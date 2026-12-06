# Share Link Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A share link to a model (`/s/{token}`) shows the model card, on signed-in and public pages.

**Architecture:** `ModelReferenceProvider` also claims share links whose token is a live share of a model, found through `ShareFileService::findValidLinkShare` and memoised per request, with unknown tokens throttled. It implements `IPublicReferenceProvider`: share links resolve publicly unless password-protected; viewer links do not.

**Tech Stack:** PHP 8.1+, Nextcloud OCP 31–35, PHPUnit (unit and HTTP).

**Spec:** `docs/superpowers/specs/2026-12-06-share-link-cards-design.md`

## Global Constraints

- Nothing about a password-protected share reaches anyone who is not signed in.
- A share link that is not a model's is never claimed.
- An unknown token is a throttled attempt (action `threedviewerShareLinkCard`).
- psalm, php-cs, phpunit unit and HTTP green.

## Review Focus

- A card cached for one reader served to another: key per reader, language, password, download flag. → Task 1 tests.
- A token lookup used as an oracle without throttling. → Task 1 test.
- `getCachePrefix` for a share whose lookup fails returning a prefix a stale card lives under. → Task 1 test (prefix '').
- Core asking `matchReference` several times: one lookup. → Task 1 test.
- A share to a model whose owner moved it, or a share of a folder named like a model (`a.stl/`). → Task 1 test (folder).

### Task 1: Provider

**Files:** Modify `lib/Reference/ModelReferenceProvider.php`, `tests/unit/Reference/ModelReferenceProviderTest.php`.

**Interfaces:** Constructor gains `ShareFileService $shares`, `IShareManager $shareManager`, `IThrottler $throttler`, `IRequest $request` (DI). Adds `resolveReferencePublic(string, string): ?IReference`, `getCacheKeyPublic(string, string): ?string`.

- [ ] Unit tests (spec's list). Run → fail. Implement. Run → pass. Psalm, cs.

### Task 2: Real server

**Files:** Modify `tests/http/ReferenceHttpTest.php`.

- [ ] HTTP tests (spec's list); they run in CI's integration jobs.

### Task 3: Docs

- [ ] TECHNICAL link previews section, the link-previews spec's follow-up, CHANGELOG [Unreleased], README if it lists link previews.
