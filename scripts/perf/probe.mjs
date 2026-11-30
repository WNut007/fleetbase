// One-off: DOM structure of the orders table (what each row costs). Same login as trace-switch.mjs.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
// Console served from host port CONSOLE_PORT (default 4200) under the same origin, so the API's CORS still matches.
const HOST_RULES = `${process.env.CONSOLE_PORT && process.env.CONSOLE_PORT !== '4200' ? `MAP localhost:4200 host.docker.internal:${process.env.CONSOLE_PORT}, ` : ''}MAP localhost host.docker.internal`;
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', `--host-resolver-rules=${HOST_RULES}`], defaultViewport: { width: 1600, height: 1000 } });
const page = await browser.newPage();
await page.goto('http://localhost:4200/auth/login', { waitUntil: 'networkidle2' });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation().catch(() => {})]);
await page.goto('http://localhost:4200/fleet-ops?layout=table', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.querySelectorAll('tbody tr').length >= 5, { timeout: 90000 });
await new Promise((r) => setTimeout(r, 3000));
const r = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('tbody tr')];
    const count = (root) => root.querySelectorAll('*').length;
    const cells = [...rows[0].children].map((td, i) => ({ i, els: count(td), cls: td.firstElementChild?.className?.toString().slice(0, 60), text: td.textContent.trim().slice(0, 30) }));
    const tags = {};
    for (const e of document.querySelector('tbody').querySelectorAll('*')) tags[e.tagName] = (tags[e.tagName] || 0) + 1;
    return {
        rows: rows.length, cols: rows[0].children.length, docEls: document.querySelectorAll('*').length, tbodyEls: count(document.querySelector('tbody')),
        theadEls: count(document.querySelector('thead')), resizers: document.querySelectorAll('[class*=resiz]').length,
        dropdowns: document.querySelectorAll('.ember-basic-dropdown-trigger').length, svgs: document.querySelector('tbody').querySelectorAll('svg').length,
        tags, cells,
    };
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
