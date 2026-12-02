// UI redesign visual check at 1440 px in each theme (Light Paper / Slate / Midnight) against the candidate console
// (:4203, its config points at the candidate API): dashboard (console home "/"), live map with the order panel
// states (default, two selected, one expanded, GPS filter, unassigned), the vehicle popup (moving with an order,
// offline without data), drawer headers (vehicle, driver, order), profile menu, vehicles table, order detail.
// Checks per view: Thai clipping, hard-coded blue that is not a theme token, page errors, theme after reload, and
// the live map's long tasks while panning (responsiveness).
// Read-only (selections are cleared, nothing is saved). Run:
//   THEMES=light,slate,midnight UI_LOCALE=th-th PERF_SCRIPT=ui-shots.mjs PERF_ANALYZE=noop.mjs sh scripts/perf/run.sh <out>
// Writes <out>/<theme>-<view>.png and <out>/checks.json.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || 'http://localhost:4203';
const LOCALE = process.env.UI_LOCALE ?? 'th-th';
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const THEMES = (process.env.THEMES || 'light,slate,midnight').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal, MAP json.geoiplookup.io ~NOTFOUND, MAP ipapi.co ~NOTFOUND', '--lang=th-TH'],
    defaultViewport: { width: 1440, height: 900 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push({ at: current, message: e.message.slice(0, 200) }));
let current = 'login';

// The candidate shares the live database: read-only. Every API write except signing in is blocked and recorded
// (checks.json → blockedWrites). The theme is set only in the browser (localStorage), never through the picker.
const blockedWrites = [];
await page.setRequestInterception(true);
page.on('request', (req) => {
    const method = req.method();
    const url = req.url();
    const isApi = /\/(int|v1)\//.test(url);
    const isSignIn = /\/auth\/(login|session|two-fa)/.test(url);
    if (isApi && method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && !isSignIn) {
        blockedWrites.push({ at: current, method, path: new URL(url).pathname });
        return req.abort('blockedbyclient');
    }
    return req.continue();
});

await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({ timeout: 60000 }).catch(() => {})]);
await sleep(5000);

const inst = () =>
    page.evaluate(() => {
        const E = requirejs('ember').default;
        const a = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
        window.__inst = [...a._applicationInstances][0];
        return true;
    });

async function setLocale() {
    if (!LOCALE) return;
    await inst();
    await page.evaluate(async (locale) => {
        const intl = window.__inst.lookup('service:intl');
        if (intl.primaryLocale !== locale) await intl.setLocale([locale]);
    }, LOCALE);
    await sleep(600);
}

async function shot(name) {
    await page.screenshot({ path: `/out/${name}.png` });
    console.log('shot', name);
}

async function shotOf(selector, name) {
    const handles = await page.$$(selector);
    const visible = [];
    for (const h of handles) if (await h.evaluate((e) => e.getClientRects().length > 0 && e.getBoundingClientRect().width > 0)) visible.push(h);
    const el = visible.at(-1);
    if (!el) {
        console.log('missing', name, selector);
        return false;
    }
    await el.screenshot({ path: `/out/${name}.png` });
    console.log('shot', name);
    return true;
}

// Thai text clipped vertically by an overflow-hidden box (buttons, pills, cells, inputs, card text)
const clipProbe = () =>
    page.evaluate(() => {
        const out = [];
        const sel = 'button, .btn, .status-badge span, td, th, .badge, input, .next-dd-item, .sc-pill, .sc-status-pill, .sc-ocard-stop-text, .sc-ocard-tracking, .sc-vcard-name, .sc-vcard-order-dest, .sc-widget-label, .sc-ocard-gps, .sc-btn';
        for (const el of document.querySelectorAll(sel)) {
            const cs = getComputedStyle(el);
            if (!/[฀-๿]/.test(el.textContent || el.value || '')) continue;
            if (!['hidden', 'clip'].includes(cs.overflowY) && !['hidden', 'clip'].includes(cs.overflow)) continue;
            // a line clamp clips on purpose after its last line: only count clipping inside the lines it shows
            const clamp = parseInt(cs.webkitLineClamp || cs.getPropertyValue('-webkit-line-clamp'), 10);
            const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5;
            if (clamp > 0 && el.clientHeight >= Math.floor(clamp * lineHeight) - 1) continue;
            if (el.scrollHeight > el.clientHeight + 1 && el.offsetParent) {
                out.push({ tag: el.tagName, cls: (el.className?.baseVal ?? el.className ?? '').toString().slice(0, 80), text: (el.textContent || el.value || '').trim().slice(0, 40), scroll: el.scrollHeight, client: el.clientHeight, lineHeight: cs.lineHeight, fontSize: cs.fontSize });
            }
        }
        return out.slice(0, 40);
    });

