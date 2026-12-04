// Read-only: Part 9a-2 check — table content rules (9a.3), drawer header/body (9a.4), drawer ⋯ menu (9a.5) in Thai,
// 3 themes. Writes PNGs + part9a2.json to /out. Settings (optional) from /out/probe.json { themes, lists, drawers }.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || 'http://localhost:4203';
const CFG = fs.existsSync('/out/probe.json') ? JSON.parse(fs.readFileSync('/out/probe.json', 'utf8')) : {};
const THEMES = CFG.themes || ['slate', 'light', 'midnight'];
const LISTS = CFG.lists || ['/fleet-ops/manage/issues', '/fleet-ops/maintenance/work-orders', '/fleet-ops/manage/drivers', '/fleet-ops/manage/vehicles', '/fleet-ops/connectivity/devices'];
// list path → drawer opened from its first row
const DRAWERS = CFG.drawers || ['/fleet-ops/connectivity/devices', '/fleet-ops/maintenance/parts', '/fleet-ops/manage/vehicles', '/fleet-ops/manage/drivers', '/fleet-ops/manage/fleets', '/fleet-ops/manage/contacts', '/fleet-ops/operations/orders', '/ledger/payments/wallets'];
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal'], defaultViewport: { width: 1536, height: 900, deviceScaleFactor: 1 } });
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
const slug = (p) => p.replace(/^\//, '').replace(/[/?=&:]/g, '_');
const thai = () =>
    page.evaluate(async () => {
        const E = requirejs('ember').default;
        const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
        await [...app._applicationInstances][0].lookup('service:intl').setLocale(['th-th']);
    });
const open = async (path) => {
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('tbody tr td, .next-view-container', { timeout: 30000 }).catch(() => {});
    await thai();
    await sleep(4500);
};
const tableFacts = () =>
    page.evaluate(() => {
        const cells = [...document.querySelectorAll('tbody td')];
        const text = (el) => (el.innerText || '').trim();
        const dates = [...document.querySelectorAll('tbody .sc-cell-date')].slice(0, 3).map(text);
        return {
            rows: document.querySelectorAll('tbody tr').length,
            dashCells: cells.filter((td) => text(td) === '-').length,
            emDashCells: cells.filter((td) => text(td) === '—').length,
            mutedEmpty: document.querySelectorAll('tbody .sc-cell-empty').length,
            priority: [...document.querySelectorAll('tbody .sc-priority')].slice(0, 4).map((p) => `${p.className.replace('sc-priority ', '')}:${text(p)}`),
            priorityPills: document.querySelectorAll('tbody .status-badge[class*="high-status"], tbody .status-badge[class*="low-status"], tbody .status-badge[class*="medium-status"]').length,
            ids: [...document.querySelectorAll('tbody td:first-child a, tbody td:nth-child(2) a')].slice(0, 3).map((a) => `${text(a)}${a.dataset.scTooltip ? ` (${a.dataset.scTooltip})` : ''}`),
            twoLine: document.querySelectorAll('tbody .sc-identity-sub').length,
            pillChips: document.querySelectorAll('tbody [data-test-resource-identity-meta-badge].rounded-lg').length,
            dates,
            fa: [...new Set([...document.querySelectorAll('svg.svg-inline--fa:not(.sc-ph-fa)')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.getAttribute('data-icon')))],
        };
    });
const drawerFacts = () =>
    page.evaluate(() => {
        const px = (el) => el && (({ width, height }) => `${Math.round(width)}x${Math.round(height)}`)(el.getBoundingClientRect());
        const head = document.querySelector('[data-test-drawer-header]');
        const panel = document.querySelector('.next-content-overlay-panel, .overlay-panel, .next-content-overlay') || document.body;
        const text = (el) => (el?.innerText || '').trim();
        const dashRows = [...panel.querySelectorAll('.field-value, .sc-detail-value, dd')].filter((el) => ['-', 'N/A'].includes(text(el))).length;
        return {
            sharedHeader: Boolean(head),
            tile: px(head?.querySelector('[data-test-drawer-header-tile]')),
            tileRadius: head?.querySelector('[data-test-drawer-header-tile]') && getComputedStyle(head.querySelector('[data-test-drawer-header-tile]')).borderRadius,
            tabs: [...panel.querySelectorAll('.tab-navigation .tab-item')].map((t) => `${(t.querySelector('.tab-label')?.innerText || '').trim()}${t.querySelector('.tab-badge') ? `(${t.querySelector('.tab-badge').innerText.trim()})` : ''}`),
            dates: [...panel.querySelectorAll('.field-value, .sc-detail-value')].map(text).filter((v) => /d{4}/.test(v) && /(พ.ย|ม.ค|ก.พ|มี.ค|เม.ย|พ.ค|มิ.ย|ก.ค|ส.ค|ก.ย|ต.ค|ธ.ค|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.test(v)).slice(0, 3),
            overlayTop: Math.round((document.querySelector('.next-content-overlay-panel, .next-content-overlay')?.getBoundingClientRect().top) ?? -1),
            title: text(head?.querySelector('[data-test-drawer-header-title]')),
            status: text(head?.querySelector('[data-test-drawer-header-status]')),
            meta: [...(head?.querySelectorAll('.sc-meta-chip') ?? [])].map(text),
            headerButtons: [...panel.querySelectorAll('.sc-header-btn, .next-view-header-right button.btn')].map((b) => b.getAttribute('aria-label') || text(b)).filter(Boolean),
            dangerHeaderButtons: panel.querySelectorAll('.next-view-header-right button.btn-danger, [data-test-header-icon-button="trash"]').length,
            statStrip: panel.querySelectorAll('.sc-stat-cell').length,
            oldKpiTiles: panel.querySelectorAll('.fleet-ops-kpi-tile').length,
            detailRows: panel.querySelectorAll('.sc-detail-row').length,
            missing: [...panel.querySelectorAll('[data-test-detail-missing]')].map(text),
            dashRows,
            upper: [...panel.querySelectorAll('h2, h3, .field-name')].filter((el) => getComputedStyle(el).textTransform === 'uppercase').length,
        };
    });
const out = {};
for (const theme of THEMES) {
    await page.evaluate((t) => localStorage.setItem('sc:ui-theme', t), theme);
    for (const path of LISTS) {
        const key = `${theme} list ${path}`;
        try {
            await open(path);
            out[key] = await tableFacts();
            await page.screenshot({ path: `/out/${theme}-list-${slug(path)}.png` });
        } catch (e) {
            out[key] = { error: e.message.slice(0, 160) };
        }
        console.log(key, JSON.stringify(out[key]).slice(0, 500));
    }
    for (const path of DRAWERS) {
        const key = `${theme} drawer ${path}`;
        try {
            await open(path);
            const opener = await page.$('tbody tr:first-child td a, tbody tr:first-child [data-test-identity-button]');
            if (!opener) throw new Error('no row to open');
            await opener.evaluate((el) => el.click()); // a sticky first column can cover the link for a mouse click
            await page.waitForSelector('[data-test-drawer-header], .next-view-header-right', { timeout: 20000 }).catch(() => {});
            await thai();
            await sleep(3000);
            out[key] = await drawerFacts();
            await page.screenshot({ path: `/out/${theme}-drawer-${slug(path)}.png` });
            const more = await page.$('[data-test-header-more] button, [data-test-header-icon-button="dots-three-bold"]');
            if (more) {
                await more.click();
                await sleep(600);
                out[key].menu = await page.evaluate(() => [...document.querySelectorAll('.next-dd-menu .next-dd-item, .next-dd-menu .next-dd-menu-seperator')].map((el) => (el.classList.contains('next-dd-menu-seperator') ? '|' : `${(el.innerText || '').trim()}${el.classList.contains('sc-dd-item-danger') ? ' [red]' : ''}`)));
                await page.screenshot({ path: `/out/${theme}-drawer-${slug(path)}-menu.png` });
                await page.keyboard.press('Escape');
            }
        } catch (e) {
            out[key] = { ...(out[key] ?? {}), error: e.message.slice(0, 160) };
        }
        console.log(key, JSON.stringify(out[key]).slice(0, 600));
    }
}
out.errors = errors;
fs.writeFileSync('/out/part9a2.json', JSON.stringify(out, null, 1));
console.log('page errors', errors.length, errors.slice(0, 6));
await browser.close();
