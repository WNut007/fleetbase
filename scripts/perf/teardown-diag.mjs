// Diagnose live map teardown: counts L.Map#remove calls/throws, captures page errors, per map<->table round trip.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const HOST_RULES = `${process.env.CONSOLE_PORT && process.env.CONSOLE_PORT !== '4200' ? `MAP localhost:4200 host.docker.internal:${process.env.CONSOLE_PORT}, ` : ''}MAP localhost host.docker.internal`;
const BASE = 'http://localhost:4200';
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', `--host-resolver-rules=${HOST_RULES}`, '--window-size=1600,1000'], defaultViewport: { width: 1600, height: 1000 } });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack || e.message).split('\n').slice(0, 6).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 400)); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({ timeout: 60000 }).catch(() => {})]);
const mapVisible = () => page.waitForFunction(() => document.querySelector('.leaflet-container') && !document.querySelector('#ops-table-view-button.active'), { timeout: 60000, polling: 'raf' });
await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded' });
await mapVisible(); await sleep(5000);
await page.evaluate(() => {
    const P = window.L.Map.prototype, orig = P.remove;
    window.__diag = { removeCalls: 0, removeThrows: [], resizeKeys: () => Object.keys(window._leaflet_events || {}) };
    window.L.Map.addInitHook(function () { this.__initResize = this._onResize; this.__initResizeId = this._onResize?._leaflet_id ?? null; });
    window.__diag.atRemove = [];
    P.remove = function () {
        window.__diag.removeCalls++;
        const r = this._onResize;
        window.__diag.atRemove.push({
            mapId: this._leaflet_id, trackResize: this.options.trackResize, sameAsInit: r === this.__initResize,
            initId: this.__initResizeId ?? null, nowId: r?._leaflet_id ?? null, ownProp: Object.prototype.hasOwnProperty.call(this, '_onResize'),
            sameAsProto: r === window.L.Map.prototype._onResize, src: String(r).slice(0, 200),
        });
        try { return orig.apply(this, arguments); } catch (e) { window.__diag.removeThrows.push(String(e && e.stack).split('\n').slice(0, 5).join(' | ')); throw e; }
    };
});
errors.length = 0;
for (let i = 1; i <= 3; i++) {
    await page.click('#ops-table-view-button');
    await page.waitForFunction(() => document.querySelectorAll('tbody tr').length >= 5, { timeout: 60000, polling: 'raf' });
    await sleep(1500);
    const d = await page.evaluate(() => ({ removeCalls: window.__diag.removeCalls, removeThrows: window.__diag.removeThrows, atRemove: window.__diag.atRemove.splice(0), windowLeafletEvents: window.__diag.resizeKeys() }));
    console.log(JSON.stringify({ afterTable: i, ...d, errors: errors.splice(0) }));
    await page.click('#ops-map-view-button');
    await mapVisible(); await sleep(2500);
}
await browser.close();