// Visible blue (hue 195-250) that is not a theme token: hard-coded colours that skip the theme
const blueProbe = () =>
    page.evaluate(() => {
        const rgb = (s) => {
            const m = s && s.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
            return m && (m[4] === undefined || +m[4] > 0.05) ? [+m[1], +m[2], +m[3]] : null;
        };
        const hsl = ([r, g, b]) => {
            r /= 255;
            g /= 255;
            b /= 255;
            const max = Math.max(r, g, b),
                min = Math.min(r, g, b),
                l = (max + min) / 2,
                d = max - min;
            if (!d) return [0, 0, l];
            const s = d / (1 - Math.abs(2 * l - 1));
            const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
            return [(h * 60 + 360) % 360, s, l];
        };
        const hex = (c) => '#' + c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
        const root = getComputedStyle(document.documentElement);
        const tokens = ['--accent', '--accent-hover', '--accent-bg', '--progress', '--progress-bg', '--progress-border'].map((t) => root.getPropertyValue(t).trim().toLowerCase());
        const isBlue = (c) => {
            if (!c) return false;
            const [h, s, l] = hsl(c);
            return h >= 195 && h <= 250 && s > 0.45 && l > 0.2 && l < 0.85 && !tokens.includes(hex(c));
        };
        const hits = [];
        for (const el of document.querySelectorAll('body *')) {
            if (!el.getClientRects().length) continue;
            const r = el.getBoundingClientRect();
            if (r.bottom < 0 || r.top > innerHeight || r.width < 2) continue;
            // map tiles and route polylines are map content, not UI
            if (el.closest('.leaflet-tile-pane, .leaflet-overlay-pane, img')) continue;
            const cs = getComputedStyle(el);
            const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
            const props = { bg: rgb(cs.backgroundColor), fg: hasText ? rgb(cs.color) : null, border: parseFloat(cs.borderTopWidth) ? rgb(cs.borderTopColor) : null, fill: el instanceof SVGElement ? rgb(cs.fill) : null };
            for (const [k, c] of Object.entries(props)) if (isBlue(c)) hits.push({ k, c: hex(c), tag: el.tagName.toLowerCase(), path: (() => { const out = []; for (let p = el.parentElement; p && out.length < 5; p = p.parentElement) out.push(p.tagName.toLowerCase() + (p.id ? '#' + p.id : '') + '.' + String(p.className?.baseVal ?? p.className ?? '').trim().split(/\s+/).slice(0, 3).join('.')); return out.join(' < '); })(), cls: (el.className?.baseVal ?? el.className ?? '').toString().slice(0, 100), text: (el.textContent || '').trim().slice(0, 30) });
        }
        return { total: hits.length, hits: hits.slice(0, 25) };
    });

const checks = { theme: {}, clipping: {}, blue: {}, panning: {}, notes: [] };
async function probe(view) {
    checks.clipping[view] = await clipProbe();
    checks.blue[view] = await blueProbe();
}

async function openOrderPanel() {
    // Ask the overlay service: the panel element keeps its size while the overlay is closed (slid out of view)
    await inst();
    const open = await page.evaluate(() => Boolean(window.__inst.lookup('service:order-list-overlay')?.isOpen));
    if (!open) {
        await page.click('#map-toolbar-view-orders-button').catch(() => {});
        await sleep(2500);
    }
    await page.waitForSelector('[data-test-order-card]', { timeout: 30000 }).catch(() => checks.notes.push('order cards did not render'));
}

async function clickIn(selector, index = 0) {
    const els = await page.$$(selector);
    if (!els[index]) return false;
    await els[index].click();
    await sleep(500);
    return true;
}

// Live map component (registered with the universe service) and its vehicles / drivers
const livemap = (fn, ...args) =>
    page.evaluate(
        (body, a) => {
            const lm = window.__inst.lookup('service:universe').get('component:fleet-ops:live-map');
            // eslint-disable-next-line no-new-func
            return new Function('lm', 'args', body)(lm, a);
        },
        fn,
        args
    );

