import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { inject as service } from '@ember/service';
import { registerDestructor } from '@ember/destroyable';
import DelayedFlag from '@fleetbase/ember-ui/utils/delayed-flag';
import pendingWork from '@fleetbase/ember-ui/utils/pending-work';
import paneTarget from '../utils/pane-target';

/**
 * Page loading: while a page change takes longer than 150 ms, a 3px bar on the header's bottom edge and a small card
 * with a spinner in the middle of the page. A change of query parameters only (filter, search, paging) shows the bar
 * alone: the list has its own skeleton rows. So does a side pane beside its list: PaneLoading shows its skeleton;
 * the bar stays until the record in the pane is complete. A list that loads outside its route shows the bar too.
 */
export default class PageLoadingComponent extends Component {
    @service router;
    @tracked isPageChange = false;
    transition = null;
    flag = new DelayedFlag({ delay: 150, min: 300 });

    constructor() {
        super(...arguments);
        this.router.on('routeWillChange', this.start);
        this.router.on('routeDidChange', this.stop);
        const stopListening = pendingWork.onChange(this.sync);
        registerDestructor(this, () => {
            stopListening();
            this.router.off('routeWillChange', this.start);
            this.router.off('routeDidChange', this.stop);
            this.flag.destroy();
        });
    }

    start = (transition) => {
        this.transition = transition;
        this.isPageChange = transition?.to?.name !== transition?.from?.name && !paneTarget(transition);
        this.sync();
        // an aborted or failed change never reaches routeDidChange
        transition?.finally?.(() => {
            if (this.transition === transition) this.stop();
        });
    };

    stop = () => {
        this.transition = null;
        if (pendingWork.any) this.isPageChange = false;
        this.sync();
    };

    sync = () => this.flag.set(Boolean(this.transition || pendingWork.any));
}
