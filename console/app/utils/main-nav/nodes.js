import { tracked } from '@glimmer/tracking';

/**
 * The nodes of the built main menu. Everything is fixed when the menu is built, except the few tracked flags below:
 * changing one re-renders that one link / group, not the menu.
 */

/** Set a tracked property only when it changes (setting the same value would re-render). */
export function put(node, key, value) {
    if (node[key] !== value) node[key] = value;
}

export class NavItem {
    @tracked active = false;
    @tracked selected = false; // the search result Enter opens
    @tracked hidden = false; // filtered out by the search
    @tracked mark = null; // { pre, mid, post }: the label around the search match
    @tracked other = null; // the same for the label in the other language

    constructor(fields, { group = null, sub = null, href = '#' } = {}) {
        Object.assign(this, fields);
        this.group = group;
        this.sub = sub;
        this.href = href;
        this.groupId = group?.id ?? 'top';
        this.subId = sub?.id ?? null;
        this.groupLabel = group?.label ?? '';
        this.groupTh = group?.th ?? '';
        this.groupEn = group?.en ?? '';
        this.subTh = sub?.th ?? '';
        this.subEn = sub?.en ?? '';
        /** Route prefix the item is active for. */
        this.target = (fields.registryRoute ?? fields.route ?? '').replace(/\.index$/, '');
    }
}

/** A group (entries: items and subs) or a sub (children: items). */
export class NavBranch {
    @tracked hasActive = false;
    @tracked hidden = false;

    constructor(fields) {
        Object.assign(this, fields);
    }
}
