import AdaptiveStore from 'ember-simple-auth/session-stores/adaptive';
import sessionStorageKey, { LEGACY_SESSION_KEY } from '@fleetbase/ember-core/utils/session-storage-key';

/**
 * The first time this build runs in a browser that is signed in on an older build, keep that session. Once this build
 * has an entry of its own (a signed-out one too) the old entry is never read again. It is left in place: removing it
 * would reload the tabs that still run the older build.
 *
 * @param {String} key
 */
function adoptLegacySession(key) {
    try {
        if (window.localStorage.getItem(key) !== null) return;

        const legacy = window.localStorage.getItem(LEGACY_SESSION_KEY);
        if (JSON.parse(legacy)?.authenticated?.token) {
            window.localStorage.setItem(key, legacy);
        }
    } catch {
        // No localStorage or an unreadable entry: start signed out.
    }
}

/**
 * Keeps the session in an entry named after the API it belongs to, so only tabs that use the same API share it (and
 * can sign each other out). See ember-core's session-storage-key.
 */
export default class ApplicationSessionStore extends AdaptiveStore {
    localStorageKey = sessionStorageKey();

    constructor() {
        super(...arguments);
        adoptLegacySession(this.localStorageKey);
    }
}
