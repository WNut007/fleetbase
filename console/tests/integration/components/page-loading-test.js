import { module, test } from 'qunit';
import { setupRenderingTest } from '@fleetbase/console/tests/helpers';
import { render, waitFor, settled } from '@ember/test-helpers';
import { hbs } from 'ember-cli-htmlbars';
import pendingWork from '@fleetbase/ember-ui/utils/pending-work';

module('Integration | Component | page-loading', function (hooks) {
    setupRenderingTest(hooks);

    hooks.beforeEach(function () {
        this.router = this.owner.lookup('service:router');
    });

    test('a slow page change shows the bar and the card until the page is there', async function (assert) {
        await render(hbs`<PageLoading />`);
        assert.dom('[data-test-page-loading-bar]').doesNotExist('nothing at rest');

        this.router.trigger('routeWillChange', { from: { name: 'a' }, to: { name: 'b' } });
        assert.dom('[data-test-page-loading-bar]').doesNotExist('a quick change never flashes');

        await waitFor('[data-test-page-loading-bar]');
        assert.dom('[data-test-page-loading-card]').exists();

        this.router.trigger('routeDidChange');
        await new Promise((resolve) => setTimeout(resolve, 400));
        await settled();
        assert.dom('[data-test-page-loading-bar]').doesNotExist();
    });

    test('a filter or page change inside the same list shows the bar only', async function (assert) {
        await render(hbs`<PageLoading />`);
        this.router.trigger('routeWillChange', { from: { name: 'a' }, to: { name: 'a' } });

        await waitFor('[data-test-page-loading-bar]');
        assert.dom('[data-test-page-loading-card]').doesNotExist();
    });

    test('a list that loads outside its route shows the bar until it is done', async function (assert) {
        const list = {};
        await render(hbs`<PageLoading />`);
        pendingWork.set(list, true);
        assert.dom('[data-test-page-loading-bar]').doesNotExist('a quick load never flashes');

        await waitFor('[data-test-page-loading-bar]');
        assert.dom('[data-test-page-loading-card]').doesNotExist();

        pendingWork.set(list, false);
        await new Promise((resolve) => setTimeout(resolve, 400));
        await settled();
        assert.dom('[data-test-page-loading-bar]').doesNotExist();
    });

    test('it stops listening when removed', async function (assert) {
        const { on, off } = this.router;
        const listening = new Map();
        this.router.on = function (name, handler) {
            listening.set(handler, name);
            return on.apply(this, arguments);
        };
        this.router.off = function (name, handler) {
            listening.delete(handler);
            return off.apply(this, arguments);
        };

        this.set('shown', true);
        await render(hbs`{{#if this.shown}}<PageLoading />{{/if}}`);
        assert.deepEqual([...listening.values()].sort(), ['routeDidChange', 'routeWillChange']);

        this.set('shown', false);
        await settled();
        assert.strictEqual(listening.size, 0);
    });
});
