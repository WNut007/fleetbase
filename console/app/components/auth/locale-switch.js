import Component from '@glimmer/component';
import { inject as service } from '@ember/service';
import { action } from '@ember/object';

/**
 * TH / EN switch on the sign-in pages. Signed out, the choice stays in the browser (current-user options), like the
 * rest of the signed-out pages. Signed in (the organization step), it is also saved to the account, as the header's
 * language tray does.
 */
export const LOCALES = [
    { code: 'th-th', label: 'TH', name: 'auth.split.locale.th' },
    { code: 'en-us', label: 'EN', name: 'auth.split.locale.en' },
];

export default class AuthLocaleSwitchComponent extends Component {
    @service intl;
    @service currentUser;
    @service session;
    @service fetch;

    get current() {
        const primary = String(this.intl.primaryLocale ?? '').toLowerCase();
        return primary.startsWith('th') ? 'th-th' : 'en-us';
    }

    get locales() {
        return LOCALES.map((locale) => ({ ...locale, active: locale.code === this.current }));
    }

    @action async choose(code, event) {
        event?.preventDefault?.();
        if (code === this.current) {
            return;
        }

        this.currentUser.setLocale(code);

        if (this.session.isAuthenticated) {
            try {
                await this.fetch.post('users/locale', { locale: code });
            } catch {
                // The page is already in the chosen language; the account keeps its old one.
            }
        }
    }
}
