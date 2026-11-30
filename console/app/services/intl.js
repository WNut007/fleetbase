import IntlService from 'ember-intl/services/intl';
import { registerDestructor } from '@ember/destroyable';

/**
 * ember-intl 6.3.2 subscribes every {{t}} / {{format-*}} helper instance to `localeChanged` but
 * registers the unsubscribe on the intl service, so it only runs when the app is torn down. Each
 * helper ever rendered stays in the emitter, and through Glimmer's destroyable metadata it keeps its
 * whole old render tree alive (e.g. every live map visit retained its L.Map, markers and DOM,
 * ~20 MB per map <-> table switch). ember-intl 6.5.x unsubscribes when the helper is destroyed;
 * this does the same until ember-intl is upgraded across the console and engines.
 */
export default class AppIntlService extends IntlService {
    onLocaleChanged(fn, context) {
        this._ee.on('localeChanged', fn, context);

        registerDestructor(context ?? this, () => {
            this._ee.off('localeChanged', fn, context);
        });
    }
}
