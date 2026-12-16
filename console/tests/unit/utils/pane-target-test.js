import { module, test } from 'qunit';
import paneTarget from '@fleetbase/console/utils/pane-target';

const DRIVERS = 'console.fleet-ops.management.drivers.index';
const info = (name, public_id) => ({ name, params: {}, parent: { name: name.replace(/\.[^.]+$/, ''), params: public_id ? { public_id } : {}, parent: null } });
const details = (id, tab = 'index') => info(`${DRIVERS}.details.${tab}`, id);
const list = { name: `${DRIVERS}.index`, params: {}, parent: null };

module('Unit | Utility | pane-target', function () {
    test('a record opened from its list, and another record in the same pane', function (assert) {
        assert.deepEqual(paneTarget({ from: list, to: details('a') }), { form: false, width: '600px', hasPane: false, swap: false });
        assert.deepEqual(paneTarget({ from: details('a'), to: details('b') }), { form: false, width: '600px', hasPane: true, swap: true });
    });

    test('edit and new are forms; the pane width follows the page', function (assert) {
        const edit = { name: `${DRIVERS}.edit`, params: { public_id: 'a' }, parent: null };
        assert.deepEqual(paneTarget({ from: details('a'), to: edit }), { form: true, width: '600px', hasPane: true, swap: false });
        const orders = 'console.fleet-ops.operations.orders.index';
        assert.strictEqual(paneTarget({ from: { name: `${orders}.index` }, to: info(`${orders}.details.index`, 'o') }).width, '530px');
    });

    test('not a pane: a tab of the same record, another page, the first page, pages that open full width', function (assert) {
        assert.strictEqual(paneTarget({ from: details('a'), to: details('a', 'schedule') }), null);
        assert.strictEqual(paneTarget({ from: { name: 'console.home' }, to: details('a') }), null);
        assert.strictEqual(paneTarget({ from: null, to: details('a') }), null);
        assert.strictEqual(paneTarget({ from: details('a'), to: list }), null);
        const routes = 'console.fleet-ops.operations.routes.index';
        assert.strictEqual(paneTarget({ from: { name: `${routes}.index` }, to: info(`${routes}.details.index`, 'r') }), null);
    });
});
