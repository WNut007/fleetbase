// Read-only: what the running console registers in its menus (header / settings / admin / engine:fleet-ops), to map
// every link into the shared main menu (docs/cc-menu-redesign.md). Writes /out/nav-registry.json.
// Run: PERF_SCRIPT=nav-registry-probe.mjs PERF_ANALYZE=noop.mjs CONSOLE_PORT=4203 PERF_CRED=<file> sh scripts/perf/run.sh <out>
// The credential file is "email password" or labelled lines (email: / password:); values are never printed.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || `http://localhost:${process.env.CONSOLE_PORT || 4203}`;
const raw = fs.readFileSync('/cred', 'utf8');
const email = (raw.match(/^email:\s*(\S+)/m) || [])[1] || raw.trim().split(/\s+/)[0];
const password = (raw.match(/^password:\s*(.+?)\s*$/m) || [])[1] || raw.trim().split(/\s+/)[1];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal'], defaultViewport: { width: 1440, height: 900 } });
const page = await browser.newPage();
await page.setRequestInterception(true);
page.on('request', (req) => {
    const url = req.url();
    if (/\/(int|v1)\//.test(url) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && !/\/auth\/(login|session|two-fa|switch-organization)|\/int\/v1\/socket\/token(\?|$)/.test(url)) return req.abort('blockedbyclient');
    return req.continue();
});
await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await page.keyboard.press('Enter');
await page.waitForFunction(() => !location.pathname.startsWith('/auth'), { timeout: 90000 }).catch(() => {});
await sleep(8000);
const data = await page.evaluate(() => {
    const E = requirejs('ember').default;
    const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
    const o = [...app._applicationInstances][0];
    const universe = o.lookup('service:universe');
    const menu = o.lookup('service:universe/menu-service');
    const abilities = o.lookup('service:abilities');
    const pick = (i) => ({ id: i.id, slug: i.slug, title: i.title, route: i.route, section: i.section, view: i.view, icon: i.icon, permission: i.permission, priority: i.priority, registry: i.registry, component: typeof i.component === 'string' ? i.component : i.component ? 'class' : undefined, renderComponentInPlace: i.renderComponentInPlace, items: Array.isArray(i.items) ? i.items.map((x) => ({ slug: x.slug, title: x.title, route: x.route, view: x.view })) : undefined });
    const safe = (f) => { try { return f(); } catch (e) { return 'ERR ' + e.message; } };
    const can = (p) => { try { return abilities.can(p); } catch (e) { return 'THROW'; } };
    return {
        path: location.pathname,
        header: safe(() => menu.getHeaderMenuItems().map(pick)),
        settings: safe(() => menu.getSettingsMenuItems().map(pick)),
        settingsPanels: safe(() => menu.getSettingsMenuPanels().map(pick)),
        admin: safe(() => menu.getAdminMenuItems().map(pick)),
        adminPanels: safe(() => menu.getAdminMenuPanels().map(pick)),
        fleetOps: safe(() => menu.getMenuItems('engine:fleet-ops').map(pick)),
        fleetOpsPanels: safe(() => menu.getMenuPanels('engine:fleet-ops').map(pick)),
        userMenu: safe(() => menu.getUserMenuItems().map(pick)),
        orgMenu: safe(() => menu.getOrganizationMenuItems().map(pick)),
        installed: safe(() => Object.fromEntries(['@fleetbase/fleetops-engine', '@fleetbase/ledger-engine', '@fleetbase/iam-engine', '@fleetbase/dev-engine', '@fleetbase/registry-bridge-engine', '@fleetbase/ai-engine', '@fleetbase/vroom-engine', '@fleetbase/valhalla-engine', '@fleetbase/customer-portal-engine'].map((n) => [n, universe.isInstalled?.(n)]))),
        abilities: Object.fromEntries(['fleet-ops see extension', 'ledger see extension', 'iam see extension', 'developers see extension', 'registry-bridge see extension', 'fleet-ops list order', 'iam list user'].map((p) => [p, can(p)])),
        isAdmin: o.lookup('service:current-user').isAdmin,
        options: Object.keys(o.lookup('service:current-user').user?.meta ?? {}),
    };
});
fs.writeFileSync('/out/nav-registry.json', JSON.stringify(data, null, 2));
console.log('path', data.path, 'header', Array.isArray(data.header) ? data.header.length : data.header, 'fleetOps', Array.isArray(data.fleetOps) ? data.fleetOps.length : data.fleetOps);
await browser.close();
