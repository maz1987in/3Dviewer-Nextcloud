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
  - `searchable` keeps the text shown, and the text it matches has each dash
    (U+2010–U+2015) and the minus sign (U+2212) as a hyphen. The query is changed the
    same way.
  - Names are matched as before.
- **A list of numbers:**
  - It takes its unit once, after the last number: "1, 2 mm".
  - The unit is that of its first number: the list's own `Unit`, or the file's unit for
    its kind.
  - A list with anything but numbers in it stays bare.
- **A tapered member** (`IfcMaterialProfileSetUsageTapering`):
  - Its profiles at its start (`ForProfileSet`) and at its end (`ForProfileEndSet`) are
    listed, named "… at the start" and "… at the end".
  - When both ends give the same rows, they are listed once, with no suffix.
- **A classification reference with neither code nor title** shows its `Location`, under
  its system, rather than nothing.
- **Not changed:** the each-part export's bar, which ends where the set does, not at 100 %.
  The overlay closes as the last file is handed over, so the bar is never seen standing
  short.
