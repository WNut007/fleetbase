// Console main menu redesign (docs/cc-menu-redesign.md): screenshots + checks on the candidate (console :4203).
// 1440x900, Slate: vertical, icon rail with a label tip, horizontal with a drop-down open, search "รถ", search
// "invoice", a drag in progress; Midnight: vertical; phone 390x844: the drawer. Thai UI (set in the browser only).
// Read-only against the shared DB: only the sign-in calls may write; every other non-GET call (the menu order PUT
// included) is blocked and listed, so the drag shot never saves. The drag is shown with synthetic dragstart /
// dragover events and cancelled with dragend.
// Run: PERF_SCRIPT=menu-shots.mjs PERF_ANALYZE=noop.mjs CONSOLE_PORT=4203 PERF_CRED=<file> sh scripts/perf/run.sh <out>
// The credential file is "email password" or labelled lines (email: / password:); values are never printed.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.UI_BASE || `http://localhost:${process.env.CONSOLE_PORT || 4203}`;
const raw = fs.readFileSync('/cred', 'utf8');
const email = (raw.match(/^email:\s*(\S+)/m) || [])[1] || raw.trim().split(/\s+/)[0];
const password = (raw.match(/^password:\s*(.+?)\s*$/m) || [])[1] || raw.trim().split(/\s+/)[1];
const PAGE = '/fleet-ops/manage/drivers';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal, MAP json.geoiplookup.io ~NOTFOUND, MAP ipapi.co ~NOTFOUND'],
    defaultViewport: { width: 1440, height: 900 },
});
const page = await browser.newPage();
const errors = [];
const blocked = [];
const navOrderCalls = [];
page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
await page.setRequestInterception(true);
page.on('request', (req) => {
    const url = req.url();
    if (url.includes('ui-preferences/nav-order')) navOrderCalls.push(`${req.method()} ${new URL(url).pathname}`);
    if (/\/(int|v1)\//.test(url) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && !/\/auth\/(login|session|two-fa|switch-organization)|\/int\/v1\/socket\/token(\?|$)/.test(url)) {
        blocked.push(`${req.method()} ${new URL(url).pathname}`);
        return req.abort('blockedbyclient');
    }
    return req.continue();
});

await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForSelector('input[type=password]', { timeout: 60000 });
await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
await page.type('input[type=password]', password);
await page.keyboard.press('Enter');
await page.waitForFunction(() => !location.pathname.startsWith('/auth'), { timeout: 90000 }).catch(() => {});
await sleep(5000);

async function setLocale() {
    await page.evaluate(async () => {
        const E = requirejs('ember').default;
        const app = E.Namespace.NAMESPACES.find((n) => n._applicationInstances?.size);
        const intl = [...app._applicationInstances][0].lookup('service:intl');
        if (intl.primaryLocale !== 'th-th') await intl.setLocale(['th-th']);
    });
    await sleep(800);
}

/** Fresh page with the given theme / layout in localStorage (what the pre-paint script reads). */
async function open({ theme = 'slate', pos = 'vertical', mini = '0', path = PAGE } = {}) {
    await page.evaluate(
        (t, p, m) => {
            localStorage.setItem('sc:ui-theme', t);
            localStorage.setItem('tms.navPos', p);
            localStorage.setItem('tms.navMini', m);
        },
        theme,
        pos,
        mini
    );
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForSelector('#sc-nav [data-test-nav-item]', { timeout: 90000 });
    await sleep(5000);
    await setLocale();
    await page.mouse.move(1300, 880);
    await sleep(600);
}

