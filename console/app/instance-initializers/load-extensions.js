import { hiddenExtensionIds, isHiddenExtension } from '@fleetbase/console/utils/hidden-extensions';

/**
 * Load extensions from the API using ExtensionManager
 * This must run before other initializers that depend on extensions
 */
export async function initialize(appInstance) {
    const application = appInstance.application;
    const extensionManager = appInstance.lookup('service:universe/extension-manager');

    try {
        await extensionManager.loadExtensions(application);
    } catch (error) {
        console.error('[load-extensions] Error:', error);
    }

    // cc-review-1 §10: a hidden module (APP.hiddenExtensions) is dropped before its extension.js runs, so it registers
    // no header / "เพิ่มเติม" item, no dashboard widgets and no settings, and universe.isInstalled() reports it as absent.
    // Its engine stays mapped; the router sends its URLs to console.module-disabled (instance-initializers/hide-extensions).
    const hidden = hiddenExtensionIds();
    if (hidden.length && Array.isArray(application.extensions)) {
        application.extensions = application.extensions.filter((extension) => !isHiddenExtension(extension, hidden));
    }
}

export default {
    name: 'load-extensions',
    initialize,
};
