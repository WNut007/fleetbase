// Sign in like a person does and follow the flow to the console: URL changes, API calls with status, full page
// loads and errors, then a screenshot. Every non-GET call except the sign-in ones is blocked and listed.
// Run: PERF_SCRIPT=signin-flow.mjs PERF_ANALYZE=noop.mjs CONSOLE_PORT=4203 PERF_CRED=<file> sh scripts/perf/run.sh <out>
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || `http://localhost:${process.env.CONSOLE_PORT || 4203}`;
const raw = fs.readFileSync('/cred', 'utf8');
const email = (raw.match(/^email:\s*(\S+)/m) || [])[1] || raw.trim().split(/\s+/)[0];
const password = (raw.match(/^password:\s*(.+?)\s*$/m) || [])[1] || raw.trim().split(/\s+/)[1];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal, MAP json.geoiplookup.io ~NOTFOUND, MAP ipapi.co ~NOTFOUND'],
    defaultViewport: { width: 1440, height: 900 },
});
const page = await browser.newPage();
const t0 = Date.now();
const log = [];
const add = (s) => log.push(`${String(Date.now() - t0).padStart(6)} ${s}`);
page.on('pageerror', (e) => add(`PAGEERROR ${e.message.slice(0, 200)}`));
page.on('console', (m) => ['error', 'warn'].includes(m.type()) && add(`console.${m.type()} ${m.text().slice(0, 200)}`));
page.on('framenavigated', (f) => f === page.mainFrame() && add(`URL ${f.url().replace(BASE, '')}`));
page.on('response', (r) => /\/int\//.test(r.url()) && add(`${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, '').slice(0, 110)}`));
page.on('requestfailed', (r) => /\/int\//.test(r.url()) && add(`FAILED ${r.method()} ${r.url().slice(0, 110)} ${r.failure()?.errorText}`));
await page.setRequestInterception(true);
page.on('request', (req) => {
    const write = /\/int\//.test(req.url()) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method());
    if (write && !/\/auth\/(login|session|two-fa)|\/int\/v1\/socket\/token(\?|$)/.test(req.url())) return req.abort('blockedbyclient');
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()) add(`FULL LOAD ${req.url().replace(BASE, '')}`);
    return req.continue();
});
const tabB = await browser.newPage();
await tabB.setRequestInterception(true);
tabB.on('request', (r) => { if (/fleetbase.config.json/.test(r.url())) { add('TAB-B config request fails'); return r.abort(); } if (/\/int\//.test(r.url())) add('TAB-B ' + r.method() + ' ' + r.url().slice(0, 80)); return r.continue(); });
tabB.on('requestfailed', (r) => /\/int\//.test(r.url()) && add('TAB-B FAILED ' + r.url().slice(0, 80) + ' ' + r.failure()?.errorText));
await tabB.goto(BASE + '/', { waitUntil: 'networkidle2', timeout: 90000 });
await page.bringToFront();
await page.goto(`${BASE}/`, { waitUntil: 'networkidle2', timeout: 90000 });
await page.waitForSelector('#sc-login-password', { timeout: 60000 });
await page.type('#sc-login-email', email);
await page.type('#sc-login-password', password);
add('--- sign in');
await page.click('[data-test-sign-in]');
const step = await Promise.race([
    page.waitForSelector('.sc-org-step', { timeout: 45000 }).then(() => 'organization step', () => 'no organization step'),
    page.waitForSelector('#sc-nav', { timeout: 45000 }).then(() => 'console', () => 'none'),
]);
add(`--- ${step}`);
await sleep(2500);
const row = await page.$('[data-test-org-row].is-current, [data-test-org-row]');
if (row) {
    add('--- pick organization');
    await row.click().catch(() => {});
}
await page.waitForSelector('#sc-nav [data-test-nav-item]', { timeout: 45000 }).catch(() => add('--- menu never rendered'));
await sleep(8000);
await page.screenshot({ path: '/out/signin-console.png' });
add(`--- end at ${page.url().replace(BASE, '')} menu=${!!(await page.$('#sc-nav'))}`);
fs.writeFileSync('/out/signin-flow.txt', log.join('\n'));
console.log(log.join('\n'));
await browser.close();
