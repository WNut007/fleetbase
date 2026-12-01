// Override of @fleetbase/valhalla-engine 0.1.0 addon/extension.js (console/extension-overrides/README.md).
// Upstream loads the Valhalla engine bundle as soon as Fleet-Ops boots, only to register its service.
// Here a lazy stand-in is registered at once (same name, same methods, still the display fallback)
// and the engine loads on first use (a route drawn or optimized), or once the boot has settled.
import { ExtensionComponent } from '@fleetbase/ember-core/contracts';
import { lazyEngineService, whenBootSettled } from '../utils/deferred-extension';

export default {
    setupExtension(app, universe) {
        // Register Valhalla Route Optimization
        universe.whenEngineLoaded('@fleetbase/fleetops-engine', this.registerValhalla);

        // Register settings components
        universe.registerRenderableComponent('fleet-ops:template:settings:routing', new ExtensionComponent('@fleetbase/valhalla-engine', 'organization/valhalla-settings'));
        universe.registerRenderableComponent('fleet-ops:component:admin:routing-settings', new ExtensionComponent('@fleetbase/valhalla-engine', 'admin/valhalla-settings'));
    },

    registerValhalla(fleetopsEngine, universe) {
        const valhalla = lazyEngineService(universe, '@fleetbase/valhalla-engine', 'valhalla', ['computeRoute', 'optimize']);
        const routeOptimization = fleetopsEngine.lookup('service:route-optimization');
        const routeEngine = fleetopsEngine.lookup('service:route-engine');
        if (routeOptimization) {
            routeOptimization.register('valhalla', valhalla);
        }
        if (routeEngine) {
            routeEngine.register('valhalla', valhalla, { display: true });
        }

        whenBootSettled(() => valhalla.load().catch(() => {}));
    },
};