async function pickVehicle(kind) {
    return page.evaluate(async (kind) => {
        const lm = window.__inst.lookup('service:universe').get('component:fleet-ops:live-map');
        if (!lm) return null;
        const fetch = window.__inst.lookup('service:fetch');
        const vehicles = [...(lm.vehicles ?? [])];
        const candidates = kind === 'moving' ? vehicles.filter((v) => v.online && Number(v.speed) >= 5) : vehicles.filter((v) => !v.online);
        for (const v of candidates.slice(0, 25)) {
            try {
                const card = await fetch.get(`vehicles/${v.public_id ?? v.id}/card`);
                const ok = kind === 'moving' ? Boolean(card?.current_order) : !card?.current_order && !card?.driver;
                if (ok) return v.public_id ?? v.id;
            } catch {
                /* next */
            }
        }
        return candidates[0] ? (candidates[0].public_id ?? candidates[0].id) : null;
    }, kind);
}

async function openPopup(vehicleId) {
    return page.evaluate((id) => {
        const lm = window.__inst.lookup('service:universe').get('component:fleet-ops:live-map');
        const v = [...lm.vehicles].find((x) => (x.public_id ?? x.id) === id);
        if (!v) return 'no vehicle';
        const layer = v.leafletLayer ?? lm._layerModels?.get?.(v);
        if (!layer) return 'no layer';
        lm.map.setView(layer.getLatLng(), Math.max(lm.map.getZoom(), 13), { animate: false });
        lm.map.panBy([0, -260], { animate: false }); // marker in the lower half: the ~440 px popup opens above it
        lm.onVehicleClicked(v, { target: layer });
        return 'ok';
    }, vehicleId);
}

async function closePanels() {
    await page.keyboard.press('Escape');
    for (const h of await page.$$('[data-test-header-close]')) {
        if (await h.evaluate((e) => e.getClientRects().length > 0)) await h.click().catch(() => {});
    }
    await sleep(800);
}

// Long tasks while the map pans: the "map responsiveness" check
async function panCheck() {
    return page.evaluate(async () => {
        const lm = window.__inst.lookup('service:universe').get('component:fleet-ops:live-map');
        if (!lm?.map) return null;
        const long = [];
        const obs = new PerformanceObserver((list) => list.getEntries().forEach((e) => long.push(e.duration)));
        obs.observe({ type: 'longtask', buffered: false });
        const t0 = performance.now();
        for (const [dx, dy] of [[300, 0], [0, 200], [-300, -200]]) {
            lm.map.panBy([dx, dy], { animate: true, duration: 0.4 });
            await new Promise((r) => setTimeout(r, 700));
        }
        obs.disconnect();
        return { ms: Math.round(performance.now() - t0), longTasks: long.length, longestMs: Math.round(Math.max(0, ...long)), totalLongMs: Math.round(long.reduce((a, b) => a + b, 0)) };
    });
}

