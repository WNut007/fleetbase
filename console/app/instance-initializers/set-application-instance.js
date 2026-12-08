export function initialize(appInstance) {
    // Look up UniverseService and set the application instance
    const universeService = appInstance.lookup('service:universe');
    if (universeService) {
        universeService.setApplicationInstance(appInstance);
    }
}

export default {
    name: 'set-application-instance',
    // Must run before load-extensions: the extension manager patches engine building on
    // universe.applicationInstance when it is created; without it, it patches the Application instead and engines
    // boot without their host services (fleet-ops: "this.universe.getApplicationInstance is not a function" on a
    // reload). With no ordering here, adding another initializer (hide-extensions) was enough to flip the order.
    before: 'load-extensions',
    initialize,
};
