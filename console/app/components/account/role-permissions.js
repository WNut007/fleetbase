import Component from '@glimmer/component';
import { inject as service } from '@ember/service';
import humanize from '@fleetbase/ember-core/utils/humanize';
import permissionMatrix from '../../utils/permission-matrix';

const SERVICE_NAMES = { 'fleet-ops': 'Fleet-Ops', iam: 'IAM' };
const COLUMNS = ['view', 'create', 'update', 'delete', 'export'];

/**
 * The roles tab of the profile page: the signed-in user's role, then what it lets them do (role, role policies and
 * direct permissions together, as `currentUser.permissions` holds them).
 */
export default class AccountRolePermissionsComponent extends Component {
    @service currentUser;
    @service intl;

    get user() {
        return this.currentUser.user;
    }

    get rows() {
        const names = (this.currentUser.permissions ?? []).map((permission) => permission.name);

        return permissionMatrix(names).map((row) => ({
            key: row.key,
            label: this.labelFor(row),
            cells: COLUMNS.map((column) => row[column]),
            hasOthers: row.all || row.others.length > 0,
            othersText: row.others.map((action) => humanize(action)).join(', ') || null,
        }));
    }

    labelFor({ service, resource }) {
        const module = service === '*' ? this.intl.t('console.account.profile.all-modules') : (SERVICE_NAMES[service] ?? humanize(service));
        if (resource === '*') {
            return module;
        }

        const key = `resource.${resource}`;
        return `${module} · ${this.intl.exists(key) ? this.intl.t(key) : humanize(resource)}`;
    }
}
