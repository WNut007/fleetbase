import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { inject as service } from '@ember/service';
import { action } from '@ember/object';

export default class MainNavLayoutMenuComponent extends Component {
    @service mainNav;
    @service intl;
    @tracked open = false;

    get currentLabel() {
        const key = this.mainNav.isHorizontal ? 'horizontal' : this.mainNav.isMini ? 'mini' : 'vertical';
        return this.intl.t(`console.main-nav.layout.${key}`);
    }

    get options() {
        return ['vertical', 'horizontal'].map((id) => ({
            id,
            icon: id === 'vertical' ? 'sidebar-simple' : 'rows',
            label: this.intl.t(`console.main-nav.layout.${id}`),
            description: this.intl.t(`console.main-nav.layout.${id}-description`),
            active: this.mainNav.pos === id,
        }));
    }

    @action toggle(event) {
        event?.preventDefault();
        event?.stopPropagation();
        this.open = !this.open;
    }

    @action select(pos, event) {
        event?.preventDefault();
        this.mainNav.setPos(pos);
    }

    @action reset(event) {
        event?.preventDefault();
        this.mainNav.resetOrder();
    }
}
