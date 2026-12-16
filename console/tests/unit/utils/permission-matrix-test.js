import permissionMatrix from '@fleetbase/console/utils/permission-matrix';
import { module, test } from 'qunit';

module('Unit | Utility | permission-matrix', function () {
    const pick = (row, ...keys) => Object.fromEntries(keys.map((key) => [key, row[key]]));

    test('it gives one row per module and resource, sorted', function (assert) {
        const rows = permissionMatrix(['ledger view invoice', 'fleet-ops list order', 'fleet-ops create order', 'fleet-ops see place']);

        assert.deepEqual(
            rows.map((row) => row.key),
            ['fleet-ops order', 'fleet-ops place', 'ledger invoice']
        );
        assert.deepEqual(pick(rows[0], 'view', 'create', 'update', 'delete', 'export'), { view: true, create: true, update: false, delete: false, export: false });
        assert.true(rows[1].view, 'see counts as view');
    });

    test('actions without a column of their own are kept as others, once', function (assert) {
        const [row] = permissionMatrix(['fleet-ops dispatch order', 'fleet-ops dispatch order', 'fleet-ops import order']);

        assert.deepEqual(row.others, ['dispatch', 'import']);
        assert.false(row.view);
    });

    test('a wildcard action allows everything on that resource', function (assert) {
        const [row] = permissionMatrix(['fleet-ops * driver']);

        assert.deepEqual(pick(row, 'view', 'create', 'update', 'delete', 'export', 'all'), { view: true, create: true, update: true, delete: true, export: true, all: true });
    });

    test('everything in a module replaces that module’s single resources only', function (assert) {
        const rows = permissionMatrix(['fleet-ops *', 'fleet-ops view order', 'iam view user']);

        assert.deepEqual(
            rows.map((row) => row.key),
            ['fleet-ops *', 'iam user']
        );
    });

    test('empty and malformed names are skipped', function (assert) {
        assert.deepEqual(permissionMatrix(), []);
        assert.deepEqual(permissionMatrix([null, '', 'fleet-ops']), []);
    });
});
