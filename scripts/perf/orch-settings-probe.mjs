// F4 orchestrator settings probe (read-only: non-GET API calls are blocked). The settings page shows the route
// planning rules: driving per day, continuous driving, rest, default hours, company depot, and no old max-travel field.
// Output /out/orch-settings.json + PNG. Env UI_BASE, UI_LOCALE.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || 'http://localhost:4205';
const LOCALE = process.env.UI_LOCALE || 'th-th';
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { checks: [], errors: [], blocked: [], net: [] };
let logNet = false;

const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    protocolTimeout: 180000,
    args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal, MAP json.geoiplookup.io ~NOTFOUND, MAP ipapi.co ~NOTFOUND'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => out.errors.push(`${page.url()} ${e.message.slice(0, 200)}`));
page.on('console', (m) => {
    if (m.type() === 'error') out.errors.push(`console ${m.text().slice(0, 300)}`);
});
await page.setRequestInterception(true);
page.on('request', async (req) => {
    const url = req.url();
    if (req.method() === 'GET' && /\/int\/v1\/users(\/me(\?|$)|\?(.*&)?me=)/.test(url)) {
        try {
            const r = await fetch(url.replace('//localhost', '//host.docker.internal'), { headers: req.headers() });
            const headers = {};
            r.headers.forEach((v, k) => {
                if (!/^(content-encoding|content-length|transfer-encoding|connection)$/.test(k)) headers[k] = v;
            });
            const body = (await r.text()).replace(/"locale":"[A-Za-z-]*"/g, `"locale":"${LOCALE}"`);
            return req.respond({ status: r.status, headers, body });
        } catch {
            return req.continue();
        }
    }
    if (req.method() === 'GET' && /\/int\/v1\/users\/locale(\?|$)/.test(url)) {
        const origin = req.headers().origin || new URL(BASE).origin;
        return req.respond({
            status: 200,
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' },
            body: JSON.stringify({ locale: LOCALE }),
        });
    }
    if (/\/(int|v1)\//.test(url) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && !/\/auth\/(login|session|two-fa)|\/int\/v1\/socket\/token(\?|$)/.test(url)) {
        out.blocked.push(`${req.method()} ${new URL(url).pathname}`);
        return req.abort('blockedbyclient');
    }
    return req.continue();
});
page.on('dialog', (d) => d.dismiss().catch(() => {}));
page.on('response', (res) => {
    if (logNet && /\/(int|v1)\//.test(res.url())) out.net.push(`${res.request().method()} ${new URL(res.url()).pathname} ${res.status()}`);
});
const SIZES = (process.env.ONLY || '1366x768').split(',').map((s) => s.split('x').map(Number));
await page.setViewport({ width: SIZES[0][0], height: SIZES[0][1] });
await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await page.keyboard.press('Enter');
await page.waitForFunction(() => !location.pathname.startsWith('/auth'), { timeout: 60000 }).catch(() => {});
await sleep(4000);


await page.goto(BASE + '/fleet-ops/settings/orchestrator', { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForSelector('[data-test-orchestrator-max-driving]', { timeout: 60000 }).catch(() => {});
await sleep(2500);
const read = await page.evaluate(() => {
    const val = (sel) => document.querySelector(sel + ' input')?.value ?? document.querySelector(sel)?.value ?? null;
    const text = document.body.innerText;
    return {
        maxDriving: val('[data-test-orchestrator-max-driving]'),
        maxContinuous: val('[data-test-orchestrator-max-continuous]'),
        rest: val('[data-test-orchestrator-driving-break]'),
        start: document.querySelector('[data-test-orchestrator-default-start]')?.value ?? null,
        end: document.querySelector('[data-test-orchestrator-default-end]')?.value ?? null,
        depotBox: !!document.querySelector('[data-test-orchestrator-depot]'),
        depotText: document.querySelector('[data-test-orchestrator-depot]')?.innerText?.trim()?.slice(0, 80) ?? null,
        thaiLabels: ['เวลาขับต่อวัน', 'ขับต่อเนื่องได้ก่อนพัก', 'เวลาพัก', 'เวลาทำงานปกติ', 'คลังหลักของบริษัท'].filter((t) => text.includes(t)),
        oldField: text.includes('เวลาเดินทางสูงสุด') || text.includes('Maximum travel time per trip'),
        rawKeys: (text.match(/orchestrator\.[a-z-]+/g) || []).slice(0, 5),
    };
});
const check = (name, ok, detail) => out.checks.push({ name, ok: !!ok, detail });
check('daily driving 8 h', read.maxDriving === '8', read.maxDriving);
check('continuous 4 h', read.maxContinuous === '4', read.maxContinuous);
check('rest 30 min', read.rest === '30', read.rest);
check('default hours 08:00-18:00', read.start === '08:00' && read.end === '18:00', read.start + '-' + read.end);
check('depot picker shown', read.depotBox, read.depotText);
check('Thai labels', read.thaiLabels.length === 5, read.thaiLabels.join(','));
check('old max travel field gone', !read.oldField, read.oldField);
check('no raw translation keys', read.rawKeys.length === 0, read.rawKeys.join(','));
await page.screenshot({ path: '/out/orch-settings.png', fullPage: true });
out.pass = out.checks.filter((c) => c.ok).length + '/' + out.checks.length;
fs.writeFileSync('/out/orch-settings.json', JSON.stringify(out, null, 1));
console.log(out.pass, JSON.stringify(out.checks.filter((c) => !c.ok)), 'errors', out.errors.length, 'blocked', out.blocked.length);
await browser.close();
