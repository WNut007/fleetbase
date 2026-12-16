/**
 * Permission names ("{service} {action} {resource}", either part may be "*") rolled up into one row per module and
 * resource, for the profile page's "effective permissions" table.
 *
 * `others` holds the actions that have no column of their own (assign-driver-for, dispatch, import…).
 */
const COLUMN_OF = { view: 'view', list: 'view', see: 'view', create: 'create', update: 'update', delete: 'delete', export: 'export' };

export default function permissionMatrix(names = []) {
    const rows = new Map();

    for (const name of names) {
        const [service, action, resource = '*'] = String(name ?? '').split(' ');
        if (!service || !action) continue;

        const key = `${service} ${resource}`;
        if (!rows.has(key)) {
            rows.set(key, { key, service, resource, view: false, create: false, update: false, delete: false, export: false, all: false, others: [] });
        }

        const row = rows.get(key);
        if (action === '*') {
            Object.assign(row, { view: true, create: true, update: true, delete: true, export: true, all: true });
        } else if (COLUMN_OF[action]) {
            row[COLUMN_OF[action]] = true;
        } else if (!row.others.includes(action)) {
            row.others.push(action);
        }
    }

    // "everything in the module" already covers its single resources
    const all = [...rows.values()];
    const covered = new Set(all.filter((row) => row.all && row.resource === '*').map((row) => row.service));
    return all.filter((row) => row.resource === '*' || !covered.has(row.service)).sort((a, b) => a.key.localeCompare(b.key));
}