const measure = () =>
    page.evaluate(() => {
        const q = (s) => document.querySelector(s);
        const box = (el) => (el ? (({ width, height }) => `${Math.round(width)}x${Math.round(height)}`)(el.getBoundingClientRect()) : null);
        const css = (el, p) => (el ? getComputedStyle(el)[p] : null);
        const item = q('#sc-nav .sc-nav-items .sc-nav-item');
        const gh = q('#sc-nav .sc-nav-gh');
        return {
            theme: document.documentElement.dataset.theme,
            htmlClass: document.documentElement.className.split(/\s+/).filter((c) => c.startsWith('nav-')),
            nav: box(q('#sc-nav')),
            navBg: css(q('#sc-nav'), 'backgroundColor'),
            header: box(q('.next-view-header')),
            avatar: box(q('.next-view-header .next-user-button-trigger img')),
            grip: box(q('[data-test-nav-size]')),
            brandLogo: box(q('.sc-nav-brand-logo')),
            brandPadding: css(q('.sc-nav-brand'), 'padding'),
            item: item ? { font: css(item, 'fontSize'), padding: css(item, 'padding') } : null,
            group: gh ? { font: `${css(gh, 'fontSize')} ${css(gh, 'fontWeight')}`, color: css(gh, 'color') } : null,
            active: (q('#sc-nav .sc-nav-item.is-active') || {}).dataset?.testNavItem ?? null,
            crumbs: (q('[data-test-nav-crumbs]')?.innerText || '').replace(/\s+/g, ' ').trim(),
            oldSidebarShown: !!q('nav.next-sidebar') && getComputedStyle(q('nav.next-sidebar')).display !== 'none',
            overflowX: document.documentElement.scrollWidth > window.innerWidth,
            groups: [...document.querySelectorAll('#sc-nav .sc-nav-list > .sc-nav-group > .sc-nav-gh')].map((g) => g.dataset.navGroup),
            top: [...document.querySelectorAll('#sc-nav .sc-nav-top > *, #sc-nav .sc-nav-list > .sc-nav-msg')].map((el) => ({ cls: el.className, text: el.innerText.trim().slice(0, 40), box: box(el), color: css(el.querySelector('a') || el, 'color'), opacity: css(el, 'opacity') })),
            maxRadius: Math.max(0, ...[...document.querySelectorAll('#sc-nav, #sc-nav *, .sc-hdr *')].map((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0)),
        };
    });

const report = { shots: {} };
const shot = async (name, extra = {}) => {
    await page.screenshot({ path: `/out/${name}.png` });
    report.shots[name] = { ...(await measure()), ...extra };
    console.log('shot', name);
};

// 1. Slate, vertical
await open();
report.navOrderCallsAfterBoot = [...navOrderCalls];
await shot('slate-vertical');
await page.screenshot({ path: '/out/zoom-nav-top.png', clip: { x: 0, y: 60, width: 248, height: 200 } });

// theme switch without reload: the menu colours follow html[data-theme]
report.themeSwitch = await page.evaluate(async () => {
    const bg = () => getComputedStyle(document.querySelector('#sc-nav')).backgroundColor;
    const before = bg();
    document.documentElement.dataset.theme = 'midnight';
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const midnight = bg();
    document.documentElement.dataset.theme = 'light';
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const light = bg();
    document.documentElement.dataset.theme = 'slate';
    return { slate: before, midnight, light };
});

// 2. Slate, search "รถ" and "invoice" (vertical box)
await page.click('[data-test-nav-find]');
await page.keyboard.type('รถ', { delay: 40 });
await sleep(500);
await shot('slate-search-rot', { count: await page.$eval('[data-test-nav-count]', (el) => el.textContent.trim()).catch(() => null) });
await page.keyboard.press('Escape');
await page.click('[data-test-nav-find]');
await page.keyboard.type('invoice', { delay: 30 });
await sleep(500);
await shot('slate-search-invoice', { count: await page.$eval('[data-test-nav-count]', (el) => el.textContent.trim()).catch(() => null) });
await page.keyboard.press('Escape');
await sleep(300);

// 3. Slate, a drag in progress: "vehicles" over "trailers" (synthetic events; no drop, nothing saved)
if (await page.$('[data-test-nav-group="res"].is-collapsed')) await page.click('[data-test-nav-group="res"] .sc-nav-gh');
await sleep(400);
report.drag = await page.evaluate(async () => {
    const src = document.querySelector('#sc-nav [data-test-nav-item="vehicles"]');
    const dst = document.querySelector('#sc-nav [data-test-nav-item="trailers"]');
    if (!src || !dst) return 'items not found';
    const dt = new DataTransfer();
    src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    await new Promise((r) => setTimeout(r, 120));
    const r = dst.getBoundingClientRect();
    dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 40, clientY: r.top + 3 }));
    await new Promise((r) => setTimeout(r, 250));
    return {
        dragging: !!document.querySelector('#sc-nav .is-dragging'),
        srcClass: document.querySelector('#sc-nav [data-test-nav-item="vehicles"]')?.className,
        dstClass: document.querySelector('#sc-nav [data-test-nav-item="trailers"]')?.className,
        navClass: document.querySelector('#sc-nav').className,
        dropIndicator: !!document.querySelector('#sc-nav .is-drop'),
        pinZone: !!document.querySelector('[data-test-nav-pin-zone]'),
    };
});
await shot('slate-drag');
await page.evaluate(() => document.querySelector('#sc-nav [data-test-nav-item="vehicles"]')?.dispatchEvent(new DragEvent('dragend', { bubbles: true })));

