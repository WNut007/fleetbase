import { module, test } from 'qunit';
import { setupTest } from '@fleetbase/console/tests/helpers';
import Service from '@ember/service';

module('Unit | Route | auth/organization', function (hooks) {
    setupTest(hooks);

    hooks.beforeEach(function () {
        const self = this;
        this.required = [];
        this.transitions = [];
        this.organizations = [];

        class SessionStub extends Service {
            redirectTo = 'auth.organization';
            requireAuthentication(transition, route) {
                self.required.push(route);
            }
            loadCurrentUser() {
                self.owner.lookup('service:current-user').organizations = self.organizations;
                return Promise.resolve({ name: 'Somchai Jaidee', email: 'somchai@example.com', company_uuid: 'org-dsv' });
            }
            setRedirect(route) {
                this.redirectTo = route;
            }
        }
        this.owner.register('service:session', SessionStub);
        this.route = this.owner.lookup('route:auth/organization');
        // The router service already exists once the app has booted: patch it rather than register a stub.
        Object.defineProperty(this.route.router, 'transitionTo', {
            configurable: true,
            value: (target) => {
                self.transitions.push(target);
                return Promise.resolve();
            },
        });
    });

    test('signed-out visitors are sent to sign in', function (assert) {
        this.route.beforeModel({});
        assert.deepEqual(this.required, ['auth.login']);
    });

    test('the model carries the user, their organizations and the current one', async function (assert) {
        this.organizations = [{ uuid: 'org-dsv', name: 'DSV' }];
        const model = await this.route.model();

        assert.deepEqual(model.user, { name: 'Somchai Jaidee', email: 'somchai@example.com' });
        assert.strictEqual(model.currentOrganizationId, 'org-dsv');
        assert.strictEqual(model.organizations.length, 1);

        this.route.afterModel(model);
        assert.deepEqual(this.transitions, [], 'the step is shown');
    });

    test('no organization: straight on to where the user was heading', async function (assert) {
        this.owner.lookup('service:login-flow').next = 'console.fleet-ops';
        const model = await this.route.model();

        await this.route.afterModel(model);
        assert.deepEqual(this.transitions, ['console.fleet-ops']);
    });
});
