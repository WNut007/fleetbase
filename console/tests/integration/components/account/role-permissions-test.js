import { module, test } from 'qunit';
import { setupRenderingTest } from '@fleetbase/console/tests/helpers';
import { render } from '@ember/test-helpers';
import { hbs } from 'ember-cli-htmlbars';
import Service from '@ember/service';

module('Integration | Component | account/role-permissions', function (hooks) {
    setupRenderingTest(hooks);

    hooks.beforeEach(function () {
        class CurrentUserStub extends Service {
            user = { is_admin: false, role: { name: 'Dispatcher', description: null } };
            permissions = [{ name: 'fleet-ops view order' }, { name: 'fleet-ops dispatch order' }];
        }
        this.owner.register('service:current-user', CurrentUserStub);
        this.currentUser = this.owner.lookup('service:current-user');
    });

    test('it shows the role and what it allows', async function (assert) {
        await render(hbs`<Account::RolePermissions />`);

        assert.dom('[data-test-profile-role] tbody td').exists({ count: 2 });
        assert.dom('[data-test-profile-role] tbody').containsText('Dispatcher');
        assert.dom('[data-test-permission-row]').exists({ count: 1 });
        assert.dom('[data-test-permission-row="fleet-ops order"] .sc-up-ok').exists({ count: 2 }, 'view and other');
        assert.dom('[data-test-permission-row="fleet-ops order"]').containsText('Fleet-Ops ·');
    });

    test('an administrator gets one line instead of the table', async function (assert) {
        this.currentUser.user = { is_admin: true, role: { name: 'Administrator' } };
        await render(hbs`<Account::RolePermissions />`);

        assert.dom('[data-test-profile-admin-permissions]').exists();
        assert.dom('[data-test-profile-permissions]').doesNotExist();
    });

    test('a user without a role or permissions sees empty states', async function (assert) {
        this.currentUser.user = { is_admin: false, role: null };
        this.currentUser.permissions = [];
        await render(hbs`<Account::RolePermissions />`);

        assert.dom('.is-empty').exists({ count: 2 });
    });
});
