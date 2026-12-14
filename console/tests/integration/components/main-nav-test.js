import { module, test } from 'qunit';
import { setupRenderingTest } from '@fleetbase/console/tests/helpers';
import { render, click, fillIn, triggerKeyEvent, settled, find, waitFor } from '@ember/test-helpers';
import { hbs } from 'ember-cli-htmlbars';
import registerMainNavStubs from '@fleetbase/console/tests/helpers/main-nav-stubs';
import { NAV_POS_KEY, NAV_MINI_KEY, NAV_ORDER_KEY } from '@fleetbase/console/services/main-nav';

const KEYS = [NAV_POS_KEY, NAV_MINI_KEY, `${NAV_ORDER_KEY}:u1`];

module('Integration | Component | main-nav', function (hooks) {
    setupRenderingTest(hooks);

    let saved;
    hooks.beforeEach(async function () {
        saved = Object.fromEntries(KEYS.map((k) => [k, window.localStorage.getItem(k)]));
        KEYS.forEach((k) => window.localStorage.removeItem(k));
        document.documentElement.classList.remove('nav-h', 'nav-mini');
        await this.owner.lookup('service:intl').setLocale(['th-th']);
    });
    hooks.afterEach(function () {
        for (const [k, v] of Object.entries(saved)) {
            if (v === null) window.localStorage.removeItem(k);
            else window.localStorage.setItem(k, v);
        }
        document.documentElement.classList.remove('nav-h', 'nav-mini');
        document.body.classList.remove('nav-open');
    });

    test('it renders the top items and the groups the user may see, with one open', async function (assert) {
        registerMainNavStubs(this.owner, { header: ['fleet-ops', 'iam'] });
        await render(hbs`<MainNav />`);

        assert.dom('[data-test-main-nav]').hasAttribute('data-test-main-nav', 'v');
        assert.dom('[data-test-nav-top] [data-test-nav-item="dashboard"]').hasText('แดชบอร์ด');
        assert.dom('[data-test-nav-top] [data-test-nav-item="live-map"]').hasText('แผนที่ติดตามสด');
        assert.dom('[data-test-nav-group="ops"]').exists();
        assert.dom('[data-test-nav-group="ledger"]').doesNotExist('ledger is not installed');
        assert.dom('[data-test-nav-item="live-map"]').hasAttribute('href', /layout=map|console\.fleet-ops\.operations\.orders\.index/);
    });

    test('search: Thai text marks the matches and counts them; the empty state names the query; Esc clears', async function (assert) {
        registerMainNavStubs(this.owner);
        await render(hbs`<MainNav />`);

        await fillIn('[data-test-nav-find]', 'รถ');
        assert.dom('[data-test-nav-count]').exists();
        const count = Number(find('[data-test-nav-count]').textContent.trim());
        assert.ok(count >= 2, `${count} hits`);
        assert.dom('[data-test-nav-hint]').hasText('Enter เปิด · ↑↓ เลือก · Esc ล้าง');
        assert.dom('.sc-nav-entry:not(.is-hidden) [data-test-nav-item="drivers"] mark').hasText('รถ');
        assert.dom('.sc-nav-entry.is-hidden [data-test-nav-item="dashboard"]').exists('non-matching items are hidden');
        assert.dom('[data-test-nav-item="drivers"]').hasClass('is-on', 'the first hit is selected');

        await triggerKeyEvent('[data-test-nav-find]', 'keydown', 'ArrowDown');
        assert.dom('[data-test-nav-item="drivers"]').doesNotHaveClass('is-on', '↓ moves the selection');

        await fillIn('[data-test-nav-find]', 'zzqq');
        assert.dom('[data-test-nav-empty]').includesText('ไม่พบเมนู “zzqq”');
        assert.dom('[data-test-nav-count]').hasText('0');

        await triggerKeyEvent('[data-test-nav-find]', 'keydown', 'Escape');
        assert.dom('[data-test-nav-find]').hasValue('');
        assert.dom('[data-test-nav-count]').doesNotExist();
    });

    test('search in English shows the Thai label with the English one under it', async function (assert) {
        registerMainNavStubs(this.owner);
        await render(hbs`<MainNav />`);

        await fillIn('[data-test-nav-find]', 'invoice');
        assert.dom('.sc-nav-entry:not(.is-hidden) [data-test-nav-item="invoices"]').includesText('ใบแจ้งหนี้');
        assert.dom('[data-test-nav-item="invoices"] small mark').hasText('Invoice');
    });

    test('"/" focuses the search box', async function (assert) {
        registerMainNavStubs(this.owner);
        await render(hbs`<MainNav />`);

        await triggerKeyEvent(document.body, 'keydown', '/');
        assert.strictEqual(document.activeElement, find('[data-test-nav-find]'));
    });

    test('the ⋯ menu moves an item and shows the saved toast', async function (assert) {
        const calls = registerMainNavStubs(this.owner);
        await render(hbs`<MainNav />`);

        await click('[data-test-nav-more="scheduler"]');
        // not awaited: settled() would also wait out the toast (1.8 s), so poll for it instead
        const moved = click('[data-test-nav-more-menu] [data-test-nav-move-up]');
        await waitFor('[data-test-nav-toast]', { timeout: 1500 });
        assert.dom('[data-test-nav-toast]').includesText('บันทึกลำดับเมนูแล้ว');
        await moved;
        const ops = [...document.querySelectorAll('[data-test-nav-group="ops"] [data-nav-entry]')].map((el) => el.dataset.navEntry);
        assert.deepEqual(ops.slice(0, 2), ['scheduler', 'orders']);
        await settled();
        assert.strictEqual(calls.put.length, 1, 'saved to the server');
    });

    test('profile menu: vertical / horizontal with descriptions, and the menu follows the choice', async function (assert) {
        registerMainNavStubs(this.owner);
        await render(hbs`<MainNav /><MainNav::LayoutMenu />`);

        await click('[data-test-nav-layout-toggle]');
        assert.dom('[data-test-nav-layout-option="vertical"]').includesText('เมนูด้านซ้าย ย่อเหลือไอคอนได้');
        assert.dom('[data-test-nav-layout-option="vertical"]').hasAttribute('aria-current', 'true');

        await click('[data-test-nav-layout-option="horizontal"]');
        assert.dom('[data-test-main-nav]').hasAttribute('data-test-main-nav', 'h');
        assert.strictEqual(window.localStorage.getItem(NAV_POS_KEY), 'horizontal');
        assert.dom('[data-test-nav-hfind]').exists('the horizontal bar has its own search box');
    });

    test('header controls: the grip toggles the icon rail; breadcrumbs show the page', async function (assert) {
        registerMainNavStubs(this.owner);
        await render(hbs`<MainNav /><MainNav::HeaderControls />`);

        await click('[data-test-nav-size]');
        assert.dom('[data-test-main-nav]').hasAttribute('data-test-main-nav', 'mini');
        assert.strictEqual(window.localStorage.getItem(NAV_MINI_KEY), '1');
        assert.dom('[data-test-nav-crumbs]').includesText('DSV Contract Logistics');
    });
});
