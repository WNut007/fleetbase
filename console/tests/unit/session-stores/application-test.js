import { module, test } from 'qunit';
import { setupTest } from '@fleetbase/console/tests/helpers';
import { settled } from '@ember/test-helpers';
import { set } from '@ember/object';
import config from '@fleetbase/console/config/environment';
import sessionStorageKey, { LEGACY_SESSION_KEY } from '@fleetbase/ember-core/utils/session-storage-key';
import isAuthenticated from '@fleetbase/ember-core/utils/is-authenticated';

const HOST = 'http://console-session.test:8001';
const OTHER_HOST = 'http://console-session.test:8000';
const SIGNED_IN = { authenticated: { authenticator: 'authenticator:fleetbase', token: 'session-token', user: 'user-1' } };
const SIGNED_OUT = { authenticated: {} };

const read = (key) => JSON.parse(window.localStorage.getItem(key));
const write = (key, data) => window.localStorage.setItem(key, JSON.stringify(data));
/** What this tab sees when another tab writes the entry. The store reads it asynchronously. */
const fromAnotherTab = async (key, data) => {
    write(key, data);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: JSON.stringify(data) }));
    await settled();
};

module('Unit | Session Store | application', function (hooks) {
    setupTest(hooks);

    hooks.beforeEach(function () {
        this.host = config.API.host;
        this.legacy = window.localStorage.getItem(LEGACY_SESSION_KEY);
        window.localStorage.removeItem(LEGACY_SESSION_KEY);
        set(config, 'API.host', HOST);
        this.key = sessionStorageKey();
        this.store = () => this.owner.lookup('session-store:application');
    });

    hooks.afterEach(function () {
        for (const host of [HOST, OTHER_HOST]) {
            set(config, 'API.host', host);
            window.localStorage.removeItem(sessionStorageKey());
        }
        set(config, 'API.host', this.host);
        if (this.legacy === null) window.localStorage.removeItem(LEGACY_SESSION_KEY);
        else window.localStorage.setItem(LEGACY_SESSION_KEY, this.legacy);
    });

    test('the session is kept in an entry of its own API, and ember-core reads that entry', async function (assert) {
        await this.store().persist(SIGNED_IN);

        assert.deepEqual(read(this.key), SIGNED_IN);
        assert.strictEqual(window.localStorage.getItem(LEGACY_SESSION_KEY), null, 'a tab on an older build sees no change');
        assert.true(isAuthenticated());

        set(config, 'API.host', OTHER_HOST);
        assert.notStrictEqual(sessionStorageKey(), this.key);
        assert.false(isAuthenticated(), 'a tab on another API does not see the session');
    });

    test('a tab on an older build or another API cannot sign this one out; a tab on the same API can', async function (assert) {
        const store = this.store();
        const updates = [];
        store.on('sessionDataUpdated', (data) => updates.push(data));
        await store.persist(SIGNED_IN);

        await fromAnotherTab(LEGACY_SESSION_KEY, SIGNED_OUT);
        set(config, 'API.host', OTHER_HOST);
        await fromAnotherTab(sessionStorageKey(), SIGNED_OUT);
        assert.deepEqual(updates, []);
        assert.deepEqual(await store.restore(), SIGNED_IN, 'a reload still finds the session');

        await fromAnotherTab(this.key, SIGNED_OUT);
        assert.deepEqual(updates, [SIGNED_OUT], 'signing out still reaches the other tabs');
    });

    test('a session from an older build is kept once', async function (assert) {
        write(LEGACY_SESSION_KEY, SIGNED_IN);
        const store = this.store();

        assert.deepEqual(await store.restore(), SIGNED_IN);
        assert.deepEqual(read(LEGACY_SESSION_KEY), SIGNED_IN, 'the older tabs are left alone');
    });

    test('after signing out here, the entry of an older build does not sign the user back in', async function (assert) {
        write(this.key, SIGNED_OUT);
        write(LEGACY_SESSION_KEY, SIGNED_IN);

        assert.deepEqual(await this.store().restore(), SIGNED_OUT);
    });

    test('an unreadable or signed-out older entry is ignored', async function (assert) {
        window.localStorage.setItem(LEGACY_SESSION_KEY, '{nope');

        assert.deepEqual(await this.store().restore(), {});
        assert.strictEqual(window.localStorage.getItem(this.key), null);
    });
});