// 4. Slate, icon rail with a label tip
await open({ mini: '1' });
const railItem = await page.$('#sc-nav [data-test-nav-item="vehicles"]');
if (railItem) await railItem.hover();
await sleep(500);
await shot('slate-rail-tip', { tip: await page.$eval('[data-test-nav-tip]', (el) => el.textContent.trim()).catch(() => null) });

// 5. Slate, horizontal with the resources drop-down open
await open({ pos: 'horizontal' });
await page.click('[data-test-nav-group="res"] .sc-nav-gh').catch(() => {});
await sleep(500);
await shot('slate-horizontal-dropdown', {
    dropdownItems: await page.$$eval('[data-test-nav-group="res"].is-fly .sc-nav-items .sc-nav-item', (els) => els.length).catch(() => 0),
});
// horizontal search drop-down (extra)
await page.keyboard.press('Escape');
await page.click('[data-test-nav-hfind] input, input[data-box="horizontal"]').catch(() => {});
await page.keyboard.type('รถ', { delay: 40 });
await sleep(500);
await shot('slate-horizontal-search');
await page.keyboard.press('Escape');

// 6. Midnight, vertical
await open({ theme: 'midnight' });
await shot('midnight-vertical');

// 7. Phone 390x844: the drawer
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await open();
await page.click('[data-test-nav-burger]').catch(() => {});
await sleep(600);
await shot('phone-drawer', { drawerOpen: await page.evaluate(() => document.body.classList.contains('nav-open')) });

// the profile menu "เมนู" item (desktop, slate)
await page.setViewport({ width: 1440, height: 900 });
await open();
await page.click('.next-view-header .next-user-button-trigger, .next-view-header [data-test-user-dropdown]').catch(() => {});
await sleep(500);
await page.click('[data-test-nav-layout-toggle]').catch(() => {});
await sleep(400);
await shot('slate-profile-menu', { layoutOptions: await page.$$eval('[data-test-nav-layout-option]', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim())).catch(() => []) });

// leave the browser as found
await page.evaluate(() => {
    localStorage.setItem('tms.navPos', 'vertical');
    localStorage.setItem('tms.navMini', '0');
});

report.errors = errors;
report.blocked = blocked;
report.navOrderCalls = navOrderCalls;
fs.writeFileSync('/out/menu-shots.json', JSON.stringify(report, null, 2));
console.log('errors', errors.length, 'blocked', blocked.length, 'nav-order calls', navOrderCalls.join(', '));
await browser.close();
