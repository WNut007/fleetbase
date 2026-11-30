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
await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.leaflet-container', { timeout: 120000 });
await sleep(6000);
const domBefore = await page.evaluate(() => document.getElementsByTagName('*').length);
await page.click('#ops-table-view-button');
await page.waitForFunction(() => document.querySelectorAll('tbody tr').length >= 5, { timeout: 60000 });
await sleep(3000);
const r = await page.evaluate(() => {
    const heads = [...document.querySelectorAll('thead th')].map((th) => th.innerText.trim().slice(0, 20));
    const rows = [...document.querySelectorAll('tbody tr')];
    const per = heads.map(() => 0);
    rows.forEach((tr) => [...tr.children].forEach((td, i) => { per[i] = (per[i] || 0) + td.getElementsByTagName('*').length + 1; }));
    const table = document.querySelector('.next-table-wrapper') || document.querySelector('table');
    return { rows: rows.length, columns: heads.length, heads, nodesPerColumn: per, tableNodes: table.getElementsByTagName('*').length, docNodes: document.getElementsByTagName('*').length,
        mapStillInDom: !!document.querySelector('.leaflet-container') };
});
console.log(JSON.stringify({ domBefore, ...r }, null, 1));
await browser.close();
