import Service, { inject as service } from '@ember/service';
import { tracked, cached } from '@glimmer/tracking';
import { action, get } from '@ember/object';
import { TOP, TOP_ITEMS, GROUPS, REGISTRY_ROUTES, isSub } from '../utils/main-nav/catalog';
import { computeHits } from '../utils/main-nav/search';

export const NAV_POS_KEY = 'tms.navPos';
export const NAV_MINI_KEY = 'tms.navMini';
const LOCALES = { th: 'th-th', en: 'en-us' };
/** Registry lists the menu reads. Modules may add to them after the first page (utils/deferred-extension). */
const REGISTRY_LISTS = [
    ['header', 'menu-item'],
    ['console:settings', 'menu-item'],
    ['console:admin', 'menu-item'],
    ['console:admin', 'menu-panel'],
];

function readStorage(key) {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeStorage(key, value) {
    try {
        window.localStorage.setItem(key, value);
    } catch {
        // storage unavailable (private mode): the choice lasts for this page only
    }
}

/**
 * The console main menu (docs/cc-menu-redesign.md): which items this user may open, plus the
 * layout (vertical / icon rail / horizontal), search and the active page. One instance for the whole console.
 *
 * Layout: classes on <html> (nav-h = horizontal bar, nav-mini = icon rail), remembered per browser in localStorage
 * (tms.navPos / tms.navMini) and applied before first paint by the inline script in app/index.html.
 * Speed: the menu (about 100 items, each with permission checks and labels) is built once and cached; it is rebuilt only
 * when the user, the language or the registered modules change. A page change only looks up the active item.
 */
export default class MainNavService extends Service {
    @service router;
    @service abilities;
    @service currentUser;
    @service universe;
    @service intl;
    @service('universe/menu-service') menuService;
    @service('universe/registry-service') registryService;

    @tracked pos = readStorage(NAV_POS_KEY) === 'horizontal' ? 'horizontal' : 'vertical';
    @tracked mini = readStorage(NAV_MINI_KEY) === '1';
    @tracked openGroupId = null;
    @tracked query = '';
    @tracked selected = 0;
    @tracked drawerOpen = false;

    constructor() {
        super(...arguments);
        this.applyLayoutClasses();
        this.router.on('routeDidChange', this, this.onRouteChange);
    }

    willDestroy() {
        super.willDestroy(...arguments);
        this.router.off('routeDidChange', this, this.onRouteChange);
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

    /** Every entry the user may see, by id: items (with labels) and subs (with their visible children). */
    @cached
    get catalog() {
        this.#watchRegistry();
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

    /** Rebuild the cached menu when a module adds an item to a list that already exists (plain arrays do not track that). */
    #watchRegistry() {
        for (const [section, list] of REGISTRY_LISTS) get(this.registryService.getRegistry(section, list), '[]');
    }

    /** The menu as shown: top items and the non-empty groups, in catalog order. */
    @cached
    get menu() {
        const { entries, groups } = this.catalog;
        const shown = (list) => list.map((entry) => entries[entry.id]).filter(Boolean);
        return {
            top: shown(TOP_ITEMS),
            groups: GROUPS.map((group) => ({ ...groups[group.id], entries: shown(group.entries) })).filter((group) => group.entries.length),
        };
    }

    /** Visible items (sub children included) in menu order, with their group / sub labels: search and keyboard. */
    @cached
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

    // ── active page / breadcrumbs ──────────────────────────────────────────────────────────────────────────────────

    /** The item for the current page: the longest route prefix wins; `match` settles items that share a route. */
    @cached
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

    @cached
    get hits() {
        return computeHits(this.rows, this.query);
    }

    get selectedId() {
        const list = this.hits.list;
        return list.length ? list[Math.min(this.selected, list.length - 1)] : null;
    }

    @action setQuery(value) {
        const query = value ?? '';
        if (query !== this.query) this.query = query;
        if (this.selected !== 0) this.selected = 0;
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
}
