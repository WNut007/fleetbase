import Route from '@ember/routing/route';

/** cc-review-1 §10: the page for a module hidden by APP.hiddenExtensions. */
export default class ConsoleModuleDisabledRoute extends Route {
    model({ id }) {
        const name = String(id ?? '').replace(/[-_]+/g, ' ');
        return { id, name: name.charAt(0).toUpperCase() + name.slice(1) };
    }
}
