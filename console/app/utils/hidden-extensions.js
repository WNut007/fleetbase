import config from '@fleetbase/console/config/environment';

/**
 * cc-review-1 §10: modules hidden from this console (APP.hiddenExtensions, from HIDDEN_EXTENSIONS at build time or
 * fleetbase.config.json at runtime). Ids are the short module names: "storefront" for @fleetbase/storefront-engine.
 */
export function hiddenExtensionIds(appConfig = config) {
    const value = appConfig?.APP?.hiddenExtensions ?? [];
    const list = typeof value === 'string' ? value.split(',') : Array.isArray(value) ? value : [];
    return list.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
}

/** "@fleetbase/storefront-engine", { name: "@fleetbase/storefront-engine" } or "storefront" → "storefront". */
export function extensionId(extension) {
    const name = typeof extension === 'string' ? extension : (extension?.name ?? extension?.id ?? '');
    return String(name)
        .toLowerCase()
        .replace(/^@[^/]+\//, '')
        .replace(/-engine$/, '');
}

export function isHiddenExtension(extension, hidden = hiddenExtensionIds()) {
    return hidden.length > 0 && hidden.includes(extensionId(extension));
}

/** The hidden module a route belongs to ("console.storefront.products" → "storefront"), or null. */
export function hiddenModuleForRoute(routeName, hidden = hiddenExtensionIds()) {
    if (!routeName || hidden.length === 0) return null;
    const [root, mount] = String(routeName).split('.');
    if (root !== 'console' || !mount) return null;
    return hidden.includes(mount.toLowerCase()) ? mount.toLowerCase() : null;
}
