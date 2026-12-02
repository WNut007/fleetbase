import { module, test } from 'qunit';
import { setupRenderingTest } from '@fleetbase/console/tests/helpers';
import { render, click } from '@ember/test-helpers';
import { hbs } from 'ember-cli-htmlbars';

module('Integration | Component | auth/field', function (hooks) {
    setupRenderingTest(hooks);

    test('label above, Phosphor icon inside, and the caller keeps its own input attributes', async function (assert) {
        this.value = '';
        await render(hbs`
            <Auth::Field @label="อีเมล" @icon="envelope-simple" @inputId="f-email" as |field|>
                <Input id="f-email" @value={{this.value}} @type="email" name="email" autocomplete="username" class={{field.inputClass}} />
            </Auth::Field>
        `);

        assert.dom('label[for="f-email"]').hasText('อีเมล');
        assert.dom('.sc-auth-control svg.ph-envelope-simple').exists('envelope icon inside the field');
        assert.dom('.sc-auth-control svg').hasAttribute('aria-hidden', 'true', 'icon is decorative');
        assert.dom('#f-email').hasClass('sc-auth-input').hasAttribute('type', 'email').hasAttribute('autocomplete', 'username');
        assert.dom('[data-test-reveal]').doesNotExist('no eye button without @reveal');
    });

    test('password field: the eye button shows and hides the password and keeps autocomplete', async function (assert) {
        this.value = 'secret';
        await render(hbs`
            <Auth::Field @label="รหัสผ่าน" @icon="lock-simple" @inputId="f-pass" @reveal={{true}} as |field|>
                <Input id="f-pass" @value={{this.value}} @type={{field.type}} name="password" autocomplete="current-password" class={{field.inputClass}} />
            </Auth::Field>
        `);

        assert.dom('#f-pass').hasAttribute('type', 'password').hasAttribute('autocomplete', 'current-password');
        assert.dom('[data-test-reveal]').hasAttribute('aria-pressed', 'false').hasAttribute('aria-controls', 'f-pass').hasAttribute('type', 'button');
        assert.dom('[data-test-reveal] svg.ph-eye').exists();

        await click('[data-test-reveal]');
        assert.dom('#f-pass').hasAttribute('type', 'text').hasValue('secret').hasAttribute('autocomplete', 'current-password');
        assert.dom('[data-test-reveal]').hasAttribute('aria-pressed', 'true');
        assert.dom('[data-test-reveal] svg.ph-eye-slash').exists();

        await click('[data-test-reveal]');
        assert.dom('#f-pass').hasAttribute('type', 'password');
    });

    test('help text renders under the field', async function (assert) {
        await render(hbs`
            <Auth::Field @label="รหัสรีเซ็ต" @icon="key" @inputId="f-code" @help="รหัสยืนยันที่ได้รับทางอีเมล" as |field|>
                <Input id="f-code" class={{field.inputClass}} />
            </Auth::Field>
        `);
        assert.dom('.sc-auth-help').hasText('รหัสยืนยันที่ได้รับทางอีเมล');
    });
});
