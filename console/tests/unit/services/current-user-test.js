import { module, test } from 'qunit';
import { setupTest } from '@fleetbase/console/tests/helpers';
import config from '@fleetbase/console/config/environment';
import { ipLookupEnabled } from '@fleetbase/console/services/current-user';

module('Unit | Service | current-user (boot order)', function (hooks) {
    setupTest(hooks);

    function serviceWith(owner, { whois = () => new Promise(() => {}) } = {}) {
        const service = owner.lookup('service:current-user');
        const calls = [];
        let resolveUser;
        Object.defineProperty(service, 'session', { value: { isAuthenticated: true } });
        service.store.queryRecord = (type, query) => {
            calls.push(['user', query]);
            return new Promise((resolve) => (resolveUser = () => resolve({ id: 'user_1' })));
        };
        service.setUser = async (user) => calls.push(['setUser', user.id]);
        service.loadOrganizations = async () => calls.push(['organizations']);
        service.loadWhois = () => (calls.push(['whois']), whois());
        return { service, calls, resolveUser: () => resolveUser() };
    }

    test('the organizations load alongside the user, and the whois lookup does not hold the boot', async function (assert) {
        const { service, calls, resolveUser } = serviceWith(this.owner);

        const pending = service.promiseUser();
        assert.deepEqual(calls, [['organizations'], ['user', { me: true }]], 'organizations requested before the user has loaded');

        resolveUser();
        const user = await pending; // the whois promise never settles in this test

        assert.deepEqual(user, { id: 'user_1' });
        assert.deepEqual(calls.slice(2), [['setUser', 'user_1'], ['whois']]);
        assert.ok(service.whoisPromise, 'the whois lookup is kept for whoever wants to wait for it');
    });

    test('a failed whois lookup does not fail the boot', async function (assert) {
        const { service, resolveUser } = serviceWith(this.owner, { whois: () => Promise.reject(new Error('blocked')) });

        const pending = service.promiseUser();
        resolveUser();

        assert.deepEqual(await pending, { id: 'user_1' });
        await service.whoisPromise;
        assert.ok(true, 'the background lookup settled without throwing');
    });

    module('IP lookup switch', function (hooks) {
        let realFetch, requested;
        hooks.beforeEach(function () {
            requested = [];
            realFetch = window.fetch;
            window.fetch = (url) => (requested.push(String(url)), Promise.reject(new Error('no network in tests')));
        });
        hooks.afterEach(function () {
            window.fetch = realFetch;
            config.location.ipLookup = false;
            window.localStorage.removeItem('fleetbase:whois');
        });

        test('off (the default): no third-party request, and a previously cached lookup is dropped', async function (assert) {
            window.localStorage.setItem('fleetbase:whois', JSON.stringify({ ip: '203.0.113.9', _timestamp: Date.now() }));
            const service = this.owner.lookup('service:current-user');

            const whois = await service.loadWhois();

            assert.deepEqual(requested, [], 'nothing sent to a geo-IP service');
            assert.strictEqual(whois._source, 'local');
            assert.strictEqual(whois.ip, null);
            assert.ok(whois.timezone, 'the browser timezone is kept for date defaults');
            assert.strictEqual(window.localStorage.getItem('fleetbase:whois'), null, 'the cached IP is removed');
            assert.strictEqual(service.getOption('whois')._source, 'local');
        });

        test('on: ember-core lookup runs as before (served from its cache here)', async function (assert) {
            config.location.ipLookup = true;
            window.localStorage.setItem('fleetbase:whois', JSON.stringify({ ip: '203.0.113.9', city: 'Bangkok', _timestamp: Date.now(), _source: 'geoiplookup.io' }));
            const service = this.owner.lookup('service:current-user');

            const whois = await service.loadWhois();

            assert.strictEqual(whois.city, 'Bangkok');
            assert.deepEqual(requested, [], 'fresh cache, no request');
        });

        test('the switch reads booleans and the runtime string forms', function (assert) {
            assert.false(ipLookupEnabled({}));
            assert.false(ipLookupEnabled({ location: { ipLookup: false } }));
            assert.true(ipLookupEnabled({ location: { ipLookup: true } }));
            assert.true(ipLookupEnabled({ location: { ipLookup: 'true' } }));
        });
    });

    test('without a session it fails as before', async function (assert) {
        const service = this.owner.lookup('service:current-user');
        Object.defineProperty(service, 'session', { value: { isAuthenticated: false } });

        await assert.rejects(service.promiseUser(), /Failed to authenticate user/);
    });
});
