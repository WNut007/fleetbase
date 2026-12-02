// Read-only live-map sidebar check (signing in is the only write): per theme, the fleet tree sidebar, the map control
// stack with a hovered tooltip, plus a full-page shot. Theme set only in the browser (localStorage), Thai in the
// browser only. Writes /out/<theme>-sidebar.png, <theme>-controls.png, <theme>-live-map.png and /out/sidebar.json.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');

const BASE = process.env.UI_BASE || 'http://localhost:4203';
const THEMES = (process.env.THEMES || 'light,slate,midnight').split(',');
const LOCALE = process.env.UI_LOCALE || 'th-th';
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal, MAP json.geoiplookup.io ~NOTFOUND, MAP ipapi.co ~NOTFOUND'],
    defaultViewport: { width: 1536, height: 900 },
});
const page = await browser.newPage();
const errors = [];
const blocked = [];
page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
await page.setRequestInterception(true);
page.on('request', (req) => {
    const url = req.url();
    if (/\/(int|v1)\//.test(url) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && !/\/auth\/(login|session|two-fa)/.test(url)) {
        blocked.push(`${req.method()} ${new URL(url).pathname}`);
        return req.abort('blockedbyclient');
    }
    return req.continue();
});

await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({ timeout: 60000 }).catch(() => {})]);
await sleep(4000);

async function setLocale() {
    await page.evaluate(async (locale) => {
        const E = requirejs('ember').default;
        const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
        const intl = [...app._applicationInstances][0].lookup('service:intl');
        if (intl.primaryLocale !== locale) await intl.setLocale([locale]);
    }, LOCALE);
    await sleep(800);
}

async function clip(selector, path, pad = 0) {
    const box = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, width: r.width, height: r.height };
    }, selector);
    if (!box) return false;
    await page.screenshot({ path, clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + pad * 2, height: Math.min(900 - box.y, box.height + pad * 2) } });
    return true;
}

const report = {};
for (const theme of THEMES) {
    await page.evaluate((t) => localStorage.setItem('sc:ui-theme', t), theme);
    await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForSelector('[data-test-operations-monitor-team]', { timeout: 60000 }).catch(() => {});
    await sleep(8000);
    await setLocale();
    await sleep(1500);
    const info = await page.evaluate(() => {
        const q = (s) => document.querySelector(s);
        const px = (el) => (el ? `${el.offsetWidth}x${el.offsetHeight}` : null);
        const tab = q('.sc-ops-tab.is-active');
        const navIcon = q('.next-sidebar .next-nav-item-icon-container svg, .next-sidebar-navigator-item-icon svg');
        const buttons = [...document.querySelectorAll('.sc-map-controls .toolbar-button')];
        return {
            theme: document.documentElement.dataset.theme,
            teams: document.querySelectorAll('[data-test-operations-monitor-team]').length,
            firstTeam: q('[data-test-operations-monitor-team]')?.innerText.replace(/\s+/g, ' ').trim(),
            firstBadge: q('[data-test-operations-monitor-online-badge]')?.textContent.trim(),
            childRows: document.querySelectorAll('.sc-ops-child').length,
            childDotsBeforeName: [...document.querySelectorAll('.sc-ops-child')].filter((r) => r.firstElementChild?.matches('.rounded-full, [class*="h-1.5"]')).length,
            activeTabBg: tab && getComputedStyle(tab).backgroundColor,
            accentBg: getComputedStyle(document.documentElement).getPropertyValue('--accent-bg').trim(),
            navIconPx: px(navIcon),
            teamMenuButton: px(q('.sc-ops-team-actions .sc-header-btn')),
            controlButtons: buttons.length,
            controlSizes: [...new Set(buttons.map((b) => `${b.offsetWidth}x${b.offsetHeight}`))],
            controlRadius: buttons[0] && getComputedStyle(buttons[0]).borderRadius,
            countChip: q('.sc-map-count-chip')?.textContent.trim(),
            controlLabels: buttons.map((b) => b.getAttribute('aria-label')),
        };
    });
    report[theme] = info;
    await clip('.next-sidebar', `/out/${theme}-sidebar.png`);
    // hover a control: the Thai chip tooltip to its right
    const target = await page.$('#map-toolbar-view-orders-button');
    if (target) {
        await target.hover();
        await sleep(700);
        report[theme].tooltip = await page.evaluate(() => {
            const tip = document.querySelector('.sc-tooltip.is-visible');
            return tip ? { text: tip.textContent, placement: tip.dataset.placement } : null;
        });
    }
    await clip('.sc-map-controls', `/out/${theme}-controls.png`, 160);
    await page.mouse.move(900, 600);
    await sleep(400);
    await page.screenshot({ path: `/out/${theme}-live-map.png` });
    console.log('shots', theme);
}
console.log(JSON.stringify({ report, pageErrors: errors, blockedWrites: blocked.length }, null, 1));
fs.writeFileSync('/out/sidebar.json', JSON.stringify({ report, errors, blocked }, null, 1));
await browser.close();
