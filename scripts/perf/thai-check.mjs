// Thai formatting spot-check: logs in, switches the client to th-th (no server-side locale change), visits the live map
// panel, orders table, an order's details and the dashboard, screenshots each and samples dates / numbers / relative
// times / currency from the visible text. Writes /out/thai-*.png and /out/thai-check.json.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const HOST_RULES = `${process.env.CONSOLE_PORT && process.env.CONSOLE_PORT !== '4200' ? `MAP localhost:4200 host.docker.internal:${process.env.CONSOLE_PORT}, ` : ''}MAP localhost host.docker.internal`;
const BASE = 'http://localhost:4200';
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox', `--host-resolver-rules=${HOST_RULES}`, '--window-size=1600,1000', '--lang=th-TH'],
    defaultViewport: { width: 1600, height: 1000 },
});
const page = await browser.newPage();
page.setDefaultTimeout(60000);
await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]');
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation().catch(() => {})]);

const inApp = (fnBody, arg) => page.evaluate((body, a) => {
    const E = requirejs('ember').default;
    const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
    const inst = [...app._applicationInstances][0];
    return new Function('inst', 'a', body)(inst, a);
}, fnBody, arg);
const toThai = async () => { await inApp(`inst.lookup('service:intl').setLocale(['th-th']); return inst.lookup('service:intl').primaryLocale;`); await sleep(1500); };
const go = async (url) => { await inApp(`return inst.lookup('service:router').transitionTo(a).then(() => 1, () => 0);`, url); await sleep(6000); };

const sample = () => page.evaluate(() => {
    const t = document.body.innerText;
    const all = (re) => [...new Set(t.match(re) || [])];
    return {
        dateLike: all(/[^\n]{0,25}\b(20|25)\d{2}\b[^\n]{0,12}/g).slice(0, 10),
        yearsCE: (t.match(/\b20\d{2}\b/g) || []).length,
        yearsBE: (t.match(/\b25\d{2}\b/g) || []).length,
        thousands: all(/[^\s]{0,6}\d{1,3}(,\d{3})+(\.\d+)?[^\s]{0,6}/g).slice(0, 10),
        relative: all(/[^\n]{0,10}(ประมาณ|ที่แล้ว|ในอีก|เมื่อสักครู่|ไม่ถึง)[^\n]{0,20}/g).slice(0, 10),
        currency: all(/[^\n]{0,15}(฿|THB|บาท|\$|USD)[^\n]{0,15}/g).slice(0, 10),
    };
});

const result = {};
async function shot(name) {
    await page.screenshot({ path: `/out/thai-${name}.png` });
    result[name] = { url: page.url(), ...(await sample()) };
    console.log(`== ${name} ${page.url()}\n${JSON.stringify(result[name], null, 1)}`);
}

await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.leaflet-container', { timeout: 120000 });
await sleep(4000);
if (process.env.THAI_BOOT) {
    // boot in Thai the way a Thai user does: the locale option is read at application start (client storage only)
    await inApp(`inst.lookup('service:current-user').setOption('locale', 'th-th'); return 1;`);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.leaflet-container', { timeout: 120000 });
    await sleep(4000);
}
console.log('locale ->', await inApp(`inst.lookup('service:intl').setLocale(['th-th']); return inst.lookup('service:intl').primaryLocale;`));
await sleep(5000);
await shot('1-live-map-panel');

// map drawer (vehicles tab, "updated" column = date-fns relative time)
await inApp(`const eng = Object.values(inst.lookup('router:main')._engineInstances['@fleetbase/fleetops-engine'] || {})[0];
    const d = eng.lookup('service:map-drawer'); d.maximize(); return 1;`);
await sleep(2000);
await page.evaluate(() => {
    const els = [...document.querySelectorAll('a, button, [role=tab], li, span')].filter((e) => e.textContent.trim() === 'รถ' && e.getBoundingClientRect().top > 600);
    (els.find((e) => e.closest('a, button, [role=tab], li')) || els[0])?.click();
});
await sleep(6000);
await shot('1b-live-map-drawer');
await inApp(`const eng = Object.values(inst.lookup('router:main')._engineInstances['@fleetbase/fleetops-engine'] || {})[0];
    eng.lookup('service:map-drawer').minimize(); return 1;`);
await sleep(1500);

await page.click('#ops-table-view-button');
await page.waitForFunction(() => document.querySelectorAll('tbody tr').length >= 3, { timeout: 60000 });
await sleep(3000);
await shot('2-orders-table');

// first order's details: click the first row's id link
const link = await page.$('tbody tr a');
if (link) { await link.click(); await sleep(7000); await shot('3-order-details'); } else console.log('no order link found in table');

await go('console.home');
await toThai();
await sleep(3000);
await shot('4-dashboard');
fs.writeFileSync('/out/thai-check.json', JSON.stringify(result, null, 2));
await browser.close();
