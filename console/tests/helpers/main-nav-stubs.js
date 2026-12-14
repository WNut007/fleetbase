import Service from '@ember/service';
import { tracked } from '@glimmer/tracking';

/**
 * Stand-ins for the services the console main menu reads (tests for services/main-nav and the MainNav component).
 * `allowed`: abilities that pass (null = all); `header`: installed extensions; `server`: the saved order the API returns.
 * Returns the calls made: fetch get / put, router transitions, registry transitions.
 */
export default function registerMainNavStubs(owner, { allowed = null, header = ['fleet-ops', 'ledger', 'iam', 'developers', 'registry-bridge'], isAdmin = false, server = null } = {}) {
    const calls = { get: [], put: [], transitions: [], registry: [] };
    // replace (not just add): a real router / universe may already be registered and instantiated by this owner
    for (const name of ['router', 'abilities', 'current-user', 'universe', 'universe/menu-service', 'fetch']) {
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
        class extends Service {
            settingsMenuItems = [{ slug: 'customer-portal', title: 'Customer Portal' }];
            adminMenuItems = [];
            adminMenuPanels = [{ title: 'AI Config', items: [{ slug: 'ai-config', title: 'Provider Settings', view: 'provider-settings' }] }];
        }
    );
    owner.register(
        'service:fetch',
        class extends Service {
            get(path) {
                calls.get.push(path);
                return Promise.resolve({ order: server });
            }
            put(path, body) {
                calls.put.push([path, body]);
                return Promise.resolve(body);
            }
        }
    );
    return calls;
}
