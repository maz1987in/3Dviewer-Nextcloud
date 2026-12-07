# Translate the progress, export and toast texts written as bare strings

## Why

Since the browser bundles (`l10n/<lang>.js`) ship, the viewer shows in the user's language. The
texts written as bare strings stay in English among translated ones: the loading progress
("Downloading model...", "Parsing model..."), which shows on every open; the stage of every
export ("Exporting to GLB...", "Export complete!"); and some toasts (screenshot, cache, slicer).

## Goals

- Every progress message, export stage, toast title and toast message in `src/` that is a
  literal goes through `t('threedviewer', …)`, so `npm run i18n:sync` gives it to translators.
- Variable parts become placeholders: `Failed to send to slicer: {error}`.
- New texts end in "…", as `@nextcloud/l10n-enforce-ellipsis` asks, so lint stays at 2659.
- A test reads `src/` and fails on a literal in those places, so a new one cannot slip in.

## Non-goals

- Error messages thrown by loaders (`new Error('No geometry found in the USD file')`, 152 of
  them). Some reach the user, but whether each does is a separate audit.
- Strings already translated with "..." keep their keys; renaming them would throw away
  translations.

## Approaches

1. **Translate where set** (chosen): import `translate as t` in each composable and call it
   where the text is written. The extractor sees literals, and the text is translated in the
   language the page has as it is set.
2. Translate where shown (`{{ t('threedviewer', progress.message) }}`): one change per
   display, but the extractor cannot see a variable, so translators would never get the texts.
3. Keys instead of texts (`stage: 'export-done'`) mapped to translations in the component:
   the extractor sees them, but every producer and consumer changes shape, for no gain over 1.

## Left to the builder

The exact English of each text, keeping its meaning; "Complete" stays "Complete".
