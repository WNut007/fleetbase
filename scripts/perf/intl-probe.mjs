// Read-only: which resource.* labels the running console's intl service knows (th-th / en-us).
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || 'http://localhost:4203';
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal'] });
const page = await browser.newPage();
await page.setRequestInterception(true);
page.on('request', (req) => (/\/(int|v1)\//.test(req.url()) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && !/\/auth\//.test(req.url()) ? req.abort() : req.continue()));
await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 90000 });
await (await page.$('input[type=email], input[name=identity], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation().catch(() => {})]);
await page.goto(`${BASE}/fleet-ops/maintenance/parts`, { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 8000));
await page.evaluate(async () => { const E = requirejs('ember').default; const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size); await [...app._applicationInstances][0].lookup('service:intl').setLocale(['th-th']); });
const r = await page.evaluate(() => {
    const E = requirejs('ember').default;
    const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
    const o = [...app._applicationInstances][0];
    const intl = o.lookup('service:intl');
    const keys = ['resource.part', 'resource.wallet', 'resource.vehicle', 'resource.driver', 'resource.user', 'fleetops-ui.menu.parts'];
    const out = {};
    for (const loc of ['th-th', 'en-us']) out[loc] = keys.map((k) => `${k}=${intl.exists(k, loc) ? intl.t(k, { locale: loc }) : 'MISSING'}`);
    out.locale = intl.locale;
    out.label = o.lookup('service:crud').modelLabel('part');
    const eng = o.lookup('service:engine-manager')?.loadedEngines ?? null;
    try { const pa = o.lookup('service:part-actions') ; out.hostPartActions = pa && [pa.modelName, pa.resourceLabel]; } catch (e) { out.hostPartActions = e.message.slice(0, 80); }
    try { const owner = window.__fo; } catch {}
    out.exists = intl.exists('resource.part');
    return out;
});
r.engine = await page.evaluate(async () => {
    const E = requirejs('ember').default;
    const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
    const o = [...app._applicationInstances][0];
    const engines = o.lookup('router:main')._engineInstances ?? {};
    const out = {};
    for (const [name, inst] of Object.entries(engines)) {
        const e = inst.main ?? Object.values(inst)[0];
        if (!/fleetops/.test(name)) continue;
        const pa = e.lookup('service:part-actions');
        out[name] = [pa.modelName, pa.resourceLabel, e.lookup('service:intl') === o.lookup('service:intl')];
        pa.delete({ name: 'ทดสอบ', get: (k) => (k === 'name' ? 'ทดสอบ' : undefined) });
        await new Promise((r) => setTimeout(r, 1200));
        out.modalText = [...document.querySelectorAll('.modal, [class*=modal-dialog], [class*=modal-content]')].map((m) => (m.innerText || '').trim().replace(/s+/g, ' ')).filter(Boolean).slice(0, 2);
        out.modalButtons = [...document.querySelectorAll('.modal-footer button, .flb--modal-footer button')].map((b) => b.innerText.trim());
        o.lookup('service:modals-manager').done?.();
    }
    return out;
});
await page.screenshot({ path: '/out/confirm.png' });
console.log(JSON.stringify(r, null, 1));
await browser.close();
