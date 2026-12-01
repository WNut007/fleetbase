// Console boot: what happens between navigation and a usable Fleet-Ops live map.
// Logs in once, then loads /fleet-ops cold (HTTP cache disabled) and warm (cache on, second visit; traced).
// Per load: milestones, resource waterfall (scripts/css/engines), API calls in order, long tasks.
// Writes /out/boot.json and /out/trace-boot-warm.json. Run: PERF_SCRIPT=boot-probe.mjs sh scripts/perf/run.sh <out>
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const HOST_RULES = `${process.env.CONSOLE_PORT && process.env.CONSOLE_PORT !== '4200' ? `MAP localhost:4200 host.docker.internal:${process.env.CONSOLE_PORT}, ` : ''}MAP localhost host.docker.internal, MAP json.geoiplookup.io ~NOTFOUND, MAP ipapi.co ~NOTFOUND`;
// The third-party geo-IP hosts never resolve: no IP leaves the probe. Attempts are still logged (thirdParty).
const BASE = 'http://localhost:4200';
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const CATEGORIES = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.execute', 'disabled-by-default-v8.cpu_profiler', 'blink.user_timing', 'loading', 'v8', 'blink'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', `--host-resolver-rules=${HOST_RULES}`, '--window-size=1600,1000'], defaultViewport: { width: 1600, height: 1000 } });
const page = await browser.newPage();
let thirdParty = [];
page.on('request', (r) => { try { const u = new URL(r.url()); if (!['localhost', 'host.docker.internal'].includes(u.hostname) && !u.protocol.startsWith('data')) thirdParty.push({ url: u.origin + u.pathname, at: Date.now() }); } catch {} });
await page.evaluateOnNewDocument(() => {
    try { performance.setResourceTimingBufferSize(5000); } catch {}
    window.__lt = [];
    try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({ type: 'longtask', buffered: true }); } catch {}
    // First time each milestone element shows up.
    window.__ms = {};
    const marks = { shell: '.next-sidebar, nav, .next-view-header', map: '.leaflet-container', marker: '.leaflet-marker-icon' };
    const poll = () => {
        for (const [k, sel] of Object.entries(marks)) if (!window.__ms[k] && document.querySelector(sel)) window.__ms[k] = Math.round(performance.now());
        if (Object.keys(window.__ms).length < Object.keys(marks).length) requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
});

await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({ timeout: 60000 }).catch(() => {})]);
await sleep(3000);

const panelLoaded = () => page.waitForFunction(() => {
    try {
        const E = requirejs('ember').default;
        const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
        const inst = [...app._applicationInstances][0];
        const eng = Object.values(inst.lookup('router:main')._engineInstances['@fleetbase/fleetops-engine'] || {})[0];
        if (eng?.lookup('service:order-list-overlay')?.loaded) { window.__ms.panelLoaded ??= Math.round(performance.now()); return true; }
    } catch {}
    return false;
}, { timeout: 120000, polling: 50 });

async function load(label, { cache, trace, clearWhois }) {
    // Empty IP cache: the first visit after ember-core's 1 h whois cache expired.
    if (clearWhois) await page.evaluate(() => localStorage.removeItem('fleetbase:whois')).catch(() => {});
    await page.setCacheEnabled(cache);
    thirdParty = [];
    await page.goto('about:blank');
    if (trace) await page.tracing.start({ path: `/out/trace-boot-${label}.json`, categories: CATEGORIES });
    const navAt = Date.now();
    await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await panelLoaded();
    await page.waitForSelector('.leaflet-marker-icon', { timeout: 60000 }).catch(() => {});
    await sleep(1500);
    if (trace) await page.tracing.stop();
    const tp = thirdParty.map((t) => ({ url: t.url, at: t.at - navAt }));
    const whoisCached = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('fleetbase:whois') || 'null')?._source ?? (localStorage.getItem('fleetbase:whois') ? 'present' : null); } catch { return 'unreadable'; } });
    const r = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const short = (u) => { try { const x = new URL(u); return (x.port === '8000' ? 'API ' : '') + x.pathname.replace(/-[0-9a-f]{20,}/, '') + (x.search ? x.search.slice(0, 60) : ''); } catch { return u; } };
        const res = performance.getEntriesByType('resource').map((r) => ({ url: short(r.name), type: r.initiatorType, start: Math.round(r.startTime), end: Math.round(r.responseEnd), kb: Math.round(r.transferSize / 1024), decodedKb: Math.round(r.decodedBodySize / 1024) }));
        return { milestones: { dcl: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd), ...window.__ms }, res, longTasks: window.__lt };
    });
    return { ...r, thirdParty: tp, whoisCached };
}

const out = { cold: await load('cold', { cache: false }), warm1: await load('warm1', { cache: true }), noWhois: await load('noWhois', { cache: true, clearWhois: true }), warm: await load('warm', { cache: true, trace: true }) };
fs.writeFileSync('/out/boot.json', JSON.stringify(out, null, 2));

for (const [label, r] of Object.entries(out)) {
    const until = r.milestones.panelLoaded;
    const api = r.res.filter((x) => x.url.startsWith('API ')).sort((a, b) => a.start - b.start);
    const assets = r.res.filter((x) => !x.url.startsWith('API ') && /\.(js|css)$/.test(x.url));
    const engines = {};
    for (const a of assets) { const m = a.url.match(/engines-dist\/(@fleetbase\/)?([^/]+)/); const k = m ? m[2] : 'app'; engines[k] = engines[k] || { files: 0, kb: 0, decodedKb: 0, lastEnd: 0 }; Object.assign(engines[k], { files: engines[k].files + 1, kb: engines[k].kb + a.kb, decodedKb: engines[k].decodedKb + a.decodedKb, lastEnd: Math.max(engines[k].lastEnd, a.end) }); }
    const lt = r.longTasks.filter(([s]) => s < until);
    console.log(`\n##### ${label}: ${JSON.stringify(r.milestones)}`);
    console.log(`third-party requests: ${r.thirdParty.length ? JSON.stringify(r.thirdParty) : 'none'}; whois cache after load: ${r.whoisCached}`);
    console.log(`long tasks before panel: ${lt.length}, total ${lt.reduce((s, [, d]) => s + d, 0)} ms, top ${JSON.stringify(lt.sort((a, b) => b[1] - a[1]).slice(0, 6))}`);
    console.log('assets by engine (files, transfer kB, decoded kB, last end ms):');
    for (const [k, v] of Object.entries(engines).sort((a, b) => b[1].decodedKb - a[1].decodedKb)) console.log(`  ${k.padEnd(28)} ${String(v.files).padStart(3)} ${String(v.kb).padStart(6)} ${String(v.decodedKb).padStart(6)} ${String(v.lastEnd).padStart(6)}`);
    console.log('largest assets:');
    for (const a of assets.sort((x, y) => y.decodedKb - x.decodedKb).slice(0, 8)) console.log(`  ${String(a.decodedKb).padStart(6)} kB  ${a.start}-${a.end}  ${a.url.slice(0, 100)}`);
    console.log(`API calls (${api.length}), first 30 by start:`);
    for (const a of api.slice(0, 30)) console.log(`  ${String(a.start).padStart(6)}-${String(a.end).padStart(6)} ${String(a.end - a.start).padStart(5)}ms ${a.url.slice(4, 110)}`);
}
await browser.close();
