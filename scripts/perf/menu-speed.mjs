// Main menu click-to-page time: real mouse clicks on menu items, vertical layout. For each click: ms to the item being
// highlighted, ms to the new page painted (routeDidChange + two frames), and main-thread blocking (long tasks).
// Round 1 = first visit (engine chunks + data), the next rounds = warm; the last round runs under the CPU profiler and
// is left out of the medians.
// Run: PERF_SCRIPT=menu-speed.mjs PERF_ANALYZE=noop.mjs CONSOLE_PORT=4203 PERF_CRED=<file> sh scripts/perf/run.sh <out> [rounds]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || `http://localhost:${process.env.CONSOLE_PORT || 4203}`;
const raw = fs.readFileSync('/cred', 'utf8');
const email = (raw.match(/^email:\s*(\S+)/m) || [])[1] || raw.trim().split(/\s+/)[0];
const password = (raw.match(/^password:\s*(.+?)\s*$/m) || [])[1] || raw.trim().split(/\s+/)[1];
const ROUNDS = Math.max(3, Math.min(6, Number(process.env.SWITCHES) || 4));
const ITEMS = (process.env.ONLY || 'vehicles,fleets,places,contacts,vendors,drivers').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    protocolTimeout: 180000,
    args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal, MAP json.geoiplookup.io ~NOTFOUND, MAP ipapi.co ~NOTFOUND'],
    defaultViewport: { width: 1440, height: 900 },
});
const page = await browser.newPage();
await page.setRequestInterception(true);
page.on('request', (req) => {
    const write = /\/int\//.test(req.url()) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method());
    if (write && !/\/auth\/(login|session|two-fa)|\/int\/v1\/socket\/token(\?|$)/.test(req.url())) return req.abort('blockedbyclient');
    return req.continue();
});
await page.goto(`${BASE}/`, { waitUntil: 'networkidle2', timeout: 90000 });
await page.waitForSelector('#sc-login-password', { timeout: 60000 });
await page.type('#sc-login-email', email);
await page.type('#sc-login-password', password);
await page.click('[data-test-sign-in]');
await page.waitForSelector('.sc-org-step', { timeout: 45000 }).catch(() => {});
await sleep(2000);
const orgRow = await page.$('[data-test-org-row]');
if (orgRow) await orgRow.click().catch(() => {});
await page.waitForSelector('#sc-nav [data-test-nav-item]', { timeout: 60000 });
await page.goto(`${BASE}/fleet-ops/manage/drivers`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForSelector('#sc-nav [data-test-nav-item]', { timeout: 60000 });
await sleep(9000);

await page.evaluate(() => {
    const E = requirejs('ember').default;
    const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
    const router = [...app._applicationInstances][0].lookup('service:router');
    const m = (window.__m = { long: [], nav: [...app._applicationInstances][0].lookup('service:main-nav') });
    new PerformanceObserver((l) => l.getEntries().forEach((e) => m.long.push([e.startTime, e.duration]))).observe({ entryTypes: ['longtask'] });
    router.on('routeDidChange', () => {
        const route = router.currentRouteName;
        requestAnimationFrame(() => requestAnimationFrame(() => (m.page ??= { at: performance.now(), route })));
    });
    document.addEventListener(
        'click',
        (e) => {
            if (!e.target.closest('#sc-nav')) return;
            m.t0 = e.timeStamp;
            m.page = undefined;
            m.active = undefined;
        },
        true
    );
    new MutationObserver(() => {
        const id = document.querySelector('#sc-nav .sc-nav-item.is-active')?.dataset.testNavItem;
        if (id === m.want) m.active ??= performance.now();
    }).observe(document.querySelector('#sc-nav'), { subtree: true, attributes: true, childList: true, attributeFilter: ['class'] });
});

const items = [];
for (const id of ITEMS) if (await page.$(`#sc-nav [data-test-nav-item="${id}"]`)) items.push(id);
console.log('clicking', items.join(' '), '/ menu items shown:', (await page.$$('#sc-nav [data-test-nav-item]')).length);

const buildsBefore = await page.evaluate(() => window.__m.nav.builds ?? null);
const rows = [];
async function click(id, round) {
    await page.evaluate((x) => (window.__m.want = x), id);
    await page.click(`#sc-nav [data-test-nav-item="${id}"]`);
    await page.waitForFunction(() => window.__m.page, { timeout: 60000, polling: 50 }).catch(() => {});
    await sleep(2500);
    rows.push({
        round,
        id,
        ...(await page.evaluate(() => {
            const m = window.__m;
            const long = m.long.filter(([s, d]) => s + d > m.t0 && s < m.t0 + 2500);
            return {
                page: Math.round(m.page?.at - m.t0),
                active: Math.round(m.active - m.t0),
                blocked: Math.round(long.reduce((a, [, d]) => a + d, 0)),
                longest: Math.round(Math.max(0, ...long.map(([, d]) => d))),
                route: m.page?.route,
            };
        })),
    });
}

const cdp = await page.createCDPSession();
let profile;
for (let round = 1; round <= ROUNDS; round++) {
    if (round === ROUNDS) {
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
        await cdp.send('Profiler.start');
    }
    for (const id of items) await click(id, round);
    if (round === ROUNDS) profile = (await cdp.send('Profiler.stop')).profile;
}
fs.writeFileSync('/out/menu.cpuprofile', JSON.stringify(profile));

const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const sum = (rs) => Object.fromEntries(['page', 'active', 'blocked', 'longest'].map((k) => [k, med(rs.map((r) => r[k]))]));
const summary = { first: sum(rows.filter((r) => r.round === 1)), warm: sum(rows.filter((r) => r.round > 1 && r.round < ROUNDS)) };
fs.writeFileSync('/out/menu-speed.json', JSON.stringify({ rows, summary }, null, 2));
console.table(rows);
const menuState = await page.evaluate(() => ({ builds: window.__m.nav.builds ?? null, deadLinks: [...document.querySelectorAll('#sc-nav a[data-test-nav-item]')].filter((a) => a.getAttribute('href') === '#').map((a) => a.dataset.testNavItem) }));
console.log('menu list builds before / after all clicks:', buildsBefore, '/', menuState.builds, '| links without a URL:', menuState.deadLinks.join(' '));
console.log('median ms', JSON.stringify(summary));

// Inclusive time per function (a function counts once per stack), so a costly getter shows whoever calls it.
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
for (const n of profile.nodes) for (const c of n.children ?? []) byId.get(c).parent = n;
const incl = new Map();
const self = new Map();
profile.samples.forEach((id, i) => {
    const dt = (profile.timeDeltas[i] || 0) / 1000;
    const seen = new Set();
    let first = true;
    for (let n = byId.get(id); n; n = n.parent) {
        const f = n.callFrame;
        const k = `${f.functionName || '(anon)'}  ${f.url.split('/').pop().slice(0, 28)}:${f.lineNumber}:${f.columnNumber}`;
        if (first) self.set(k, (self.get(k) || 0) + dt);
        first = false;
        if (!seen.has(k)) incl.set(k, (incl.get(k) || 0) + dt);
        seen.add(k);
    }
});
const show = (entries, n) =>
    entries
        .sort((a, b) => b[1] - a[1])
        .slice(0, n)
        .map(([k, v]) => `${v.toFixed(0).padStart(6)} ms  ${k}`)
        .join('\n');
const MENU = /^(get )?(menu|rows|catalog|hits|activeEntry|activeId|groups|topItems|itemView|isAllowed|hasExtension|order|crumbs|decorateItem|openGroup|both|text|computeHits|mergeOrder|can|hrefFor|onRouteChange) /;
console.log(`\nprofiled round: ${items.length} clicks\nMENU (inclusive)\n${show([...incl].filter(([k]) => MENU.test(k)), 24)}\nSELF\n${show([...self], 16)}`);
await browser.close();
