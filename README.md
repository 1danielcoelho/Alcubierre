# Alcubierre drive

Ride a warp drive down a street where light is slow, or watch it leave, pass by and arrive. You can walk on and off whenever you like, also on the way. See [PLAN.md](PLAN.md) for the physics and how it works.

- Run: `npm start`, then open <http://localhost:8000>. There is no build step and nothing to install.
- Test: `npm test`
- Compare the shader with an independent calculation and measure the speed: `npm run check` (needs Chrome and a GPU). Add `accuracy` or `speed` for only one of them.
- Take pictures of many situations: `node test/check/shoot.js [parts of names]`
- Deploy: push to `main`. The workflow publishes to <https://1danielcoelho.github.io/Alcubierre/>.

`src/spectra-data.js` is generated from public measurements by `tools/make-spectra.py`, which lists the sources.

MIT licensed, see [LICENSE](LICENSE).

`vendor/three.min.js` is three.js 0.188.0 ([its license](vendor/three.LICENSE.txt)), made from the npm package with
`bun build build/three.module.js --minify --outfile three.min.js`.
