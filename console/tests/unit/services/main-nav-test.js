import { module, test } from 'qunit';
import { setupTest } from '@fleetbase/console/tests/helpers';
import { settled } from '@ember/test-helpers';
import register from '@fleetbase/console/tests/helpers/main-nav-stubs';
import { NAV_POS_KEY, NAV_MINI_KEY, NAV_GROUP_KEY } from '@fleetbase/console/services/main-nav';

const KEYS = [NAV_POS_KEY, NAV_MINI_KEY, NAV_GROUP_KEY];

const ids = (menu) => ({ top: menu.top.map((i) => i.id), groups: menu.groups.map((g) => g.id) });
const groupEntries = (menu, gid) => menu.groups.find((g) => g.id === gid)?.entries.map((e) => e.id) ?? [];

/** The service with its list built, as MainNav does when the console opens. */
const built = (owner) => {
    const nav = owner.lookup('service:main-nav');
    nav.build();
    return nav;
};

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

    test('open group: the first one by default; what the user opened or closed is kept', function (assert) {
        register(this.owner);
        const nav = built(this.owner);
        nav.onRouteChange();
        assert.strictEqual(nav.openGroup, 'ops', 'nothing saved, page outside the groups: the first group');
        assert.strictEqual(window.localStorage.getItem(NAV_GROUP_KEY), null, 'the default is not saved');

        nav.toggleGroup('res');
        assert.strictEqual(nav.openGroup, 'res');
        assert.strictEqual(window.localStorage.getItem(NAV_GROUP_KEY), 'res');

        nav.toggleGroup('res');
        assert.strictEqual(nav.openGroup, '', 'all closed stays closed');
        assert.strictEqual(window.localStorage.getItem(NAV_GROUP_KEY), '');
    });

    test('open group: the saved one wins on load; opening a page of another group opens that group', function (assert) {
        window.localStorage.setItem(NAV_GROUP_KEY, 'maint');
        register(this.owner);
        const nav = built(this.owner);
        const router = this.owner.lookup('service:router');
        router.currentRouteName = 'console.fleet-ops.management.drivers.index';
        nav.onRouteChange();
        assert.strictEqual(nav.openGroup, 'maint', 'the first page leaves the saved group open');

        router.currentRouteName = 'console.fleet-ops.management.vehicles.index';
        nav.onRouteChange();
        assert.strictEqual(nav.openGroup, 'maint', 'same group as before: nothing moves');

        router.currentRouteName = 'console.fleet-ops.operations.orders.index';
        router.currentRoute = { queryParams: { layout: 'table' }, params: {}, parent: null };
        nav.onRouteChange();
        assert.strictEqual(nav.openGroup, 'ops');
        assert.strictEqual(window.localStorage.getItem(NAV_GROUP_KEY), 'maint', 'only the user changes what is saved');
    });

    test('open group: a saved group the menu no longer has falls back to the default', function (assert) {
        window.localStorage.setItem(NAV_GROUP_KEY, 'gone');
        register(this.owner);
        const nav = built(this.owner);
        nav.onRouteChange();
        assert.strictEqual(nav.openGroup, 'ops');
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
        const menu = built(this.owner).menu;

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
        const menu = built(this.owner).menu;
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
        const menu = built(this.owner).menu;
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
        const nav = built(this.owner);
        assert.strictEqual(nav.menu.top[1].label, 'แผนที่ติดตามสด');

        nav.setQuery('vehicles');
        assert.deepEqual(nav.hits.list, ['vehicles'], 'English while the menu is in Thai');
        nav.setQuery('รถ');
        assert.ok(nav.hits.list.includes('drivers') && nav.hits.list.includes('fleets'));

        await this.owner.lookup('service:intl').setLocale(['en-us']);
        await settled();
        assert.strictEqual(nav.menu.top[1].label, 'Live map');
        nav.setQuery('ยานพาหนะ');
        assert.deepEqual(nav.hits.list, ['vehicles'], 'Thai while the menu is in English');
    });

    test('search keys: ↑↓ move the selection, Enter opens it and clears the box', function (assert) {
        const calls = register(this.owner);
        const nav = built(this.owner);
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
        const nav = built(this.owner);
        const router = this.owner.lookup('service:router');

        router.currentRouteName = 'console.fleet-ops.operations.orders.index';
        router.currentRoute = { queryParams: {}, params: {}, parent: null };
        nav.onRouteChange();
        assert.strictEqual(nav.activeId, 'live-map');
        assert.deepEqual(nav.crumbs, { org: 'DSV Contract Logistics', group: '', page: 'แผนที่ติดตามสด' });

        router.currentRoute = { queryParams: { layout: 'table' }, params: {}, parent: null };
        nav.onRouteChange();
        assert.strictEqual(nav.activeId, 'orders');
        assert.deepEqual(nav.crumbs, { org: 'DSV Contract Logistics', group: 'งานขนส่ง', page: 'คำสั่งขนส่ง' });

        router.currentRouteName = 'console.fleet-ops.management.drivers.index.details.index';
        nav.onRouteChange();
        assert.strictEqual(nav.activeId, 'drivers', 'a details page keeps its list item active (not the radar hub above it)');

        router.currentRouteName = 'console.settings.two-fa';
        nav.onRouteChange();
        assert.strictEqual(nav.activeId, 'two-factor');

        router.currentRouteName = 'console.settings.virtual';
        router.currentRoute = { queryParams: {}, params: {}, parent: { params: { slug: 'customer-portal' }, parent: null } };
        nav.onRouteChange();
        assert.strictEqual(nav.activeId, 'reg:settings:customer-portal');

        router.currentRouteName = 'console.notifications';
        nav.onRouteChange();
        assert.strictEqual(nav.activeId, null, 'pages outside the menu: no active item');
    });

    test('the list is built once: opening pages and searching only move flags on the same items', function (assert) {
        const calls = register(this.owner);
        const nav = built(this.owner);
        const router = this.owner.lookup('service:router');
        const { menu, rows } = nav;
        const lit = () => rows.filter((r) => r.active).map((r) => r.id);
        const checks = calls.can.length;
        assert.ok(checks > 0);
        assert.deepEqual(lit(), ['dashboard']);

        for (const [route, id] of [
            ['console.fleet-ops.management.drivers.index', 'drivers'],
            ['console.fleet-ops.management.vehicles.index', 'vehicles'],
            ['console.settings.two-fa', 'two-factor'],
        ]) {
            router.currentRouteName = route;
            nav.onRouteChange();
            assert.deepEqual(lit(), [id], 'exactly one item is active');
        }
        assert.deepEqual(
            menu.groups.filter((g) => g.hasActive).map((g) => g.id),
            ['settings'],
            'and one group'
        );

        nav.setQuery('รถ');
        nav.setQuery('');
        assert.strictEqual(nav.builds, 1);
        assert.strictEqual(nav.menu, menu);
        assert.strictEqual(calls.can.length, checks, 'no further permission checks');
    });

    test('a click moves the active class at once; it stays through a redirect and goes back when the page does not open', async function (assert) {
        register(this.owner);
        const nav = built(this.owner);
        const row = (id) => nav.rows.find((r) => r.id === id);

        nav.go(row('vehicles'));
        assert.true(row('vehicles').active);
        assert.false(row('dashboard').active);
        assert.strictEqual(nav.crumbs.page, 'แดชบอร์ด', 'the breadcrumb waits for the page');

        this.owner.lookup('service:router').transitionTo = () => Promise.reject(Object.assign(new Error('aborted'), { name: 'TransitionAborted' }));
        nav.go(row('drivers'));
        assert.true(row('drivers').active);
        await Promise.resolve();
        await Promise.resolve();
        assert.true(row('drivers').active, 'a redirect on the way rejects the first transition: the class stays');

        nav.onRouteChange();
        assert.false(row('drivers').active);
        assert.true(row('dashboard').active, 'aborted (routeDidChange on the same page): back to the page shown');
    });

    test('modules that register menu items later: one rebuild, however many items', async function (assert) {
        register(this.owner);
        const nav = built(this.owner);
        const menuService = this.owner.lookup('service:universe/menu-service');
        nav.setQuery('zzmod');
        assert.deepEqual(nav.hits.list, []);

        for (const slug of ['zzmod-one', 'zzmod-two']) {
            menuService.settingsMenuItems.push({ slug, title: slug });
            menuService.trigger('menuItem.registered', { slug }, 'console:settings');
        }
        await settled();
        assert.strictEqual(nav.builds, 2);
        assert.deepEqual(nav.hits.list, ['reg:settings:zzmod-one', 'reg:settings:zzmod-two'], 'shown, with the open search applied');

        menuService.trigger('menuItem.registered', {}, 'auth:login');
        await settled();
        assert.strictEqual(nav.builds, 2, 'a registry the menu does not show');
    });
});
