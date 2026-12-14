import { module, test } from 'qunit';
import { setupTest } from '@fleetbase/console/tests/helpers';
import Service from '@ember/service';

module('Unit | Service | login-flow', function (hooks) {
    setupTest(hooks);

    hooks.beforeEach(function () {
        class SessionStub extends Service {
            redirectTo = 'console';
            setRedirect(route) {
                this.redirectTo = route;
            }
        }
        this.owner.register('service:session', SessionStub);
        this.session = this.owner.lookup('service:session');
        this.flow = this.owner.lookup('service:login-flow');
        // The router service already exists once the app has booted: patch it rather than register a stub.
        Object.defineProperty(this.flow.router, 'urlFor', {
            configurable: true,
            value: (route) => {
                if (route === 'console.missing') {
                    throw new Error('no such route');
                }
                return route === 'console' ? '/' : '/fleet-ops';
            },
        });
    });

    test('begin sends the sign-in to the organization step and keeps the destination', function (assert) {
        this.flow.begin('console.fleet-ops');
        assert.strictEqual(this.session.redirectTo, 'auth.organization');
        assert.strictEqual(this.flow.next, 'console.fleet-ops');

        assert.strictEqual(this.flow.take(), 'console.fleet-ops');
        assert.strictEqual(this.session.redirectTo, 'console', 'session default put back');
        assert.strictEqual(this.flow.next, null);
        assert.strictEqual(this.flow.take(), 'console', 'nothing pending means the console home');
    });

    test('begin keeps a deep link already waiting on the session (opened while signed out)', function (assert) {
        this.session.redirectTo = '/fleet-ops/operations/orders/order_123';
        this.flow.begin();
        assert.strictEqual(this.flow.next, '/fleet-ops/operations/orders/order_123');
        assert.strictEqual(this.session.redirectTo, 'auth.organization');

        this.flow.begin();
        assert.strictEqual(this.flow.next, null, 'the organization step itself is never a destination');
    });

    test('urlFor gives a page to load from a URL or a route name', function (assert) {
        assert.strictEqual(this.flow.urlFor('/fleet-ops/x?y=1'), '/fleet-ops/x?y=1');
        assert.strictEqual(this.flow.urlFor('//evil.example/x'), '/fleet-ops', 'protocol-relative URLs are not followed');
        assert.strictEqual(this.flow.urlFor('console'), '/');
        assert.strictEqual(this.flow.urlFor('console.missing'), '/');
    });
});
