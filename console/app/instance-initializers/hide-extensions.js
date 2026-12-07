import { hiddenModuleForRoute } from '@fleetbase/console/utils/hidden-extensions';

/**
 * cc-review-1 §10: a URL inside a hidden module (e.g. /storefront/products) shows "โมดูลนี้ยังไม่เปิดใช้งาน" instead of
 * loading the module.
 */
export function initialize(appInstance) {
    const router = appInstance.lookup('service:router');
    router.on('routeWillChange', (transition) => {
        const id = hiddenModuleForRoute(transition.to?.name);
        if (id) {
            router.replaceWith('console.module-disabled', id);
        }
    });
}

export default {
    name: 'hide-extensions',
    after: 'load-extensions',
    initialize,
};
