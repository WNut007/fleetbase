// One-off probe: switch map -> table on the live console and report rows, DOM nodes per column, and listeners.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const HOST_RULES = `${process.env.CONSOLE_PORT && process.env.CONSOLE_PORT !== '4200' ? `MAP localhost:4200 host.docker.internal:${process.env.CONSOLE_PORT}, ` : ''}MAP localhost host.docker.internal`;
const BASE = 'http://localhost:4200';
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', `--host-resolver-rules=${HOST_RULES}`], defaultViewport: { width: 1600, height: 1000 } });
const page = await browser.newPage();
await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({ timeout: 60000 }).catch(() => {})]);
// Dumps the rendered markup of one orders-table row, cell by cell (header label + outerHTML), plus node counts.
await page.goto(`${BASE}/fleet-ops?layout=table`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].filter((tr) => tr.offsetParent !== null).length >= 5, { timeout: 120000 });
await sleep(1500);
const out = await page.evaluate(() => {
    const t = [...document.querySelectorAll('.next-table-wrapper > table')].find((x) => x.offsetParent !== null);
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    const tr = t.querySelector('tbody tr');
    return [...tr.children].map((td, i) => ({ col: heads[i], nodes: td.getElementsByTagName('*').length + 1, html: td.outerHTML.replace(/\s+/g, ' ') }));
});
fs.writeFileSync('/out/cell-dom.json', JSON.stringify(out, null, 2));
for (const c of out) console.log(`${c.col} [${c.nodes}]`);
await browser.close();
