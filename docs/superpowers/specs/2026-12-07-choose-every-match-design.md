# Choose every match of the Parts filter — design

Date: 2026-12-07. Status: decided (autopilot; every call below is the builder's own).

## Why

The Parts filter lists at most 300 matches, so a long list stays quick to draw and the
search stops early. Select all (Ctrl+A, or the button while choosing by touch) chose the
rows listed. So when a filter matched more than 300 parts, Select all chose only the first
300, and Hide, Isolate, Zoom and Export acted on only those. Nothing said the rest were
left out. For example: filter an IFC model by "Supply Air", press Ctrl+A and Isolate, and
a duct run of 2000 elements is shown as 300.

## Goals

- While a filter has more matches than it lists, Select all chooses every match, the ones
  not listed too. The panel then reads "2000 parts chosen", and the buttons act on all of
  them.

## Non-goals

- Listing more than 300 rows. A row is a DOM element, and the limit keeps the list quick.
- Counting every match as the user types. The count still reads "The first 300 matches".
- Matching rules: whole words, wildcards, or a choice of property.

## Anti-goals

- A filter that becomes slower to type. A search for "a" on a model of 100,000 parts stops
  after 300 names, in well under a millisecond. Searching for every match walks the whole
  tree and every part's properties, which takes 30–90 ms on a desktop and several times
  that on a phone. That walk happens only when Select all is pressed.

## Decisions

- **Search:** the list's search is unchanged: at most `SEARCH_LIMIT` matches, names first,
  stopped early.
- **Select all:** while a filter is typed and its search stopped at the limit, Select all
  searches again without a limit and chooses every match, in the search's order (names,
  then properties). The first is the Shift anchor. When the search did not stop, Select
  all chooses the matches listed. Without a filter, it chooses the rows that are open, as
  before.
- **Shift after taking one out:** taking a row out (Ctrl-click) makes the anchor the last
  row still chosen that is listed. Shift runs through the rows listed, and a chosen part
  past the list would otherwise make a Shift-click choose just one part.
- **View link:** unchanged. A choice too large for a link (`MAX_LINKED_CHOSEN`) is left out
  of the link, and the rest of the view is kept.
