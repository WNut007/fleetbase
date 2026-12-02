import { module, test } from 'qunit';
import { setupRenderingTest } from '@fleetbase/console/tests/helpers';
import { render } from '@ember/test-helpers';
import { hbs } from 'ember-cli-htmlbars';

// The Ship Code sign-in card. Sign-in passes no title (its button says "Sign in"); forgot / reset password keep
// their heading. The subtitle sits directly under the logo.
module('Integration | Component | auth/card', function (hooks) {
    setupRenderingTest(hooks);

    hooks.beforeEach(function () {
        this.owner.setupRouter();
    });

    test('without a title there is no heading, and the subtitle follows the logo', async function (assert) {
        await render(hbs`<Auth::Card @subtitle="Transport Management System" class="sc-auth-card--compact">form</Auth::Card>`);

        assert.dom('.sc-auth-title').doesNotExist('no "Sign in" heading');
        assert.dom('h1').doesNotExist();
        assert.dom('.sc-auth-subtitle').hasText('Transport Management System');
        assert.strictEqual(document.querySelector('.sc-auth-brand').nextElementSibling, document.querySelector('.sc-auth-subtitle'), 'subtitle directly under the logo');
        assert.dom('.sc-auth-card').hasClass('sc-auth-card--compact');
    });

    test('with a title (forgot / reset password) the heading stays', async function (assert) {
        await render(hbs`<Auth::Card @title="Forgot password">form</Auth::Card>`);

        assert.dom('h1.sc-auth-title').hasText('Forgot password');
    });
});
