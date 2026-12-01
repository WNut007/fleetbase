/**
 * Helpers for extensions whose engines are not needed to show the first page (see
 * console/extension-overrides/). Loading an engine bundle means fetching and running ~2.4 MB of
 * JavaScript; at boot that competes with the console shell and the Fleet-Ops live map.
 */

let firstTransitionDone = false;
const afterFirstTransition = [];

/**
 * Called by the console route once its first transition has completed (the shell and the first
 * page are rendered). Starts the callbacks queued by whenBootSettled.
 */
export function markFirstTransition() {
    if (firstTransitionDone) {
        return;
    }

    firstTransitionDone = true;
    afterFirstTransition.splice(0).forEach((callback) => callback());
}

/** Tests only: back to "no transition yet". */
export function resetBootState() {
    firstTransitionDone = false;
    afterFirstTransition.length = 0;
}

/**
 * Runs `callback` once the boot has settled: after the console's first completed transition, then
 * `quietMs` without long tasks (the first page finishing its render and data), then an idle period.
 * Gives up waiting for quiet after `maxWaitMs` and runs anyway.
 *
 * @param {Function} callback
 * @param {Object} [options]
 * @param {Number} [options.quietMs=1000]
 * @param {Number} [options.maxWaitMs=6000]
 */
export function whenBootSettled(callback, { quietMs = 1000, maxWaitMs = 6000 } = {}) {
    if (typeof window === 'undefined') {
        return callback();
    }

    const waitForQuiet = () => {
        const start = performance.now();
        let lastLongTaskEnd = start;
        let observer = null;
        try {
            observer = new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                    lastLongTaskEnd = Math.max(lastLongTaskEnd, entry.startTime + entry.duration);
                }
            });
            observer.observe({ type: 'longtask' });
        } catch {
            // No long-task timing in this browser: the quiet period then simply starts now.
        }

        const timer = setInterval(() => {
            const now = performance.now();
            if (now - lastLongTaskEnd < quietMs && now - start < maxWaitMs) {
                return;
            }

            clearInterval(timer);
            observer?.disconnect();
            const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 1));
            idle(() => callback(), { timeout: 2000 });
        }, 200);
    };

    if (firstTransitionDone) {
        waitForQuiet();
    } else {
        afterFirstTransition.push(waitForQuiet);
    }
}

/**
 * Stands in for an engine's service in a registry (route optimization / route engines) without
 * loading the engine: each listed method loads the engine on first use, then calls the real
 * service. `load()` loads it ahead of use. A failed load is retried on the next call.
 *
 * @param {UniverseService} universe
 * @param {String} engineName e.g. '@fleetbase/vroom-engine'
 * @param {String} serviceName e.g. 'vroom'
 * @param {Array<String>} methods the (async) methods callers use
 * @return {Object}
 */
export function lazyEngineService(universe, engineName, serviceName, methods = []) {
    let pending = null;
    const load = () => {
        if (!pending) {
            pending = universe.extensionManager.ensureEngineLoaded(engineName).then((engine) => {
                const service = engine.lookup(`service:${serviceName}`);
                if (!service) {
                    throw new Error(`${engineName} has no service:${serviceName}`);
                }
                return service;
            });
            pending.catch(() => {
                pending = null;
            });
        }

        return pending;
    };

    const adapter = { load, isLazyEngineService: true };
    for (const method of methods) {
        adapter[method] = (...args) => load().then((service) => service[method](...args));
    }

    return adapter;
}
