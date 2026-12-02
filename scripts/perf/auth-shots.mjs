// Sign-in pages visual check (login, forgot password, reset password) in each theme at 1440 px and 390 px,
// against the candidate stack with the real browser origin (console http://localhost:4203, API :8001).
// Read-only: nobody signs in, and the reset page's link check (auth/validate-verification) is answered in the
// browser with { is_valid: true } so no reset link is ever created. Also measures the spec: 44 px fields, 8 px
// radius, separate fields with a gap, labels, eye button aria-label, autocomplete, hidden "Create account",
// customer buttons, one attribution footer, Thai clipping and horizontal overflow on mobile.
// Run: PERF_SCRIPT=auth-shots.mjs PERF_ANALYZE=noop.mjs sh scripts/perf/run.sh <out>
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.AUTH_BASE || 'http://localhost:4203';
const THEMES = (process.env.THEMES || 'light,slate,midnight').split(',');
const VIEWPORTS = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
const PAGES = { login: '/auth/login', forgot: '/auth/forgot-password', reset: '/auth/reset-password/shot-preview' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, protocolTimeout: 60000, args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal, MAP json.geoiplookup.io ~NOTFOUND, MAP ipapi.co ~NOTFOUND', '--lang=th-TH'] });

const measure = () => {
    const box = (el) => (el ? (({ height, width }) => ({ h: Math.round(height), w: Math.round(width) }))(el.getBoundingClientRect()) : null);
    const inputs = [...document.querySelectorAll('.sc-auth-input')];
    const cs = inputs[0] ? getComputedStyle(inputs[0]) : null;
    const fields = [...document.querySelectorAll('.sc-auth-field')];
    let gap = null;
    if (fields.length >= 2) gap = Math.round(fields[1].getBoundingClientRect().top - fields[0].getBoundingClientRect().bottom);
    const clipped = [];
    for (const el of document.querySelectorAll('.sc-auth-card *')) {
        const s = getComputedStyle(el);
        if (!/[฀-๿]/.test(el.textContent || '') || el.children.length) continue;
        if (el.scrollHeight > el.clientHeight + 1 && ['hidden', 'clip'].includes(s.overflowY)) clipped.push((el.textContent || '').trim().slice(0, 30));
    }
    return {
        title: document.querySelector('.sc-auth-title')?.textContent.trim(),
        subtitle: document.querySelector('.sc-auth-subtitle')?.textContent.trim(),
        labels: [...document.querySelectorAll('.sc-auth-label')].map((l) => l.textContent.trim()),
        inputs: inputs.map((i) => ({ id: i.id, type: i.type, autocomplete: i.getAttribute('autocomplete'), ...box(i) })),
        radius: cs?.borderRadius,
        gapBetweenFields: gap,
        icons: [...document.querySelectorAll('.sc-auth-control-icon')].map((s) => s.getAttribute('class').match(/ph-(?!icon\b)([a-z-]+)/)?.[1]),
        reveal: [...document.querySelectorAll('[data-test-reveal]')].map((b) => b.getAttribute('aria-label')),
        primary: document.querySelector('.sc-auth-primary')?.textContent.trim(),
        rememberMe: document.querySelector('.sc-auth-check')?.textContent.trim(),
        forgotLink: document.querySelector('.sc-auth-row .sc-auth-link')?.textContent.trim(),
        createAccountShown: !!document.querySelector('[data-test-create-account]'),
        divider: [...document.querySelectorAll('.sc-auth-divider')].map((d) => d.textContent.trim()),
        customerButtons: [...document.querySelectorAll('.sc-auth-secondary-grid .sc-auth-secondary')].map((b) => ({ text: b.textContent.trim(), icon: b.querySelector('svg')?.getAttribute('class')?.match(/ph-(?!icon\b)([a-z-]+)/)?.[1] ?? 'fa', ...box(b) })),
        attributionCount: document.querySelectorAll('.fleetbase-attribution-notice').length,
        attribution: document.querySelector('.fleetbase-attribution-notice')?.textContent.replace(/\s+/g, ' ').trim(),
        htmlTheme: document.documentElement.dataset.theme,
        bodyMode: document.body.dataset.theme,
        font: getComputedStyle(document.body).fontFamily.split(',')[0],
        cardBg: document.querySelector('.sc-auth-card') && getComputedStyle(document.querySelector('.sc-auth-card')).backgroundColor,
        pageBg: document.querySelector('.sc-auth-page') && getComputedStyle(document.querySelector('.sc-auth-page')).backgroundColor,
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
        clipped,
    };
};

const report = {};
const errors = [];
for (const [vpName, viewport] of Object.entries(VIEWPORTS)) {
    for (const theme of THEMES) {
        const page = await browser.newPage();
        await page.setViewport(viewport);
        page.on('pageerror', (e) => errors.push(`${vpName}/${theme}: ${e.message.slice(0, 160)}`));
        // Theme for first paint, and Thai for a signed-out visitor (the 'anon:' user-options store), the state of a
        // browser that already chose Thai: the console's default locale for a new visitor is en-US.
        await page.evaluateOnNewDocument((t, locale) => {
            try {
                localStorage.setItem('sc:ui-theme', t);
                if (locale) localStorage.setItem('@fleetbase/storage:user-options', JSON.stringify({ 'anon:locale': locale }));
            } catch (e) {}
        }, theme, process.env.AUTH_LOCALE ?? 'th-th');
        await page.setRequestInterception(true);
        page.on('request', (req) => {
            if (req.url().includes('/auth/validate-verification')) {
                const cors = { 'Access-Control-Allow-Origin': 'http://localhost:4203', 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': req.headers()['access-control-request-headers'] || '*' };
                if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors, body: '' });
                return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ is_valid: true }) });
            }
            return req.continue();
        });
        for (const [name, path] of Object.entries(PAGES)) {
            await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle2', timeout: 120000 });
            await page.waitForSelector('.sc-auth-card', { timeout: 60000 });
            await sleep(1200);
            await page.screenshot({ path: `/out/${name}-${theme}-${vpName}.png`, fullPage: vpName === 'mobile' });
            report[`${name}-${theme}-${vpName}`] = await page.evaluate(measure);
            console.log('shot', `${name}-${theme}-${vpName}`);
        }
        if (theme === 'slate' && vpName === 'desktop') {
            // The mockup's state: an email filled in, the password focused (accent ring), then revealed.
            await page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
            await page.waitForSelector('#sc-login-email');
            await page.type('#sc-login-email', 'name@company.com');
            await page.type('#sc-login-password', 'example-pass');
            await page.focus('#sc-login-password');
            await sleep(400);
            await page.screenshot({ path: '/out/login-slate-desktop-focus.png' });
            await page.click('[data-test-reveal]');
            await sleep(300);
            report['login-slate-reveal'] = await page.evaluate(() => ({ type: document.querySelector('#sc-login-password').type, aria: document.querySelector('[data-test-reveal]').getAttribute('aria-label'), pressed: document.querySelector('[data-test-reveal]').getAttribute('aria-pressed') }));
            await page.screenshot({ path: '/out/login-slate-desktop-revealed.png' });
            console.log('shot login focus + revealed');
        }
        await page.close();
    }
}
fs.writeFileSync('/out/auth-report.json', JSON.stringify({ report, errors }, null, 2));
const l = report['login-slate-desktop'];
console.log('login slate', JSON.stringify({ title: l.title, subtitle: l.subtitle, labels: l.labels, inputs: l.inputs, radius: l.radius, gap: l.gapBetweenFields, icons: l.icons, reveal: l.reveal, remember: l.rememberMe, forgot: l.forgotLink, createAccountShown: l.createAccountShown, divider: l.divider, customers: l.customerButtons, attribution: l.attribution, attributionCount: l.attributionCount, font: l.font }));
console.log('reveal', JSON.stringify(report['login-slate-reveal']));
for (const [k, v] of Object.entries(report)) if (v.htmlTheme) console.log(k.padEnd(26), v.htmlTheme, v.bodyMode, 'bg', v.pageBg, 'card', v.cardBg, 'overflow', v.horizontalOverflow, 'clipped', v.clipped.length, 'attrib', v.attributionCount);
console.log('page errors', errors.length);
errors.slice(0, 6).forEach((e) => console.log('  ', e));
await browser.close();
