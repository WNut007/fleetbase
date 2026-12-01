// Cheap leak check: live L.Map / L.Marker / L.Layer instances after a forced GC, per map<->table round trip.
// Run: PERF_SCRIPT=leaflet-count.mjs PERF_ANALYZE=noop sh scripts/perf/run.sh <out> 10   (CONSOLE_PORT=4201 for the test console)
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const HOST_RULES = `${process.env.CONSOLE_PORT && process.env.CONSOLE_PORT !== '4200' ? `MAP localhost:4200 host.docker.internal:${process.env.CONSOLE_PORT}, ` : ''}MAP localhost host.docker.internal`;
const BASE = 'http://localhost:4200';
const N = Number(process.env.SWITCHES || 10);
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium', headless: true,
    args: ['--no-sandbox', `--host-resolver-rules=${HOST_RULES}`, '--enable-precise-memory-info', '--window-size=1600,1000', '--js-flags=--expose-gc'],
    defaultViewport: { width: 1600, height: 1000 },
});
const page = await browser.newPage();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({ timeout: 60000 }).catch(() => {})]);
const mapVisible = () => page.waitForFunction(() => [...document.querySelectorAll('.leaflet-container')].some((m) => m.offsetParent !== null) && !document.querySelector('#ops-table-view-button.active'), { timeout: 60000, polling: 'raf' });
const shown = (sel) => page.waitForFunction((q) => [...document.querySelectorAll(q)].filter((e) => e.offsetParent !== null).length >= 1, { timeout: 60000, polling: 'raf' }, sel);
// BOARD=1: each round is map -> table -> board -> map (the board view is kept alive too)
const BOARD = process.env.BOARD === '1';
async function count(label) {
    await page.evaluate(() => { window.gc(); window.gc(); });
    const out = { label };
    for (const [name, expr] of [['maps', 'L.Map.prototype'], ['markers', 'L.Marker.prototype'], ['layers', 'L.Layer.prototype']]) {
        const proto = await page.evaluateHandle(expr);
        const arr = await page.queryObjects(proto);
        out[name] = await page.evaluate((a) => a.length, arr);
        await arr.dispose(); await proto.dispose();
    }
    out.heapMB = await page.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576));
    console.log(JSON.stringify(out));
    return out;
}
await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded' });
await mapVisible(); await sleep(6000);
const rows = [await count('start')];
for (let i = 1; i <= N; i++) {
    const t = {};
    let t0 = Date.now();
    await page.click('#ops-table-view-button');
    await page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].filter((tr) => tr.offsetParent !== null).length >= 5, { timeout: 60000, polling: 'raf' });
    t.toTableMs = Date.now() - t0;
    await sleep(1200);
    if (BOARD) {
        t0 = Date.now();
        await page.click('#ops-kanban-view-button');
        await shown('.kanban-board');
        t.toBoardMs = Date.now() - t0;
        await sleep(1500);
    }
    t0 = Date.now();
    await page.click('#ops-map-view-button');
    await mapVisible();
    t.toMapMs = Date.now() - t0;
    await sleep(2500);
    rows.push({ ...(await count(`switch ${i}`)), ...t });
    console.log(JSON.stringify(t));
}
await browser.close();
fs.writeFileSync('/out/leaflet-count.json', JSON.stringify(rows, null, 2));
