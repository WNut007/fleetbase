import { module, test } from 'qunit';
import { setupTest } from '@fleetbase/console/tests/helpers';
import { settled } from '@ember/test-helpers';
import Service from '@ember/service';
import register from '@fleetbase/console/tests/helpers/main-nav-stubs';
import { NAV_POS_KEY, NAV_MINI_KEY, NAV_ORDER_KEY } from '@fleetbase/console/services/main-nav';

const KEYS = [NAV_POS_KEY, NAV_MINI_KEY, `${NAV_ORDER_KEY}:u1`];

const ids = (menu) => ({ top: menu.top.map((i) => i.id), groups: menu.groups.map((g) => g.id) });
const groupEntries = (menu, gid) => menu.groups.find((g) => g.id === gid)?.entries.map((e) => e.id) ?? [];

module('Unit | Service | main-nav', function (hooks) {
    setupTest(hooks);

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

    test('layout: vertical by default; horizontal and the icon rail are remembered in this browser', function (assert) {
        register(this.owner);
        const nav = this.owner.lookup('service:main-nav');
        assert.strictEqual(nav.layout, 'v');

        nav.toggleMini();
        assert.strictEqual(nav.layout, 'mini');
        assert.strictEqual(window.localStorage.getItem(NAV_MINI_KEY), '1');
        assert.true(document.documentElement.classList.contains('nav-mini'));

        nav.setPos('horizontal');
        assert.strictEqual(nav.layout, 'h');
        assert.strictEqual(window.localStorage.getItem(NAV_POS_KEY), 'horizontal');
        assert.true(document.documentElement.classList.contains('nav-h'));
        assert.false(document.documentElement.classList.contains('nav-mini'), 'the rail is a vertical-only state');

        nav.setPos('vertical');
        assert.strictEqual(nav.layout, 'mini', 'back to vertical: the rail choice is still there');

        nav.expandForSearch();
        assert.strictEqual(nav.layout, 'v', 'the rail search button opens the labels');
        assert.strictEqual(window.localStorage.getItem(NAV_MINI_KEY), '0');
    });

    test('layout: read back from localStorage when the service starts', function (assert) {
        window.localStorage.setItem(NAV_POS_KEY, 'horizontal');
        register(this.owner);
        const nav = this.owner.lookup('service:main-nav');
        assert.strictEqual(nav.layout, 'h');
        assert.true(document.documentElement.classList.contains('nav-h'));
    });

    test('permission filtering: an item the user may not open is not shown; an empty group is not shown', function (assert) {
        register(this.owner, {
            allowed: [
                'fleet-ops see extension',
                'fleet-ops see order',
                'fleet-ops list order',
                'fleet-ops see driver',
                'fleet-ops list driver',
                'iam see extension',
                'iam see user',
                'iam list user',
            ],
        });
        const menu = this.owner.lookup('service:main-nav').menu;

        assert.deepEqual(ids(menu).top, ['dashboard', 'live-map']);
        assert.deepEqual(groupEntries(menu, 'ops'), ['orders', 'scheduler', 'orchestrator'], 'order-config / service-rates need their own permissions');
        assert.deepEqual(groupEntries(menu, 'res'), ['drivers', 'radar']);
        assert.deepEqual(ids(menu).groups, ['ops', 'res', 'settings'], 'maintenance, devices, ledger (no "see extension") and reports dropped');

        const settings = menu.groups.find((g) => g.id === 'settings');
        const iam = settings.entries.find((e) => e.id === 'sub:set-iam');
        assert.deepEqual(
            iam.children.map((c) => c.id),
            ['users'],
            'groups / roles / policies need their own permissions'
        );
        assert.notOk(
            settings.entries.find((e) => e.id === 'sub:set-admin'),
            'system admin pages only for admins'
        );
        assert.ok(
            settings.entries.find((e) => e.id === 'sub:set-org'),
            'organization settings have no permission check (as before)'
        );
    });

    test('extensions: a module that is not installed (not in the header registry) shows nothing', function (assert) {
        register(this.owner, { header: ['fleet-ops', 'iam'] });
        const menu = this.owner.lookup('service:main-nav').menu;
        assert.notOk(
            menu.groups.find((g) => g.id === 'ledger'),
            'no ledger group'
        );
        const rep = groupEntries(menu, 'rep');
        assert.deepEqual(rep, ['reports', 'analytics'], 'no ledger reports sub');
        const settings = groupEntries(menu, 'settings');
        assert.notOk(settings.includes('sub:set-dev'), 'no developers');
        assert.notOk(settings.includes('sub:set-ledger'), 'no ledger settings');
    });

    test('admins see the system admin pages, with the panels other extensions register', function (assert) {
        register(this.owner, { isAdmin: true });
        const menu = this.owner.lookup('service:main-nav').menu;
        const settings = menu.groups.find((g) => g.id === 'settings');
        const admin = settings.entries.find((e) => e.id === 'sub:set-admin');
        assert.ok(admin);
        assert.strictEqual(admin.children[0].id, 'admin-overview');
        const panel = admin.children.find((c) => c.id === 'reg:admin:ai-config:provider-settings');
        assert.strictEqual(panel.label, 'AI Config · Provider Settings');

        const org = settings.entries.find((e) => e.id === 'sub:set-org');
        assert.ok(
            org.children.find((c) => c.id === 'reg:settings:customer-portal'),
            'registered settings item'
        );
    });

    test('labels follow the language; search sees Thai and English', async function (assert) {
        register(this.owner);
        const nav = this.owner.lookup('service:main-nav');
        assert.strictEqual(nav.menu.top[1].label, 'แผนที่ติดตามสด');

        nav.setQuery('vehicles');
        assert.deepEqual(nav.hits.list, ['vehicles'], 'English while the menu is in Thai');
        nav.setQuery('รถ');
        assert.ok(nav.hits.list.includes('drivers') && nav.hits.list.includes('fleets'));

        await this.owner.lookup('service:intl').setLocale(['en-us']);
        assert.strictEqual(nav.menu.top[1].label, 'Live map');
        nav.setQuery('ยานพาหนะ');
        assert.deepEqual(nav.hits.list, ['vehicles'], 'Thai while the menu is in English');
    });

    test('search keys: ↑↓ move the selection, Enter opens it and clears the box', function (assert) {
        const calls = register(this.owner);
        const nav = this.owner.lookup('service:main-nav');
        nav.setQuery('รถ');
        const [first, second] = nav.hits.list;
        assert.strictEqual(nav.selectedId, first);
        nav.moveSelection(1);
        assert.strictEqual(nav.selectedId, second);
        nav.moveSelection(-1);
        nav.moveSelection(-1);
        assert.strictEqual(nav.selectedId, nav.hits.list[nav.hits.list.length - 1], 'wraps around');

        nav.setQuery('invoice');
        nav.openSelected();
        assert.deepEqual(calls.transitions[0], ['console.ledger.billing.invoices.index', undefined]);
        assert.strictEqual(nav.query, '');
    });

    test('active page: live map vs. orders list on the same route, longest route wins, registry items by slug', function (assert) {
        register(this.owner);
        const nav = this.owner.lookup('service:main-nav');
        const router = this.owner.lookup('service:router');

        router.currentRouteName = 'console.fleet-ops.operations.orders.index';
        router.currentRoute = { queryParams: {}, params: {}, parent: null };
        assert.strictEqual(nav.activeId, 'live-map');
        assert.deepEqual(nav.crumbs, { org: 'DSV Contract Logistics', group: '', page: 'แผนที่ติดตามสด' });

        router.currentRoute = { queryParams: { layout: 'table' }, params: {}, parent: null };
        assert.strictEqual(nav.activeId, 'orders');
        assert.deepEqual(nav.crumbs, { org: 'DSV Contract Logistics', group: 'งานขนส่ง', page: 'คำสั่งขนส่ง' });

        router.currentRouteName = 'console.fleet-ops.management.drivers.index.details.index';
        assert.strictEqual(nav.activeId, 'drivers', 'a details page keeps its list item active (not the radar hub above it)');

        router.currentRouteName = 'console.settings.two-fa';
        assert.strictEqual(nav.activeId, 'two-factor');

        router.currentRouteName = 'console.settings.virtual';
        router.currentRoute = { queryParams: {}, params: {}, parent: { params: { slug: 'customer-portal' }, parent: null } };
        assert.strictEqual(nav.activeId, 'reg:settings:customer-portal');

        router.currentRouteName = 'console.notifications';
        assert.strictEqual(nav.activeId, null, 'pages outside the menu: no active item');
    });

    test('order: saved per user (browser copy + server), merged with new items, reset to the default', async function (assert) {
        const calls = register(this.owner, { server: { groups: ['settings', 'ops'], items: { top: ['orders'], ops: ['scheduler'] } } });
        const nav = this.owner.lookup('service:main-nav');

        await nav.loadOrder();
        assert.deepEqual(calls.get, ['ui-preferences/nav-order'], 'read once from the server');
        assert.deepEqual(ids(nav.menu).top, ['dashboard', 'live-map', 'orders'], 'the server pin is applied; dashboard / live map (not in it) keep their default place at the start');
        assert.strictEqual(ids(nav.menu).groups[0], 'settings');
        assert.deepEqual(groupEntries(nav.menu, 'ops').slice(0, 2), ['scheduler', 'orchestrator'], 'new items keep their default place');
        assert.ok(window.localStorage.getItem(`${NAV_ORDER_KEY}:u1`), 'browser copy written');

        await nav.loadOrder();
        assert.strictEqual(calls.get.length, 1, 'not again in the same session');

        nav.moveEntry('vehicles', 'top', null);
        assert.strictEqual(nav.toast, 'บันทึกลำดับเมนูแล้ว');
        await settled();
        assert.strictEqual(calls.put.length, 1, 'one PUT after the debounce');
        assert.strictEqual(calls.put[0][0], 'ui-preferences/nav-order');
        assert.deepEqual(calls.put[0][1].order.items.top, ['dashboard', 'live-map', 'orders', 'vehicles']);

        nav.moveGroup('res', 'settings');
        await settled();
        assert.strictEqual(calls.put[1][1].order.groups[0], 'res');

        nav.resetOrder();
        await settled();
        assert.deepEqual(calls.put[2], ['ui-preferences/nav-order', { order: null }]);
        assert.strictEqual(window.localStorage.getItem(`${NAV_ORDER_KEY}:u1`), null);
        assert.deepEqual(ids(nav.menu).top, ['dashboard', 'live-map']);
    });

    test('order: the browser copy shows at once; a failed server call keeps it', async function (assert) {
        window.localStorage.setItem(`${NAV_ORDER_KEY}:u1`, JSON.stringify({ groups: ['rep', 'ops'], items: { top: ['issues'] } }));
        register(this.owner);
        this.owner.register(
            'service:fetch',
            class extends Service {
                get() {
                    return Promise.reject(new Error('offline'));
                }
                put() {
                    return Promise.reject(new Error('offline'));
                }
            }
        );
        const nav = this.owner.lookup('service:main-nav');
        await nav.loadOrder();
        assert.deepEqual(ids(nav.menu).top, ['dashboard', 'live-map', 'issues']);
        assert.strictEqual(ids(nav.menu).groups[0], 'rep');
        assert.true(nav.orderLoaded);
    });

    test('keyboard reorder through the service (Alt+↑/↓ and the ⋯ menu)', async function (assert) {
        register(this.owner);
        const nav = this.owner.lookup('service:main-nav');
        nav.moveEntryBy('scheduler', -1);
        assert.deepEqual(groupEntries(nav.menu, 'ops').slice(0, 2), ['scheduler', 'orders']);
        nav.moveGroupBy('res', -1);
        assert.strictEqual(ids(nav.menu).groups[0], 'res');
        await settled();
    });
});
