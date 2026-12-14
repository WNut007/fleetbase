import Controller from '@ember/controller';
import { inject as service } from '@ember/service';

/**
 * Auth pages drawn on the Ship Code sign-in card (components/auth/card), which carries the Fleetbase attribution
 * itself; the layout shows it for every other auth page.
 */
export const CARD_ROUTES = ['auth.forgot-password', 'auth.reset-password'];

/**
 * Pages drawn full screen on the split brand layout (components/auth/split-layout): sign-in and its "choose
 * organization" step.
 */
export const SPLIT_ROUTES = ['auth.login', 'auth.organization'];

export default class AuthController extends Controller {
    @service router;

    get usesSplit() {
        return SPLIT_ROUTES.includes(this.router.currentRouteName);
    }

    get usesCard() {
        return CARD_ROUTES.includes(this.router.currentRouteName);
    }
}
