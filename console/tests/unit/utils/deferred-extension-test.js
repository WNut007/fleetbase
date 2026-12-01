import { module, test } from 'qunit';
import { waitUntil } from '@ember/test-helpers';
import { lazyEngineService, whenBootSettled, markFirstTransition, resetBootState } from '@fleetbase/console/utils/deferred-extension';

function fakeUniverse(service, { failures = 0 } = {}) {
    const calls = { loads: 0 };
    const universe = {
        extensionManager: {
            ensureEngineLoaded(name) {
                calls.loads++;
                calls.name = name;
                if (calls.loads <= failures) {
                    return Promise.reject(new Error('network'));
                }
                return Promise.resolve({ lookup: (key) => (key === 'service:vroom' ? service : null) });
            },
        },
    };
    return { universe, calls };
}

module('Unit | Utility | deferred-extension', function (hooks) {
    hooks.beforeEach(function () {
        resetBootState();
    });
    hooks.afterEach(function () {
        resetBootState();
    });

    test('a lazy engine service loads nothing until a method is used, then delegates', async function (assert) {
        const service = {
            optimize(params, options) {
                return Promise.resolve({ params, options, self: this });
            },
        };
        const { universe, calls } = fakeUniverse(service);
        const vroom = lazyEngineService(universe, '@fleetbase/vroom-engine', 'vroom', ['optimize']);

        assert.strictEqual(calls.loads, 0, 'engine not loaded on registration');
        assert.strictEqual(typeof vroom.optimize, 'function', 'registries see the method');

        const result = await vroom.optimize({ order: 1 }, { flag: true });
        assert.strictEqual(calls.name, '@fleetbase/vroom-engine');
        assert.deepEqual(result.params, { order: 1 });
        assert.deepEqual(result.options, { flag: true });
        assert.strictEqual(result.self, service, 'called on the real service');

        await vroom.optimize({ order: 2 });
        await vroom.load();
        assert.strictEqual(calls.loads, 1, 'the engine is loaded once');
    });

    test('a failed engine load is retried on the next use', async function (assert) {
        const service = { optimize: () => Promise.resolve('ok') };
        const { universe, calls } = fakeUniverse(service, { failures: 1 });
        const vroom = lazyEngineService(universe, '@fleetbase/vroom-engine', 'vroom', ['optimize']);

        await assert.rejects(vroom.optimize({}), /network/);
        assert.strictEqual(await vroom.optimize({}), 'ok');
        assert.strictEqual(calls.loads, 2);
    });

    test('an engine without the service rejects with a clear error', async function (assert) {
        const { universe } = fakeUniverse(null);
        const valhalla = lazyEngineService(universe, '@fleetbase/valhalla-engine', 'valhalla', ['computeRoute']);

        await assert.rejects(valhalla.computeRoute([]), /has no service:valhalla/);
    });

    test('whenBootSettled waits for the first console transition, then for a quiet period', async function (assert) {
        let ran = 0;
        whenBootSettled(() => ran++, { quietMs: 50, maxWaitMs: 500 });

        await new Promise((resolve) => setTimeout(resolve, 300));
        assert.strictEqual(ran, 0, 'nothing runs before the first transition');

        markFirstTransition();
        await waitUntil(() => ran === 1, { timeout: 3000 });
        assert.strictEqual(ran, 1);

        markFirstTransition();
        whenBootSettled(() => ran++, { quietMs: 50, maxWaitMs: 500 });
        await waitUntil(() => ran === 2, { timeout: 3000 });
        assert.strictEqual(ran, 2, 'after the first transition it only waits for quiet');
    });
});
