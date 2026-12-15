import { module, test } from 'qunit';
import { setupRenderingTest } from '@fleetbase/console/tests/helpers';
import { render, waitFor, settled } from '@ember/test-helpers';
import { hbs } from 'ember-cli-htmlbars';
import Service from '@ember/service';

module('Integration | Component | page-loading', function (hooks) {
    setupRenderingTest(hooks);

    hooks.beforeEach(function () {
        const handlers = (this.handlers = {});
        this.owner.register(
            'service:router',
            class extends Service {
                on(name, handler) {
                    handlers[name] = handler;
                }
                off(name) {
                    delete handlers[name];
                }
            }
        );
    });

    test('a slow page change shows the bar and the card until the page is there', async function (assert) {
        await render(hbs`<PageLoading />`);
        assert.dom('[data-test-page-loading-bar]').doesNotExist('nothing at rest');

        this.handlers.routeWillChange({ from: { name: 'a' }, to: { name: 'b' } });
        assert.dom('[data-test-page-loading-bar]').doesNotExist('a quick change never flashes');

        await waitFor('[data-test-page-loading-bar]');
        assert.dom('[data-test-page-loading-card]').exists();

        this.handlers.routeDidChange();
        await new Promise((resolve) => setTimeout(resolve, 400));
        await settled();
        assert.dom('[data-test-page-loading-bar]').doesNotExist();
    });

    test('a filter or page change inside the same list shows the bar only', async function (assert) {
        await render(hbs`<PageLoading />`);
        this.handlers.routeWillChange({ from: { name: 'a' }, to: { name: 'a' } });

        await waitFor('[data-test-page-loading-bar]');
        assert.dom('[data-test-page-loading-card]').doesNotExist();
    });

    test('it stops listening when removed', async function (assert) {
        this.set('shown', true);
        await render(hbs`{{#if this.shown}}<PageLoading />{{/if}}`);
        this.set('shown', false);
        await settled();

        assert.deepEqual(Object.keys(this.handlers), []);
    });
});
