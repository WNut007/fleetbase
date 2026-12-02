import Controller from '@ember/controller';
import { inject as service } from '@ember/service';

/**
 * Auth pages drawn on the Ship Code sign-in card (components/auth/card), which carries the Fleetbase attribution
 * itself; the layout shows it for every other auth page.
 */
export const CARD_ROUTES = ['auth.login', 'auth.forgot-password', 'auth.reset-password'];

export default class AuthController extends Controller {
    @service router;

    get usesCard() {
        return CARD_ROUTES.includes(this.router.currentRouteName);
    }
}
