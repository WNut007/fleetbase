// Read-only (non-GET API requests except sign-in are aborted; permission checks answered "yes" in the browser only):
// 9a-2 review round A checks, each with PASS/FAIL per item. Settings from /out/probe.json:
// { theme, sizes: [[1366,768],[1920,1080]], tables: [{key, path}], forms: [{key, path:"list|route", click?}],
//   esc: [{key, path, open:"row"|"route:<name>"|"click:<selector>", kind, dirty?}] }
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || 'http://localhost:4203';
const CFG = JSON.parse(fs.readFileSync('/out/probe.json', 'utf8'));
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal'], defaultViewport: { width: 1920, height: 1080 } });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`${page.url()} ${e.message.slice(0, 160)}`));
await page.setRequestInterception(true);
page.on('request', (req) => (/\/(int|v1)\//.test(req.url()) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && !/\/auth\//.test(req.url()) ? req.abort() : req.continue()));
await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 90000 });
await (await page.$('input[type=email], input[name=identity], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation().catch(() => {})]);
await page.evaluate((t) => localStorage.setItem('sc:ui-theme', t), CFG.theme || 'slate');

const inApp = (fn, arg) =>
    page.evaluate(
        (src, a) => {
            const E = requirejs('ember').default;
            const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
            const owner = [...app._applicationInstances][0];
            return new Function('owner', 'a', src)(owner, a);
        },
        `return (${fn})(owner, a);`,
        arg
    );
// the read-only account cannot open create forms: answer the browser's permission checks with yes (nothing granted)
const allowForms = () =>
    inApp(`(owner) => {
        const owners = [owner, ...Object.values(owner.lookup('router:main')._engineInstances ?? {}).map((i) => i.main ?? Object.values(i)[0])];
        for (const o of owners) { const a = o?.lookup?.('service:abilities'); if (a && !a.__scOpen) { a.can = () => true; a.cannot = () => false; a.__scOpen = true; } }
    }`);
const thai = () => inApp(`async (owner) => { await owner.lookup('service:intl').setLocale(['th-th']); }`);
const go = async (path) => {
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.next-view-container, .leaflet-container', { timeout: 60000 }).catch(() => {});
    await sleep(3500);
    await thai();
    await allowForms();
    // re-render the page through an in-app round trip, so buttons built before the stub (disabled) are rebuilt
    const url = await inApp(`(owner) => owner.lookup('service:router').currentURL`);
    await inApp(`(owner) => { owner.lookup('service:router').transitionTo('/fleet-ops/manage/issues'); return null; }`);
    await sleep(2500);
    await inApp(`(owner, u) => { owner.lookup('service:router').transitionTo(u); return null; }`, url);
    await sleep(3000);
};
const transition = async (route) => {
    await inApp(`(owner, r) => { owner.lookup('service:router').transitionTo(r); return null; }`, route);
    await sleep(3500);
};
const results = [];
const report = (section, key, pass, detail) => {
    results.push({ section, key, pass, detail });
    console.log(`${pass ? 'PASS' : 'FAIL'} ${section} ${key} ${JSON.stringify(detail).slice(0, 400)}`);
};

// 1. table pages: footer bottom = content area bottom (±1) with 0 / few / many rows
for (const [w, h] of CFG.tableSizes || [[1920, 1080]]) {
    await page.setViewport({ width: w, height: h });
    for (const t of CFG.tables || []) {
        try {
            await go(t.path);
            const r = await page.evaluate(() => {
                const pag = document.querySelector('.next-table-wrapper .floating-pagination');
                const area = document.querySelector('.next-view-section-body') || document.querySelector('.next-view-container');
                const empty = document.querySelector('.next-table-empty-state-row');
                const head = document.querySelector('.next-table-wrapper thead');
                const box = (el) => el && el.getBoundingClientRect();
                const p = box(pag);
                const a = box(area);
                const e = empty && box(empty.querySelector('td > *') || empty);
                const hd = box(head);
                return {
                    rows: document.querySelectorAll('.next-table-wrapper tbody tr:not(.next-table-empty-state-row)').length,
                    footer: p && { top: Math.round(p.top), bottom: Math.round(p.bottom), h: Math.round(p.height) },
                    area: a && { bottom: Math.round(a.bottom) },
                    text: pag?.querySelector('[data-test-pagination-summary]')?.innerText.trim(),
                    pageButtons: Boolean(pag?.querySelector('.fleetbase-pagination-meta-info-paging-inner:not(.hidden)')),
                    emptyCentre: e && hd && p ? Math.round((e.top + e.bottom) / 2 - (hd.bottom + p.top) / 2) : null,
                    primaries: [...document.querySelectorAll('.next-view-header .btn-primary, .next-view-header .btn-magic')].map((b) => b.innerText.trim()),
                };
            });
            const pass = r.footer && r.area && Math.abs(r.footer.bottom - r.area.bottom) <= 1 && r.footer.h < 80 && (r.emptyCentre === null || Math.abs(r.emptyCentre) <= 40) && r.primaries.length <= 1;
            report('table', `${t.key} ${w}x${h}`, Boolean(pass), r);
            if (t.shot && w === 1920) await page.screenshot({ path: `/out/table-${t.key}.png` });
        } catch (e) {
            report('table', `${t.key} ${w}x${h}`, false, { error: e.message.slice(0, 160) });
        }
    }
}

// 2. forms: the save button is fully inside the viewport without scrolling (panels and modals)
const formFacts = () =>
    page.evaluate(() => {
        const vis = (el) => el && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';
        const modal = [...document.querySelectorAll('.flb--modal.show .flb--modal-content')].filter(vis).pop();
        const panel = [...document.querySelectorAll('.next-content-overlay.is-open .next-content-overlay-panel')].filter(vis).pop();
        const box = modal || panel;
        const save = box && [...box.querySelectorAll('[data-test-panel-footer-save]'), ...box.querySelectorAll('.flb--modal-footer .btn-primary, .flb--modal-footer .btn-magic, button')].find((b) => vis(b) && (b.matches('[data-test-panel-footer-save], .btn-primary, .btn-magic') || /บันทึก|สร้าง|Save|Create/.test(b.innerText)));
        const s = save?.getBoundingClientRect();
        const b = box?.getBoundingClientRect();
        return {
            kind: modal ? 'modal' : panel ? 'panel' : 'none',
            box: b && { top: Math.round(b.top), bottom: Math.round(b.bottom) },
            save: s && { text: save.innerText.trim(), top: Math.round(s.top), bottom: Math.round(s.bottom) },
            inView: Boolean(s && s.top >= 0 && s.bottom <= innerHeight && s.left >= 0 && s.right <= innerWidth),
            boxInView: Boolean(b && b.top >= 0 && b.bottom <= innerHeight + 1),
            scrolled: document.scrollingElement.scrollTop,
        };
    });
for (const [w, h] of CFG.formSizes || [[1366, 768], [1920, 1080]]) {
    await page.setViewport({ width: w, height: h });
    for (const f of CFG.forms || []) {
        try {
            const [list, route] = f.path.split('|');
            await go(list);
            if (route) await transition(route);
            for (const sel of [].concat(f.click || [])) {
                const el = await page.$(sel.startsWith('text:') ? `xpath/.//button[contains(., "${sel.slice(5)}")] | .//a[contains(., "${sel.slice(5)}")]` : sel);
                if (!el) throw new Error(`no ${sel}`);
                await el.evaluate((n) => n.click());
                await sleep(2500);
            }
            const r = await formFacts();
            report('form', `${f.key} ${w}x${h}`, r.inView && r.boxInView && r.scrolled === 0, r);
            if (f.shot && w === 1366) await page.screenshot({ path: `/out/form-${f.key}-${w}.png` });
        } catch (e) {
            report('form', `${f.key} ${w}x${h}`, false, { error: e.message.slice(0, 160) });
        }
    }
}

// 3. Esc: the topmost layer closes, the one under it stays; focus returns to the opener; dirty forms ask first
await page.setViewport({ width: 1440, height: 900 });
const layers = () =>
    page.evaluate(() => {
        const vis = (el) => el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';
        return {
            popover: [...document.querySelectorAll('.ember-basic-dropdown-content, .snm-dropdown')].filter(vis).length,
            modal: document.querySelectorAll('.flb--modal.show').length,
            panel: document.querySelectorAll('.next-content-overlay.is-open:not(.minimized)').length,
            focus: (document.activeElement?.innerText || document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName || '').trim().slice(0, 30),
            confirm: Boolean(document.querySelector('.sc-discard-changes-modal.show, .flb--modal.show .sc-discard-changes-modal, .flb--modal.show.sc-discard-changes-modal')) || [...document.querySelectorAll('.flb--modal.show')].some((m) => /ยกเลิกการแก้ไข|Discard changes/.test(m.innerText)),
        };
    });
for (const x of CFG.esc || []) {
    try {
        await go(x.path);
        let opener = null;
        if (x.route) await transition(x.route);
        for (const sel of [].concat(x.open || [])) {
            const el = await page.$(sel.startsWith('text:') ? `xpath/.//button[contains(., "${sel.slice(5)}")] | .//a[contains(., "${sel.slice(5)}")]` : sel);
            if (!el) throw new Error(`no ${sel}`);
            opener = await el.evaluate((n) => (n.innerText || n.getAttribute('aria-label') || n.tagName).trim().slice(0, 30));
            await el.hover().catch(() => {});
            await el.click().catch(async () => el.evaluate((n) => n.click()));
            await sleep(2000);
        }
        if (x.dirty) {
            const input = await page.$('.next-content-overlay.is-open input[type=text]:not([disabled]), .flb--modal.show input[type=text]:not([disabled])');
            if (input) await input.type('qa');
        }
        const before = await layers();
        await page.keyboard.press('Escape');
        await sleep(900);
        const after = await layers();
        let pass;
        if (x.dirty) pass = after.confirm && after.panel === before.panel;
        else if (x.kind === 'popover') pass = before.popover > 0 && after.popover === before.popover - 1 && after.panel === before.panel && after.modal === before.modal;
        else if (x.kind === 'modal') pass = before.modal > 0 && after.modal === before.modal - 1 && after.panel === before.panel;
        else pass = before.panel > 0 && after.panel === before.panel - 1;
        const detail = { opener, before, after };
        if (x.dirty && after.confirm) {
            // Esc on the confirm closes only the confirm; the form stays open
            await page.keyboard.press('Escape');
            await sleep(900);
            const again = await layers();
            detail.afterSecondEsc = again;
            pass = pass && !again.confirm && again.panel === before.panel;
        }
        if (x.kind !== 'popover' && !x.dirty && opener) detail.focusBack = after.focus === opener || after.focus.startsWith(opener.slice(0, 10));
        report('esc', x.key, Boolean(pass), detail);
    } catch (e) {
        report('esc', x.key, false, { error: e.message.slice(0, 160) });
    }
}

fs.writeFileSync('/out/round-a.json', JSON.stringify({ results, errors }, null, 1));
const failed = results.filter((r) => !r.pass);
console.log(`page errors ${errors.length}`, errors.slice(0, 4));
console.log(`${results.length - failed.length}/${results.length} PASS${failed.length ? `; FAIL: ${failed.map((f) => `${f.section} ${f.key}`).join(', ')}` : ''}`);
await browser.close();
