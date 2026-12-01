// Functional check for the lazy engines (ai / vroom / valhalla) and the compact live-map drivers.
// Read-only: opens pages and inspects state, never saves. Run:
//   CONSOLE_PORT=4203 API_PORT=8001 PERF_SCRIPT=b34-check.mjs PERF_ANALYZE=noop.mjs sh scripts/perf/run.sh <out>
// API_PORT maps the console's localhost:8000 API to another host port (a candidate API container).
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const port = process.env.CONSOLE_PORT && process.env.CONSOLE_PORT !== '4200' ? process.env.CONSOLE_PORT : null;
const apiPort = process.env.API_PORT && process.env.API_PORT !== '8000' ? process.env.API_PORT : null;
const HOST_RULES = [port && `MAP localhost:4200 host.docker.internal:${port}`, apiPort && `MAP localhost:8000 host.docker.internal:${apiPort}`, 'MAP localhost host.docker.internal', 'MAP json.geoiplookup.io ~NOTFOUND', 'MAP ipapi.co ~NOTFOUND'].filter(Boolean).join(', ');
const BASE = 'http://localhost:4200';
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ' -- ' + JSON.stringify(detail) : ''}`); };

const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', `--host-resolver-rules=${HOST_RULES}`, '--window-size=1600,1000'], defaultViewport: { width: 1600, height: 1000 } });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.evaluateOnNewDocument(() => { try { performance.setResourceTimingBufferSize(5000); } catch {} });

await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({ timeout: 60000 }).catch(() => {})]);
await sleep(3000);

// Fresh boot on the live map.
await page.goto('about:blank');
await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const helpers = () => {
    window.__app = () => {
        const E = requirejs('ember').default;
        const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
        return [...app._applicationInstances][0];
    };
    window.__fleetops = () => Object.values(window.__app().lookup('router:main')._engineInstances['@fleetbase/fleetops-engine'] || {})[0];
};
await page.waitForFunction(() => { try { const E = requirejs('ember').default; const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size); const inst = [...app._applicationInstances][0]; const eng = Object.values(inst.lookup('router:main')._engineInstances['@fleetbase/fleetops-engine'] || {})[0]; if (eng?.lookup('service:order-list-overlay')?.loaded) { window.__panelAt = Math.round(performance.now()); return true; } } catch {} return false; }, { timeout: 120000, polling: 50 });
await page.evaluate(helpers);

const engineTimes = () => page.evaluate(() => {
    const out = {};
    for (const r of performance.getEntriesByType('resource')) {
        const m = r.name.match(/engines-dist\/@fleetbase\/(ai|vroom|valhalla)-engine\//);
        if (m) out[m[1]] = Math.min(out[m[1]] ?? Infinity, Math.round(r.startTime));
    }
    return { panelAt: window.__panelAt, firstRequest: out };
});
const atPanel = await engineTimes();
check('no ai / vroom / valhalla bundle requested before the panel loaded', Object.values(atPanel.firstRequest).every((t) => t > atPanel.panelAt), atPanel);

// Lazy stand-ins registered with Fleet-Ops.
const registry = await page.evaluate(() => {
    const eng = window.__fleetops();
    const ro = eng.lookup('service:route-optimization');
    const re = eng.lookup('service:route-engine');
    const pick = (engines) => Object.fromEntries(Object.entries(engines).map(([k, v]) => [k, Boolean((v?.engine ?? v)?.isLazyEngineService)]));
    return { optimization: pick(ro.registry.engines), display: pick(re.registry.engines) };
});
check('vroom + valhalla registered as lazy optimization engines', registry.optimization.vroom === true && registry.optimization.valhalla === true, registry.optimization);
check('valhalla registered as a lazy display engine', registry.display.valhalla === true, registry.display);

// After boot settles: engines warmed up, ai components registered.
await sleep(9000);
const settled = await engineTimes();
check('ai / vroom / valhalla bundles load after boot settles', ['ai', 'vroom', 'valhalla'].every((k) => settled.firstRequest[k] > settled.panelAt), settled);
const ai = await page.evaluate(() => {
    const reg = window.__app().lookup('service:universe/registry-service');
    const names = (section) => (reg.getRenderableComponents(section) ?? []).map((c) => c?.name ?? c?.path ?? c?.component ?? String(c));
    return { console: names('@fleetbase/console'), tray: names('header-tray-items') };
});
check('ai prompt + header tray button registered after boot', JSON.stringify(ai).includes('ai-prompt') && JSON.stringify(ai).includes('ai-header-tray-button'), ai);
const lazyLoad = await page.evaluate(async () => {
    const eng = window.__fleetops();
    const vroom = eng.lookup('service:route-optimization').registry.engines.vroom;
    const valhalla = eng.lookup('service:route-engine').registry.engines.valhalla.engine;
    if (typeof vroom?.load !== 'function') return { notLazy: true };
    const [v, h] = await Promise.all([vroom.load(), valhalla.load()]);
    return { vroomOptimize: typeof v?.optimize, valhallaCompute: typeof h?.computeRoute };
});
check('lazy stand-ins resolve to the real services', lazyLoad.vroomOptimize === 'function' && lazyLoad.valhallaCompute === 'function', lazyLoad);

// Compact live-map drivers.
const drivers = await page.evaluate(() => {
    const store = window.__app().lookup('service:store');
    const all = store.peekAll('driver').toArray?.() ?? [...store.peekAll('driver')];
    const withVehicle = all.filter((d) => d.vehicle_uuid);
    const d = withVehicle[0];
    const v = d && store.peekRecord('vehicle', d.belongsTo('vehicle').id());
    // A record the app has already received in full (another list, a panel) stays full when the
    // live map's compact payload arrives (console utils/compact-record-meta, if present).
    let isFull = () => false;
    try {
        isFull = requirejs('@fleetbase/console/utils/compact-record-meta').isFullRecord;
    } catch {
        // older console: no compact-record tracking
    }
    const vehicles = withVehicle.map((x) => store.peekRecord('vehicle', x.belongsTo('vehicle').id())).filter(Boolean);
    return {
        total: all.length,
        withVehicle: withVehicle.length,
        flagged: all.filter((x) => x.meta?._index_resource).length,
        neitherFlaggedNorFull: all.filter((x) => !x.meta?._index_resource && !isFull('driver', x.id)).length,
        vehiclesNeitherFlaggedNorFull: vehicles.filter((x) => !x.meta?._index_resource && !isFull('vehicle', x.id)).length,
        sample: d && { id: d.id, publicId: d.public_id, vehicleFlag: v?.meta?._index_resource ?? null, vehicleFull: v ? isFull('vehicle', v.id) : null, vehicleMake: v?.make ?? null, vehicleName: v?.display_name ?? v?.name ?? null },
    };
});
console.log('drivers', JSON.stringify(drivers));
if (apiPort) {
    check('live-map drivers are compact unless already loaded in full', drivers.total > 0 && drivers.flagged > 0 && drivers.neitherFlaggedNorFull === 0, { total: drivers.total, flagged: drivers.flagged, neither: drivers.neitherFlaggedNorFull });
    check('their vehicles too', drivers.vehiclesNeitherFlaggedNorFull === 0, { neither: drivers.vehiclesNeitherFlaggedNorFull, sample: drivers.sample });
}

if (drivers.sample) {
    // Open the driver page with the live-map record, through the app's own action. The perf user may
    // view but not update drivers (the edit route sends it back), so this opens the details route,
    // which reloads compact records the same way as the edit route (utils/reload-index-resource).
    await page.evaluate((id) => {
        const store = window.__app().lookup('service:store');
        const driver = store.peekRecord('driver', id);
        window.__fleetops().lookup('service:driver-actions').transition.view(driver);
    }, drivers.sample.id);
    await page.waitForFunction(() => /drivers\.index\.details/.test(window.__app().lookup('service:router').currentRouteName ?? ''), { timeout: 30000, polling: 200 }).catch(() => {});
    await sleep(3000);
    const edited = await page.evaluate((id) => {
        const store = window.__app().lookup('service:store');
        const d = store.peekRecord('driver', id);
        const v = d && store.peekRecord('vehicle', d.belongsTo('vehicle').id());
        const abilities = window.__fleetops().lookup('service:abilities');
        return { canUpdate: abilities.can('fleet-ops update driver'), canView: abilities.can('fleet-ops view driver'), url: location.pathname, route: window.__app().lookup('service:router').currentRouteName, driverFlag: d?.meta?._index_resource ?? null, vehicleFlag: v?.meta?._index_resource ?? null, vehicleName: v?.display_name ?? v?.name ?? null, hasDirty: d?.hasDirtyAttributes ?? null };
    }, drivers.sample.id);
    check('driver details page reloads the full driver (flag cleared, vehicle full)', /drivers\.index\.details/.test(edited.route ?? '') && !edited.driverFlag && !edited.vehicleFlag && edited.hasDirty === false, edited);

    // Back on the live map, its compact refreshes (route load + a map move) must not turn the full
    // driver / vehicle back into compact records or put the marker into their meta.
    await page.evaluate(() => {
        // Fire and forget: the route redirects to its index, which aborts the first transition.
        window.__app().lookup('service:router').transitionTo('console.fleet-ops').catch?.(() => {});
    });
    await sleep(6000);
    await page.evaluate(() => {
        const eng = window.__fleetops();
        const map = eng.lookup('service:leaflet-map-manager')?.map ?? eng.lookup('service:map-manager')?.map;
        map?.panBy([180, 120]);
    });
    await sleep(5000);
    const after = await page.evaluate((id) => {
        const store = window.__app().lookup('service:store');
        const d = store.peekRecord('driver', id);
        const v = d && store.peekRecord('vehicle', d.belongsTo('vehicle').id());
        const live = performance.getEntriesByType('resource').filter((r) => /fleet-ops\/live\/drivers/.test(r.name)).length;
        return { liveDriverRequests: live, driverMeta: d?.meta ?? null, vehicleMeta: v?.meta ?? null, hasDirty: d?.hasDirtyAttributes ?? null };
    }, drivers.sample.id);
    const hasMarker = (meta) => Boolean(meta && typeof meta === 'object' && meta._index_resource);
    check('after live-map refreshes the full driver + vehicle stay full (no marker in meta)', after.liveDriverRequests > 0 && !hasMarker(after.driverMeta) && !hasMarker(after.vehicleMeta) && after.hasDirty === false, after);
}

check('no page errors', errors.length === 0, errors.slice(0, 5));
fs.writeFileSync('/out/b34-check.json', JSON.stringify({ results, errors }, null, 2));
await browser.close();
