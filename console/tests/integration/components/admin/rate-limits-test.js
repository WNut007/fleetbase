import { module, test } from 'qunit';
import { setupRenderingTest } from '@fleetbase/console/tests/helpers';
import { render, click, settled } from '@ember/test-helpers';
import { hbs } from 'ember-cli-htmlbars';
import Service from '@ember/service';
import { captureComponent } from '@fleetbase/console/tests/helpers/capture-component';
import AdminRateLimitsComponent, { RateLimitOverride } from '@fleetbase/console/components/admin/rate-limits';

const DEFAULTS = { enabled: true, max_attempts: 120, decay_minutes: 1, track_consumers: true, overrides: [] };

function settingsResponse(settings = {}) {
    return {
        settings: { ...DEFAULTS, ...settings },
        defaults: { ...DEFAULTS },
        unlimited_keys: 2,
    };
}

/**
 * Lets the task's fetch (a native promise, which settled() does not track) resolve.
 */
function flush() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

module('Integration | Component | admin/rate-limits', function (hooks) {
    setupRenderingTest(hooks);

    hooks.beforeEach(function () {
        const context = this;
        this.requests = [];
        this.getResponse = settingsResponse({
            overrides: [{ company_uuid: 'company-1', company_id: 'company_abc', company_name: 'Acme Pharma', unlimited: false, max_attempts: 600, note: 'bulk import' }],
        });
        this.writeResponse = settingsResponse({ max_attempts: 300 });
        this.fail = {};

        class FetchStub extends Service {
            request(method, path, payload) {
                context.requests.push({ method, path, payload });
                if (context.fail[method]) {
                    return Promise.reject(new Error(`${method} failed`));
                }

                return Promise.resolve(method === 'get' ? context.getResponse : context.writeResponse);
            }
            get(path, query) {
                return this.request('get', path, query);
            }
            post(path, payload) {
                return this.request('post', path, payload);
            }
            delete(path, payload) {
                return this.request('delete', path, payload);
            }
        }
        class NotificationsStub extends Service {
            successes = [];
            errors = [];
            success(message) {
                this.successes.push(message);
            }
            serverError(error) {
                this.errors.push(error.message);
            }
        }

        this.owner.register('service:fetch', FetchStub);
        this.owner.register('service:notifications', NotificationsStub);
        this.notifications = () => this.owner.lookup('service:notifications');

        const captured = captureComponent(this.owner, 'admin/rate-limits', AdminRateLimitsComponent);
        this.build = async () => {
            await render(hbs`
                <div id="next-view-section-subheader-actions"></div>
                <Admin::RateLimits />
            `);
            await flush();
            const component = captured.instance;
            // Framework-provided services are patched on the instance, not re-registered.
            this.transitions = [];
            Object.defineProperty(component, 'router', {
                configurable: true,
                value: { transitionTo: (...args) => this.transitions.push(args) },
            });
            return component;
        };
    });

    test('it loads the effective settings and lists organization overrides', async function (assert) {
        const component = await this.build();

        assert.deepEqual(this.requests[0], { method: 'get', path: 'rate-limits/settings', payload: { overrides_page: 1, overrides_limit: 25 } });
        assert.strictEqual(component.maxAttempts, 120);
        assert.strictEqual(component.unlimitedKeys, 2);
        assert.dom('[data-test-overrides-table]').containsText('Acme Pharma', 'overrides render in the table');
        assert.dom('[data-test-override-input="max_attempts"]').hasValue('600');
        assert.dom('[data-test-override-input="note"]').hasValue('bulk import');
        assert.dom('[data-test-override-unlimited]').exists();
        assert.dom('[data-test-unlimited-keys]').containsText('2');
        assert.dom('[data-test-disabled-warning]').doesNotExist();
        assert.dom('#next-view-section-subheader-actions [data-test-save]').exists('save is wormholed to the subheader');
        assert.dom('[data-test-reset]').exists('an override differs from the defaults, so reset is offered');
        // ModelSelect reads @disabled once; the picker must not stay disabled after the load.
        assert.dom('.ember-power-select-trigger').hasAttribute('aria-disabled', 'false', 'the organization picker is usable');
    });

    test('it saves the settings and overrides as numbers', async function (assert) {
        const component = await this.build();
        component.toggleEnabled(false);
        component.toggleTrackConsumers(false);
        component.maxAttempts = '250';
        component.decayMinutes = '2';
        await settled();

        assert.dom('[data-test-disabled-warning]').exists('disabling warns the admin');

        await click('[data-test-save]');
        await flush();

        const { method, path, payload } = this.requests.at(-1);
        assert.strictEqual(method, 'post');
        assert.strictEqual(path, 'rate-limits/settings');
        assert.deepEqual(payload, {
            enabled: false,
            max_attempts: 250,
            decay_minutes: 2,
            track_consumers: false,
            overrides: [{ company_uuid: 'company-1', unlimited: false, max_attempts: 600, note: 'bulk import' }],
        });
        assert.strictEqual(component.maxAttempts, 300, 'the saved response is applied');
        assert.deepEqual(this.notifications().successes, ['Rate limit settings saved.']);
    });

    test('it resets to the environment defaults', async function (assert) {
        this.writeResponse = settingsResponse();
        const component = await this.build();

        await click('[data-test-reset]');
        await flush();

        assert.strictEqual(this.requests.at(-1).method, 'delete');
        assert.strictEqual(this.requests.at(-1).path, 'rate-limits/settings');
        assert.deepEqual(component.overrides, []);
        assert.deepEqual(this.notifications().successes, ['Rate limits reset to the environment defaults.']);
        assert.dom('[data-test-reset]').doesNotExist('nothing left to reset');
    });

    test('it reports failed loads, saves and resets', async function (assert) {
        this.fail = { get: true, post: true, delete: true };
        const component = await this.build();

        await component.save.perform();
        await component.reset.perform();

        assert.deepEqual(this.notifications().errors, ['get failed', 'post failed', 'delete failed']);
    });

    test('it adds, edits and removes organization overrides', async function (assert) {
        const component = await this.build();

        component.addOverride({ uuid: 'company-2', public_id: 'company_def', name: 'Beta Logistics' });
        component.addOverride({ id: 'company-3', public_id: 'company_ghi', name: 'Gamma Freight' });
        component.addOverride({ uuid: 'company-2', name: 'Duplicate' });
        component.addOverride(null);
        await component.addOverride({ name: 'No identifier' });

        assert.deepEqual(
            component.overrides.map((override) => override.company_uuid),
            ['company-1', 'company-2', 'company-3'],
            'uuid or id identifies the organization; duplicates and blanks are ignored'
        );
        assert.strictEqual(component.overrides[1].max_attempts, 240, 'a new override starts at double the default');
        assert.strictEqual(component.companyToAdd, null);

        const [first, second, third] = component.overrides;
        component.updateOverride(second, 'unlimited', true);
        component.updateOverrideInput(third, 'max_attempts', { target: { value: '' } });
        component.updateOverrideInput(component.overrides[0], 'note', { target: { value: 'renewed' } });
        component.overrideList.add(new RateLimitOverride({ company_uuid: 'company-4', note: null }));

        assert.deepEqual(component.payload().overrides, [
            { company_uuid: 'company-1', unlimited: false, max_attempts: 600, note: 'renewed' },
            { company_uuid: 'company-2', unlimited: true, max_attempts: null, note: '' },
            { company_uuid: 'company-3', unlimited: false, max_attempts: null, note: '' },
            { company_uuid: 'company-4', unlimited: false, max_attempts: null, note: '' },
        ]);
        assert.strictEqual(component.overrides[0], first, 'edits happen in place, so an input keeps focus while typing');
        assert.deepEqual(component.overrides[3].organization, { id: 'company-4', uuid: 'company-4', public_id: null, name: 'company-4' }, 'an unnamed organization shows its id');

        const [view, remove] = component.overrideColumns.at(-1).actions;
        view.fn(second);
        view.fn(component.overrides[3]);
        assert.deepEqual(this.transitions, [['console.admin.organizations.details', 'company_def']], 'no public id, no transition');

        remove.fn(component.overrides[3]);
        component.removeOverride(first);
        await settled();

        assert.deepEqual(
            component.overrides.map((override) => override.company_uuid),
            ['company-2', 'company-3']
        );
        assert.dom('[data-test-override-no-limit]').exists('an unlimited override shows no limit input');
    });

    test('it pages the overrides and saves only what was changed', async function (assert) {
        const override = (number) => ({ company_uuid: `company-${number}`, company_name: `Company ${number}`, unlimited: false, max_attempts: number, note: '' });
        const page = (number, overrides) => ({ ...settingsResponse({ overrides }), overrides_meta: { total: 3, per_page: 2, current_page: number, last_page: 2 } });
        this.getResponse = page(1, [override(1), override(2)]);
        const component = await this.build();

        assert.dom('[data-test-overrides-table] [data-test-pagination-total]').containsText('3');
        component.updateOverride(component.overrides[0], 'note', 'edited on page 1');
        component.removeOverride(component.overrides[1]);

        this.getResponse = page(2, [override(3)]);
        await click('[data-test-overrides-table] [data-test-pagination-next]');
        await flush();
        assert.deepEqual(this.requests.at(-1).payload, { overrides_page: 2, overrides_limit: 25 });
        assert.deepEqual(
            component.overrides.map((row) => row.company_uuid),
            ['company-3']
        );
        assert.deepEqual(component.payload().overrides_removed, ['company-2']);

        // Company 1 is stored on the page that is not shown: it is fetched, and its unsaved edit kept.
        this.getResponse = settingsResponse({ overrides: [override(1)] });
        await component.addOverride({ uuid: 'company-1', name: 'Company 1' });
        assert.deepEqual(this.requests.at(-1).payload, { overrides_company: 'company-1' });
        assert.strictEqual(component.overrides.at(-1).note, 'edited on page 1');

        this.getResponse = settingsResponse();
        await component.addOverride({ uuid: 'company-9', name: 'New' });
        const { overrides, overrides_changed, overrides_removed, overrides_page } = component.payload();
        assert.strictEqual(overrides, undefined, 'the list is never sent as if it were complete');
        assert.deepEqual(overrides_changed, [
            { company_uuid: 'company-1', unlimited: false, max_attempts: 1, note: 'edited on page 1' },
            { company_uuid: 'company-9', unlimited: false, max_attempts: 240, note: '' },
        ]);
        assert.deepEqual(overrides_removed, ['company-2']);
        assert.true(overrides_page > 2, 'an addition is stored last, so the last page is shown after the save');

        this.writeResponse = page(2, [override(3)]);
        await component.save.perform();
        assert.deepEqual([component.payload().overrides_changed, component.payload().overrides_removed, component.payload().overrides_page], [[], [], 2], 'nothing is left unsaved');

        this.fail = { get: true };
        await component.addOverride({ uuid: 'company-8', name: 'Unknown' });
        await component.loadOverrides.perform(1);
        assert.deepEqual(this.notifications().errors, ['get failed', 'get failed']);
        assert.strictEqual(component.overrides.length, 1, 'an organization that could not be checked is not added');
    });

    test('it only offers a reset when something differs from the environment', async function (assert) {
        this.getResponse = settingsResponse();
        const component = await this.build();

        assert.false(component.differsFromDefaults, 'identical to the defaults');

        component.enabled = false;
        assert.true(component.differsFromDefaults, 'enabled differs');
        component.enabled = true;
        component.maxAttempts = '121';
        assert.true(component.differsFromDefaults, 'limit differs');
        component.maxAttempts = '120';
        component.decayMinutes = 5;
        assert.true(component.differsFromDefaults, 'window differs');
        component.decayMinutes = 1;
        component.trackConsumers = false;
        assert.true(component.differsFromDefaults, 'tracking differs');
        component.trackConsumers = true;

        component.defaults = null;
        assert.true(component.differsFromDefaults, 'with no defaults known every value differs');
    });

    test('it falls back to safe values for a sparse response', async function (assert) {
        const component = await this.build();

        component.apply();
        assert.true(component.enabled);
        assert.strictEqual(component.maxAttempts, 120);
        assert.strictEqual(component.decayMinutes, 1);
        assert.true(component.trackConsumers);
        assert.deepEqual(component.overrides, []);
        assert.deepEqual(component.defaults, {});
        assert.strictEqual(component.unlimitedKeys, 0);
        assert.false(component.isBusy);
    });
});
