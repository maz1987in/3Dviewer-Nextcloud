# Testing Guide

This guide covers all testing aspects of the 3D Viewer for Nextcloud application, including unit tests, integration tests, end-to-end tests, and bundle size monitoring.

## Table of Contents

- [Overview](#overview)
- [Test Types](#test-types)
- [Running Tests](#running-tests)
- [Bundle Size Monitoring](#bundle-size-monitoring)
- [Writing Tests](#writing-tests)
- [Test Checklist](#test-checklist)

## Overview

The 3D Viewer uses a comprehensive testing strategy covering:

- **PHP Unit Tests** - Backend controllers and services
- **JavaScript Tests** - Frontend components and utilities (Jest)
- **End-to-End Tests** - User flows with Playwright
- **Real-Nextcloud Browser Tests** - The built app in `custom_apps/` of a real server, with its Content-Security-Policy
- **Smoke Tests** - Critical functionality verification
- **Bundle Size Monitoring** - Performance budget enforcement

## Test Types

### PHP Unit Tests

Run backend unit tests for controllers and services:

```bash
# Run all PHP tests
composer test:unit

# Run with coverage
composer test:coverage

# Run specific test file
./vendor/bin/phpunit tests/unit/Controller/FileControllerTest.php
```

**Test Coverage:**
- Controllers: `FileController`, `ApiController`, `PublicFileController`, `SettingsController`, `SlicerController`
- Services: `FileService`, `ShareFileService`, `ModelFileSupport`
- Response builders and validators

### JavaScript Tests

Run frontend tests with Jest (configured in `package.json`):

```bash
# Run all JS tests
npm test

# Run with watch mode
npm run test:watch

# Run with coverage
npm run test:coverage
```

> **Note**: Jest configuration is defined in `package.json` under the `"jest"` key, using `@vue/vue2-jest` for Vue component testing.

**Test Coverage:**
- Components: Vue components (`ThreeViewer`, `PersonalSettings`, `SlicerModal`) and utilities
- Composables: `useScene`, `useCamera`, `useModelLoading`, etc.
- Loaders: Format-specific loader modules
- Utilities: Helper functions and validators

**Test Files Location:**
- JavaScript tests can be placed alongside source files with `.spec.js` or `.test.js` extensions
- Integration tests in `tests/` directory

### End-to-End Tests (Playwright)

Run browser-based integration tests:

```bash
# Run all e2e tests
npm run test:e2e

# Run with browser UI
npm run test:e2e:headed

# View test report
npm run test:e2e:report

# Debug specific test
npx playwright test --debug tests/playwright/viewer-smoke.spec.js
```

**Current E2E Coverage:**
- Viewer smoke test (component mounting, canvas rendering)
- OBJ+MTL loading test
- DRACO compressed glTF test
- Abort loading test

### Manual Checks

Some things no automated test here can see:

- **Windows High Contrast themes.** `tests/playwright/a11y-forced-colors.spec.ts` emulates `forced-colors: active`, but Playwright uses a neutral palette. How the real Windows themes map `Canvas`, `CanvasText` and `Highlight`, and any problem that shows only with GPU compositing, needs a walkthrough on a Windows machine with a High Contrast theme switched on.

### Smoke Tests

Minimal Playwright tests ensuring critical functionality:

```bash
npm run test:smoke
```

**Smoke Test Coverage:**
- Mount test: Verifies viewer root + WebGL canvas appears
- DRACO compressed glTF test: Exercises conditional decoder wiring
- Abort test: Deterministic slow stream + cancel mid-download

**Current Test Fixtures** (in `tests/fixtures/`):
- `triangle.obj`, `triangle.mtl` - OBJ with materials
- `triangle.glb`, `triangle.gltf` - glTF formats
- `triangle.stl`, `triangle.ply` - Mesh formats
- `triangle-draco.gltf` - Compressed glTF
- `triangle.fbx`, `triangle.3ds`, `triangle.3mf` - Additional formats
- Info files (`.info.txt`) - Metadata about test models

**Adding New Smoke Tests:**

1. Place fixtures under `tests/fixtures/` (keep each <10 KB)
2. Add spec in `tests/smoke/` (TypeScript or JS)
3. Assert emitted DOM events (`threedviewer:model-loaded`, etc.)
4. Use internal static server for throttling if needed

### Real-Nextcloud browser tests

The Playwright and smoke suites above serve the built bundle from a static stand-in page with a
fake `OCA`. They cannot see a Content-Security-Policy, and they cannot see where the app is
installed, which is how four bugs reached users: STEP needing CSP `unsafe-eval` (#169), the WASM
URLs hard-coded to `/apps/threedviewer/` on an App Store install (#188), rhino3dm's
`new Function` blocked by the CSP (#204), and the navigation icon 404ing on `custom_apps` (#211).

`tests/e2e-nextcloud/` runs a browser against a real Nextcloud server with the app installed in
`custom_apps/threedviewer`, built from the branch and packed by `scripts/package-app.sh`, as `release.yml` packs it. It has
its own config (`tests/e2e-nextcloud/playwright.config.ts`); the root config ignores the directory.

What it does:

- Uploads `triangle.stl`, `cube.step` and `shapes.3dm` over WebDAV and makes public links to the
  STL and the STEP file.
- Opens each model from the Files app and on the app's own page (`/apps/threedviewer/f/{id}`), and
  opens the STL and STEP file through a public link with no session. A model counts as loaded when
  the viewer says so and its model-info panel reports faces.
- Fails any test on a Content-Security-Policy violation (a `securitypolicyviolation` event, or a
  console message about the policy, including a worker's) and on any 404 or failed request for a
  file under `/custom_apps/threedviewer/` or `/apps/threedviewer/`.
- Checks that the STEP and 3DM tests fetched their decoder from `/custom_apps/threedviewer/occt/`
  and `/custom_apps/threedviewer/rhino3dm/`, and that the navigation icon is served.
- Shares a fresh model with a second account (`E2E_EDITOR`), which adds two notes to it through the
  notes API. The owner must then have one notification counting both, with no note text in it, two
  entries under the Activity app's "3D Viewer" filter, and a line in the bell that opens the model on
  the app's own page with the newer note in focus.
- Note review (`note-review.spec.ts`): the editor mentions the owner in a reply, and the owner gets
  the mention in the bell (no note text in it), opens the note from it with its thread, resolves it in the
  browser and answers it with a mention picked from the list; the editor is then told, the stream under
  the "3D Viewer" filter shows the resolve and both replies, and the server holds the note resolved by the
  owner. A second test checks that a mention replaces the "added a note" notification instead of adding
  to it, that someone who cannot open a model is neither notified nor offered, and that a public link
  shows state and replies with no name or account id in the response.

CI runs it as `.github/workflows/test-e2e-nextcloud.yml`: for each Nextcloud
version `info.xml` supports, on its newest PHP, it checks out `nextcloud/server`, adds the Viewer, Notifications and Activity apps (separate
repositories, bundled with releases), installs on SQLite with `custom_apps/` as the writable apps root, serves with
`php -S`, and uploads Playwright's report and the server logs as an artifact when a test fails.

To run it yourself, install the app into a Nextcloud's `custom_apps/` (copy a built package, never
bind-mount the working tree into a `nextcloud` image), create a user and a second one for the notes spec (`E2E_EDITOR`, `E2E_EDITOR_PASSWORD`, with the
display name `E2E Editor`), enable Notifications and Activity, and point the suite at it:

```bash
npm run build
# ... package the app into <server>/custom_apps/threedviewer, enable it, add the user ...
E2E_BASE_URL=http://localhost:8080 E2E_USER=e2e-user E2E_PASSWORD='...' npm run test:e2e:nextcloud
```

Pages are addressed through `index.php`, because `php -S` applies no `.htaccess`. The
`firstrunwizard` app puts a dialog over the Files app and must be disabled on a server that has it
(a server built from a git checkout does not).

The test user has "Create thumbnails while browsing Files" switched off
(`occ user:setting <user> threedviewer user_preferences '{"thumbnails":{"background":false}}'`):
the Files page otherwise renders every model's thumbnail in WebGL, and on a software renderer that
stalled the first model a test opened.

Tracing is limited to the network log, console and actions on purpose: DOM snapshots and the
screencast read the WebGL canvas back, which stalls the software renderer for a minute.

## Bundle Size Monitoring

The viewer enforces bundle size budgets to maintain performance.

### Current Thresholds

| Bundle Pattern | Raw (bytes) | Gzip (bytes) |
|----------------|------------:|-------------:|
| `threedviewer-main.mjs` | 950,000 | 260,000 |
| `gltf-*.chunk.mjs` | 120,000 | 40,000 |
| `FBXLoader-*.chunk.mjs` | 120,000 | 50,000 |

### Running Size Checks

```bash
# Automatic check after build
npm run build
# Runs postbuild hook which includes size check

# Manual check
npm run size:check
```

### Environment Variables

| Variable | Effect |
|----------|--------|
| `SKIP_SIZE_CHECK=1` | Bypass size check (avoid in CI) |
| `SIZE_CHECK_SOFT=1` | Exit 0 but print failures (exploratory) |

### When a Bundle Exceeds Limits

1. **Confirm** the diff meaningfully justifies added bytes
2. **Update thresholds** in `scripts/check-bundle-size.mjs` with modest headroom
3. **Add CHANGELOG entry** explaining the increase
4. **Consider alternatives first:**
   - Further code-splitting
   - Conditional dynamic imports
   - Removing unused exports
   - Replacing heavy utilities

### Size Check Script

The script evaluates specific bundle targets and fails in CI if thresholds are exceeded.

**Location:** `scripts/check-bundle-size.mjs`

## Running Tests

### Complete Test Suite

Run all tests (PHP + JS + build + smoke):

```bash
# Using Makefile
make test

# Or manually
composer test:unit
npm test
npm run build
npm run test:smoke
```

### Continuous Integration

The complete CI pipeline:

```bash
make ci
```

This runs:
1. PHP linting and static analysis (Psalm)
2. JavaScript linting (ESLint)
3. PHP unit tests
4. JavaScript tests
5. Build verification
6. Bundle size check
7. Smoke tests

### Pre-Commit Checks

Before committing code:

```bash
# Check code quality
make lint

# Auto-fix issues
make lint-fix

# Run tests
make test
```

## Writing Tests

### PHP Test Example

```php
<?php

declare(strict_types=1);

namespace OCA\ThreeDViewer\Tests\Unit\Service;

use OCA\ThreeDViewer\Service\ModelFileService;
use PHPUnit\Framework\TestCase;

class ModelFileServiceTest extends TestCase
{
    private ModelFileService $service;

    protected function setUp(): void
    {
        $this->service = new ModelFileService();
    }

    public function testIsSupportedExtension(): void
    {
        $this->assertTrue($this->service->isSupportedExtension('glb'));
        $this->assertTrue($this->service->isSupportedExtension('gltf'));
        $this->assertFalse($this->service->isSupportedExtension('txt'));
    }
}
```

### JavaScript Test Example

```javascript
import { ModelLoader } from '../src/loaders/ModelLoader';

describe('ModelLoader', () => {
    let loader;

    beforeEach(() => {
        loader = new ModelLoader();
    });

    test('should load model successfully', async () => {
        const mockModel = { scenes: [], animations: [] };
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve(mockModel)
        });

        const result = await loader.loadModel('test.glb');
        expect(result).toEqual(mockModel);
    });

    test('should handle loading errors', async () => {
        global.fetch = jest.fn().mockResolvedValue({
            ok: false,
            statusText: 'Not Found'
        });

        await expect(loader.loadModel('invalid.glb'))
            .rejects.toThrow('Failed to load model');
    });
});
```

### Playwright Test Example

```javascript
import { test, expect } from '@playwright/test';

test('viewer loads and displays canvas', async ({ page }) => {
    await page.goto('/apps/threedviewer/123');
    
    // Wait for viewer to mount
    await page.waitForSelector('#threedviewer');
    
    // Check for canvas element
    const canvas = await page.locator('canvas');
    await expect(canvas).toBeVisible();
    
    // Verify WebGL context
    const hasWebGL = await page.evaluate(() => {
        const canvas = document.querySelector('canvas');
        return !!canvas.getContext('webgl2');
    });
    expect(hasWebGL).toBe(true);
});
```

## Test Checklist

### Pre-Refactoring Tests

#### Core Functionality
- [ ] **Model Loading**
  - [ ] GLB files load correctly
  - [ ] GLTF files load correctly
  - [ ] OBJ files load correctly (with and without MTL)
  - [ ] STL files load correctly
  - [ ] PLY files load correctly
  - [ ] FBX files load correctly
  - [ ] 3MF files load correctly
  - [ ] 3DS files load correctly
  - [ ] DAE files load correctly
  - [ ] X3D files load correctly
  - [ ] VRML files load correctly

- [ ] **3D Camera Controller**
  - [ ] Circular controller appears when enabled
  - [ ] Drag rotation works correctly
  - [ ] Zoom control functions properly
  - [ ] Directional arrows snap to views
  - [ ] Controller position persists across sessions
  - [ ] Controller visibility toggle works
  - [ ] Smooth animations between views
  - [ ] Mobile touch interactions work

- [ ] **Face Labels**
  - [ ] Labels appear on model faces when enabled
  - [ ] Labels show correct orientation (TOP, BOTTOM, FRONT, BACK, LEFT, RIGHT)
  - [ ] Labels toggle on/off correctly
  - [ ] Labels update when model changes
  - [ ] Labels are styled correctly (background, border, text)
  - [ ] Labels render with CSS2D for crisp display

- [ ] **Export Functionality**
  - [ ] GLB export works correctly
  - [ ] STL export works correctly
  - [ ] OBJ export works correctly
  - [ ] Export progress is tracked
  - [ ] Export errors are handled gracefully
  - [ ] Materials are preserved in exports
  - [ ] File downloads automatically

- [ ] **Camera Projection Toggle**
  - [ ] Perspective mode works correctly
  - [ ] Orthographic mode works correctly
  - [ ] Toggle between modes functions
  - [ ] Camera controls work in both modes
  - [ ] View fitting works in both modes

- [ ] **Progressive Texture Loading**
  - [ ] Geometry loads before textures
  - [ ] Textures load progressively in background
  - [ ] Progress tracking works correctly
  - [ ] Failed texture loads are handled gracefully
  - [ ] Batch loading is efficient

- [ ] **Dependency Caching**
  - [ ] MTL files are cached correctly
  - [ ] Texture files are cached correctly
  - [ ] Cache invalidation works on file changes
  - [ ] Cache size limits are respected
  - [ ] Expired cache entries are cleaned up
  - [ ] Cache improves loading performance

- [ ] **Error Handling**
  - [ ] Unsupported file types show appropriate error
  - [ ] Corrupted files show appropriate error
  - [ ] Network errors are handled gracefully
  - [ ] Large files show appropriate warnings
  - [ ] Memory errors are handled gracefully

- [ ] **UI Functionality**
  - [ ] Grid toggle works
  - [ ] Axes toggle works
  - [ ] Wireframe toggle works
  - [ ] Background color changes work
  - [ ] Camera controls work (rotate, zoom, pan)
  - [ ] Reset view works
  - [ ] Fit to view works
  - [ ] Auto-rotate works

- [ ] **Comparison Mode**
  - [ ] Toggle comparison mode works
  - [ ] Load comparison model works
  - [ ] Toggle original/comparison models works
  - [ ] Fit both models works

- [ ] **Mobile Support**
  - [ ] Touch gestures work (rotate, zoom, pan)
  - [ ] Pinch to zoom works
  - [ ] Double tap to reset works
  - [ ] Mobile UI elements display correctly

### Post-Refactoring Tests

#### Phase 1: Core Infrastructure
- [ ] Material creation utilities work correctly
- [ ] Bounding box calculation is accurate
- [ ] Error handling is consistent across components
- [ ] Validation functions reject invalid inputs

#### Phase 2: Loader System
- [ ] BaseLoader validates inputs correctly
- [ ] Format-specific loaders extend BaseLoader
- [ ] Dynamic imports work for all formats
- [ ] Error messages are user-friendly

#### Phase 3: Backend
- [ ] ResponseBuilder creates correct responses
- [ ] BaseController validation works
- [ ] File streaming has proper headers
- [ ] Permission checks are enforced

### Integration Tests

#### End-to-End Functionality
- [ ] Complete model loading flow works
- [ ] Comparison mode flow works
- [ ] Error recovery flow works
- [ ] Performance is acceptable

#### Performance Tests
- [ ] Small files load quickly (< 1 second)
- [ ] Medium files load reasonably (< 5 seconds)
- [ ] Large files show progress indication
- [ ] Frame rate is stable (30+ FPS)
- [ ] No memory leaks during extended use

#### Browser Compatibility
- [ ] **Desktop:** Chrome, Firefox, Safari, Edge (latest)
- [ ] **Mobile:** Chrome Mobile, Safari Mobile, Firefox Mobile

#### Security Tests
- [ ] Unauthorized users cannot access files
- [ ] File permissions are respected
- [ ] Path traversal is prevented
- [ ] Input validation works
- [ ] Error messages don't leak information

### Regression Tests

#### Critical Functionality
- [ ] All supported formats still work
- [ ] Error handling still works
- [ ] Performance is not degraded
- [ ] UI functionality intact
- [ ] Mobile support works

#### Performance Regression
- [ ] No significant slowdown in model loading
- [ ] No significant increase in memory usage
- [ ] No significant increase in bundle size
- [ ] No drop in frame rate

### Test Coverage Goals

- [ ] Unit test coverage > 80%
- [ ] Integration test coverage > 70%
- [ ] Critical path coverage > 90%
- [ ] Error path coverage > 60%

### Success Criteria

#### Functional Requirements
- [ ] All existing functionality works
- [ ] New functionality works correctly
- [ ] Error handling is improved
- [ ] Performance is maintained or improved

#### Non-Functional Requirements
- [ ] Code is more maintainable
- [ ] Code duplication is reduced by 70%
- [ ] Error handling is consistent
- [ ] Performance is acceptable

#### Quality Requirements
- [ ] Code follows best practices
- [ ] Documentation is complete
- [ ] Tests are comprehensive
- [ ] Security is maintained

## Multi-File Dependency Matching Tests

The viewer loads models with external dependencies (MTL files, textures, BIN buffers). Matching requested filenames to available files uses a multi-strategy fallback chain implemented in `src/loaders/matchHelpers.js`.

Run with `npm run test:match` (48 test cases).

### Texture Matching Strategies

| # | Strategy | Example: requested → matched |
|---|----------|------------------------------|
| 1 | Exact match (case-insensitive) | `Diffuse.JPG` → `diffuse.jpg` |
| 2 | Space/underscore normalization | `wolf eyes.jpg` → `wolf_eyes.jpg` |
| 3 | Prefix removal | `Wolf_Eyes.jpg` → `model_Eyes.jpg` |
| 4 | Plural normalization | `eye_2.jpg` → `eyes_2.jpg` |
| 5 | Partial substring (length-bounded) | `wolf_body_d.jpg` → `wolf_body.jpg` |
| 6 | Color/body semantic mapping | `wolf_col.jpg` → `wolf_body.jpg` |

### File (MTL) Matching Strategies

| # | Strategy | Example: requested → matched |
|---|----------|------------------------------|
| 1 | Exact match (case-insensitive) | `Model.MTL` → `model.mtl` |
| 2 | Flexible substring (50% tolerance) | `wolf_done_obj.mtl` → `wolf_obj.mtl` |
| 3 | Common word removal (`_done`, `_final`, `_v2`) | `cube_final.mtl` → `cube.mtl` |

### Edge Case Test Fixtures

| Fixture | Format | Tests |
|---------|--------|-------|
| `triangle.obj` + `triangle.mtl` | OBJ+MTL | Standard multi-file loading |
| `triangle.gltf` | GLTF | Single-file JSON glTF |
| `triangle.stl` | STL | Single-file binary |
| `triangle.ply` | PLY | Single-file point cloud |
| `triangle-draco.gltf` | GLTF+Draco | Compressed geometry |
| `mixed-case.OBJ` + `mixed-case.mtl` | OBJ | Mixed-case extension handling |
| `no-mtl.obj` | OBJ | Missing MTL graceful degradation |
| `orphan-texture.obj` + `.mtl` | OBJ+MTL | MTL references missing texture |

---

For more information, see:
- [Technical Documentation](TECHNICAL.md) - Architecture and implementation
- [Implementation Guide](IMPLEMENTATION.md) - Development lessons learned
- [Troubleshooting Guide](TROUBLESHOOTING.md) - Common issues and solutions

