import { module, test } from 'qunit';
import { setupTest } from '@fleetbase/console/tests/helpers';
import config from '@fleetbase/console/config/environment';
import { applyRuntimeConfig } from '@fleetbase/console/utils/runtime-config';

module('Unit | Controller | auth/login (Ship Code sign-in page)', function (hooks) {
    setupTest(hooks);

    // The extensions create the real menu and intl services while the app boots, so registering stubs would be
    // too late: patch the live instances instead and put them back afterwards.
    let savedFlag, restore;
    hooks.beforeEach(function () {
        savedFlag = config.APP.showCreateAccount;
        this.items = [];
        const self = this;
        const menu = this.owner.lookup('service:universe/menu-service');
        const intl = this.owner.lookup('service:intl');
        const original = { getMenuItems: menu.getMenuItems, t: intl.t };
        menu.getMenuItems = (registry) => (registry === 'auth:login' ? self.items : []);
        intl.t = (key) => `t:${key}`;
        restore = () => {
            menu.getMenuItems = original.getMenuItems;
            intl.t = original.t;
        };
    });
    hooks.afterEach(function () {
        config.APP.showCreateAccount = savedFlag;
        restore();
    });

    test('"Create a new Account" is hidden by default and comes back with SHOW_CREATE_ACCOUNT', function (assert) {
        const controller = this.owner.lookup('controller:auth/login');
        config.APP.showCreateAccount = false;
        assert.false(controller.showCreateAccount, 'hidden: users are invited by an admin');

        applyRuntimeConfig({ SHOW_CREATE_ACCOUNT: 'true' });
        assert.true(config.APP.showCreateAccount, 'runtime key maps to APP.showCreateAccount as a boolean');
        assert.true(controller.showCreateAccount);
    });

    test('customer links: hidden virtual routes are skipped, Track Order and Customer Portal get Phosphor icons and console labels', function (assert) {
        const clicked = [];
        const trackOrder = { slug: 'track-order', route: 'virtual', title: 'Track Order', icon: 'barcode', wrapperClass: 'btn-block btn-auth', onClick: (item) => clicked.push(item.slug) };
        const portal = {
            slug: 'customer-portal',
            route: 'customer-portal.portal-auth.login',
            title: 'Customer Portal',
            icon: 'person',
            wrapperClass: 'btn-block btn-auth',
            onClick: () => clicked.push('portal'),
        };
        const hiddenTrack = { slug: 'track', route: 'virtual', title: 'Track', wrapperClass: 'hidden' };
        const hiddenInvoice = { slug: 'invoice', route: 'virtual', title: 'Invoice', wrapperClass: 'hidden' };
        const other = { slug: 'help', route: 'virtual', title: 'Help desk', icon: 'life-ring', wrapperClass: 'btn-block' };
        // Registered portal-first (as the engines load); shown Track Order first, as in the mockup.
        this.items = [portal, hiddenTrack, other, trackOrder, hiddenInvoice];

        const controller = this.owner.lookup('controller:auth/login');
        const links = controller.customerLinks;

        assert.deepEqual(
            links.map((l) => [l.item.slug, l.phIcon, l.faIcon, l.label]),
            [
                ['track-order', 'package', null, 't:auth.login.customers.track-order'],
                ['customer-portal', 'storefront', null, 't:auth.login.customers.customer-portal'],
                ['help', null, 'life-ring', 'Help desk'],
            ]
        );

        controller.openCustomerLink(trackOrder, { preventDefault() {} });
        controller.openCustomerLink(portal);
        assert.deepEqual(clicked, ['track-order', 'portal'], 'opens each item through its own onClick');
    });

    test('no visible registry items means no customer section', function (assert) {
        this.items = [{ slug: 'track', route: 'virtual', wrapperClass: 'hidden' }];
        const controller = this.owner.lookup('controller:auth/login');
        assert.strictEqual(controller.customerLinks.length, 0);
    });
});
