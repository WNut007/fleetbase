import Component from '@glimmer/component';
import { inject as service } from '@ember/service';
import { action } from '@ember/object';

export default class MainNavHeaderControlsComponent extends Component {
    @service mainNav;

    @action toggleDrawer() {
        this.mainNav.setDrawer(!this.mainNav.drawerOpen);
    }
}
