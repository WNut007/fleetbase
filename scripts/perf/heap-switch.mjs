// Heap snapshots around map <-> table switches, to find what each switch retains.
// Run: PERF_SCRIPT=heap-switch.mjs sh scripts/perf/run.sh <out-dir> <switches-per-snapshot>
// Writes /out/heap-<n>.heapsnapshot and /out/heap-diff.json (object groups that grow every round).
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
// Console served from host port CONSOLE_PORT (default 4200) under the same origin, so the API's CORS still matches.
const HOST_RULES = `${process.env.CONSOLE_PORT && process.env.CONSOLE_PORT !== '4200' ? `MAP localhost:4200 host.docker.internal:${process.env.CONSOLE_PORT}, ` : ''}MAP localhost host.docker.internal`;

const BASE = 'http://localhost:4200';
const PER = Number(process.env.SWITCHES || 3);
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox', `--host-resolver-rules=${HOST_RULES}`, '--enable-precise-memory-info', '--window-size=1600,1000'],
    defaultViewport: { width: 1600, height: 1000 },
});
const page = await browser.newPage();
const cdp = await page.createCDPSession();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({ timeout: 60000 }).catch(() => {})]);

const rowsVisible = () => page.waitForFunction(() => document.querySelectorAll('tbody tr').length >= 5, { timeout: 60000, polling: 'raf' });
const mapVisible = () => page.waitForFunction(() => document.querySelector('.leaflet-container') && !document.querySelector('#ops-table-view-button.active'), { timeout: 60000, polling: 'raf' });
async function roundTrip() {
    await page.click('#ops-table-view-button');
    await rowsVisible();
    await sleep(1200);
    await page.click('#ops-map-view-button');
    await mapVisible();
    await sleep(1200);
}
// Live counters that are cheap to read from the page
const counters = () => page.evaluate(() => ({
    domNodes: document.getElementsByTagName('*').length,
    leafletContainers: document.querySelectorAll('.leaflet-container').length,
    leafletLastId: window.L?.Util?.lastId ?? null,
    heapMB: Math.round(performance.memory.usedJSHeapSize / 1048576),
}));

async function snapshot(n) {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const file = `/out/heap-${n}.heapsnapshot`;
    const fd = fs.openSync(file, 'w');
    const onChunk = ({ chunk }) => fs.writeSync(fd, chunk);
    cdp.on('HeapProfiler.addHeapSnapshotChunk', onChunk);
    await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false, captureNumericValue: false });
    cdp.off('HeapProfiler.addHeapSnapshotChunk', onChunk);
    fs.closeSync(fd);
    const c = await counters();
    console.log(JSON.stringify({ snapshot: n, ...c }));
    return { file, ...c };
}

await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded' });
await mapVisible();
await sleep(6000);
// Warm-up: first-use costs (templates, lazy modules) are not leaks
await roundTrip();
await roundTrip();
const snaps = [await snapshot(0)];
for (let s = 1; s <= 2; s++) {
    for (let i = 0; i < PER; i++) await roundTrip();
    snaps.push(await snapshot(s));
}
await browser.close();
fs.writeFileSync('/out/heap-counters.json', JSON.stringify({ perSnapshot: PER, snaps }, null, 2));
