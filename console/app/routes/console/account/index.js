import Route from '@ember/routing/route';

export default class ConsoleAccountIndexRoute extends Route {
    // The security tab and the 2FA tag use the security page's controller, loaded here as on that page: on entry, never
    // in a constructor (see its load()).
    setupController(controller) {
        super.setupController(...arguments);
        controller.security.load();
    }

    resetController(controller, isExiting) {
        if (isExiting) {
            controller.tab = 'roles';
        }
    }
}
