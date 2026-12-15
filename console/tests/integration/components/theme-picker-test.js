import { module, test } from 'qunit';
import { setupRenderingTest } from '@fleetbase/console/tests/helpers';
import { render, click } from '@ember/test-helpers';
import { hbs } from 'ember-cli-htmlbars';
import Service from '@ember/service';
import { UI_THEME_STORAGE_KEY } from '@fleetbase/console/services/theme';

module('Integration | Component | layout/header/theme-picker', function (hooks) {
    setupRenderingTest(hooks);

    let saved;
    hooks.beforeEach(function () {
        saved = { html: document.documentElement.dataset.theme, body: document.body.dataset.theme, key: window.localStorage.getItem(UI_THEME_STORAGE_KEY) };
        window.localStorage.removeItem(UI_THEME_STORAGE_KEY);
        this.options = {};
        const options = this.options;
        this.owner.register(
            'service:current-user',
            class extends Service {
                getOption(key, fallback) {
                    return key in options ? options[key] : fallback;
                }
                setOption(key, value) {
                    options[key] = value;
                }
            }
        );
    });
    hooks.afterEach(function () {
        document.documentElement.dataset.theme = saved.html ?? '';
        document.body.dataset.theme = saved.body ?? '';
        if (saved.key === null) window.localStorage.removeItem(UI_THEME_STORAGE_KEY);
        else window.localStorage.setItem(UI_THEME_STORAGE_KEY, saved.key);
    });

    test('it lists the four themes with Slate checked, and a click applies and persists the choice', async function (assert) {
        await render(hbs`<Layout::Header::ThemePicker />`);

        assert.dom('[data-test-theme-option]').exists({ count: 4 });
        assert.dom('[data-test-theme-option="green"]').hasText('QMS Green');
        assert.dom('[data-test-theme-option="light"]').hasText('Light Paper');
        assert.dom('[data-test-theme-option="slate"]').hasAttribute('aria-checked', 'true');
        assert.dom('[data-test-theme-option="midnight"]').hasAttribute('aria-checked', 'false');
        assert.dom('[data-test-theme-option="slate"] .sc-theme-swatch').exists('two-colour swatch');

        await click('[data-test-theme-option="midnight"]');

        assert.dom('[data-test-theme-option="midnight"]').hasAttribute('aria-checked', 'true');
        assert.dom('[data-test-theme-option="slate"]').hasAttribute('aria-checked', 'false');
        assert.strictEqual(document.documentElement.dataset.theme, 'midnight');
        assert.strictEqual(document.body.dataset.theme, 'dark');
        assert.strictEqual(this.options['ui-theme'], 'midnight', 'persisted per user');
        assert.strictEqual(window.localStorage.getItem(UI_THEME_STORAGE_KEY), 'midnight', 'persisted for first paint');
    });
});
