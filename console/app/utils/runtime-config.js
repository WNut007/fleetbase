import config from '@fleetbase/console/config/environment';
import toBoolean from '@fleetbase/ember-core/utils/to-boolean';
import { set } from '@ember/object';
import { debug } from '@ember/debug';

/**
 * Maps allowed runtime keys to internal config paths.
 */
const RUNTIME_CONFIG_MAP = {
    API_HOST: 'API.host',
    API_NAMESPACE: 'API.namespace',
    SOCKETCLUSTER_PATH: 'socket.path',
    SOCKETCLUSTER_HOST: 'socket.hostname',
    SOCKETCLUSTER_SECURE: 'socket.secure',
    SOCKETCLUSTER_PORT: 'socket.port',
    OSRM_HOST: 'osrm.host',
    EXTENSIONS: 'APP.extensions',
    IP_LOOKUP_ENABLED: 'location.ipLookup',
    SHOW_CREATE_ACCOUNT: 'APP.showCreateAccount',
    // cc-review-1 §10: modules to hide (comma list, e.g. "storefront"); "" shows every module again
    HIDDEN_EXTENSIONS: 'APP.hiddenExtensions',
};

/**
 * Cache key for localStorage
 */
const CACHE_KEY = 'fleetbase_runtime_config';
const CACHE_VERSION_KEY = 'fleetbase_runtime_config_version';
const CACHE_TTL = 1000 * 60 * 60; // 1 hour

/**
 * Waits between attempts while the console's own server cannot be reached; the last one repeats.
 */
export const RETRY_DELAYS = [500, 1000, 2000, 5000];

/**
 * Coerce and sanitize runtime config values based on key.
 *
 * @param {String} key
 * @param {*} value
 * @return {*}
 */
function coerceValue(key, value) {
    switch (key) {
        case 'SOCKETCLUSTER_PORT':
            return parseInt(value, 10);

        case 'SOCKETCLUSTER_SECURE':
        case 'IP_LOOKUP_ENABLED':
        case 'SHOW_CREATE_ACCOUNT':
            return toBoolean(value);

        case 'HIDDEN_EXTENSIONS':
            return (typeof value === 'string' ? value.split(',') : Array.from(value ?? [])).map((v) => String(v).trim().toLowerCase()).filter(Boolean);

        case 'EXTENSIONS':
            return typeof value === 'string' ? value.split(',') : Array.from(value);

        default:
            return value;
    }
}

/**
 * Apply runtime config overrides based on strict allowlist mapping.
 *
 * @param {Object} rawConfig
 */
export function applyRuntimeConfig(rawConfig = {}) {
    Object.entries(rawConfig).forEach(([key, value]) => {
        const configPath = RUNTIME_CONFIG_MAP[key];

        if (configPath) {
            const coercedValue = coerceValue(key, value);
            set(config, configPath, coercedValue);
        } else {
            debug(`[Runtime Config] Ignored unknown key: ${key}`);
        }
    });
}

/**
 * Get cached config from localStorage
 *
 * @returns {Object|null} Cached config or null
 */
function getCachedConfig() {
    try {
        const cached = localStorage.getItem(CACHE_KEY);
        const cachedVersion = localStorage.getItem(CACHE_VERSION_KEY);

        if (!cached || !cachedVersion) {
            return null;
        }

        // Application version has changed
        if (cachedVersion !== config.APP.version) {
            debug(`[Runtime Config] Version mismatch (cached: ${cachedVersion}, current: ${config.APP.version})`);
            return null;
        }

        const cacheData = JSON.parse(cached);
        const cacheAge = Date.now() - cacheData.timestamp;

        // Check if cache is still valid (within TTL)
        if (cacheAge > CACHE_TTL) {
            debug('[Runtime Config] Cache expired');
            return null;
        }

        debug(`[Runtime Config] Using cached config (age: ${Math.round(cacheAge / 1000)}s)`);
        return cacheData.config;
    } catch (e) {
        debug(`[Runtime Config] Failed to read cache: ${e.message}`);
        return null;
    }
}

