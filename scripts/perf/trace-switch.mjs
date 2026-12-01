// Records Chrome Performance traces of the live map <-> orders table switch and a fresh table load.
// Writes /out/*.json (open in DevTools > Performance > Load profile) and /out/metrics.json.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
// Console served from host port CONSOLE_PORT (default 4200) under the same origin, so the API's CORS still matches.
const HOST_RULES = `${process.env.CONSOLE_PORT && process.env.CONSOLE_PORT !== '4200' ? `MAP localhost:4200 host.docker.internal:${process.env.CONSOLE_PORT}, ` : ''}MAP localhost host.docker.internal`;

const BASE = 'http://localhost:4200';
const SWITCHES = Number(process.env.SWITCHES || 10);
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const CATEGORIES = [
    'devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame',
    'disabled-by-default-devtools.timeline.stack', 'v8.execute', 'disabled-by-default-v8.cpu_profiler',
    'blink.user_timing', 'loading', 'latencyInfo', 'v8', 'disabled-by-default-v8.gc', 'blink', 'cc', 'gpu',
];

const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox', `--host-resolver-rules=${HOST_RULES}`, '--enable-precise-memory-info', '--window-size=1600,1000', '--js-flags=--expose-gc'],
    defaultViewport: { width: 1600, height: 1000 },
});
const page = await browser.newPage();
const cdp = await page.createCDPSession();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const heapMB = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return Math.round((await page.evaluate(() => performance.memory.usedJSHeapSize)) / 1048576);
};
// Long tasks / long animation frames observed in the page
await page.evaluateOnNewDocument((PRERENDER_OFF) => {
    window.__lt = [];
    window.__ltAll = [];
    try {
        new PerformanceObserver((l) => l.getEntries().forEach((e) => { window.__lt.push(Math.round(e.duration)); window.__ltAll.push([e.startTime, e.duration]); })).observe({ type: 'longtask', buffered: true });
    } catch {}
    // PRERENDER=off: disable the orders table background pre-render (keep-alive builds)
    try { if (PRERENDER_OFF) localStorage.setItem('fleetops:prerender', 'off'); else localStorage.removeItem('fleetops:prerender'); } catch {}
}, process.env.PRERENDER === 'off');
const longest = () => page.evaluate(() => { const v = Math.max(0, ...window.__lt); window.__lt = []; return v; });

// Log in through the console's own form
await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
const idInput = await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]');
await idInput.type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({ timeout: 60000 }).catch(() => {})]);

const panelLoaded = () => page.waitForFunction(() => {
    try {
        const E = requirejs('ember').default;
        const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
        const inst = [...app._applicationInstances][0];
        const eng = Object.values(inst.lookup('router:main')._engineInstances['@fleetbase/fleetops-engine'] || {})[0];
        return eng?.lookup('service:order-list-overlay')?.loaded;
    } catch { return false; }
}, { timeout: 120000, polling: 200 });
// Visible only: keep-alive builds keep the hidden table rows and the hidden map in the DOM.
const rowsVisible = () => page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].filter((tr) => tr.offsetParent !== null).length >= 5, { timeout: 60000, polling: 'raf' });
const mapVisible = () => page.waitForFunction(() => [...document.querySelectorAll('.leaflet-container')].some((m) => m.offsetParent !== null) && !document.querySelector('#ops-table-view-button.active'), { timeout: 60000, polling: 'raf' });
// Background pre-render of the hidden table: wait until its row count is stable, report timing and the longest task meanwhile.
async function waitPrerender() {
    const t0 = Date.now();
    let first = null, last = -1, stableSince = Date.now();
    while (Date.now() - t0 < 25000) {
        const r = await page.evaluate(() => ({ n: document.querySelectorAll('tbody tr').length, now: performance.now() }));
        if (r.n > 0 && first === null) first = r.now;
        if (r.n !== last) { last = r.n; stableSince = Date.now(); }
        else if (r.n >= 5 && Date.now() - stableSince > 1500) {
            const longest = await page.evaluate((from) => Math.round(Math.max(0, ...window.__ltAll.filter(([s, d]) => s + d >= from).map(([, d]) => d))), first - 50);
            return { rows: r.n, readyAfterMs: Date.now() - t0 - 1500, spanMs: Math.round(r.now - 1500 - first), longestTaskMs: longest };
        }
        await sleep(100);
    }
    return { rows: last, timedOut: true };
}
const nextPaint = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))));

const TRACE_SWITCH = Number(process.env.TRACE_SWITCH ?? 2);
const metrics = { switches: [] };
const t0 = Date.now();
await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded' });
await panelLoaded();
metrics.panelLoadedMs = Date.now() - t0;
await sleep(3000);
if (process.env.PRERENDER !== 'off') {
    metrics.prerender = await waitPrerender();
    console.log('prerender', JSON.stringify(metrics.prerender));
}
metrics.heapStartMB = await heapMB();
await longest();

async function step(button, waitFor, traceFile) {
    if (traceFile) await page.tracing.start({ path: traceFile, categories: CATEGORIES, screenshots: false });
    const t = Date.now();
    await page.click(button);
    await waitFor();
    await nextPaint();
    const ms = Date.now() - t;
    if (traceFile) await page.tracing.stop();
    await sleep(1500);
    return { ms, longestTaskMs: await longest() };
}

for (let i = 1; i <= SWITCHES; i++) {
    // The second round trip is traced (past first-use costs). Starting the CPU profiler adds ~200-250 ms
    // inside that pass, so it is marked traced and left out of the medians. TRACE_SWITCH=0 disables tracing.
    const trace = i === TRACE_SWITCH;
    const toTable = await step('#ops-table-view-button', rowsVisible, trace && '/out/trace-map-to-table.json');
    const toMap = await step('#ops-map-view-button', mapVisible, trace && '/out/trace-table-to-map.json');
    const heap = await heapMB();
    metrics.switches.push({ i, ...(trace ? { traced: true } : {}), toTableMs: toTable.ms, toTableLongestTask: toTable.longestTaskMs, toMapMs: toMap.ms, toMapLongestTask: toMap.longestTaskMs, heapAfterMB: heap });
    console.log(JSON.stringify(metrics.switches.at(-1)));
}

// A fresh load of the table layout (no map first)
await page.tracing.start({ path: '/out/trace-fresh-table.json', categories: CATEGORIES });
const t1 = Date.now();
await page.goto(`${BASE}/fleet-ops?layout=table`, { waitUntil: 'domcontentloaded' });
if (!(await page.$('#ops-table-view-button.active'))) await page.waitForSelector('#ops-table-view-button').then((b) => b.click());
await rowsVisible();
await nextPaint();
metrics.freshTableMs = Date.now() - t1;
await page.tracing.stop();
metrics.freshTableLongestTask = await longest();
metrics.heapEndMB = await heapMB();
const med = (a) => { const v = [...a].sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };
const steady = metrics.switches.filter((x) => !x.traced && x.i > 1);
metrics.firstToTableMs = metrics.switches[0]?.toTableMs;
metrics.medianToTableMs = med(steady.map((x) => x.toTableMs));
metrics.medianToMapMs = med(steady.map((x) => x.toMapMs));
fs.writeFileSync('/out/metrics.json', JSON.stringify(metrics, null, 2));
console.log(JSON.stringify({ firstToTableMs: metrics.firstToTableMs, medianToTableMs: metrics.medianToTableMs, medianToMapMs: metrics.medianToMapMs, panelLoadedMs: metrics.panelLoadedMs, freshTableMs: metrics.freshTableMs, heapStartMB: metrics.heapStartMB, heapEndMB: metrics.heapEndMB }));
await browser.close();
