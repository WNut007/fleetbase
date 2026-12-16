import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { inject as service } from '@ember/service';
import { registerDestructor } from '@ember/destroyable';
import DelayedFlag from '@fleetbase/ember-ui/utils/delayed-flag';
import paneTarget from '../utils/pane-target';

/**
 * Page loading: while a page change takes longer than 300 ms, a thin accent bar under the header and a small card
 * with a spinner in the middle of the page. A change of query parameters only (filter, search, paging) shows the bar
 * alone: the list has its own skeleton rows. So does a side pane beside its list: PaneLoading shows its skeleton.
 */
export default class PageLoadingComponent extends Component {
    @service router;
    @tracked isPageChange = false;
    transition = null;
    flag = new DelayedFlag({ delay: 300, min: 300 });

    constructor() {
        super(...arguments);
        this.router.on('routeWillChange', this.start);
        this.router.on('routeDidChange', this.stop);
        registerDestructor(this, () => {
            this.router.off('routeWillChange', this.start);
            this.router.off('routeDidChange', this.stop);
            this.flag.destroy();
        });
    }

    start = (transition) => {
        this.transition = transition;
        this.isPageChange = transition?.to?.name !== transition?.from?.name && !paneTarget(transition);
        this.flag.set(true);
        // an aborted or failed change never reaches routeDidChange
        transition?.finally?.(() => {
            if (this.transition === transition) this.stop();
        });
    };

    stop = () => {
        this.transition = null;
        this.flag.set(false);
    };
}
