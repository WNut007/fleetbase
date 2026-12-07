import { module, test } from 'qunit';
import { hiddenExtensionIds, extensionId, isHiddenExtension, hiddenModuleForRoute } from '@fleetbase/console/utils/hidden-extensions';
import { filterHiddenOnAssign } from '@fleetbase/console/instance-initializers/load-extensions';

// cc-review-1 §10: Storefront is hidden until it is used; HIDDEN_EXTENSIONS="" brings it back.
module('Unit | Utility | hidden-extensions', function () {
    test('reads the list from APP.hiddenExtensions (array or comma string)', function (assert) {
        assert.deepEqual(hiddenExtensionIds({ APP: { hiddenExtensions: ['Storefront', ' '] } }), ['storefront']);
        assert.deepEqual(hiddenExtensionIds({ APP: { hiddenExtensions: 'storefront, ledger' } }), ['storefront', 'ledger']);
        assert.deepEqual(hiddenExtensionIds({ APP: { hiddenExtensions: '' } }), [], 'an empty value shows every module');
        assert.deepEqual(hiddenExtensionIds({ APP: {} }), []);
    });

    test('an extension package or record maps to its short id', function (assert) {
        assert.strictEqual(extensionId('@fleetbase/storefront-engine'), 'storefront');
        assert.strictEqual(extensionId({ name: '@fleetbase/fleetops-engine' }), 'fleetops');
        assert.strictEqual(extensionId('storefront'), 'storefront');
    });

    test('only listed modules are hidden', function (assert) {
        assert.true(isHiddenExtension({ name: '@fleetbase/storefront-engine' }, ['storefront']));
        assert.false(isHiddenExtension({ name: '@fleetbase/fleetops-engine' }, ['storefront']));
        assert.false(isHiddenExtension({ name: '@fleetbase/storefront-engine' }, []));
    });

    test('routes inside a hidden module are recognised', function (assert) {
        assert.strictEqual(hiddenModuleForRoute('console.storefront.products.index', ['storefront']), 'storefront');
        assert.strictEqual(hiddenModuleForRoute('console.storefront', ['storefront']), 'storefront');
        assert.strictEqual(hiddenModuleForRoute('console.fleet-ops.index', ['storefront']), null);
        assert.strictEqual(hiddenModuleForRoute('console.module-disabled', ['storefront']), null);
        assert.strictEqual(hiddenModuleForRoute('console.storefront.products', []), null);
        assert.strictEqual(hiddenModuleForRoute(undefined, ['storefront']), null);
    });
});

module('Unit | Instance Initializer | load-extensions (hidden modules)', function () {
    test('a hidden module is dropped when the list is assigned, before anyone reads it', function (assert) {
        const application = {};
        filterHiddenOnAssign(application, ['storefront']);
        application.extensions = [{ name: '@fleetbase/fleetops-engine' }, { name: '@fleetbase/storefront-engine' }];

        assert.deepEqual(
            application.extensions.map((e) => e.name),
            ['@fleetbase/fleetops-engine']
        );
    });

    test('nothing hidden leaves the list alone', function (assert) {
        const application = {};
        filterHiddenOnAssign(application, []);
        application.extensions = [{ name: '@fleetbase/storefront-engine' }];

        assert.strictEqual(application.extensions.length, 1);
    });
});
