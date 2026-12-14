import Route from '@ember/routing/route';
import { inject as service } from '@ember/service';
import { action } from '@ember/object';
import removeBootLoader from '../../utils/remove-boot-loader';

/**
 * Sign-in step 2: choose organization (components/auth/organization-picker). Signed-out visitors go to the sign-in
 * page; a user with no organization goes straight on to the console, which handles that case (create or join).
 */
export default class AuthOrganizationRoute extends Route {
    @service session;
    @service currentUser;
    @service router;
    @service loginFlow;

    @action activate() {
        removeBootLoader();
    }

    beforeModel(transition) {
        return this.session.requireAuthentication(transition, 'auth.login');
    }

    async model() {
        // Same loader the console uses: a session that no longer works is signed out.
        const user = await this.session.loadCurrentUser();
        const organizations = (this.currentUser.organizations ?? []).toArray?.() ?? [...(this.currentUser.organizations ?? [])];

        return {
            user: {
                name: user?.name ?? user?.get?.('name'),
                email: user?.email ?? user?.get?.('email'),
            },
            organizations,
            currentOrganizationId: user?.company_uuid ?? user?.get?.('company_uuid'),
        };
    }

    afterModel(model) {
        if (!model.organizations.length) {
            return this.router.transitionTo(this.loginFlow.take());
        }
    }
}
