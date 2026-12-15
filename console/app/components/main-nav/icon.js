import Component from '@glimmer/component';
import { NAV_ICON_PATHS } from '../../utils/main-nav/icons';

/** A Bootstrap icon of the main menu (utils/main-nav/icons.js), inline SVG, decorative. */
export default class MainNavIconComponent extends Component {
    get shapes() {
        return NAV_ICON_PATHS[this.args.name] ?? NAV_ICON_PATHS['squares-four'];
    }
}
