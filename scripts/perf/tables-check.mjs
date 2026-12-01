// Shared table sanity check (ember-ui table changes): orders (after background pre-render), drivers, vehicles.
// Per table: visible rows, resize handle height vs table height, sticky cell offsets, footer offset, page errors.
// Screenshots + /out/tables-check.json. Run: PERF_SCRIPT=tables-check.mjs PERF_ANALYZE=noop.mjs sh scripts/perf/run.sh <out>
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const HOST_RULES = `${process.env.CONSOLE_PORT && process.env.CONSOLE_PORT !== '4200' ? `MAP localhost:4200 host.docker.internal:${process.env.CONSOLE_PORT}, ` : ''}MAP localhost host.docker.internal`;
const BASE = 'http://localhost:4200';
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', `--host-resolver-rules=${HOST_RULES}`], defaultViewport: { width: 1600, height: 1000 } });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({ timeout: 60000 }).catch(() => {})]);

const inspect = () => page.evaluate(() => {
    const tables = [...document.querySelectorAll('.next-table-wrapper > table')].filter((t) => t.offsetParent !== null);
    const t = tables.sort((a, b) => b.offsetHeight - a.offsetHeight)[0];
    if (!t) return { visibleTable: false };
    const resizers = [...t.querySelectorAll('thead .resizer')].map((r) => r.offsetHeight);
    const sticky = [...t.querySelectorAll('tbody tr:first-child td.is-sticky')].map((td) => `${td.style.left || ''}|${td.style.right || ''}`);
    const tfoot = t.querySelector('tfoot');
    return {
        visibleTable: true,
        rows: t.querySelectorAll('tbody tr').length,
        tableHeight: t.offsetHeight,
        resizerHeights: [...new Set(resizers)],
        resizersMatchTable: resizers.length === 0 || resizers.every((h) => Math.abs(h - t.offsetHeight) <= 2),
        stickyFirstRow: sticky,
        tfootStyle: tfoot ? tfoot.getAttribute('style') : null,
        pagination: !!document.querySelector('.next-table-pagination, .fleetbase-pagination, [class*=pagination]'),
    };
});

const out = {};
async function check(name, nav) {
    await nav();
    await page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].filter((tr) => tr.offsetParent !== null).length >= 1, { timeout: 60000 }).catch(() => {});
    await sleep(2500);
    out[name] = await inspect();
    await page.screenshot({ path: `/out/table-${name}.png` });
    console.log(name, JSON.stringify(out[name]));
}
// orders: load the map, let the background pre-render run, then switch to the table
await check('orders-after-prerender', async () => {
    await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.leaflet-container', { timeout: 120000 });
    const t0 = Date.now();
    let last = -1, stable = Date.now();
    while (Date.now() - t0 < 25000) { const n = await page.evaluate(() => document.querySelectorAll('tbody tr').length); if (n !== last) { last = n; stable = Date.now(); } else if (n >= 5 && Date.now() - stable > 1500) break; await sleep(200); }
    out.prerenderedRowsBeforeSwitch = last;
    await page.click('#ops-table-view-button');
});
await check('orders-back-to-map-and-table', async () => {
    await page.click('#ops-map-view-button'); await sleep(1500);
    await page.click('#ops-table-view-button');
});
await check('drivers', () => page.goto(`${BASE}/fleet-ops/manage/drivers`, { waitUntil: 'domcontentloaded' }));
await check('vehicles', () => page.goto(`${BASE}/fleet-ops/manage/vehicles`, { waitUntil: 'domcontentloaded' }));
out.errors = errors;
console.log('errors', JSON.stringify(errors.slice(0, 15)));
fs.writeFileSync('/out/tables-check.json', JSON.stringify(out, null, 2));
await browser.close();
