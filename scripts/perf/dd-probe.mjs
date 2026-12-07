// Read-only (every non-GET API call except sign-in is aborted): cc-review-1 §8 — for each form / modal / drawer /
// panel, open every select and date picker inside it and check the options are fully visible, on top, inside the
// viewport and clickable (dd-check.mjs). /out/probe.json:
// { theme, width, height, items: [{ key, path, steps?: [ "css selector" | { text: "visible text" } ] }] }
// Output /out/dd.json, dd-*.png for failures, one shot per item.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { checkDropdowns } from './dd-check.mjs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || 'http://localhost:4203';
const CFG = JSON.parse(fs.readFileSync('/out/probe.json', 'utf8'));
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = '.next-content-overlay, .flb--modal, .modal.show, [role="dialog"], .ember-modal-dialog';
const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    protocolTimeout: 60000,
    args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal, MAP json.geoiplookup.io ~NOTFOUND, MAP ipapi.co ~NOTFOUND'],
    defaultViewport: { width: CFG.width || 1366, height: CFG.height || 768 },
});
const page = await browser.newPage();
page.setDefaultTimeout(30000);
const errors = [];
const blocked = [];
page.on('pageerror', (e) => errors.push(`${page.url().replace(BASE, '')}: ${e.message.slice(0, 140)} @ ${(e.stack || '').split('\n').slice(1, 3).join(' | ').slice(0, 220)}`));
// the settings form's leave guard (beforeunload) is accepted: the probe never saves, it only moves on
page.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()).catch(() => {}));
await page.setRequestInterception(true);
page.on('request', (req) => {
    if (/\/(int|v1)\//.test(req.url()) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && !/\/auth\/(login|session|two-fa)/.test(req.url())) {
        blocked.push(`${req.method()} ${new URL(req.url()).pathname}`);
        return req.abort('blockedbyclient');
    }
    return req.continue();
});
await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await page.keyboard.press('Enter');
await page.waitForFunction(() => !location.pathname.startsWith('/auth'), { timeout: 60000 }).catch(() => {});
await sleep(4000);
await page.evaluate((t) => localStorage.setItem('sc:ui-theme', t), CFG.theme || 'slate');
const thai = () =>
    page
        .evaluate(async () => {
            const E = requirejs('ember').default;
            const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
            const intl = [...app._applicationInstances][0].lookup('service:intl');
            if (intl.primaryLocale !== 'th-th') await intl.setLocale(['th-th']);
        })
        .catch(() => {});
// read-only accounts: open permission checks in the browser only (the API still refuses every write; nothing is
// granted in the database). Same stub as forms-probe.mjs.
const allowForms = () =>
    page.evaluate(() => {
        const E = requirejs("ember").default;
        const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
        const owners = [[...app._applicationInstances][0]];
        const engines = owners[0].lookup("router:main")._engineInstances ?? {};
        for (const inst of Object.values(engines)) owners.push(inst.main ?? Object.values(inst)[0]);
        for (const o of owners) {
            const a = o?.lookup?.("service:abilities");
            if (a && !a.__scOpen) { a.can = () => true; a.cannot = () => false; a.__scOpen = true; }
        }
    }).catch(() => {});
const clickStep = async (step) => {
    if (typeof step === 'string') {
        const el = await page.waitForSelector(step, { timeout: 15000 });
        await el.evaluate((e) => e.scrollIntoView({ block: 'center' }));
        const b = await el.boundingBox();
        await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    } else {
        const ok = await page.evaluate((txt) => {
            const cands = [...document.querySelectorAll('button, a, [role=menuitem], [role=button], li, .next-dd-item')].filter((e) => e.getBoundingClientRect().width > 0 && (e.innerText || '').trim().includes(txt));
            const el = cands.sort((a, b) => a.innerText.length - b.innerText.length)[0];
            if (!el) return false;
            el.click();
            return true;
        }, step.text);
        if (!ok) throw new Error(`step text not found: ${step.text}`);
    }
    await sleep(1500);
};
const results = [];
let shotNo = 0;
for (const item of CFG.items) {
    const t0 = Date.now();
    const entry = { key: item.key, path: item.path };
    try {
        // "list|target.route.name": load the list, open permission checks, then an in-app transition so the route
        // guards see the stub. Steps run after that.
        const [listPath, target] = item.path.split('|');
        await page.goto(`${BASE}${listPath}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForSelector('main', { timeout: 45000 }).catch(() => {});
        await sleep(item.wait || 4000);
        await allowForms();
        if (target) {
            await page.evaluate((r) => {
                const E = requirejs('ember').default;
                const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
                [...app._applicationInstances][0].lookup('service:router').transitionTo(r);
            }, target);
            await sleep(3500);
        }
        await thai();
        await sleep(800);
        for (const s of item.steps || []) await clickStep(s);
        const hasRoot = await page.evaluate((R) => [...document.querySelectorAll(R)].some((e) => e.getBoundingClientRect().width > 0), ROOT);
        entry.root = hasRoot ? 'overlay' : 'main';
        await page.screenshot({ path: `/out/${item.key}.png` }).catch(() => {});
        const dd = await checkDropdowns(page, hasRoot ? ROOT : 'main', { max: item.max || 10, shot: () => `/out/dd-${item.key}-${++shotNo}.png` });
        entry.natives = dd.natives;
        entry.dropdowns = [...dd];
    } catch (e) {
        entry.error = e.message.slice(0, 160);
    }
    entry.ms = Date.now() - t0;
    results.push(entry);
    const dd = entry.dropdowns || [];
    // a search-first list ("Type to search") that opens fully visible and on top passes the layout check
    const good = (d) => d.ok || d.dataOnly;
    console.log(`${entry.error ? 'ERROR' : dd.every(good) ? 'PASS ' : 'FAIL '} ${item.key} ${dd.filter(good).length}/${dd.length} natives=${entry.natives ?? '-'}${dd.some((d) => d.dataOnly) ? ` (search-first ${dd.filter((d) => d.dataOnly).length})` : ''} ${entry.error || ''}`);
    for (const d of dd.filter((d) => !good(d))) console.log(`      ${d.kind} "${d.label}": ${d.why} [${d.cls || ''}] inModal=${d.inModal} bodyScroll=${d.bodyScroll}`);
}
fs.writeFileSync('/out/dd.json', JSON.stringify({ base: BASE, theme: CFG.theme, at: new Date().toISOString(), errors, blocked: [...new Set(blocked)], results }, null, 1));
const all = results.flatMap((r) => r.dropdowns || []);
console.log(`page errors ${errors.length}; blocked writes ${blocked.length}; dropdowns ${all.filter((d) => d.ok || d.dataOnly).length}/${all.length} ok (${all.filter((d) => d.dataOnly).length} search-first) over ${results.length} items`);
await browser.close();
