import { module, test } from 'qunit';
import { setupRenderingTest } from '@fleetbase/console/tests/helpers';
import { render, waitFor, settled } from '@ember/test-helpers';
import { hbs } from 'ember-cli-htmlbars';

const LIST = 'console.fleet-ops.management.drivers.index';
const toEdit = { from: { name: `${LIST}.index` }, to: { name: `${LIST}.edit`, params: { public_id: 'a' }, parent: null } };

module('Integration | Component | pane-loading', function (hooks) {
    setupRenderingTest(hooks);

    hooks.beforeEach(function () {
        this.router = this.owner.lookup('service:router');
    });

    test('a slow pane shows its skeleton, without the page card or the extensions loading box', async function (assert) {
        await render(hbs`<PageLoading /><PaneLoading />`);
        this.router.trigger('routeWillChange', toEdit);
        assert.dom('[data-test-pane-loading]').doesNotExist('a quick answer never flashes');
        assert.dom(document.documentElement).hasClass('sc-pane-route');

        await waitFor('[data-test-pane-loading]');
        assert.dom('[data-test-skeleton-pane="form"]').exists();
        assert.dom('[data-test-page-loading-card]').doesNotExist();
        assert.dom(document.documentElement).hasClass('sc-pane-open', 'the list makes room at once');

        this.router.trigger('routeDidChange');
        await settled();
        assert.dom('[data-test-pane-loading]').doesNotExist();
        assert.dom(document.documentElement).doesNotHaveClass('sc-pane-route');
    });

    test('a quick pane, or a page that is no pane, shows nothing', async function (assert) {
        await render(hbs`<PaneLoading />`);
        this.router.trigger('routeWillChange', toEdit);
        this.router.trigger('routeDidChange');
        this.router.trigger('routeWillChange', { from: { name: 'console.home' }, to: { name: 'console.iam' } });
        await settled();
        assert.dom('[data-test-pane-loading]').doesNotExist();
        assert.dom(document.documentElement).doesNotHaveClass('sc-pane-open');
    });
});
