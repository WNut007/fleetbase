import { module, test } from 'qunit';
import { TOP, defaultOrder, mergeOrder, moveEntry, moveGroup, moveEntryBy, moveGroupBy, listOf, isSub } from '@fleetbase/console/utils/main-nav/order';
import { TOP_ITEMS, GROUPS } from '@fleetbase/console/utils/main-nav/catalog';

const TOPS = [{ id: 'dashboard' }, { id: 'live-map' }];
const GROUPS_FIXTURE = [
    { id: 'ops', entries: [{ id: 'orders' }, { id: 'scheduler' }, { id: 'orchestrator' }] },
    { id: 'res', entries: [{ id: 'drivers' }, { id: 'vehicles' }] },
    { id: 'settings', entries: [{ id: 'sub:set-iam' }, { id: 'sub:set-org' }] },
];
const def = () => defaultOrder(TOPS, GROUPS_FIXTURE);

module('Unit | Utility | main-nav/order', function () {
    test('the default order follows the catalog', function (assert) {
        assert.deepEqual(def(), {
            groups: ['ops', 'res', 'settings'],
            items: { top: ['dashboard', 'live-map'], ops: ['orders', 'scheduler', 'orchestrator'], res: ['drivers', 'vehicles'], settings: ['sub:set-iam', 'sub:set-org'] },
        });
        assert.true(isSub('sub:set-iam'));
        assert.false(isSub('orders'));
    });

    test('every catalog id is unique (menu order and saved orders key on them)', function (assert) {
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

    test('reorder within a group', function (assert) {
        const next = moveEntry(def(), 'orchestrator', 'ops', 'orders');
        assert.deepEqual(next.items.ops, ['orchestrator', 'orders', 'scheduler']);
        assert.deepEqual(def().items.ops, ['orders', 'scheduler', 'orchestrator'], 'the input is not changed');
    });

    test('move across groups: before an item, or to the end when dropped on a group header', function (assert) {
        let next = moveEntry(def(), 'scheduler', 'res', 'vehicles');
        assert.deepEqual(next.items.ops, ['orders', 'orchestrator']);
        assert.deepEqual(next.items.res, ['drivers', 'scheduler', 'vehicles']);

        next = moveEntry(def(), 'orders', 'res', null);
        assert.deepEqual(next.items.res, ['drivers', 'vehicles', 'orders']);
        assert.strictEqual(listOf(next, 'orders'), 'res');
    });

    test('pin to top; a sub never goes to the top', function (assert) {
        const next = moveEntry(def(), 'vehicles', TOP, null);
        assert.deepEqual(next.items.top, ['dashboard', 'live-map', 'vehicles']);
        assert.deepEqual(next.items.res, ['drivers']);

        const same = def();
        assert.strictEqual(moveEntry(same, 'sub:set-iam', TOP, null), same, 'no-op');
    });

    test('group order', function (assert) {
        assert.deepEqual(moveGroup(def(), 'settings', 'ops').groups, ['settings', 'ops', 'res']);
        assert.deepEqual(moveGroup(def(), 'ops', null).groups, ['res', 'settings', 'ops']);
    });

    test('a saved order is merged: unknown ids dropped, new items in their default place, new groups too', function (assert) {
        const saved = {
            groups: ['res', 'gone', 'ops'],
            items: {
                top: ['vehicles', 'dashboard', 'sub:set-org'],
                ops: ['orchestrator', 'orders', 'removed-item'],
                res: ['drivers'],
            },
        };
        const merged = mergeOrder(saved, def());

        assert.deepEqual(merged.groups, ['res', 'settings', 'ops'], 'unknown group dropped; the missing settings group goes right after res, its default predecessor');
        assert.deepEqual(merged.items.top, ['vehicles', 'dashboard', 'live-map'], 'saved pin kept; live-map (not in the saved order) after its default neighbour; a sub is not pinned');
        assert.deepEqual(merged.items.ops, ['orchestrator', 'orders', 'scheduler'], 'scheduler is new to this saved order: placed after orders (its default predecessor)');
        assert.deepEqual(merged.items.res, ['drivers'], 'vehicles stays pinned in top, not duplicated');
        assert.deepEqual(merged.items.settings, ['sub:set-iam', 'sub:set-org'], 'the sub refused from top goes back to its default place');
    });

    test('a broken saved order means the default one', function (assert) {
        assert.deepEqual(mergeOrder(null, def()), def());
        assert.deepEqual(mergeOrder('x', def()), def());
        assert.deepEqual(mergeOrder({ groups: 'ops', items: {} }, def()), def());
    });

    test('keyboard move: within a list, across lists at the edges, skipping hidden entries', function (assert) {
        let next = moveEntryBy(def(), 'scheduler', -1);
        assert.deepEqual(next.items.ops, ['scheduler', 'orders', 'orchestrator']);

        next = moveEntryBy(def(), 'scheduler', 1);
        assert.deepEqual(next.items.ops, ['orders', 'orchestrator', 'scheduler']);

        next = moveEntryBy(def(), 'orders', -1);
        assert.deepEqual(next.items.top, ['dashboard', 'live-map', 'orders'], 'up from the first of a group = end of the list above');

        next = moveEntryBy(def(), 'orchestrator', 1);
        assert.deepEqual(next.items.res, ['orchestrator', 'drivers', 'vehicles'], 'down from the last = start of the next group');

        next = moveEntryBy(def(), 'orders', 1, (id) => id !== 'scheduler');
        assert.deepEqual(next.items.ops, ['scheduler', 'orchestrator', 'orders'], 'the hidden scheduler does not count as a step');

        next = moveEntryBy(def(), 'sub:set-iam', -1, () => true, ['ops', 'res', 'settings']);
        assert.deepEqual(next.items.res, ['drivers', 'vehicles', 'sub:set-iam'], 'a sub skips the top list');

        const same = def();
        assert.strictEqual(moveEntryBy(same, 'sub:set-org', 1), same, 'nothing below the last group');
    });

    test('keyboard move of a group', function (assert) {
        assert.deepEqual(moveGroupBy(def(), 'res', -1).groups, ['res', 'ops', 'settings']);
        assert.deepEqual(moveGroupBy(def(), 'res', 1).groups, ['ops', 'settings', 'res']);
        assert.deepEqual(moveGroupBy(def(), 'ops', 1, ['ops', 'settings']).groups, ['res', 'settings', 'ops'], 'steps over a group the user cannot see');
    });
});
