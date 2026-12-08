# Polish of unreleased Parts features, three — design

Date: 2026-12-07. Status: decided (autopilot; every call below is the builder's own).

## Why

The reviews of IFC materials (#359), IFC units (#361) and IFC classifications (#362)
deferred four minor findings. Each makes a reader see less than the file says, or miss an
element in the filter. They are fixed before these features reach a release.

## Decisions

- **The filter and dashes:**
  - The rows show en dashes: "Ss_25_10_30 – Wall systems", "1 – 10 mm". A reader types a
    hyphen.
  - `searchable` keeps the text shown. The text it matches has each of these as a hyphen
    (`partsTree.matchable`):
    - each dash, U+2010–U+2015;
    - the minus sign, U+2212;
    - the small and full-width hyphen-minus, U+FE58, U+FE63 and U+FF0D.
  - The query is changed the same way, and so are the names the name search matches, so
    a name and a property agree.
- **A list of numbers:**
  - It takes its unit once, after the last number: "1, 2 mm".
  - The unit is that of its first number: the list's own `Unit`, or the file's unit for
    its kind.
  - A list with anything but numbers in it, or with numbers of different measures, stays
    bare.
  - An enumerated value takes its enumeration's `Unit` (`EnumerationReference`), or the
    file's unit for its kind.
- **A tapered member** (`IfcMaterialProfileSetUsageTapering`):
  - Its profiles at its start (`ForProfileSet`) and at its end (`ForProfileEndSet`) are
    listed, named "… at the start" and "… at the end".
  - When both ends give the same rows, they are listed once, with no suffix.
- **A classification reference with neither code nor title** shows its `Location` (a URL,
  or in IFC2X3 any label, such as a file name) under its system, rather than nothing. It
  does not stand for the type's code in that system, so the type's code still shows.
- **Names in rows made from a template** ("… at the start") are not escaped by `t()`: Vue
  escapes what it draws.
- **Not changed:** the each-part export's bar, which ends where the set does, not at 100 %.
  The overlay closes as the last file is handed over, so the bar is never seen standing
  short.
