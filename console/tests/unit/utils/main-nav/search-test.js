import { module, test } from 'qunit';
import { computeHits, splitMatch } from '@fleetbase/console/utils/main-nav/search';

const ROWS = [
    { id: 'dashboard', th: 'แดชบอร์ด', en: 'Dashboard', route: 'console.home', groupTh: '', groupEn: '' },
    { id: 'drivers', th: 'พนักงานขับรถ', en: 'Drivers', route: 'console.fleet-ops.management.drivers', groupTh: 'ทรัพยากร', groupEn: 'Resources' },
    { id: 'vehicles', th: 'ยานพาหนะ', en: 'Vehicles', route: 'console.fleet-ops.management.vehicles', groupTh: 'ทรัพยากร', groupEn: 'Resources' },
    { id: 'fleets', th: 'กลุ่มรถ', en: 'Fleets', route: 'console.fleet-ops.management.fleets', groupTh: 'ทรัพยากร', groupEn: 'Resources' },
    { id: 'invoices', th: 'ใบแจ้งหนี้', en: 'Invoices', route: 'console.ledger.billing.invoices.index', groupTh: 'บัญชี', groupEn: 'Ledger' },
    { id: 'accounts', th: 'ผังบัญชี', en: 'Chart of accounts', route: 'console.ledger.accounting.accounts.index', groupTh: 'บัญชี', groupEn: 'Ledger' },
    { id: 'users', th: 'ผู้ใช้งาน', en: 'Users', route: 'console.iam.users', groupTh: 'ตั้งค่า', groupEn: 'Settings', subTh: 'ผู้ใช้และสิทธิ์', subEn: 'Users & permissions' },
    { id: 'api-keys', th: 'API keys', en: 'API keys', route: 'console.developers.api-keys', groupTh: 'ตั้งค่า', groupEn: 'Settings', subTh: 'นักพัฒนา', subEn: 'Developers' },
];

module('Unit | Utility | main-nav/search', function () {
    test('Thai: items whose Thai label contains the text', function (assert) {
        assert.deepEqual(computeHits(ROWS, 'รถ').list, ['drivers', 'fleets']);
    });

    test('English and case: Invoice matches the English label and the route', function (assert) {
        assert.deepEqual(computeHits(ROWS, '  Invoice ').list, ['invoices']);
        assert.deepEqual(computeHits(ROWS, 'billing').list, ['invoices'], 'route text');
    });

    test('group name fallback only when no item matches (Thai and English)', function (assert) {
        assert.deepEqual(computeHits(ROWS, 'ทรัพยากร').list, ['drivers', 'vehicles', 'fleets']);
        assert.deepEqual(computeHits(ROWS, 'resources').list, ['drivers', 'vehicles', 'fleets']);
        assert.deepEqual(computeHits(ROWS, 'บัญชี').list, ['accounts'], 'an item label matches, so the group does not list everything');
        assert.deepEqual(computeHits(ROWS, 'นักพัฒนา').list, ['api-keys'], 'a sub name lists the sub');
    });

    test('empty query and no match', function (assert) {
        const none = computeHits(ROWS, '   ');
        assert.strictEqual(none.q, '');
        assert.strictEqual(none.ids, null);
        assert.deepEqual(none.list, []);

        const miss = computeHits(ROWS, 'zzz');
        assert.strictEqual(miss.list.length, 0);
        assert.strictEqual(miss.ids.size, 0);
    });

    test('splitMatch marks the first match, keeping the original case', function (assert) {
        assert.deepEqual(splitMatch('Chart of accounts', 'ACC'), { pre: 'Chart of ', mid: 'acc', post: 'ounts' });
        assert.deepEqual(splitMatch('กลุ่มรถ', 'รถ'), { pre: 'กลุ่ม', mid: 'รถ', post: '' });
        assert.deepEqual(splitMatch('Users', 'x'), { pre: 'Users', mid: '', post: '' });
    });
});
