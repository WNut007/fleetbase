import CurrentUserService from '@fleetbase/ember-core/services/current-user';
import { getBrowserTimezone } from '@fleetbase/ember-core/utils/lookup-user-ip';
import config from '@fleetbase/console/config/environment';
import { debug } from '@ember/debug';

/**
 * Whether the user's IP may be sent to ember-core's third-party geo-IP lookup (json.geoiplookup.io,
 * then ipapi.co). Off unless config `location.ipLookup` / runtime IP_LOOKUP_ENABLED turns it on (PDPA).
 * Fleet-Ops reads the same switch (fleetops utils/location-privacy).
 */
export function ipLookupEnabled(appConfig = config) {
    const value = appConfig?.location?.ipLookup;
    return value === true || value === 1 || value === '1' || value === 'true';
}

/**
 * Boot: ember-core 0.3.27 `promiseUser` loads the user, then the IP whois, then the organizations,
 * each awaited in turn before the console renders. The organizations do not depend on the user
 * record, and the whois lookup (an external IP service, cached for one hour, up to 5 s per
 * provider) is only a late fallback for the map centre and form defaults that read it later from
 * the `whois` option. Here the organizations load alongside the user and the whois lookup runs in
 * the background (`whoisPromise`).
 *
 * `loadWhois` does not call the external service unless the IP lookup is switched on; it stores
 * what the browser and the user record already know (timezone, language, country).
 *
 * Mirrors ember-core's `promiseUser` and `loadWhois`; re-check both when ember-core is upgraded
 * (docs/perf-plan.md, Upgrade checklist).
 */
export default class AppCurrentUserService extends CurrentUserService {
    whoisPromise = null;

    async promiseUser(options = {}) {
        if (!this.session.isAuthenticated) {
            throw new Error('Failed to authenticate user.');
        }

        try {
            const organizations = this.loadOrganizations();
            const user = await this.store.queryRecord('user', { me: true });

            await this.setUser(user);

            this.whoisPromise = this.loadWhois().catch((error) => debug(`Whois lookup failed: ${error?.message ?? error}`));
            await organizations;

            if (typeof options?.onUserResolved === 'function') {
                options.onUserResolved(user);
            }

            return user;
        } catch (error) {
            debug(`Error loading current user : ${error.message}`);
            throw error;
        }
    }

    async loadWhois() {
        if (ipLookupEnabled()) {
            return super.loadWhois();
        }

        // Drop any lookup cached while the switch was on: it holds the user's IP address.
        try {
            window.localStorage.removeItem('fleetbase:whois');
        } catch {
            // Storage may be unavailable (private mode); nothing was cached then.
        }

        const language = window.navigator?.language || 'en-US';
        const country = typeof this.user?.get === 'function' ? this.user.get('country') : this.user?.country;
        const whois = {
            ip: null,
            city: null,
            region: null,
            country_code: country || null,
            latitude: null,
            longitude: null,
            timezone: (typeof this.user?.get === 'function' ? this.user.get('timezone') : this.user?.timezone) || getBrowserTimezone(),
            currency: { code: null, name: null },
            languages: [{ code: language.split('-')[0], name: language }],
            _source: 'local',
            _timestamp: Date.now(),
        };

        this.whoisData = whois;
        try {
            this.setOption('whois', whois);
        } catch (error) {
            debug(`[currentUser] Failed to store whois: ${error?.message ?? error}`);
        }

        return whois;
    }
}
