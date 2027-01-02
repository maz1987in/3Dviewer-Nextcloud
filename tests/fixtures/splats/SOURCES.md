# Splat fixtures

Every file here is written by `scripts/make-splat-fixtures.mjs` (with
`scripts/splatFixtureWriters.mjs`); run it to make them again. Nothing is downloaded.

Each holds the same grid of 1,000 splats: 10 × 10 × 10, 2 m wide (x), 1 m tall (y) and
0.5 m deep (z), the first at (−1, 0, −0.25). Each splat is coloured by where it is, with
opacity 0.9, size 0.02 m and no rotation.

| File | Layout | Reference |
|---|---|---|
| `grid.splat` | 32 bytes a splat: position, scale, RGBA, rotation | [antimatter15/splat](https://github.com/antimatter15/splat) (MIT) |
| `grid.ply` | Binary little-endian 3D Gaussian Splatting PLY, spherical-harmonic degree 0 | [graphdeco-inria/gaussian-splatting](https://github.com/graphdeco-inria/gaussian-splatting) |
| `grid-sh3.ply` | The same, with the 45 degree-3 coefficients (all zero) | as above |
| `grid.spz` | SPZ version 2, degree 0, 12 fractional bits, gzipped | [nianticlabs/spz](https://github.com/nianticlabs/spz) (MIT) |
| `grid.ksplat` | KSPLAT version 0.1, one section, compression level 0, spherical-harmonic degree 0 | [mkkellogg/GaussianSplats3D](https://github.com/mkkellogg/GaussianSplats3D) (MIT) |
| `grid.sog` | SOG version 2, bundled: a zip of `meta.json` and lossless WebP pictures, degree 0 | [PlayCanvas's SOG format](https://developer.playcanvas.com/user-manual/gaussian-splatting/formats/sog/) |
| `grid-v3.sog` | The same in SOG version 3, which keeps rotation and opacity another way, each splat turned 100° about (0.48, −0.6, 0.64) | as above |
