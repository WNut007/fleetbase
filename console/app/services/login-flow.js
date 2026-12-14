import Service, { inject as service } from '@ember/service';

/**
 * The two-step sign-in: every interactive sign-in (password, two-factor, OAuth) lands on the "choose organization"
 * step (auth.organization) first, and only then goes where the user was heading.
 *
 * The session service transitions to `session.redirectTo` as soon as the session is authenticated, so `begin()` must
 * run before authenticating: it keeps the original destination here and points the session at the organization step.
 */
export const ORGANIZATION_STEP = 'auth.organization';

export default class LoginFlowService extends Service {
    @service session;
    @service router;

    /**
     * Where to go after the organization step: a route name, or a console-relative URL ("/fleet-ops/..."). Null means
     * the console home.
     *
     * @var {String|null}
     */
    next = null;

    /**
     * Send the coming sign-in through the organization step.
     *
     * @param {String|null} next A route name or console-relative URL to continue to afterwards. When omitted, a
     *   destination already pending on the session (a deep link opened while signed out) is kept.
     */
    begin(next = null) {
        const pending = this.session.redirectTo;
        this.next = next ?? (pending && pending !== 'console' && pending !== ORGANIZATION_STEP ? pending : null);
        this.session.setRedirect(ORGANIZATION_STEP);
    }

    /**
     * The destination after the organization step; clears it and puts the session's default back.
     *
     * @return {String} route name or URL
     */
    take() {
        const next = this.next || 'console';
        this.next = null;
        this.session.setRedirect('console');

        return next;
    }

    /**
     * Load a page from scratch (kept here so tests can stub it).
     *
     * @param {String} url
     */
    go(url) {
        window.location.assign(url);
    }

    /**
     * The destination as a URL, for a full page load (after switching organization the whole app must load again).
     *
     * @param {String} next route name or URL
     * @return {String}
     */
    urlFor(next) {
        if (typeof next === 'string' && next.startsWith('/') && !next.startsWith('//')) {
            return next;
        }

        try {
            return this.router.urlFor(next) || '/';
        } catch {
            return '/';
        }
    }
}
