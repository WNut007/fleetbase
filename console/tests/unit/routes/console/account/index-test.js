import { module, test } from 'qunit';
import { setupTest } from '@fleetbase/console/tests/helpers';

module('Unit | Route | console/account/index', function (hooks) {
    setupTest(hooks);

    test('it loads the security settings on entry, not before', function (assert) {
        const route = this.owner.lookup('route:console/account/index');
        const controller = { tab: 'roles', security: { load: () => assert.step('load') } };

        assert.verifySteps([]);
        route.setupController(controller);
        assert.verifySteps(['load']);
    });

    test('leaving the page goes back to the first tab; a change inside the page keeps it', function (assert) {
        const route = this.owner.lookup('route:console/account/index');
        const controller = { tab: 'security' };

        route.resetController(controller, false);
        assert.strictEqual(controller.tab, 'security');

        route.resetController(controller, true);
        assert.strictEqual(controller.tab, 'roles');
    });
});
