# E57 spherical scans

## Why

Terrestrial laser scanners (Leica, FARO, Trimble) often export E57 scans in spherical coordinates: a range, an azimuth and an elevation per point, measured from the scanner. The E57 reader reads only Cartesian scans and refuses a spherical one with "spherical E57 scans aren't supported yet", so such a file doesn't open at all, and gets no thumbnail.

## Goals

- A scan whose prototype has `sphericalRange`, `sphericalAzimuth` and `sphericalElevation` and no Cartesian x, y and z opens. Each point is converted to the scanner's own x, y and z as ASTM E2807 defines (x = r cos(elevation) cos(azimuth), y = r cos(elevation) sin(azimuth), z = r sin(elevation)) and then placed by the scan's pose, as Cartesian points are.
- `sphericalInvalidState` other than 0 leaves a point out: 1 is a direction with no range, 2 is no measurement. This matches how `cartesianInvalidState` is treated.
- A file whose scans mix the two kinds opens, each scan read in its own kind.
- A scan with both kinds is read as Cartesian, since that needs no conversion.

## Non-goals

- Drawing direction-only points (no range) in any way.
- Grid-organised scans (`rowIndex`, `columnIndex`) are read as plain points, as they are now.
- Spherical bounds, used only to read faster.

## Anti-goals

- A point out of place by a mix-up of angle conventions. Azimuth is measured from +x towards +y, and elevation from the xy-plane towards +z, in radians.
- A new message to translate: a scan with neither kind keeps "a scan has no x, y and z".

## Approach

There is only one sensible way. `read()` takes each scan's kind from its field names, and `readScan()` takes the three position fields and the invalid-state field of that kind, converting spherical values before `place()`. Everything else is shared: packets, bit unpacking, colours, intensity, budget and progress. Converting in a worker or keeping the angles would change nothing a user sees.

## Testing

- The real `tiny_spherical.e57` (e57 crate): 360 records, the even ones valid and the odd ones direction-only (the crate's own test). The result is 180 points; the first is at range 1, azimuth 0, elevation 0, which is (1, 0, 0); every point is 1 from the scanner.
- Written scans (`e57Writer`) with known values: azimuth 90° goes to +y, elevation 90° to +z, a negative elevation goes below, and a pose moves and turns them.
- A file with a Cartesian and a spherical scan has the points of both.
- The point-cloud Playwright test opens the spherical fixture where before it showed the refusal.

## After review

A fresh review found no critical or important fault: the conversion and the pose match ASTM E2807 and the e57 crate. These were fixed:

- **Budget.** The sink thinned by the record count, so records with no position (direction only, often half of a terrestrial scan) took a share of the budget: `tiny_spherical.e57` at a budget of 180 kept 90 of its 180 points and said it was thinned. When a scan has an invalid-state field, the record count is now only an upper bound (`PointSink`'s `atMost`): no more is allocated, and the sink's reservoir fills the budget from the points that come. This also fixes Cartesian scans with invalid points.
- **Dead reason.** "spherical E57 scans aren't supported yet" is no longer listed for translation.
- **Tests.** The real-scan test checks the second point's position, and the mixed-file test uses an angle that only a conversion gets right.

Left as it is: a scan holding both kinds, with an invalid Cartesian value but a valid spherical one, leaves the point out; the crate would place it from the spherical value. No exporter is known to write such files.
