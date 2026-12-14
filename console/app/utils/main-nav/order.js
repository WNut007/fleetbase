/**
 * Main menu order (docs/cc-menu-redesign.md §4): { groups: [groupId...], items: { top: [entryId...], <groupId>: [...] } }.
 * Entries are items or subs ("sub:..."); a sub's children keep the catalog order. Pure functions; every change returns a
 * new object. Rules: a sub never goes into "top"; unknown ids in a saved order are dropped; entries a saved order does
 * not know (new menu items) appear in their default place.
 */
export const TOP = 'top';

export const isSub = (id) => typeof id === 'string' && id.startsWith('sub:');

/** The catalog's own order. */
export function defaultOrder(topItems, groups) {
    const items = { [TOP]: topItems.map((i) => i.id) };
    for (const group of groups) {
        items[group.id] = group.entries.map((e) => e.id);
    }
    return { groups: groups.map((g) => g.id), items };
}

export function cloneOrder(order) {
    return { groups: [...order.groups], items: Object.fromEntries(Object.entries(order.items).map(([k, v]) => [k, [...v]])) };
}

/** The list (TOP or a group id) an entry is in, or null. */
export function listOf(order, id) {
    return Object.keys(order.items).find((list) => order.items[list].includes(id)) ?? null;
}

/** Insert `id` into `list` right after its nearest earlier default sibling that is there, else at the start. */
function insertByDefault(list, id, defaultList) {
    const at = defaultList.indexOf(id);
    for (let i = at - 1; i >= 0; i--) {
        const pos = list.indexOf(defaultList[i]);
        if (pos >= 0) {
            list.splice(pos + 1, 0, id);
            return;
        }
    }
    list.unshift(id);
}

/** A saved order applied over the default one: known ids in the saved places, everything else in its default place. */
export function mergeOrder(saved, def) {
    if (!saved || typeof saved !== 'object' || !Array.isArray(saved.groups) || !saved.items || typeof saved.items !== 'object') {
        return cloneOrder(def);
    }

    const knownGroups = new Set(def.groups);
    const groups = [];
    for (const g of saved.groups) {
        if (knownGroups.has(g) && !groups.includes(g)) groups.push(g);
    }
    for (const g of def.groups) {
        if (!groups.includes(g)) insertByDefault(groups, g, def.groups);
    }

    const defaultListOf = {};
    for (const [list, ids] of Object.entries(def.items)) {
        for (const id of ids) defaultListOf[id] = list;
    }

    const items = Object.fromEntries([TOP, ...def.groups].map((list) => [list, []]));
    const placed = new Set();
    for (const list of [TOP, ...def.groups]) {
        const savedList = Array.isArray(saved.items[list]) ? saved.items[list] : [];
        for (const id of savedList) {
            if (typeof id !== 'string' || !(id in defaultListOf) || placed.has(id)) continue;
            if (list === TOP && isSub(id)) continue;
            items[list].push(id);
            placed.add(id);
        }
    }
    for (const [id, list] of Object.entries(defaultListOf)) {
        if (!placed.has(id)) insertByDefault(items[list], id, def.items[list]);
    }

    return { groups, items };
}

/** Move an entry into `toList` before `beforeId` (end of the list when null). No-op for a sub into TOP. */
export function moveEntry(order, id, toList, beforeId = null) {
    if (!(toList in order.items) || (toList === TOP && isSub(id)) || id === beforeId || !listOf(order, id)) {
        return order;
    }

    const next = cloneOrder(order);
    for (const list of Object.keys(next.items)) {
        next.items[list] = next.items[list].filter((x) => x !== id);
    }

    const target = next.items[toList];
    const at = beforeId ? target.indexOf(beforeId) : -1;
    if (at >= 0) target.splice(at, 0, id);
    else target.push(id);
    return next;
}

/** Move a group before `beforeId` (to the end when null). */
export function moveGroup(order, id, beforeId = null) {
    if (id === beforeId || !order.groups.includes(id)) return order;
    const next = cloneOrder(order);
    next.groups = next.groups.filter((g) => g !== id);
    const at = beforeId ? next.groups.indexOf(beforeId) : -1;
    if (at >= 0) next.groups.splice(at, 0, id);
    else next.groups.push(id);
    return next;
}

/**
 * Keyboard move (Alt+↑ / Alt+↓ or the ⋯ menu): one visible step up or down. At the edge of a list the entry goes to
 * the end / start of the previous / next visible list (TOP first, then the groups); subs skip TOP.
 * `isVisible(id)` hides entries the user cannot see; `visibleGroups` = the groups shown, in order.
 */
export function moveEntryBy(order, id, delta, isVisible = () => true, visibleGroups = order.groups) {
    const list = listOf(order, id);
    if (!list) return order;

    const shown = order.items[list].filter((x) => x === id || isVisible(x));
    const at = shown.indexOf(id);
    const neighbour = shown[at + delta];

    if (neighbour !== undefined) {
        const target = order.items[list];
        if (delta < 0) return moveEntry(order, id, list, neighbour);
        const after = target[target.indexOf(neighbour) + 1];
        return moveEntry(order, id, list, after ?? null);
    }

    const lists = [TOP, ...visibleGroups].filter((l) => !(l === TOP && isSub(id)));
    const other = lists[lists.indexOf(list) + delta];
    if (other === undefined) return order;
    if (delta < 0) return moveEntry(order, id, other, null);
    return moveEntry(order, id, other, order.items[other][0] ?? null);
}

/** Keyboard move of a group among the visible ones. */
export function moveGroupBy(order, id, delta, visibleGroups = order.groups) {
    const at = visibleGroups.indexOf(id);
    const neighbour = visibleGroups[at + delta];
    if (at < 0 || neighbour === undefined) return order;
    if (delta < 0) return moveGroup(order, id, neighbour);
    const after = order.groups[order.groups.indexOf(neighbour) + 1];
    return moveGroup(order, id, after ?? null);
}

export function sameOrder(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}
