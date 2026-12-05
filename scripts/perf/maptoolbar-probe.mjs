// Read-only: live map toolbar/control layout. Screenshot per width/theme + bounding boxes of every control, and a
// pairwise overlap check (two controls whose boxes intersect = fail). Settings from /out/probe.json
// {widths:[1366,1600,1920], themes:['slate','midnight'], path:'/fleet-ops'}.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || 'http://localhost:4203';
const CFG = fs.existsSync('/out/probe.json') ? JSON.parse(fs.readFileSync('/out/probe.json', 'utf8')) : {};
const WIDTHS = CFG.widths || [1366, 1600, 1920];
const THEMES = CFG.themes || ['slate', 'midnight'];
const PATH = CFG.path || '/fleet-ops';
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal'], defaultViewport: { width: 1600, height: 900 } });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
await page.setRequestInterception(true);
page.on('request', (req) => (/\/(int|v1)\//.test(req.url()) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && !/\/auth\//.test(req.url()) ? req.abort() : req.continue()));
await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 90000 });
await (await page.$('input[type=email], input[name=identity], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation().catch(() => {})]);
await sleep(3000);
const report = [];
let failed = 0;
for (const theme of THEMES) {
    for (const width of WIDTHS) {
        await page.setViewport({ width, height: 900 });
        await page.evaluate((t) => localStorage.setItem('sc:ui-theme', t), theme);
        await page.goto(`${BASE}${PATH}`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.leaflet-container', { timeout: 60000 }).catch(() => {});
        await page.evaluate(async () => {
            const E = requirejs('ember').default;
            const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
            await [...app._applicationInstances][0].lookup('service:intl').setLocale(['th-th']);
        });
        await sleep(6000);
        const r = await page.evaluate(() => {
            const vis = (el) => {
                const b = el.getBoundingClientRect();
                const s = getComputedStyle(el);
                return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
            };
            const name = (el) => el.id || el.getAttribute('aria-label') || el.dataset.scTooltip || [...el.classList].slice(0, 2).join('.') || el.tagName;
            // Interactive controls in the topbar and on the map (markers, tiles and popups are not controls).
            const sel = [
                '#map-topbar-container button',
                '#map-topbar-container input',
                '#map-topbar-container [data-test-live-map-layers]',
                '.next-map-container .sc-lm-search-box',
                '.next-map-container .sc-lm-chip',
                '.next-map-container .sc-map-controls button',
                '.next-map-container .toolbar-button',
                '.next-map-container .leaflet-control a',
                '.next-map-container .leaflet-control button',
                '.next-map-container .leaflet-draw-toolbar a',
                '.next-map-container .leaflet-control-attribution',
            ].join(',');
            const els = [...new Set(document.querySelectorAll(sel))].filter(vis);
            const boxes = els.map((el) => {
                const b = el.getBoundingClientRect();
                return { name: name(el), x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), el };
            });
            const overlaps = [];
            for (let i = 0; i < boxes.length; i++)
                for (let j = i + 1; j < boxes.length; j++) {
                    const a = boxes[i];
                    const b = boxes[j];
                    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
                    const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
                    const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
                    // a joined segmented group (chips, view switch): neighbours share their 1px border (≤2px with rounding)
                    if (a.el.parentElement === b.el.parentElement && Math.min(ix, iy) <= 2) continue;
                    if (ix > 0 && iy > 0) overlaps.push(`${a.name} [${a.x},${a.y} ${a.w}x${a.h}] x ${b.name} [${b.x},${b.y} ${b.w}x${b.h}]`);
                }
            // review fix 1.3: a badge / count overlaps nothing but its own button
            const badges = [...document.querySelectorAll('.next-map-container .sc-map-count-chip, .next-map-container .sc-map-controls [class*="badge"], #map-topbar-container .sc-count-badge')].filter(vis);
            for (const badge of badges) {
                const b = badge.getBoundingClientRect();
                for (const box of boxes) {
                    if (box.el.contains(badge)) continue;
                    const ix = Math.min(b.right, box.x + box.w) - Math.max(b.left, box.x);
                    const iy = Math.min(b.bottom, box.y + box.h) - Math.max(b.top, box.y);
                    if (ix > 0 && iy > 0) overlaps.push(`badge "${badge.innerText.trim()}" [${Math.round(b.left)},${Math.round(b.top)}] x ${box.name}`);
                }
            }
            const mapEl = document.querySelector('.next-map-container .leaflet-container');
            const map = mapEl?.getBoundingClientRect();
            const bar = document.querySelector('.sc-ops-toolbar')?.getBoundingClientRect();
            const gap = map && bar ? Math.round(map.top - bar.bottom) : null;
            // review fix 1.1: the map's top edge = the toolbar's bottom edge (±1px)
            if (gap === null || Math.abs(gap) > 1) overlaps.push(`map top ${map && Math.round(map.top)} vs toolbar bottom ${bar && Math.round(bar.bottom)} (gap ${gap})`);
            return { map: map && { x: Math.round(map.left), y: Math.round(map.top), w: Math.round(map.width), h: Math.round(map.height) }, toolbar: bar && { y: Math.round(bar.top), h: Math.round(bar.height) }, badges: badges.length, boxes: boxes.map(({ el, ...b }) => b), overlaps };
        });
        if (r.overlaps.length) failed++;
        report.push({ theme, width, ...r });
        console.log(`${theme} ${width}: controls ${r.boxes.length}, badges ${r.badges}, toolbar ${JSON.stringify(r.toolbar)}, map top ${r.map?.y}, overlaps ${r.overlaps.length}`);
        r.overlaps.forEach((o) => console.log('  OVERLAP', o));
        await page.screenshot({ path: `/out/maptoolbar-${theme}-${width}.png` });
    }
}
fs.writeFileSync('/out/maptoolbar.json', JSON.stringify(report, null, 1));
console.log('page errors', errors.length, errors.slice(0, 3));
console.log(failed ? `FAIL: ${failed} layouts with overlaps` : 'PASS: no overlapping controls');
await browser.close();
