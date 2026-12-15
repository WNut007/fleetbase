import { module, test } from 'qunit';
import { setupTest } from '@fleetbase/console/tests/helpers';
import Service from '@ember/service';
import { UI_THEME_STORAGE_KEY, resolveUiTheme } from '@fleetbase/console/services/theme';

module('Unit | Service | theme (Ship Code themes)', function (hooks) {
    setupTest(hooks);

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

    test('Slate is the default, in light mode', function (assert) {
        const theme = this.owner.lookup('service:theme');
        assert.true(theme.supportsUiThemes);
        assert.strictEqual(theme.uiTheme, 'slate');
        assert.strictEqual(theme.activeTheme, 'light');
    });

    test('choosing a theme applies it, keeps Fleetbase dark mode for Midnight, and persists it per user and for first paint', function (assert) {
        const theme = this.owner.lookup('service:theme');

        theme.setTheme('midnight');
        assert.strictEqual(document.documentElement.dataset.theme, 'midnight');
        assert.strictEqual(document.body.dataset.theme, 'dark', 'dark: rules keep working');
        assert.true(document.body.classList.contains('dark-theme'));
        assert.strictEqual(this.options['ui-theme'], 'midnight', 'saved per user');
        assert.strictEqual(this.options.theme, 'dark', 'ember-core mode option');
        assert.strictEqual(window.localStorage.getItem(UI_THEME_STORAGE_KEY), 'midnight', 'pre-paint key');

        theme.setTheme('light');
        assert.strictEqual(document.documentElement.dataset.theme, 'light', 'Light Paper');
        assert.strictEqual(document.body.dataset.theme, 'light');
        assert.false(document.body.classList.contains('dark-theme'));
        assert.strictEqual(this.options['ui-theme'], 'light');
    });

    test('QMS Green is a light theme of its own', function (assert) {
        const theme = this.owner.lookup('service:theme');

        theme.setTheme('green');
        assert.strictEqual(document.documentElement.dataset.theme, 'green');
        assert.strictEqual(document.body.dataset.theme, 'light');
        assert.strictEqual(this.options['ui-theme'], 'green');
        assert.strictEqual(resolveUiTheme('green'), 'green');

        theme.applyTheme('light', { persist: false });
        assert.strictEqual(theme.uiTheme, 'green', 're-applying the mode keeps the theme');
    });

    test('a stored choice wins on boot, and a re-apply without persisting keeps it', function (assert) {
        this.options['ui-theme'] = 'midnight';
        const theme = this.owner.lookup('service:theme');
        assert.strictEqual(theme.uiTheme, 'midnight');

        // ember-core re-applies the mode it reads back ('dark') without persisting.
        theme.applyTheme(theme.activeTheme, { persist: false });
        assert.strictEqual(document.documentElement.dataset.theme, 'midnight');

        this.options['ui-theme'] = 'light';
        theme.syncThemeFromCurrentUser();
        theme.applyTheme('light', { persist: false });
        assert.strictEqual(theme.uiTheme, 'light', 'Light Paper stays Light Paper');
    });

    test('Slate survives the boot re-apply of its light mode (initialize / sync)', function (assert) {
        this.options['ui-theme'] = 'slate';
        const theme = this.owner.lookup('service:theme');

        // What ember-core does on boot and after the user loads: re-apply activeTheme ('light') without persisting.
        theme.applyTheme(theme.activeTheme, { persist: false });
        assert.strictEqual(theme.uiTheme, 'slate');
        assert.strictEqual(document.documentElement.dataset.theme, 'slate');

        theme.syncThemeFromCurrentUser();
        assert.strictEqual(theme.uiTheme, 'slate', 'still Slate after the user sync');
        assert.strictEqual(document.body.dataset.theme, 'light', 'Fleetbase mode stays light');

        // An explicit, persisted choice of 'light' is still Light Paper.
        theme.setTheme('light');
        assert.strictEqual(theme.uiTheme, 'light');
    });

    test('Light Paper uses the TMS navy accent; Slate stays the default', function (assert) {
        const theme = this.owner.lookup('service:theme');
        const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim().toLowerCase();

        theme.setTheme('light');
        assert.strictEqual(token('--accent'), '#1e40af');
        assert.strictEqual(token('--accent-bg'), '#e6ecfa');
        assert.strictEqual(token('--accent-hover'), '#1e3a8a');
        assert.strictEqual(token('--accent-fg'), '#ffffff');

        theme.setTheme('slate');
        assert.strictEqual(token('--accent'), '#2563eb', 'Slate keeps its own accent');
        assert.strictEqual(resolveUiTheme(undefined), 'slate', 'Slate is still the default');
    });

    test('callers written for the old dark-mode toggle still work', function (assert) {
        const theme = this.owner.lookup('service:theme');
        theme.setTheme('dark');
        assert.strictEqual(theme.uiTheme, 'midnight');
        assert.strictEqual(theme.toggleTheme(), 'light');
        assert.strictEqual(theme.uiTheme, 'slate');
        assert.strictEqual(resolveUiTheme('nonsense'), 'slate');
    });
});
