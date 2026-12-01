import { module, test } from 'qunit';
import { setupTest } from '@fleetbase/console/tests/helpers';
import { normalizeCompactMeta, stripCompactMarker, isFullRecord, resetCompactRecords } from '@fleetbase/console/utils/compact-record-meta';

const DRIVER_ID = '663f6e23-0000-4000-8000-000000000001';
const VEHICLE_ID = '13cc2241-0000-4000-8000-000000000002';

module('Unit | Utility | compact-record-meta', function (hooks) {
    hooks.beforeEach(() => resetCompactRecords());
    hooks.afterEach(() => resetCompactRecords());

    test('a compact payload of a record never seen in full is kept as it is', function (assert) {
        const hash = { uuid: DRIVER_ID, status: 'available', meta: { _index_resource: true, speed_label: '0 km/h' } };
        assert.strictEqual(normalizeCompactMeta('driver', DRIVER_ID, hash), hash);
        assert.false(isFullRecord('driver', DRIVER_ID));
    });

    test('after a full payload, compact payloads keep the full meta and only refresh attributes', function (assert) {
        normalizeCompactMeta('driver', DRIVER_ID, { uuid: DRIVER_ID, meta: { note: 'real' } });
        assert.true(isFullRecord('driver', DRIVER_ID));

        const out = normalizeCompactMeta('driver', DRIVER_ID, { uuid: DRIVER_ID, status: 'busy', meta: { _index_resource: true, note: 'real' } });
        assert.deepEqual(out, { uuid: DRIVER_ID, status: 'busy' }, 'meta left out, attributes kept');
        assert.false(isFullRecord('vehicle', DRIVER_ID), 'tracked per model');
    });

    test('the marker is never sent; a compact-only record sends no meta at all', function (assert) {
        const compactOnly = stripCompactMarker({ modelName: 'vehicle', id: VEHICLE_ID }, { name: 'x', meta: { _index_resource: true, speed_label: '1 km/h' } });
        assert.deepEqual(compactOnly, { name: 'x' });

        normalizeCompactMeta('vehicle', VEHICLE_ID, { uuid: VEHICLE_ID, meta: [] });
        const full = stripCompactMarker({ modelName: 'vehicle', id: VEHICLE_ID }, { name: 'x', meta: { _index_resource: true, note: 'real' } });
        assert.deepEqual(full, { name: 'x', meta: { note: 'real' } });

        const clean = { name: 'x', meta: { note: 'real' } };
        assert.deepEqual(stripCompactMarker({ modelName: 'vehicle', id: VEHICLE_ID }, clean), { name: 'x', meta: { note: 'real' } });
        assert.deepEqual(stripCompactMarker({ modelName: 'vehicle', id: VEHICLE_ID }, { name: 'x', meta: [] }), { name: 'x', meta: [] });
    });
});

module('Unit | Serializer | compact payloads (driver, vehicle)', function (hooks) {
    setupTest(hooks);
    hooks.beforeEach(() => resetCompactRecords());
    hooks.afterEach(() => resetCompactRecords());

    test('a live-map refresh after a full reload does not mark the driver compact again or replace its meta', function (assert) {
        const store = this.owner.lookup('service:store');
        const push = (type, hash) => store.push(store.normalize(type, hash));

        // Live map (compact), then the panel's reload (full), then the next live-map refresh (compact).
        push('driver', { uuid: DRIVER_ID, public_id: 'driver_x', name: 'QA', status: 'available', meta: { _index_resource: true, speed_label: '0 km/h' } });
        const driver = store.peekRecord('driver', DRIVER_ID);
        assert.true(driver.meta._index_resource, 'compact at first');

        push('driver', { uuid: DRIVER_ID, public_id: 'driver_x', name: 'QA', status: 'available', meta: {} });
        assert.deepEqual(driver.meta, {}, 'the full reload clears the marker');

        push('driver', { uuid: DRIVER_ID, public_id: 'driver_x', name: 'QA', status: 'busy', meta: { _index_resource: true, speed_label: '5 km/h' } });
        assert.deepEqual(driver.meta, {}, 'still the full meta');
        assert.strictEqual(driver.status, 'busy', 'fresh attributes still apply');
        assert.false(driver.hasDirtyAttributes);
        assert.notOk('meta' in driver.serialize() && driver.serialize().meta?._index_resource, 'nothing to strip, no marker sent');
    });

    test('saving a compact-only vehicle sends no meta; a full one sends its meta without the marker', function (assert) {
        const store = this.owner.lookup('service:store');
        store.push(store.normalize('vehicle', { uuid: VEHICLE_ID, public_id: 'vehicle_x', name: 'Isuzu', meta: { _index_resource: true, speed_label: '1 km/h' } }));
        const vehicle = store.peekRecord('vehicle', VEHICLE_ID);

        assert.false('meta' in vehicle.serialize(), 'compact-only: meta not sent');

        store.push(store.normalize('vehicle', { uuid: VEHICLE_ID, public_id: 'vehicle_x', name: 'Isuzu', meta: { fuel: 'diesel' } }));
        assert.deepEqual(vehicle.serialize().meta, { fuel: 'diesel' });
    });
});
