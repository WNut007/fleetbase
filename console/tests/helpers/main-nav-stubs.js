import Service from '@ember/service';
import Evented from '@ember/object/evented';
import { tracked } from '@glimmer/tracking';

/**
 * Stand-ins for the services the console main menu reads (tests for services/main-nav and the MainNav component).
 * `allowed`: abilities that pass (null = all); `header`: installed extensions.
 * Returns the calls made: ability checks, router transitions, registry transitions.
 */
export default function registerMainNavStubs(owner, { allowed = null, header = ['fleet-ops', 'ledger', 'iam', 'developers', 'registry-bridge'], isAdmin = false } = {}) {
    const calls = { can: [], transitions: [], registry: [] };
    // replace (not just add): a real router / universe may already be registered and instantiated by this owner
    for (const name of ['router', 'abilities', 'current-user', 'universe', 'universe/menu-service']) {
        if (owner.hasRegistration(`service:${name}`)) owner.unregister(`service:${name}`);
    }
    owner.register(
        'service:router',
        class extends Service {
            @tracked currentRouteName = 'console.home';
            @tracked currentRoute = { queryParams: {}, params: {}, parent: null };
            on() {}
            off() {}
            urlFor(route) {
                return `/${route}`;
            }
            transitionTo(route, options) {
                calls.transitions.push([route, options]);
            }
        }
    );
    owner.register(
        'service:abilities',
        class extends Service {
            can(permission) {
                calls.can.push(permission);
                if (permission === 'boom see extension') throw new Error('unknown ability');
                return allowed === null ? true : allowed.includes(permission);
            }
        }
    );
    owner.register(
        'service:current-user',
        class extends Service {
            id = 'u1';
            isAdmin = isAdmin;
            companyName = 'DSV Contract Logistics';
            on() {}
            off() {}
        }
    );
    owner.register(
        'service:universe',
        class extends Service {
            headerMenuItems = header.map((id) => ({ id }));
            transitionMenuItem(route, item) {
                calls.registry.push([route, item.slug, item.view]);
            }
        }
    );
    owner.register(
        'service:universe/menu-service',
        class extends Service.extend(Evented) {
            settingsMenuItems = [{ slug: 'customer-portal', title: 'Customer Portal' }];
            adminMenuItems = [];
            adminMenuPanels = [{ title: 'AI Config', items: [{ slug: 'ai-config', title: 'Provider Settings', view: 'provider-settings' }] }];
        }
    );
    return calls;
}
