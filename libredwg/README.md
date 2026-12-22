# LibreDWG, as the app ships it

What reads `.dwg` files (`src/drawings/libredwg.js`): it turns a DWG into DXF, which the app then draws as it draws any DXF.

| File | What it is | Version | Licence |
|---|---|---|---|
| `libredwg-web.wasm` | [LibreDWG](https://www.gnu.org/software/libredwg/) compiled to WebAssembly by [@mlightcad/libredwg-web](https://github.com/mlightcad/libredwg-web), copied out of `node_modules` by `scripts/copy-decoders.mjs` when the app is built | 0.9.16 | GPL-3.0 (`COPYING`) |

The package's JavaScript glue (`wasm/libredwg-web.js`) is bundled into the viewer's code, not copied here. As it is bundled, `scripts/libredwg-no-eval.mjs` replaces the places where it compiles code from text, which Nextcloud's Content Security Policy forbids; nothing else in it is changed. In the WASM, `scripts/libredwg-memory.mjs` changes the memory it starts with from 1 GB to 16 MB, three bytes of the memory section; it still grows to 4 GB as a drawing needs. Nothing else in it is changed.

The source is at <https://github.com/mlightcad/libredwg-web> (tag `v0.9.16`), which builds LibreDWG from <https://github.com/LibreDWG/libredwg>. `COPYING` is that repository's licence text.

SHA-256 of the files as the npm package has them, before either change (`sha512-GUeepJY4chWd9t/PRF/uMUK5R0Y5TEpF1/m3H31PMTbv5hJ1fLGVw1So95qKUgQseYHElahf1sgr3LMBDI3/qQ==`):

```
fb3e5f85df09ee219137413eef0bc2be27b68b32718fbd7cc02422eb0f635577  wasm/libredwg-web.wasm
d8149b65fd46a9d453323efe4c8df31423f0cbfe0aa34c80518d369213396545  wasm/libredwg-web.js
```

## Updating LibreDWG

1. Set the new version in `package.json` and regenerate the lockfile.
2. Run `npx jest tests/unit/drawings/dwg.test.js`. It converts LibreDWG's sample drawings with the new build as the app ships it, with code from text forbidden, and fails if either rewrite no longer applies.
3. Update this file.
