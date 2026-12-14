import Service, { inject as service } from '@ember/service';
import { tracked } from '@glimmer/tracking';
import { action } from '@ember/object';
import { debounce, later, cancel } from '@ember/runloop';
import { TOP_ITEMS, GROUPS, REGISTRY_ROUTES } from '../utils/main-nav/catalog';
import { TOP, defaultOrder, mergeOrder, moveEntry, moveGroup, moveEntryBy, moveGroupBy, sameOrder, isSub, listOf } from '../utils/main-nav/order';
import { computeHits } from '../utils/main-nav/search';

export const NAV_POS_KEY = 'tms.navPos';
export const NAV_MINI_KEY = 'tms.navMini';
export const NAV_ORDER_KEY = 'tms.navOrder';
const LOCALES = { th: 'th-th', en: 'en-us' };
const SAVE_DELAY = 400;

function readStorage(key) {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeStorage(key, value) {
    try {
        if (value === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, value);
    } catch {
        // storage unavailable (private mode): the choice lasts for this page only
    }
}

/**
 * The console main menu (docs/cc-menu-redesign.md): which items this user may open, in their saved order, plus the
 * layout (vertical / icon rail / horizontal), search and the active page. One instance for the whole console.
 *
 * Layout: classes on <html> (nav-h = horizontal bar, nav-mini = icon rail), remembered per browser in localStorage
 * (tms.navPos / tms.navMini) and applied before first paint by the inline script in app/index.html.
 * Order: per user on the server (int/v1/ui-preferences/nav-order -> users.options, read once per session),
 * with a browser copy (tms.navOrder:<user>) so the saved order shows at once and survives a failed request.
 */
export default class MainNavService extends Service {
    @service router;
    @service abilities;
    @service currentUser;
    @service universe;
    @service intl;
    @service fetch;
    @service('universe/menu-service') menuService;

    @tracked pos = readStorage(NAV_POS_KEY) === 'horizontal' ? 'horizontal' : 'vertical';
    @tracked mini = readStorage(NAV_MINI_KEY) === '1';
    @tracked savedOrder = null;
    @tracked openGroupId = null;
    @tracked query = '';
    @tracked selected = 0;
    @tracked drawerOpen = false;
    @tracked toast = null;
    @tracked orderLoaded = false;

    #saveTimer = null;
    #toastTimer = null;
    #loadedFor = null;

    constructor() {
        super(...arguments);
        this.applyLayoutClasses();
        this.router.on('routeDidChange', this, this.onRouteChange);
    }

    willDestroy() {
        super.willDestroy(...arguments);
        this.router.off('routeDidChange', this, this.onRouteChange);
        cancel(this.#saveTimer);
        cancel(this.#toastTimer);
    }

    // ── layout ─────────────────────────────────────────────────────────────────────────────────────────────────────

    get isHorizontal() {
        return this.pos === 'horizontal';
    }

    get isMini() {
        return !this.isHorizontal && this.mini;
    }

    /** 'h' | 'mini' | 'v' (vertical with labels). */
    get layout() {
        if (this.isHorizontal) return 'h';
        return this.mini ? 'mini' : 'v';
    }

    applyLayoutClasses() {
        const root = document.documentElement;
        root.classList.toggle('nav-h', this.isHorizontal);
        root.classList.toggle('nav-mini', this.isMini);
        document.body?.classList.toggle('nav-open', this.drawerOpen);
    }

    @action setPos(pos) {
        this.pos = pos === 'horizontal' ? 'horizontal' : 'vertical';
        writeStorage(NAV_POS_KEY, this.pos);
        this.applyLayoutClasses();
    }

    @action toggleMini() {
        this.mini = !this.mini;
        writeStorage(NAV_MINI_KEY, this.mini ? '1' : '0');
        if (this.isHorizontal) this.setPos('vertical');
        this.applyLayoutClasses();
    }

    /** Icon rail search button: open the vertical menu (labels) so the box can take the query. */
    @action expandForSearch() {
        if (this.mini) {
            this.mini = false;
            writeStorage(NAV_MINI_KEY, '0');
        }
        if (this.isHorizontal) this.setPos('vertical');
        this.applyLayoutClasses();
    }

    @action setDrawer(open) {
        this.drawerOpen = Boolean(open);
        this.applyLayoutClasses();
    }

    onRouteChange() {
        if (this.drawerOpen) this.setDrawer(false);
        const active = this.activeEntry;
        if (active?.groupId && active.groupId !== TOP) this.openGroupId = active.groupId;
    }

    // ── visibility ─────────────────────────────────────────────────────────────────────────────────────────────────

    can(permission) {
        try {
            return this.abilities.can(permission);
        } catch {
            return false;
        }
    }

    /** Header extension ids registered in this console (hidden modules never register). */
    get installed() {
        try {
            return new Set((this.universe.headerMenuItems ?? []).map((item) => item.id));
        } catch {
            return new Set();
        }
    }

    /** The header showed an extension when `<id> see extension` passed (a throw kept it). */
    hasExtension(id) {
        if (!this.installed.has(id)) return false;
        try {
            return this.abilities.can(`${id} see extension`);
        } catch {
            return true;
        }
    }

    isAllowed(entry) {
        if (entry.admin && !this.currentUser.isAdmin) return false;
        if (entry.gate && !this.hasExtension(entry.gate)) return false;
        if (entry.visiblePermission && !this.can(entry.visiblePermission)) return false;
        if (entry.permission && !this.can(entry.permission)) return false;
        return true;
    }

    /** Items other extensions register at run time: settings items and admin panels. */
    registryChildren(kind) {
        const menu = this.menuService;
        const children = [];
        try {
            if (kind === 'settings') {
                for (const item of menu.settingsMenuItems ?? []) {
                    children.push({ id: `reg:settings:${item.slug}`, text: item.title, icon: 'puzzle-piece', registryRoute: REGISTRY_ROUTES.settings, registryItem: item, slug: item.slug });
                }
            }
            if (kind === 'admin') {
                for (const item of menu.adminMenuItems ?? []) {
                    children.push({
                        id: `reg:admin:${item.slug}:${item.view ?? ''}`,
                        text: item.title,
                        icon: 'puzzle-piece',
                        registryRoute: REGISTRY_ROUTES.admin,
                        registryItem: item,
                        slug: item.slug,
                    });
                }
                for (const panel of menu.adminMenuPanels ?? []) {
                    for (const item of panel.items ?? []) {
                        children.push({
                            id: `reg:admin:${item.slug}:${item.view ?? ''}`,
                            text: `${panel.title} · ${item.title}`,
                            icon: 'puzzle-piece',
                            registryRoute: REGISTRY_ROUTES.admin,
                            registryItem: item,
                            slug: item.slug,
                        });
                    }
                }
            }
        } catch {
            // a broken registry entry must not take the menu down
        }
        return children;
    }

    // ── labels ─────────────────────────────────────────────────────────────────────────────────────────────────────

    labelKey(kind, key) {
        return `console.main-nav.${kind}.${key}`;
    }

    text(kind, key) {
        return this.intl.t(this.labelKey(kind, key));
    }

    /** Thai and English label of one key, for search whatever the current language. */
    both(kind, key) {
        const k = this.labelKey(kind, key);
        const look = (locale) => {
            try {
                return this.intl.lookup(k, locale) ?? '';
            } catch {
                return '';
            }
        };
        return { th: look(LOCALES.th), en: look(LOCALES.en) };
    }

    decorateItem(item, groupId, sub = null) {
        const { th, en } = item.text ? { th: item.text, en: item.text } : this.both('items', item.label);
        return {
            ...item,
            groupId,
            subId: sub?.id ?? null,
            label: item.text ?? this.text('items', item.label),
            th,
            en,
        };
    }

    // ── the menu ───────────────────────────────────────────────────────────────────────────────────────────────────

    get defaultOrder() {
        return defaultOrder(TOP_ITEMS, GROUPS);
    }

    get order() {
        return mergeOrder(this.savedOrder, this.defaultOrder);
    }

    /** Every entry the user may see, by id: items (with labels) and subs (with their visible children). */
    get catalog() {
        const entries = {};
        const groups = {};
        for (const item of TOP_ITEMS) {
            if (this.isAllowed(item)) entries[item.id] = this.decorateItem(item, TOP);
        }
        for (const group of GROUPS) {
            const { th, en } = this.both('groups', group.label);
            groups[group.id] = { ...group, label: this.text('groups', group.label), th, en };
            for (const entry of group.entries) {
                if (!isSub(entry.id)) {
                    if (this.isAllowed(entry)) entries[entry.id] = this.decorateItem(entry, group.id);
                    continue;
                }
                if (!this.isAllowed(entry)) continue;
                const subLabels = this.both('subs', entry.label);
                const sub = { ...entry, isSub: true, label: this.text('subs', entry.label), th: subLabels.th, en: subLabels.en };
                const children = [...entry.children.filter((c) => this.isAllowed(c)), ...(entry.registry ? this.registryChildren(entry.registry) : [])].map((c) =>
                    this.decorateItem(c, group.id, sub)
                );
                if (children.length) entries[entry.id] = { ...sub, children };
            }
        }
        return { entries, groups };
    }

    /** The menu as shown: top items and the non-empty groups, in the user's order. */
    get menu() {
        const { entries, groups } = this.catalog;
        const order = this.order;
        const placed = (list) => (order.items[list] ?? []).map((id) => entries[id]).filter(Boolean);
        const top = placed(TOP).map((e) => ({ ...e, groupId: TOP }));
        const shownGroups = order.groups.map((gid) => ({ ...groups[gid], entries: placed(gid).map((e) => this.#inGroup(e, gid)) })).filter((g) => g.entries.length);
        return { top, groups: shownGroups };
    }

    #inGroup(entry, groupId) {
        if (!entry.isSub) return { ...entry, groupId };
        return { ...entry, groupId, children: entry.children.map((c) => ({ ...c, groupId })) };
    }

    /** Visible items (sub children included) in menu order, with their group / sub labels: search and keyboard. */
    get rows() {
        const { top, groups } = this.menu;
        const rows = [];
        const add = (item, group, sub) =>
            rows.push({
                ...item,
                groupTh: group?.th ?? '',
                groupEn: group?.en ?? '',
                groupLabel: group?.label ?? '',
                subTh: sub?.th ?? '',
                subEn: sub?.en ?? '',
                subLabel: sub?.label ?? '',
            });
        top.forEach((item) => add(item, null, null));
        for (const group of groups) {
            for (const entry of group.entries) {
                if (entry.isSub) entry.children.forEach((child) => add(child, group, entry));
                else add(entry, group, null);
            }
        }
        return rows;
    }

    get visibleGroupIds() {
        return this.menu.groups.map((g) => g.id);
    }

    isEntryVisible(id) {
        return id in this.catalog.entries;
    }

    // ── active page / breadcrumbs ──────────────────────────────────────────────────────────────────────────────────

    /** The item for the current page: the longest route prefix wins; `match` settles items that share a route. */
    get activeEntry() {
        const name = this.router.currentRouteName ?? '';
        const route = this.router.currentRoute;
        const queryParams = route?.queryParams ?? {};
        const slug = this.#routeParam(route, 'slug');
        let best = null;
        let bestScore = -1;
        for (const row of this.rows) {
            const target = (row.registryRoute ?? row.route ?? '').replace(/\.index$/, '');
            if (!target || !(name === target || name.startsWith(`${target}.`))) continue;
            if (row.registryRoute && row.slug !== slug) continue;
            if (row.match && !row.match(queryParams)) continue;
            const score = target.length + (row.registryRoute ? 1000 : 0);
            if (score > bestScore) {
                best = row;
                bestScore = score;
            }
        }
        return best;
    }

    #routeParam(route, key) {
        for (let r = route; r; r = r.parent) {
            if (r.params && key in r.params) return r.params[key];
        }
        return null;
    }

    get activeId() {
        return this.activeEntry?.id ?? null;
    }

    get crumbs() {
        const active = this.activeEntry;
        return {
            org: this.currentUser.companyName ?? '',
            group: active && active.groupId !== TOP ? active.groupLabel : '',
            page: active?.label ?? '',
        };
    }

    // ── groups (vertical accordion: only one open) ─────────────────────────────────────────────────────────────────

    get openGroup() {
        return this.openGroupId ?? (this.activeEntry && this.activeEntry.groupId !== TOP ? this.activeEntry.groupId : null);
    }

    @action toggleGroup(groupId) {
        this.openGroupId = this.openGroup === groupId ? '' : groupId;
    }

    // ── search ─────────────────────────────────────────────────────────────────────────────────────────────────────

    get hits() {
        return computeHits(this.rows, this.query);
    }

    get selectedId() {
        const list = this.hits.list;
        return list.length ? list[Math.min(this.selected, list.length - 1)] : null;
    }

    @action setQuery(value) {
        this.query = value ?? '';
        this.selected = 0;
    }

    @action moveSelection(delta) {
        const n = this.hits.list.length;
        if (n) this.selected = (Math.min(this.selected, n - 1) + delta + n) % n;
    }

    @action openSelected() {
        const row = this.rows.find((r) => r.id === this.selectedId);
        if (row) {
            this.go(row);
            this.setQuery('');
        }
    }

    // ── navigation ─────────────────────────────────────────────────────────────────────────────────────────────────

    /** Registry items go through universe (their virtual route); everything else is a plain link. */
    @action go(row) {
        if (row.registryRoute) {
            return this.universe.transitionMenuItem(row.registryRoute, row.registryItem);
        }
        return row.query ? this.router.transitionTo(row.route, { queryParams: row.query }) : this.router.transitionTo(row.route);
    }

    // ── order ──────────────────────────────────────────────────────────────────────────────────────────────────────

    get #storageKey() {
        return `${NAV_ORDER_KEY}:${this.currentUser.id ?? 'anon'}`;
    }

    /** Browser copy first (no flash), then the server copy once per user per session. */
    async loadOrder() {
        const userId = this.currentUser.id;
        if (!userId || userId === 'anon' || this.#loadedFor === userId) return;
        this.#loadedFor = userId;

        try {
            const local = readStorage(this.#storageKey);
            if (local) this.savedOrder = JSON.parse(local);
        } catch {
            this.savedOrder = null;
        }

        try {
            const response = await this.fetch.get('ui-preferences/nav-order', {});
            if (response && 'order' in response && response.order && !sameOrder(response.order, this.savedOrder)) {
                this.savedOrder = response.order;
                writeStorage(this.#storageKey, JSON.stringify(response.order));
            }
        } catch {
            // offline or an older API: the browser copy stays
        } finally {
            this.orderLoaded = true;
        }
    }

    #commit(order, message = 'saved') {
        if (sameOrder(order, this.order)) return;
        this.savedOrder = order;
        writeStorage(this.#storageKey, JSON.stringify(order));
        this.#saveTimer = debounce(this, this.#push, order, SAVE_DELAY);
        this.flash(message);
    }

    #push(order) {
        return this.fetch.put('ui-preferences/nav-order', { order }).catch(() => {});
    }

    @action moveEntry(id, toList, beforeId = null) {
        const next = moveEntry(this.order, id, toList, beforeId);
        if (toList !== TOP) this.openGroupId = toList;
        this.#commit(next);
    }

    @action pinToTop(id) {
        this.moveEntry(id, TOP, null);
    }

    @action moveGroup(id, beforeId = null) {
        this.#commit(moveGroup(this.order, id, beforeId), 'group-saved');
    }

    @action moveEntryBy(id, delta) {
        const next = moveEntryBy(this.order, id, delta, (x) => this.isEntryVisible(x), this.visibleGroupIds);
        const list = listOf(next, id);
        if (list && list !== TOP) this.openGroupId = list;
        this.#commit(next);
    }

    @action moveGroupBy(id, delta) {
        this.#commit(moveGroupBy(this.order, id, delta, this.visibleGroupIds), 'group-saved');
    }

    @action resetOrder() {
        this.savedOrder = null;
        writeStorage(this.#storageKey, null);
        cancel(this.#saveTimer);
        this.fetch.put('ui-preferences/nav-order', { order: null }).catch(() => {});
        this.flash('reset');
    }

    listOf(id) {
        return listOf(this.order, id);
    }

    // ── toast ──────────────────────────────────────────────────────────────────────────────────────────────────────

    @action flash(kind) {
        this.toast = this.intl.t(`console.main-nav.toast.${kind}`);
        cancel(this.#toastTimer);
        this.#toastTimer = later(this, () => (this.toast = null), 1800);
    }
}
