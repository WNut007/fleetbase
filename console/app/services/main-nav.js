import Service, { inject as service } from '@ember/service';
import { tracked } from '@glimmer/tracking';
import { action } from '@ember/object';
import { scheduleOnce } from '@ember/runloop';
import { TOP, TOP_ITEMS, GROUPS, REGISTRY_ROUTES, isSub } from '../utils/main-nav/catalog';
import { NavItem, NavBranch, put } from '../utils/main-nav/nodes';
import { computeHits, splitMatch } from '../utils/main-nav/search';

export const NAV_POS_KEY = 'tms.navPos';
export const NAV_MINI_KEY = 'tms.navMini';
/** The open group of the vertical menu ('' = all closed), written only when the user opens or closes one. */
export const NAV_GROUP_KEY = 'tms.navGroup';
const LOCALES = { th: 'th-th', en: 'en-us' };
/** Registries the menu shows items from; other registrations (dashboard widgets, sign-in links) do not concern it. */
const REGISTRIES = ['header', 'console:settings', 'console:admin'];
const NO_HITS = computeHits([], '');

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
 * The menu list is built once, as ShipCode QMS renders its menu once per page: build() runs when the console opens after
 * sign-in (MainNav), and again only when the organization or the language changes or a module registers a menu item.
 * Opening a page only moves the `active` flag from one item to another; a search only flags the items that match.
 */
export default class MainNavService extends Service {
    @service router;
    @service abilities;
    @service currentUser;
    @service universe;
    @service intl;
    @service('universe/menu-service') menuService;

    @tracked pos = readStorage(NAV_POS_KEY) === 'horizontal' ? 'horizontal' : 'vertical';
    @tracked mini = readStorage(NAV_MINI_KEY) === '1';
    @tracked menu = { top: [], groups: [] };
    @tracked activeEntry = null; // the item of the current page (breadcrumb, open group)
    @tracked openGroupId = readStorage(NAV_GROUP_KEY);
    @tracked query = '';
    @tracked hits = NO_HITS;
    @tracked drawerOpen = false;

    /** Every visible item (sub children included) in menu order. */
    rows = [];
    /** How many times the list was built (tests, scripts/perf/menu-speed.mjs). */
    builds = 0;

    #current = null; // activeEntry, untracked: build() runs while MainNav renders and may not read what it then sets
    #lit = null; // the item that carries the active class
    #settled = false; // the page the console opened on is known
    #selected = 0; // index in hits.list
    #locale = null;

    constructor() {
        super(...arguments);
        this.applyLayoutClasses();
        this.router.on('routeDidChange', this, this.onRouteChange);
        this.currentUser.on('user.organization_switched', this, this.rebuild);
        this.menuService.on('menuItem.registered', this, this.onRegistered);
        this.menuService.on('menuPanel.registered', this, this.onRegistered);
        this.intl.onLocaleChanged(this.onLocaleChanged, this);
    }

