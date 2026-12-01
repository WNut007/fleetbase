// Override of @fleetbase/vroom-engine 0.1.0 addon/extension.js (console/extension-overrides/README.md).
// Upstream loads the VROOM engine bundle as soon as Fleet-Ops boots, only to register its service.
// Here a lazy stand-in is registered at once (same name, same methods) and the engine loads on first
// use, or once the boot has settled.
import { ExtensionComponent } from '@fleetbase/ember-core/contracts';
import { lazyEngineService, whenBootSettled } from '../utils/deferred-extension';

export default {
    setupExtension(app, universe) {
        // Register VROOM Route Optimization
        universe.whenEngineLoaded('@fleetbase/fleetops-engine', this.registerVroom);

        // Register settings components
        universe.registerRenderableComponent('fleet-ops:template:settings:routing', new ExtensionComponent('@fleetbase/vroom-engine', 'organization/vroom-settings'));
        universe.registerRenderableComponent('fleet-ops:component:admin:routing-settings', new ExtensionComponent('@fleetbase/vroom-engine', 'admin/vroom-settings'));
    },

    registerVroom(fleetopsEngine, universe) {
        const vroom = lazyEngineService(universe, '@fleetbase/vroom-engine', 'vroom', ['optimize', 'solve', 'plan']);
        const routeOptimization = fleetopsEngine.lookup('service:route-optimization');
        if (routeOptimization) {
            routeOptimization.register('vroom', vroom);
        }

        whenBootSettled(() => vroom.load().catch(() => {}));
    },
};
