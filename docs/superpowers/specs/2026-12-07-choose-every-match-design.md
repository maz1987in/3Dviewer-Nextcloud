# Choose every match of the Parts filter — design

Date: 2026-12-07. Status: decided (autopilot; every call below is the builder's own).

## Why

The Parts filter lists at most 300 matches, so a long list stays quick to draw. Select all
(Ctrl+A, or the button while choosing by touch) chooses the rows listed. So when a filter
matches more than 300 parts, Select all chooses only the first 300, and Hide, Isolate, Zoom
and Export then act on only those 300. Nothing says that the rest were left out. For
example: filter an IFC model by "Supply Air", press Ctrl+A and Isolate, and a duct run of
2,000 elements is shown as 300. The count reads "The first 300 matches" and does not say
how many there are.

## Goals

- While a filter matches more parts than are listed, Select all chooses every match, the
  rows not listed too. The panel then reads "2,000 parts chosen", and the buttons act on
  all of them.
- The count says how many parts match and how many are listed, for example "2,000 matches,
  the first 300 listed".

## Non-goals

- Listing more than 300 rows. A row is a DOM element, and the limit is what keeps the list
  quick.
- Matching rules: whole words, wildcards, or a choice of property.
- Shift+click and Shift+arrow. They run through the rows listed, as the user sees them.

## Anti-goals

- A filter that becomes slower to type. The search already walks the whole tree whenever
  fewer than 300 parts match, so counting every match costs at most that walk. The
  filter's debounce for slow models (`SLOW_SEARCH_MS`) still applies.

## Decisions

- **Search:** `usePartsTree` searches without a limit, and lists the first `SEARCH_LIMIT`
  matches in the order the search returns them (by name first, then by property).
  `searchParts` and `model.search` keep their limit parameter for other callers.
- **Summary:** `matches` is how many parts match. `listed` is how many rows are shown.
  `truncated` is true when `matches` is greater than `listed`.
- **Rows:** a row's `setSize` is the number of rows listed, the set a screen reader can
  reach.
- **Select all:** while a filter is typed, it chooses every match, in the search's order.
  The first is the anchor for a Shift choice. Without a filter it chooses the rows that
  are open, as before.
- **Count text:** when truncated, it reads "{matches} matches, the first {listed} listed",
  through `n()` so the plural form is translated.
- **View link:** unchanged. A choice too large for a link (`MAX_LINKED_CHOSEN`) is left out
  of the link, and the rest of the view is kept.
