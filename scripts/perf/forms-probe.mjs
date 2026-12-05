// Read-only (every non-GET API request except sign-in is aborted): create panels / modals — position vs the app
// header, sticky header/footer, Save visible without scrolling, surfaces. Settings from /out/probe.json
// { themes, items: [{ key, path, click? (selector to open a modal/panel after load) }] }.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || 'http://localhost:4203';
const CFG = JSON.parse(fs.readFileSync('/out/probe.json', 'utf8'));
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal'], defaultViewport: { width: CFG.width || 1440, height: 900 } });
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
// Client-side only: the read-only account cannot open create forms, so the browser's permission checks answer yes.
// Nothing is granted in the database, and every write request is still aborted above.
const allowForms = () =>
    page.evaluate(() => {
        const E = requirejs('ember').default;
        const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
        const owners = [[...app._applicationInstances][0]];
        const engines = owners[0].lookup('router:main')._engineInstances ?? {};
        for (const inst of Object.values(engines)) owners.push(inst.main ?? Object.values(inst)[0]);
        for (const o of owners) {
            const a = o?.lookup?.('service:abilities');
            if (a && !a.__scOpen) { a.can = () => true; a.cannot = () => false; a.__scOpen = true; }
        }
    });
const thai = () =>
    page.evaluate(async () => {
        const E = requirejs('ember').default;
        const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
        await [...app._applicationInstances][0].lookup('service:intl').setLocale(['th-th']);
    });
const facts = () =>
    page.evaluate(() => {
        const r = (el) => el && (({ top, bottom, left, right, height }) => ({ top: Math.round(top), bottom: Math.round(bottom), left: Math.round(left), right: Math.round(right), h: Math.round(height) }))(el.getBoundingClientRect());
        const vis = (el) => el && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';
        const header = document.querySelector('.next-view-header, header.next-view-header, #next-view-header, .next-header');
        const modal = [...document.querySelectorAll('.modal-dialog, .flb--modal .modal-content, .modal-content')].find(vis);
        const panel = [...document.querySelectorAll('.next-content-overlay-panel, .next-content-overlay')].find(vis);
        const box = modal || panel;
        const save = box && [...box.querySelectorAll('button')].find((b) => /บันทึก|สร้าง|Save|Create/.test(b.innerText) && vis(b));
        const bg = (el) => el && getComputedStyle(el).backgroundColor;
        const body = box && (box.querySelector('.modal-body, .next-content-overlay-panel-body, .overlay-body, .next-content-panel-body') || null);
        const head = box && box.querySelector('.modal-header, .next-content-overlay-panel-header, .overlay-header, [data-test-drawer-header]');
        const foot = box && box.querySelector('.modal-footer, .next-content-overlay-panel-footer, .overlay-footer, .sc-panel-footer');
        return {
            kind: modal ? 'modal' : panel ? 'panel' : 'none',
            appHeader: r(header),
            box: r(box),
            title: (head?.innerText || '').trim().split('\n')[0],
            save: save && { text: save.innerText.trim(), ...r(save), visible: save.getBoundingClientRect().bottom <= innerHeight && save.getBoundingClientRect().top >= 0 },
            surfaces: { head: bg(head), body: bg(body), foot: bg(foot), box: bg(box) },
            footSticky: foot && getComputedStyle(foot).position,
            upper: [...(box?.querySelectorAll('h1,h2,h3,h4,.section-title,.field-name,label') ?? [])].filter((el) => getComputedStyle(el).textTransform === 'uppercase').map((el) => el.innerText.trim()).slice(0, 4),
        };
    });
const out = {};
for (const theme of CFG.themes || ['slate']) {
    await page.evaluate((t) => localStorage.setItem('sc:ui-theme', t), theme);
    for (const item of CFG.items) {
        const key = `${theme} ${item.key}`;
        try {
            const [listPath, rest] = item.path.split('|');
            await page.goto(`${BASE}${listPath}`, { waitUntil: 'domcontentloaded' });
            await sleep(4000);
            await allowForms();
            if (rest) {
                // in-app transition so the stubbed permission checks apply to the route guards
                await page.evaluate((r) => { const E = requirejs('ember').default; const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size); [...app._applicationInstances][0].lookup('service:router').transitionTo(r); }, rest);
                await sleep(3500);
            }
            await thai();
            await sleep(1500);
            if (item.click) {
                const el = await page.waitForSelector(item.click, { timeout: 15000 });
                await el.evaluate((e) => e.click());
                await sleep(2500);
            }
            out[key] = await facts();
            await page.screenshot({ path: `/out/${theme}-${item.key}.png` });
            if (item.scroll !== false) {
                await page.evaluate(() => {
                    const box = [...document.querySelectorAll('.modal-body, .next-content-overlay-panel-body, .overlay-body, .next-content-overlay-panel .overflow-y-auto, .next-content-overlay-panel')].filter((e) => e.scrollHeight > e.clientHeight);
                    box.forEach((b) => (b.scrollTop = b.scrollHeight));
                });
                await sleep(800);
                await page.screenshot({ path: `/out/${theme}-${item.key}-bottom.png` });
            }
        } catch (e) {
            out[key] = { error: e.message.slice(0, 160) };
        }
        console.log(key, JSON.stringify(out[key]).slice(0, 700));
    }
}
out.errors = errors;
fs.writeFileSync('/out/forms.json', JSON.stringify(out, null, 1));
console.log('page errors', errors.length, errors.slice(0, 4));
await browser.close();