/**
 * The last config this browser loaded, whatever its age or the app version it was saved by.
 *
 * @returns {Object|null}
 */
function getLastKnownConfig() {
    try {
        return JSON.parse(localStorage.getItem(CACHE_KEY))?.config ?? null;
    } catch {
        return null;
    }
}

/**
 * Save config to localStorage cache
 *
 * @param {Object} config Config object
 */
function setCachedConfig(runtimeConfig) {
    try {
        const cacheData = {
            config: runtimeConfig,
            timestamp: Date.now(),
        };
        localStorage.setItem(CACHE_KEY, JSON.stringify(cacheData));
        localStorage.setItem(CACHE_VERSION_KEY, config.APP.version);
        debug('[Runtime Config] Config cached to localStorage');
    } catch (e) {
        debug(`[Runtime Config] Failed to cache config: ${e.message}`);
    }
}

/**
 * Clear cached config
 *
 * @export
 */
export function clearRuntimeConfigCache() {
    try {
        localStorage.removeItem(CACHE_KEY);
        localStorage.removeItem(CACHE_VERSION_KEY);
        debug('[Runtime Config] Cache cleared');
    } catch (e) {
        debug(`[Runtime Config] Failed to clear cache: ${e.message}`);
    }
}

/**
 * Request the config file. A network failure or a 5xx means the server is down or starting: that is not the same as
 * "there is no config file" (404), where the built-in defaults are right.
 *
 * @return {Promise<{config: Object|null, unreachable: Boolean}>}
 */
async function requestRuntimeConfig() {
    let response;
    try {
        response = await fetch('/fleetbase.config.json', {
            cache: 'default', // Use browser cache if available
        });
    } catch (e) {
        debug(`[Runtime Config] Failed to load runtime config: ${e.message}`);
        return { config: null, unreachable: true };
    }

    if (!response.ok) {
        debug(`[Runtime Config] No fleetbase.config.json (${response.status})`);
        return { config: null, unreachable: response.status >= 500 };
    }

    try {
        return { config: await response.json(), unreachable: false };
    } catch (e) {
        debug(`[Runtime Config] Failed to read runtime config: ${e.message}`);
        return { config: null, unreachable: false };
    }
}

/**
 * Load and apply runtime config with localStorage caching.
 *
 * Strategy:
 * 1. Check localStorage cache first (instant, no HTTP request)
 * 2. If cache hit and valid, use it immediately
 * 3. If cache miss, fetch from server and cache the result
 * 4. Cache is valid for 1 hour
 * 5. Server unreachable (a tab restored before the server is up): use the last known config, else wait for the
 *    server. Never boot on the built-in API host then: such a tab talks to the wrong API, and because all tabs share
 *    one session, its failed session check signs the user out everywhere right after signing in.
 *
 * @export
 * @param {Object} options
 * @param {Array<Number>} options.retryDelays
 * @return {Promise<void>}
 */
export default async function loadRuntimeConfig({ retryDelays = RETRY_DELAYS } = {}) {
    if (config.APP.disableRuntimeConfig) {
        return;
    }

    const isProduction = config?.environment === 'production';
    if (isProduction) {
        // Try cache first
        const cachedConfig = getCachedConfig();
        if (cachedConfig) {
            applyRuntimeConfig(cachedConfig);
            return;
        }
    }

    // Cache miss - fetch from server
    let result = await requestRuntimeConfig();

    if (result.unreachable && isProduction) {
        const lastKnownConfig = getLastKnownConfig();
        if (lastKnownConfig) {
            debug('[Runtime Config] Server unreachable, using the last known config');
            applyRuntimeConfig(lastKnownConfig);
            return;
        }

        for (let attempt = 0; result.unreachable; attempt++) {
            const delay = retryDelays[Math.min(attempt, retryDelays.length - 1)];
            await new Promise((resolve) => setTimeout(resolve, delay));
            result = await requestRuntimeConfig();
        }
    }

    if (result.config) {
        applyRuntimeConfig(result.config);
        setCachedConfig(result.config);
    }
}
