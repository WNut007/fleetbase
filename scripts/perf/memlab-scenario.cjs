// memlab scenario: live map -> table (action) -> map (back). Credentials from /cred ("email password").
const fs = require('fs');
const [email, password] = fs.readFileSync('/cred', 'utf8').trim().split(/\s+/);
const BASE = 'http://localhost:4200';
const mapVisible = (page) => page.waitForFunction(() => document.querySelector('.leaflet-container') && !document.querySelector('#ops-table-view-button.active'), { timeout: 60000, polling: 'raf' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = {
    url: () => `${BASE}/auth/login`,
    async setup(page) {
        await page.waitForSelector('input[type=password]', { timeout: 60000 });
        await (await page.$('input[type=email], input[name=identity], input[name=email], input[type=text]')).type(email);
        await page.type('input[type=password]', password);
        await Promise.all([page.keyboard.press('Enter'), page.waitForNavigation({ timeout: 60000 }).catch(() => {})]);
        await page.goto(`${BASE}/fleet-ops`, { waitUntil: 'domcontentloaded' });
        await mapVisible(page);
        await sleep(6000);
    },
    async action(page) {
        await page.click('#ops-table-view-button');
        await page.waitForFunction(() => document.querySelectorAll('tbody tr').length >= 5, { timeout: 60000, polling: 'raf' });
        await sleep(1500);
    },
    async back(page) {
        await page.click('#ops-map-view-button');
        await mapVisible(page);
        await sleep(3000);
    },
    // Only report leaks that involve Leaflet objects or fleetops live-map code.
    leakFilter(node) {
        const n = node.name || '';
        return /^(NewClass|e)$/.test(n) ? false : /Leaflet|^L\.|Marker|LiveMap|leaflet|livemap|DriftMarker|TileLayer|Map$/i.test(n) || node.type === 'detached';
    },
};
