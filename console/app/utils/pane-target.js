/** List pages whose details / new routes are full pages, not panes beside the list. */
const FULL_PAGES = /\.(operations\.routes|fuel-transactions|invoice-templates)\.index$/;
const WIDTHS = [
    [/\.operations\.orders\.index$/, '530px'],
    [/\.(analytics\.reports|management\.issues)\.index$/, '800px'],
];

function paneOf(info) {
    const [, list, kind] = /^(.+)\.(details|edit|new)(?:\.|$)/.exec(info?.name ?? '') ?? [];
    if (!list || !/\.(index|customers)$/.test(list) || FULL_PAGES.test(list)) return null;
    let params = {};
    for (let route = info; route; route = route.parent) {
        if (route.name === `${list}.${kind}`) params = route.params ?? {};
    }
    return { list, kind, key: `${list}.${kind}:${JSON.stringify(params)}` };
}

/**
 * The side pane a transition opens beside the list that is already on screen: { form, width, swap }, or null when it
 * opens something else (another page, a tab of the same pane, a pane together with its list).
 */
export default function paneTarget(transition) {
    const to = paneOf(transition?.to);
    if (!to || !(transition.from?.name ?? '').startsWith(to.list)) return null;
    const from = paneOf(transition.from);
    if (from?.key === to.key) return null;
    return {
        form: to.kind !== 'details',
        width: WIDTHS.find(([list]) => list.test(to.list))?.[1] ?? '600px',
        hasPane: Boolean(from),
        // the same pane stays on screen and gets another record
        swap: from?.kind === to.kind,
    };
}