    willDestroy() {
        super.willDestroy(...arguments);
        this.router.off('routeDidChange', this, this.onRouteChange);
        this.currentUser.off('user.organization_switched', this, this.rebuild);
        this.menuService.off('menuItem.registered', this, this.onRegistered);
        this.menuService.off('menuPanel.registered', this, this.onRegistered);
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
        if (!this.builds) return;
        const from = this.#current?.groupId;
        this.syncActive();
        const active = this.activeEntry;
        // the first page keeps the saved open group (or the default); later pages open their own group
        const opens = active && active.groupId !== TOP && active.groupId !== from;
        if (this.#settled && opens) put(this, 'openGroupId', active.groupId);
        else if (!this.#settled) put(this, 'openGroupId', this.openGroup);
        this.#settled = true;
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

    // ── building the list ──────────────────────────────────────────────────────────────────────────────────────────

    /** Build the whole menu: permission checks, labels and links of every item. See the class comment for when. */
    build() {
        if (this.isDestroying || this.isDestroyed) return;
        const rows = [];
        const add = (item, group = null, sub = null) => {
            const { th, en } = item.text ? { th: item.text, en: item.text } : this.both('items', item.label);
            const label = item.text ?? this.text('items', item.label);
            const node = new NavItem({ ...item, label, th, en }, { group, sub, href: this.hrefFor(item) });
            node.plain = node.mark = splitMatch(label, '');
            rows.push(node);
            return node;
        };

        const top = TOP_ITEMS.filter((item) => this.isAllowed(item)).map((item) => add(item));
        const groups = [];
        for (const def of GROUPS) {
            const group = new NavBranch({ id: def.id, icon: def.icon, label: this.text('groups', def.label), ...this.both('groups', def.label), entries: [] });
            for (const entry of def.entries) {
                if (!this.isAllowed(entry)) continue;
                if (!isSub(entry.id)) {
                    group.entries.push(add(entry, group));
                    continue;
                }
                const children = [...entry.children.filter((c) => this.isAllowed(c)), ...(entry.registry ? this.registryChildren(entry.registry) : [])];
                if (!children.length) continue;
                const sub = new NavBranch({ id: entry.id, isSub: true, icon: entry.icon, label: this.text('subs', entry.label), ...this.both('subs', entry.label) });
                sub.children = children.map((child) => add(child, group, sub));
                group.entries.push(sub);
            }
            if (group.entries.length) groups.push(group);
        }
        if (groups.length) groups[groups.length - 1].last = true;

        this.builds++;
        this.#locale = this.intl.primaryLocale;
        this.#lit = null;
        this.rows = rows;
        this.menu = { top, groups };
        this.syncActive();
        this.#filter();
    }

    /** Build again after the current work is done, once however many changes came in together. */
    rebuild() {
        if (this.builds) scheduleOnce('actions', this, this.build);
    }

    onRegistered(_item, registryName) {
        if (REGISTRIES.includes(registryName)) this.rebuild();
    }

    onLocaleChanged() {
        if (this.intl.primaryLocale !== this.#locale) this.rebuild();
    }

    hrefFor(item) {
        if (item.registryRoute) return '#';
        try {
            return item.query ? this.router.urlFor(item.route, { queryParams: item.query }) : this.router.urlFor(item.route);
        } catch {
            return '#';
        }
    }

    // ── active page / breadcrumbs ──────────────────────────────────────────────────────────────────────────────────

    /** The item for the current page: the longest route prefix wins; `match` settles items that share a route. */
    #findActive() {
        const name = this.router.currentRouteName ?? '';
        const route = this.router.currentRoute;
        const queryParams = route?.queryParams ?? {};
        const slug = this.#routeParam(route, 'slug');
        let best = null;
        let bestScore = -1;
        for (const row of this.rows) {
            if (!row.target || !(name === row.target || name.startsWith(`${row.target}.`))) continue;
            if (row.registryRoute && row.slug !== slug) continue;
            if (row.match && !row.match(queryParams)) continue;
            const score = row.target.length + (row.registryRoute ? 1000 : 0);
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

    /** Point the menu at the current page. */
    syncActive() {
        const active = this.#findActive();
        if (active !== this.#current) {
            this.#current = active;
            this.activeEntry = active;
        }
        this.#light(active);
    }

    /** Move the active class: off the old item (its group, its sub), on to the new one. Nothing else re-renders. */
    #light(item) {
        const old = this.#lit;
        if (old === item) return;
        this.#lit = item;
        if (old) {
            old.active = false;
            if (old.sub && old.sub !== item?.sub) old.sub.hasActive = false;
            if (old.group && old.group !== item?.group) old.group.hasActive = false;
        }
        if (item) {
            item.active = true;
            if (item.sub && item.sub !== old?.sub) item.sub.hasActive = true;
            if (item.group && item.group !== old?.group) item.group.hasActive = true;
        }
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

    /** What the user left open; nothing saved yet: the current page's group, else the first one (งานขนส่ง), as QMS. */
    get openGroup() {
        const { groups } = this.menu;
        if (this.openGroupId === '' || groups.some((group) => group.id === this.openGroupId)) return this.openGroupId;
        return this.activeEntry && this.activeEntry.groupId !== TOP ? this.activeEntry.groupId : (groups[0]?.id ?? null);
    }

    @action toggleGroup(groupId) {
        this.openGroupId = this.openGroup === groupId ? '' : groupId;
        writeStorage(NAV_GROUP_KEY, this.openGroupId);
    }

    // ── search ─────────────────────────────────────────────────────────────────────────────────────────────────────

    get selectedId() {
        return this.hits.list[this.#selected] ?? null;
    }

    @action setQuery(value) {
        const query = value ?? '';
        if (query === this.query) return;
        this.query = query;
        this.#filter();
    }

    /** Flag the items (and the subs / groups left empty) for the query, mark the matches, select the first hit. */
    #filter() {
        const hits = computeHits(this.rows, this.query);
        const { q } = hits;
        for (const row of this.rows) {
            put(row, 'hidden', Boolean(q) && !hits.ids.has(row.id));
            if (!q) {
                put(row, 'mark', row.plain);
                put(row, 'other', null);
                continue;
            }
            const mark = splitMatch(row.label, q);
            put(row, 'mark', mark.mid ? mark : row.plain);
            const other = mark.mid ? null : splitMatch(row.label === row.th ? row.en : row.th, q);
            put(row, 'other', other?.mid ? other : null);
        }
        for (const group of this.menu.groups) {
            for (const entry of group.entries) {
                if (!entry.isSub) continue;
                const empty = entry.children.every((child) => child.hidden);
                put(entry, 'hidden', empty);
            }
            const empty = group.entries.every((entry) => entry.hidden);
            put(group, 'hidden', empty);
        }
        this.hits = q ? hits : NO_HITS;
        this.#select(0);
    }

    #select(index) {
        this.#selected = index;
        const id = this.selectedId;
        for (const row of this.rows) put(row, 'selected', row.id === id);
    }

    @action moveSelection(delta) {
        const n = this.hits.list.length;
        if (n) this.#select((this.#selected + delta + n) % n);
    }

    @action openSelected() {
        const row = this.rows.find((r) => r.id === this.selectedId);
        if (row) {
            this.go(row);
            this.setQuery('');
        }
    }

    // ── navigation ─────────────────────────────────────────────────────────────────────────────────────────────────

    /**
     * Open an item: the active class moves at once, the page follows. If the page does not open the class goes back to the
     * page shown: after an abort (an unsaved form keeps the user) through routeDidChange, which Ember fires then too;
     * after an error here. TransitionAborted alone is no reason to go back: a redirect on the way rejects with it. Registry items go through universe (their virtual route).
     */
    @action go(row) {
        this.#light(row);
        let transition;
        if (row.registryRoute) transition = this.universe.transitionMenuItem(row.registryRoute, row.registryItem);
        else if (row.query) transition = this.router.transitionTo(row.route, { queryParams: row.query });
        else transition = this.router.transitionTo(row.route);

        transition?.then?.(null, (error) => {
            if (error?.name === 'TransitionAborted' || this.isDestroying || this.isDestroyed) return;
            if (this.#lit === row) this.syncActive();
            throw error;
        });
        return transition;
    }
}
