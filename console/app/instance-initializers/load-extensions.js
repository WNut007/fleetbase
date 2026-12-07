import { hiddenExtensionIds, isHiddenExtension } from '@fleetbase/console/utils/hidden-extensions';

/**
 * cc-review-1 §10: a hidden module (APP.hiddenExtensions) is dropped from `application.extensions` the moment the
 * extension manager assigns the list — before it signals "loaded", so setupExtensions never sees it: its extension.js
 * does not run (no header / "เพิ่มเติม" item, no widgets, no settings) and universe.isInstalled() reports it absent.
 * (Filtering after `await loadExtensions()` was too late: the manager resolves its waiters first.) Its engine stays
 * mapped; the router sends its URLs to console.module-disabled (instance-initializers/hide-extensions).
 */
export function filterHiddenOnAssign(application, hidden = hiddenExtensionIds()) {
    if (!hidden.length || !application) return;
    let current = Array.isArray(application.extensions) ? application.extensions.filter((e) => !isHiddenExtension(e, hidden)) : application.extensions;
    Object.defineProperty(application, 'extensions', {
        configurable: true,
        enumerable: true,
        get() {
            return current;
        },
        set(value) {
            current = Array.isArray(value) ? value.filter((e) => !isHiddenExtension(e, hidden)) : value;
        },
    });
}

/**
 * Load extensions from the API using ExtensionManager
 * This must run before other initializers that depend on extensions
 */
export async function initialize(appInstance) {
    const application = appInstance.application;
    const extensionManager = appInstance.lookup('service:universe/extension-manager');

    filterHiddenOnAssign(application);

    try {
        await extensionManager.loadExtensions(application);
    } catch (error) {
        console.error('[load-extensions] Error:', error);
    }
}

export default {
    name: 'load-extensions',
    initialize,
};
