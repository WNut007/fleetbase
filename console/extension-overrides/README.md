# Extension overrides

At build time `lib/fleetbase-extensions-generator` copies each installed extension's
`addon/extension.js` into `app/extensions/<mount>.js`. When a file named after the package
(without its scope) exists here, it is copied instead, e.g. `vroom-engine.js` replaces
`@fleetbase/vroom-engine/addon/extension.js`.

The generated copy lives in `app/extensions/`, so relative imports resolve from there
(`../utils/...` is `app/utils/...`).

Current overrides (boot performance: none of these engines is needed for the first page):

| File | Package | Change |
| --- | --- | --- |
| `vroom-engine.js` | @fleetbase/vroom-engine 0.1.0 | registers a lazy stand-in for `service:vroom`; the engine loads on first use or after boot |
| `valhalla-engine.js` | @fleetbase/valhalla-engine 0.1.0 | same for `service:valhalla` (route optimization + display engine) |
| `ai-engine.js` | @fleetbase/ai-engine 0.1.0 | the AI prompt and header tray button are registered after boot |

**On every upgrade of one of these packages**, diff its new `addon/extension.js` against the
override and port the change (the overrides are full copies, not patches).
