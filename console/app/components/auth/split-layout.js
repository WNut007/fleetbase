import Component from '@glimmer/component';
import { inject as service } from '@ember/service';

export default class AuthSplitLayoutComponent extends Component {
    @service intl;

    /** 'th-th' or 'en-us': in English the brand panel drops its second (English) name line. */
    get locale() {
        const primary = String(this.intl.primaryLocale ?? '').toLowerCase();
        return primary.startsWith('th') ? 'th-th' : 'en-us';
    }
}
