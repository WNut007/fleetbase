import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { inject as service } from '@ember/service';
import { registerDestructor } from '@ember/destroyable';
import { cancel, later } from '@ember/runloop';
import { htmlSafe } from '@ember/template';
import paneStack from '@fleetbase/ember-ui/utils/pane-stack';
import openingRecord from '@fleetbase/ember-ui/utils/opening-record';
import paneTarget from '../utils/pane-target';

/** The same wait as the tables' skeleton rows: a quick answer never flickers. */
const DELAY = 150;

/** On <html> while a pane's route loads: the extensions' own loading boxes (.overloader) stay away, see main-nav.css. */
const ROUTE_CLASS = 'sc-pane-route';
const mark = (on) => document.documentElement.classList.toggle(ROUTE_CLASS, on);

/**
 * A record's side pane while its route loads: the skeleton stands where the pane will be, over the pane that is open
 * or beside the list, which makes room at once. The real pane then appears in its place (utils/pane-stack).
 */
export default class PaneLoadingComponent extends Component {
    @service router;
    @tracked isShown = false;
    transition = null;
    target = null;
    #timer = null;

    constructor() {
        super(...arguments);
        this.router.on('routeWillChange', this.start);
        this.router.on('routeDidChange', this.done);
        registerDestructor(this, () => {
            this.router.off('routeWillChange', this.start);
            this.router.off('routeDidChange', this.done);
            cancel(this.#timer);
            mark(false);
            paneStack.release();
        });
    }

    /** Shown until the pane itself opens: opening clears the stack's placeholder. */
    get placeholder() {
        return this.isShown ? paneStack.placeholder : null;
    }

    /** The clicked row's record: its number and customer stand in the header while the rest loads. */
    get record() {
        return openingRecord.record;
    }

    get style() {
        return htmlSafe(`width:${this.placeholder.width}`);
    }

    start = (transition) => {
        const target = paneTarget(transition);
        if (!target) return this.hide();
        this.transition = transition;
        this.target = target;
        mark(true);
        cancel(this.#timer);
        this.#timer = later(this.show, DELAY);
        // an aborted or failed change never reaches routeDidChange
        transition.finally?.(() => {
            if (this.transition === transition) this.hide();
        });
    };

    show = () => {
        const { form, width, hasPane } = this.target;
        const open = hasPane ? paneStack.top?.panel.offsetWidth : 0;
        paneStack.hold({ form, width: open ? `${open}px` : width });
        this.isShown = true;
    };

    done = () => {
        if (!this.transition) return;
        this.transition = null;
        mark(false);
        cancel(this.#timer);
        if (!this.isShown) return;
        // another record in the same pane is there now; a new pane opens right after this render
        if (this.target.swap) this.hide();
        else this.#timer = later(this.hide, 500);
    };

    hide = () => {
        this.transition = null;
        mark(false);
        cancel(this.#timer);
        if (!this.isShown) return;
        this.isShown = false;
        paneStack.release();
    };
}
