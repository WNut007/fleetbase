/**
 * Main menu filter (docs/cc-menu-redesign.md §3, like QMS initNavFind): items match on their Thai label, English label,
 * route or id. Only when no item matches does a group or sub name (Thai or English) list that whole group / sub.
 * `rows` are the visible items in menu order: { id, th, en, route, groupTh, groupEn, subTh, subEn }.
 */
export function normalize(query) {
    return String(query ?? '')
        .trim()
        .toLowerCase();
}

export function computeHits(rows, query) {
    const q = normalize(query);
    if (!q) return { q, ids: null, list: [] };

    const hay = (r) => `${r.th} ${r.en} ${r.route ?? ''} ${r.id}`.toLowerCase();
    const direct = rows.some((r) => hay(r).includes(q));
    const inGroup = (r) => `${r.groupTh ?? ''} ${r.groupEn ?? ''} ${r.subTh ?? ''} ${r.subEn ?? ''}`.toLowerCase().includes(q);
    const list = rows.filter((r) => (direct ? hay(r).includes(q) : inGroup(r))).map((r) => r.id);

    return { q, ids: new Set(list), list };
}

/** Split a label around the first match: { pre, mid, post } (mid empty when there is none). */
export function splitMatch(text, query) {
    const value = String(text ?? '');
    const q = normalize(query);
    const at = q ? value.toLowerCase().indexOf(q) : -1;
    if (at < 0) return { pre: value, mid: '', post: '' };
    return { pre: value.slice(0, at), mid: value.slice(at, at + q.length), post: value.slice(at + q.length) };
}
