import { module, test } from 'qunit';
import { TOP_ITEMS, GROUPS, isSub } from '@fleetbase/console/utils/main-nav/catalog';

module('Unit | Utility | main-nav/catalog', function () {
    test('every catalog id is unique (rendering, search and the active item key on them)', function (assert) {
        const ids = [...TOP_ITEMS.map((i) => i.id)];
        for (const group of GROUPS) {
            for (const entry of group.entries) {
                ids.push(entry.id);
                for (const child of entry.children ?? []) ids.push(child.id);
            }
        }
        assert.strictEqual(new Set(ids).size, ids.length, `${ids.length} ids`);
        assert.deepEqual(
            GROUPS.map((g) => g.id),
            ['ops', 'res', 'maint', 'conn', 'ledger', 'rep', 'settings']
        );
    });

    test('subs are told apart by their id', function (assert) {
        assert.true(isSub('sub:set-iam'));
        assert.false(isSub('orders'));
        assert.false(isSub(undefined));
    });
});
