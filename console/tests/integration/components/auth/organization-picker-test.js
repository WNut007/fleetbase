import { module, test } from 'qunit';
import { setupRenderingTest } from '@fleetbase/console/tests/helpers';
import { render, click, settled, waitUntil } from '@ember/test-helpers';
import { hbs } from 'ember-cli-htmlbars';
import Service from '@ember/service';
import { organizationCode, personInitials } from '@fleetbase/console/components/auth/organization-picker';

// Sign-in step 2 (docs/login-redesign/mockup-step2-org-picker): rows, the one-organization auto-continue, the switch
// call, and "ไม่ใช่คุณ?" signing out.
module('Integration | Component | auth/organization-picker', function (hooks) {
    setupRenderingTest(hooks);

    hooks.beforeEach(function () {
        const self = this;
        this.posted = [];
        this.flushed = [];
        this.transitions = [];
        this.loads = [];
        this.invalidated = 0;
        this.errors = [];
        this.redirects = [];
        this.switchResult = () => Promise.resolve({ status: 'ok' });

        class FetchStub extends Service {
            post(path, body) {
                self.posted.push({ path, body });
                return self.switchResult();
            }
            flushRequestCache(key) {
                self.flushed.push(key);
            }
        }
        class SessionStub extends Service {
            redirectTo = 'auth.organization';
            setRedirect(route) {
                this.redirectTo = route;
                self.redirects.push(route);
            }
            invalidate() {
                self.invalidated++;
                return Promise.resolve();
            }
        }
        class NotificationsStub extends Service {
            serverError(error) {
                self.errors.push(error);
            }
        }

        this.owner.register('service:fetch', FetchStub);
        this.owner.register('service:session', SessionStub);
        this.owner.register('service:notifications', NotificationsStub);
        this.owner.lookup('service:intl').setLocale(['en-us']);

        // The router service already exists once the app has booted: patch it rather than register a stub.
        const router = this.owner.lookup('service:router');
        Object.defineProperty(router, 'transitionTo', {
            configurable: true,
            value: (target) => {
                self.transitions.push(target);
                return Promise.resolve();
            },
        });
        Object.defineProperty(router, 'urlFor', {
            configurable: true,
            value: (route) => (route === 'console.fleet-ops.operations.orders' ? '/fleet-ops/operations/orders' : '/'),
        });

        this.loginFlow = this.owner.lookup('service:login-flow');
        this.loginFlow.go = (url) => this.loads.push(url);

        this.user = { name: 'Somchai Jaidee', email: 'somchai@example.com' };
        this.dsv = { uuid: 'org-dsv', name: 'DSV Contract Logistics' };
        this.demo = { uuid: 'org-demo', name: 'ShipCode Demo' };
        this.training = { uuid: 'org-trn', name: 'Ship Code Training' };
    });

    test('many organizations: the current one first under "Last used", the others counted; no auto-continue', async function (assert) {
        this.organizations = [this.demo, this.dsv, this.training];
        await render(hbs`<Auth::OrganizationPicker @user={{this.user}} @organizations={{this.organizations}} @currentOrganizationId="org-dsv" />`);

        assert.dom('[data-test-org-user]').includesText('Somchai Jaidee');
        assert.dom('[data-test-org-user]').includesText('somchai@example.com');
        assert.dom('.sc-org-avatar').hasText('SJ');

        const rows = [...document.querySelectorAll('[data-test-org-row]')];
        assert.deepEqual(
            rows.map((row) => row.getAttribute('data-test-org-row')),
            ['org-dsv', 'org-demo', 'org-trn'],
            'current organization first, then the rest in the order the API gave'
        );
        assert.dom(rows[0]).hasClass('is-current');
        assert.dom(rows[0].querySelector('.sc-org-code')).hasText('DSV');
        assert.dom(rows[1].querySelector('.sc-org-code')).hasText('SD');
        assert.dom(rows[2].querySelector('.sc-org-code')).hasText('SCT');

        const labels = [...document.querySelectorAll('.sc-org-label')].map((el) => el.textContent.trim());
        assert.deepEqual(labels, ['Last used', 'Other organizations · 2']);
        assert.dom('[data-test-org-auto]').doesNotExist();
        assert.dom('.sc-org-row-text small').doesNotExist('no last-used line: core-api keeps no per-organization time');

        await settled();
        assert.deepEqual(this.transitions, [], 'nothing happens on its own');
        assert.deepEqual(this.posted, []);
    });

    test('one organization: shown with a progress bar, then continues on its own without a switch call', async function (assert) {
        this.organizations = [this.dsv];
        this.loginFlow.next = 'console.fleet-ops.operations.orders';
        const started = Date.now();

        await render(hbs`<Auth::OrganizationPicker @user={{this.user}} @organizations={{this.organizations}} @currentOrganizationId="org-dsv" />`);
        assert.dom('[data-test-org-row]').exists({ count: 1 });
        assert.dom('.sc-org-label').hasText('Your organization');
        assert.dom('[data-test-org-auto]').exists();

        await settled();
        assert.true(Date.now() - started >= 1000, 'waited about 1.1 s');
        assert.deepEqual(this.transitions, ['console.fleet-ops.operations.orders'], 'went where the user was heading');
        assert.deepEqual(this.posted, [], 'already on that organization: no switch');
        assert.strictEqual(this.loginFlow.next, null, 'destination used up');
        assert.strictEqual(this.redirects.at(-1), 'console', 'session default put back');
    });

    test('picking another organization switches to it and loads the console from scratch', async function (assert) {
        this.organizations = [this.dsv, this.demo];
        this.loginFlow.next = 'console.fleet-ops.operations.orders';
        await render(hbs`<Auth::OrganizationPicker @user={{this.user}} @organizations={{this.organizations}} @currentOrganizationId="org-dsv" />`);

        await click('[data-test-org-row="org-demo"]');

        assert.deepEqual(this.posted, [{ path: 'auth/switch-organization', body: { next: 'org-demo' } }]);
        assert.deepEqual(this.flushed, ['auth/organizations']);
        assert.deepEqual(this.loads, ['/fleet-ops/operations/orders'], 'full load of the destination');
        assert.deepEqual(this.transitions, []);
    });

    test('picking the current organization goes straight on, to the console home by default', async function (assert) {
        this.organizations = [this.dsv, this.demo];
        await render(hbs`<Auth::OrganizationPicker @user={{this.user}} @organizations={{this.organizations}} @currentOrganizationId="org-dsv" />`);

        await click('[data-test-org-row="org-dsv"]');

        assert.deepEqual(this.posted, []);
        assert.deepEqual(this.transitions, ['console']);
        assert.deepEqual(this.loads, []);
    });

    test('a failed switch is reported and the rows can be picked again', async function (assert) {
        this.organizations = [this.dsv, this.demo];
        this.loginFlow.next = 'console.fleet-ops';
        this.switchResult = () => Promise.reject(new Error('You do not belong to this organization'));
        await render(hbs`<Auth::OrganizationPicker @user={{this.user}} @organizations={{this.organizations}} @currentOrganizationId="org-dsv" />`);

        await click('[data-test-org-row="org-demo"]');

        assert.strictEqual(this.errors.length, 1);
        assert.deepEqual(this.loads, []);
        assert.dom('[data-test-org-row="org-demo"]').isNotDisabled();
        assert.strictEqual(this.loginFlow.next, 'console.fleet-ops', 'the destination is kept for the next try');
    });

    test('"Not you?" signs out (back to step 1) and forgets the destination', async function (assert) {
        this.organizations = [this.dsv, this.demo];
        this.loginFlow.next = 'console.fleet-ops';
        await render(hbs`<Auth::OrganizationPicker @user={{this.user}} @organizations={{this.organizations}} @currentOrganizationId="org-dsv" />`);

        await click('[data-test-not-me]');

        assert.strictEqual(this.invalidated, 1);
        assert.strictEqual(this.loginFlow.next, null);
        assert.deepEqual(this.posted, []);
    });

    test('"Not you?" on the one-organization step stops the auto-continue', async function (assert) {
        this.organizations = [this.dsv];
        // render() waits for the run loop to settle, which includes the 1.1 s timer: click before it is done.
        const rendering = render(hbs`<Auth::OrganizationPicker @user={{this.user}} @organizations={{this.organizations}} @currentOrganizationId="org-dsv" />`);
        await waitUntil(() => document.querySelector('[data-test-not-me]'), { timeout: 900 });
        await click('[data-test-not-me]');
        await rendering;
        await new Promise((resolve) => setTimeout(resolve, 1300));
        await settled();

        assert.strictEqual(this.invalidated, 1);
        assert.deepEqual(this.transitions, [], 'no auto-continue after leaving');
    });

    test('organizationCode and personInitials', function (assert) {
        assert.strictEqual(organizationCode('DSV Contract Logistics'), 'DSV');
        assert.strictEqual(organizationCode('ShipCode Demo'), 'SD');
        assert.strictEqual(organizationCode('Ship Code Training'), 'SCT');
        assert.strictEqual(organizationCode('Fleetbase'), 'FL');
        assert.strictEqual(organizationCode('ไทยขนส่ง'), 'ไท');
        assert.strictEqual(organizationCode(''), '?');
        assert.strictEqual(personInitials('Somchai Jaidee', 'x@y'), 'SJ');
        assert.strictEqual(personInitials('', 'ron@fleetbase.io'), 'R');
    });
});