for (const theme of THEMES) {
    // theme chosen, then a full reload: it must survive
    current = `${theme}-dashboard`;
    await page.evaluate((t) => localStorage.setItem('sc:ui-theme', t), theme);
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await sleep(9000);
    checks.theme[theme] = await page.evaluate(() => document.documentElement.dataset.theme ?? document.body.dataset.theme ?? null);
    await setLocale();
    await sleep(2500);
    await shot(`${theme}-dashboard`);
    await probe(`${theme}-dashboard`);

    // live map + order panel
    current = `${theme}-live-map`;
    await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await sleep(12000);
    await setLocale(); // every full load boots with the account's saved locale (en-US); Thai is applied in the browser only
    await inst();
    await openOrderPanel();
    await sleep(1500);
    await shot(`${theme}-live-map`);
    await probe(`${theme}-live-map`);
    checks.panning[theme] = await panCheck();
    await shotOf('.sc-orders-panel', `${theme}-orders-default`);

    if ((await clickIn('[data-test-order-card-select]', 0)) && (await clickIn('[data-test-order-card-select]', 1))) {
        await shotOf('.sc-orders-panel', `${theme}-orders-two-selected`);
        await probe(`${theme}-orders-two-selected`);
        await clickIn('[data-test-order-selection-clear]');
    }
    if (await clickIn('[data-test-order-card-expand]', 0)) {
        await sleep(400);
        await shotOf('.sc-orders-panel', `${theme}-orders-expanded`);
        await probe(`${theme}-orders-expanded`);
        await clickIn('[data-test-order-card-expand]', 0);
    }
    if (await clickIn('[data-test-order-filter="gps_stale"]')) {
        await sleep(3500);
        await shotOf('.sc-orders-panel', `${theme}-orders-gps-filter`);
        checks.notes.push(`${theme}: URL after GPS pill = ${new URL(page.url()).search}`);
    }
    if (await clickIn('[data-test-order-filter="unassigned"]')) {
        await sleep(3500);
        await shotOf('.sc-orders-panel', `${theme}-orders-unassigned`);
        await probe(`${theme}-orders-unassigned`);
    }
    await clickIn('[data-test-order-filter="all"]');
    await sleep(2000);

    // vehicle popup: moving with an order, then offline without data
    current = `${theme}-popup`;
    for (const kind of ['moving', 'offline']) {
        const id = await pickVehicle(kind);
        const opened = id ? await openPopup(id) : 'no candidate';
        if (opened !== 'ok') {
            checks.notes.push(`${theme}: popup ${kind}: ${opened}`);
            continue;
        }
        await sleep(3000);
        // bring the whole card into view before the shot (it opens above its marker)
        const moved = await page.evaluate(() => {
            const lm = window.__inst.lookup('service:universe').get('component:fleet-ops:live-map');
            const card = document.querySelector('.sc-map-card-popup .sc-vcard')?.getBoundingClientRect();
            const box = lm?.map?.getContainer().getBoundingClientRect();
            if (!card || !box) return 0;
            const dy = card.top < box.top + 16 ? card.top - (box.top + 16) : card.bottom > box.bottom - 16 ? card.bottom - (box.bottom - 16) : 0;
            if (dy) lm.map.panBy([0, dy], { animate: false });
            return Math.round(dy);
        });
        if (moved) await sleep(800);
        await shotOf('.sc-map-card-popup .sc-vcard', `${theme}-popup-${kind}`);
        await probe(`${theme}-popup-${kind}`);
        if (kind === 'moving') {
            // the vehicle drawer from the card's "View details": its header buttons
            await page.click('[data-test-vehicle-card-details]').catch(() => checks.notes.push(`${theme}: no details button`));
            await sleep(4500);
            current = `${theme}-drawer-vehicle`;
            await shot(`${theme}-drawer-vehicle-full`);
            await shotOf('.next-content-overlay-panel-header', `${theme}-drawer-vehicle`);
            await closePanels();
        } else {
            await page.click('[data-test-vehicle-card-close]').catch(() => {});
            await sleep(500);
        }
    }

    // driver drawer
    current = `${theme}-drawer-driver`;
    const driverOpened = await livemap('const d = [...(lm.drivers ?? [])][0]; if (!d) return false; lm.openMapPanel(lm.driverActions, d); return true;');
    if (driverOpened) {
        await sleep(4500);
        await shotOf('.next-content-overlay-panel-header', `${theme}-drawer-driver`);
        await closePanels();
    } else {
        checks.notes.push(`${theme}: no driver on the map`);
    }

    // profile menu
    current = `${theme}-profile-menu`;
    const avatar = await page.$('.next-user-button-trigger');
    if (avatar) {
        await avatar.click();
        await sleep(800);
        await shot(`${theme}-profile-menu`);
        await page.keyboard.press('Escape');
        await page.mouse.click(700, 450);
        await sleep(300);
    }

    current = `${theme}-vehicles-table`;
    await page.goto(`${BASE}/fleet-ops/manage/vehicles`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await sleep(7000);
    await setLocale();
    await shot(`${theme}-vehicles-table`);
    await probe(`${theme}-vehicles-table`);

    current = `${theme}-order-detail`;
    await inst();
    const orderId = await page.evaluate(async () => {
        try {
            const res = await window.__inst.lookup('service:fetch').get('fleet-ops/live/orders', { page: 1, limit: 1, filter: 'assigned' });
            return res?.orders?.[0]?.public_id ?? null;
        } catch {
            return null;
        }
    });
    if (orderId) {
        await page.goto(`${BASE}/fleet-ops/${orderId}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
        await sleep(9000);
        await setLocale();
        await shot(`${theme}-order-detail`);
        await shotOf('.next-content-overlay-panel-header', `${theme}-drawer-order`);
        await probe(`${theme}-order-detail`);
    } else {
        checks.notes.push(`${theme}: no order for the detail shot`);
    }
}

checks.errors = errors;
checks.blockedWrites = blockedWrites;
console.log('blocked API writes', blockedWrites.length);
fs.writeFileSync('/out/checks.json', JSON.stringify(checks, null, 2));
console.log('theme after reload', JSON.stringify(checks.theme));
console.log('clipped', JSON.stringify(Object.fromEntries(Object.entries(checks.clipping).map(([k, v]) => [k, v.length]))));
console.log('blue', JSON.stringify(Object.fromEntries(Object.entries(checks.blue).map(([k, v]) => [k, v.total]))));
console.log('panning', JSON.stringify(checks.panning));
console.log('notes', JSON.stringify(checks.notes));
console.log('page errors', errors.length);
await browser.close();
