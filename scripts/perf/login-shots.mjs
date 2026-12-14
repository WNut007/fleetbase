// Ship Code TMS sign-in redesign (docs/cc-login-redesign.md): screenshots + checks of step 1 (login) and step 2
// (choose organization) on the candidate (console http://localhost:4203, API :8001), desktop 1440x900 and phone
// 390x844, plus a 360 px overflow check and the reduced-motion check.
// Read-only against the shared DB: only the sign-in calls (auth/login|session|two-fa) may write; every other
// non-GET call to the API is blocked and listed. The organizations list is real, except the "many" shots, where two
// sample organizations are added in the browser (the test logins belong to one organization only).
// Run: PERF_SCRIPT=login-shots.mjs PERF_ANALYZE=noop.mjs CONSOLE_PORT=4203 sh scripts/perf/run.sh <out>
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/deps/');
const puppeteer = require('puppeteer-core');
const BASE = process.env.AUTH_BASE || 'http://localhost:4203';
const [EMAIL, PASSWORD] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const VIEWPORTS = {
    desktop: { width: 1440, height: 900 },
    phone: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    narrow: { width: 360, height: 740, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
const SAMPLE_ORGS = [
    { uuid: 'sample-org-demo', public_id: 'company_sample1', name: 'ShipCode Demo', owner_uuid: 'x' },
    { uuid: 'sample-org-training', public_id: 'company_sample2', name: 'Ship Code Training', owner_uuid: 'x' },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    protocolTimeout: 60000,
    args: ['--no-sandbox', '--host-resolver-rules=MAP localhost host.docker.internal, MAP json.geoiplookup.io ~NOTFOUND, MAP ipapi.co ~NOTFOUND', '--lang=th-TH'],
});

const blocked = [];
const signInLog = [];
const errors = [];
const report = {};

async function openPage(name, viewport, { locale = 'th-th', manyOrgs = false, reducedMotion = false } = {}) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport(viewport);
    if (reducedMotion) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message.slice(0, 160)}`));
    await page.evaluateOnNewDocument((loc) => {
        try {
            localStorage.setItem('@fleetbase/storage:user-options', JSON.stringify({ 'anon:locale': loc }));
        } catch (e) {}
    }, locale);
    await page.setRequestInterception(true);
    page.on('request', async (req) => {
        const url = req.url();
        const method = req.method();
        const api = /\/(int|v1)\//.test(url);
        if (api) signInLog.push(`${method} ${url.replace(/^https?:\/\/[^/]+/, '').slice(0, 90)}`);
        if (api && !['GET', 'HEAD', 'OPTIONS'].includes(method) && !/\/auth\/(login|session|two-fa)/.test(url)) {
            blocked.push(`${name}: ${method} ${url.replace(/^https?:\/\/[^/]+/, '')}`);
            return req.respond({ status: 204, headers: { 'Access-Control-Allow-Origin': BASE, 'Access-Control-Allow-Credentials': 'true' }, body: '' });
        }
        // The account's saved language would replace the page's after sign-in: keep the one under test.
        if (api && method === 'GET' && /\/users\/locale/.test(url)) {
            return req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': BASE, 'Access-Control-Allow-Credentials': 'true' }, body: JSON.stringify({ locale }) });
        }
        if (manyOrgs && api && method === 'GET' && /\/auth\/organizations/.test(url)) {
            try {
                const res = await fetch(url.replace('//localhost:', '//host.docker.internal:'), { headers: req.headers() });
                const orgs = await res.json();
                return req.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': BASE, 'Access-Control-Allow-Credentials': 'true' }, body: JSON.stringify([...orgs, ...SAMPLE_ORGS]) });
            } catch (e) {
                errors.push(`${name}: sample orgs ${e.message}`);
            }
        }
        return req.continue();
    });
    return { page, context };
}

const measure = () => {
    const q = (s) => document.querySelector(s);
    const box = (el) => (el ? (({ x, y, width, height }) => ({ x: Math.round(x), y: Math.round(y), w: Math.round(width), h: Math.round(height) }))(el.getBoundingClientRect()) : null);
    const thai = /[฀-๿]/;
    const clipped = [];
    for (const el of document.querySelectorAll('.sc-login *')) {
        if (el.children.length || !thai.test(el.textContent || '')) continue;
        const s = getComputedStyle(el);
        if (el.scrollHeight > el.clientHeight + 1 && ['hidden', 'clip'].includes(s.overflowY)) clipped.push(el.textContent.trim().slice(0, 30));
    }
    const statusDot = q('.sc-login-status i');
    return {
        url: location.pathname,
        lang: q('.sc-login')?.dataset.locale,
        heading: q('.sc-login-h')?.textContent.trim(),
        lockup: q('.sc-login-lockup-name')?.textContent.trim(),
        lockupFont: q('.sc-login-lockup-name') && getComputedStyle(q('.sc-login-lockup-name')).fontFamily.split(',')[0],
        fontsLoaded: { jakarta: document.fonts.check("700 32px 'Plus Jakarta Sans'"), mono: document.fonts.check("600 11px 'Roboto Mono'"), anuphan: document.fonts.check('15px Anuphan') },
        inputRadius: q('.sc-login-input') && getComputedStyle(q('.sc-login-input')).borderRadius,
        ctaBg: q('.sc-login-cta') && getComputedStyle(q('.sc-login-cta')).backgroundColor,
        hero: box(q('.sc-login-hero')),
        main: box(q('.sc-login-main')),
        card: box(q('.sc-login-card')),
        locale: [...document.querySelectorAll('[data-test-locale]')].map((b) => `${b.textContent.trim()}${b.classList.contains('is-active') ? '*' : ''}`),
        orgLabels: [...document.querySelectorAll('.sc-org-label')].map((e) => e.textContent.trim()),
        orgRows: [...document.querySelectorAll('[data-test-org-row]')].map((r) => `${r.querySelector('.sc-org-code')?.textContent.trim()} ${r.querySelector('b')?.textContent.trim()}${r.classList.contains('is-current') ? ' (current)' : ''}`),
        statusAnimation: statusDot ? getComputedStyle(statusDot).animationName : null,
        attribution: document.querySelectorAll('.fleetbase-attribution-notice').length,
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
        clipped,
    };
};

async function shot(page, file, fullPage = false) {
    await page.mouse.move(1, 1);
    await sleep(150);
    await page.screenshot({ path: `/out/${file}.png`, fullPage });
    report[file] = await page.evaluate(measure);
    console.log('shot', file);
}

async function openLogin(name, viewport, options) {
    const opened = await openPage(name, viewport, options);
    await opened.page.goto(`${BASE}/auth/login`, { waitUntil: 'networkidle2', timeout: 120000 });
    await opened.page.waitForSelector('.sc-login', { timeout: 60000 });
    await opened.page.evaluate(() => document.fonts.ready);
    await sleep(800);
    return opened;
}

async function signIn(page) {
    await page.type('#sc-login-email', EMAIL);
    await page.type('#sc-login-password', PASSWORD);
    await page.click('[data-test-sign-in]');
    try {
        await page.waitForSelector('.sc-org-step', { timeout: 30000 });
    } catch (e) {
        await page.screenshot({ path: '/out/signin-failed.png' });
        const state = await page.evaluate(() => ({ url: location.pathname + location.search, text: document.body.innerText.slice(0, 400) }));
        fs.writeFileSync('/out/signin-failed.json', JSON.stringify({ state, blocked, errors, requests: signInLog }, null, 2));
        throw e;
    }
}

if (process.env.ONLY !== 'step2' && process.env.ONLY !== 'motion') {
// Step 1: login, TH desktop + phone, EN desktop, 360 px overflow.
for (const [vp, locale] of [['desktop', 'th-th'], ['phone', 'th-th'], ['desktop', 'en-us'], ['narrow', 'th-th']]) {
    const { page, context } = await openLogin(`login-${locale}-${vp}`, VIEWPORTS[vp], { locale });
    await shot(page, `step1-login-${locale.slice(0, 2)}-${vp}`, vp !== 'desktop');
    if (vp === 'desktop' && locale === 'th-th') {
        await page.type('#sc-login-email', 'somchai@example.com');
        await page.focus('#sc-login-password');
        await sleep(300);
        await shot(page, 'step1-login-th-desktop-focus');
    }
    await context.close();
}

}
{
// Animations: two frames of the brand panel 700 ms apart differ normally and are identical under reduced motion.
for (const reducedMotion of [false, true]) {
    const { page, context } = await openLogin(`motion-${reducedMotion}`, VIEWPORTS.desktop, { reducedMotion });
    const clip = { x: 0, y: 0, width: 720, height: 900 };
    const a = await page.screenshot({ clip, encoding: 'base64' });
    await sleep(700);
    const b = await page.screenshot({ clip, encoding: 'base64' });
    const diffRows = await page.evaluate(async (a, b) => { const load = (d) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + d; }); const [ia, ib] = await Promise.all([load(a), load(b)]); const c = document.createElement('canvas'); c.width = ia.width; c.height = ia.height; const x = c.getContext('2d'); x.drawImage(ia, 0, 0); const da = x.getImageData(0, 0, c.width, c.height).data; x.drawImage(ib, 0, 0); const db = x.getImageData(0, 0, c.width, c.height).data; const rows = new Set(); for (let i = 0; i < da.length; i += 4) if (da[i] !== db[i] || da[i + 1] !== db[i + 1] || da[i + 2] !== db[i + 2]) rows.add(Math.floor(i / 4 / c.width / 50) * 50); return [...rows].sort((p, q) => p - q); }, a, b);
    report[`motion-reduced-${reducedMotion}`] = { framesDiffer: a !== b, diffRows, currentSrc: await page.evaluate(() => document.querySelector('.sc-login-ill img').currentSrc), animations: await page.evaluate(() => document.getAnimations().map((x) => x.animationName || x.constructor.name)), statusAnimation: await page.evaluate(() => getComputedStyle(document.querySelector('.sc-login-status i')).animationName) };
    console.log('motion', reducedMotion ? 'reduced' : 'normal', JSON.stringify(report[`motion-reduced-${reducedMotion}`]));
    await context.close();
}

}
if (process.env.ONLY !== 'motion') {
// Step 2: many organizations (real + 2 sample, browser only), TH desktop + phone + EN desktop.
for (const [vp, locale] of [['desktop', 'th-th'], ['phone', 'th-th'], ['desktop', 'en-us'], ['narrow', 'th-th']]) {
    const { page, context } = await openLogin(`org-many-${locale}-${vp}`, VIEWPORTS[vp], { locale, manyOrgs: true });
    await signIn(page);
    await page.evaluate(() => document.fonts.ready);
    await sleep(600);
    await shot(page, `step2-org-many-${locale.slice(0, 2)}-${vp}`, vp !== 'desktop');
    await context.close();
}

// Step 2: the real list (one organization): shown, then continues on its own to the console home.
for (const vp of ['desktop', 'phone']) {
    const { page, context } = await openLogin(`org-single-${vp}`, VIEWPORTS[vp], { locale: 'th-th' });
    await signIn(page);
    const shownAt = Date.now();
    await sleep(350);
    await shot(page, `step2-org-single-th-${vp}`, vp !== 'desktop');
    await page.waitForFunction(() => !location.pathname.startsWith('/auth/'), { timeout: 30000 }).catch(() => {});
    report[`step2-org-single-th-${vp}`].continuedTo = await page.evaluate(() => location.pathname);
    report[`step2-org-single-th-${vp}`].continuedAfterMs = Date.now() - shownAt;
    console.log('single org continued to', report[`step2-org-single-th-${vp}`].continuedTo);
    await context.close();
}

}
fs.writeFileSync('/out/login-report.json', JSON.stringify({ report, blocked, errors }, null, 2));
for (const [k, v] of Object.entries(report)) {
    if (!v.url) continue;
    console.log(k.padEnd(34), v.url, v.lang, `"${v.heading}"`, 'overflow', v.horizontalOverflow, 'clipped', v.clipped.length, 'radius', v.inputRadius, 'fonts', JSON.stringify(v.fontsLoaded), v.orgRows.length ? `rows ${JSON.stringify(v.orgRows)} labels ${JSON.stringify(v.orgLabels)}` : '');
}
console.log('blocked writes', blocked.length);
blocked.slice(0, 10).forEach((b) => console.log('  ', b));
console.log('page errors', errors.length);
errors.slice(0, 10).forEach((e) => console.log('  ', e));
await browser.close();
