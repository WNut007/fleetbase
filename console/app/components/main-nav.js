import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { inject as service } from '@ember/service';
import { action } from '@ember/object';
import { htmlSafe } from '@ember/template';
import { TOP, isSub } from '../utils/main-nav/order';
import { splitMatch } from '../utils/main-nav/search';

const PHONE = '(max-width: 800px)';

/**
 * The console main menu (docs/cc-menu-redesign.md), like the ShipCode QMS sidebar: vertical 248px, icon rail 64px
 * (html.nav-mini) or a horizontal bar (html.nav-h); an off-canvas drawer on phones. State lives in services/main-nav;
 * this component only holds what the pointer is doing (drag, flyout, label tip, ⋯ menu).
 */
export default class MainNavComponent extends Component {
    @service mainNav;
    @service router;
    @service intl;

    @tracked fly = null; // group id (horizontal drop-down) or sub id (rail flyout)
    @tracked flyTop = 0;
    @tracked tip = null;
    @tracked tipTop = 0;
    @tracked drag = null; // { kind: 'item' | 'group', id }
    @tracked over = null; // { kind: 'item' | 'gend' | 'group' | 'zone', id }
    @tracked menuFor = null; // entry id whose ⋯ menu is open
    findInput = null;

    constructor() {
        super(...arguments);
        this.mainNav.loadOrder();
        document.addEventListener('keydown', this.onDocumentKey);
        document.addEventListener('click', this.onDocumentClick, true);
    }

    willDestroy() {
        super.willDestroy(...arguments);
        document.removeEventListener('keydown', this.onDocumentKey);
        document.removeEventListener('click', this.onDocumentClick, true);
    }

    get tipStyle() {
        return htmlSafe(`top:${Number(this.tipTop) || 0}px`);
    }

    get flyStyle() {
        return htmlSafe(`top:${Number(this.flyTop) || 0}px`);
    }

    get isPhone() {
        return window.matchMedia?.(PHONE).matches ?? false;
    }

    /** On phones the drawer is always the vertical menu with labels. */
    get layout() {
        return this.isPhone ? 'v' : this.mainNav.layout;
    }

    get menu() {
        return this.mainNav.menu;
    }

    get filtering() {
        return Boolean(this.mainNav.hits.q) && this.layout !== 'h';
    }

    get canDrag() {
        return this.layout !== 'h' && !this.mainNav.hits.q;
    }

    // ── view models ────────────────────────────────────────────────────────────────────────────────────────────────

    itemView(item) {
        const nav = this.mainNav;
        const q = nav.hits.q;
        const label = splitMatch(item.label, q);
        const other = item.label === item.th ? item.en : item.th;
        const otherHit = q && !label.mid ? splitMatch(other, q) : { mid: '' };
        return {
            key: item.id,
            item,
            label,
            other: otherHit.mid ? otherHit : null,
            href: this.hrefFor(item),
            active: item.id === nav.activeId,
            selected: q && item.id === nav.selectedId,
            hidden: this.filtering && !nav.hits.ids.has(item.id),
            dragging: this.drag?.kind === 'item' && this.drag.id === item.id,
            dropBefore: this.over?.kind === 'item' && this.over.id === item.id,
            menuOpen: this.menuFor === item.id,
        };
    }

    hrefFor(item) {
        if (item.registryRoute) return '#';
        try {
            return item.query ? this.router.urlFor(item.route, { queryParams: item.query }) : this.router.urlFor(item.route);
        } catch {
            return '#';
        }
    }

    get topItems() {
        return this.menu.top.map((item) => this.itemView(item));
    }

    get groups() {
        const nav = this.mainNav;
        const activeGroup = nav.activeEntry?.groupId;
        const groups = this.menu.groups.map((group) => {
            const entries = group.entries.map((entry) => {
                if (!entry.isSub) return { isItem: true, ...this.itemView(entry) };
                const children = entry.children.map((child) => this.itemView(child));
                return {
                    key: entry.id,
                    isSub: true,
                    sub: entry,
                    children,
                    hidden: this.filtering && children.every((c) => c.hidden),
                    hasActive: children.some((c) => c.active),
                    fly: this.fly === entry.id,
                    dragging: this.drag?.kind === 'item' && this.drag.id === entry.id,
                    dropBefore: this.over?.kind === 'item' && this.over.id === entry.id,
                    menuOpen: this.menuFor === entry.id,
                };
            });
            const hidden = this.filtering && entries.every((e) => e.hidden);
            const expanded = this.layout === 'v' ? this.filtering || nav.openGroup === group.id : this.layout === 'h' ? this.fly === group.id : true;
            return {
                key: group.id,
                group,
                entries,
                hidden,
                expanded,
                hasActive: group.id === activeGroup,
                fly: this.fly === group.id,
                dragging: this.drag?.kind === 'group' && this.drag.id === group.id,
                dropBefore: this.over?.kind === 'group' && this.over.id === group.id,
                dropInto: this.over?.kind === 'gend' && this.over.id === group.id,
                menuOpen: this.menuFor === group.id,
            };
        });
        if (groups.length) groups[groups.length - 1].last = true;
        return groups;
    }

    /** Horizontal bar search results (a drop-down under the box). */
    get results() {
        const nav = this.mainNav;
        if (!nav.hits.q) return [];
        const byId = new Map(nav.rows.map((r) => [r.id, r]));
        return nav.hits.list.map((id) => ({ ...this.itemView(byId.get(id)), groupLabel: byId.get(id).groupLabel }));
    }

    get showPinZone() {
        return this.drag?.kind === 'item' && this.layout === 'v' && !isSub(this.drag.id) && this.mainNav.listOf(this.drag.id) !== TOP;
    }

    get moveTargets() {
        return this.menu.groups.map((g) => ({ id: g.id, label: g.label }));
    }

    // ── navigation ─────────────────────────────────────────────────────────────────────────────────────────────────

    @action open(item, event) {
        if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1) && !item.registryRoute) {
            return; // let the browser open the link in a new tab / window
        }
        event?.preventDefault();
        this.closeFloating();
        this.mainNav.setQuery('');
        this.mainNav.go(item);
    }

    @action toggleGroup(groupId, event) {
        event?.stopPropagation();
        if (this.layout === 'h') {
            this.fly = this.fly === groupId ? null : groupId;
            return;
        }
        if (this.layout === 'v') this.mainNav.toggleGroup(groupId);
    }

    // ── icon rail: label tips and sub flyouts ──────────────────────────────────────────────────────────────────────

    @action showTip(label, event) {
        if (this.layout !== 'mini' || this.drag) return;
        const r = event.currentTarget.getBoundingClientRect();
        this.tip = label;
        this.tipTop = Math.round(r.top + r.height / 2);
    }

    @action hideTip() {
        this.tip = null;
    }

    @action openSubFly(subId, event) {
        if (this.layout !== 'mini' || this.drag) return;
        const r = event.currentTarget.getBoundingClientRect();
        this.flyTop = Math.max(8, Math.min(r.top, window.innerHeight - 320));
        this.fly = subId;
        this.tip = null;
    }

    @action closeSubFly(subId, event) {
        if (this.fly === subId && !event.currentTarget.contains(event.relatedTarget)) this.fly = null;
    }

    // ── search ─────────────────────────────────────────────────────────────────────────────────────────────────────

    @action registerFind(element) {
        if (element.dataset.box === 'vertical') this.findInput = element;
    }

    @action onQuery(event) {
        this.mainNav.setQuery(event.target.value);
    }

    @action onFindKey(event) {
        const nav = this.mainNav;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            nav.moveSelection(event.key === 'ArrowDown' ? 1 : -1);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            nav.openSelected();
        } else if (event.key === 'Escape') {
            nav.setQuery('');
            event.target.blur();
        }
    }

    @action railSearch() {
        this.mainNav.expandForSearch();
        requestAnimationFrame(() => this.findInput?.focus());
    }

    // ── drag to reorder ────────────────────────────────────────────────────────────────────────────────────────────

    @action dragStart(kind, id, event) {
        if (!this.canDrag) {
            event.preventDefault();
            return;
        }
        event.stopPropagation();
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', id);
        this.drag = { kind, id };
        this.tip = null;
        this.fly = null;
        this.menuFor = null;
    }

    @action dragOverEntry(id, list, event) {
        // a group being dragged falls through to its group handler (drop before that group)
        if (!this.drag || !list || this.drag.kind === 'group') return;
        event.preventDefault();
        event.stopPropagation();
        if (this.drag.kind === 'item' && (this.over?.kind !== 'item' || this.over.id !== id)) this.over = { kind: 'item', id };
    }

    @action dropOnEntry(id, list, event) {
        if (this.drag?.kind === 'group') return;
        event.preventDefault();
        event.stopPropagation();
        const drag = this.drag;
        this.endDrag();
        if (!list || drag?.kind !== 'item' || drag.id === id) return;
        if (list === TOP && isSub(drag.id)) return;
        this.mainNav.moveEntry(drag.id, list, id);
    }

    @action dragOverGroup(groupId, event) {
        if (!this.drag) return;
        event.preventDefault();
        event.stopPropagation();
        const kind = this.drag.kind === 'group' ? 'group' : 'gend';
        if (this.over?.kind !== kind || this.over.id !== groupId) this.over = { kind, id: groupId };
    }

    @action dropOnGroup(groupId, event) {
        event.preventDefault();
        event.stopPropagation();
        const drag = this.drag;
        this.endDrag();
        if (!drag) return;
        if (drag.kind === 'group') this.mainNav.moveGroup(drag.id, groupId);
        else this.mainNav.moveEntry(drag.id, groupId, null);
    }

    @action dragOverZone(event) {
        if (!this.drag) return;
        event.preventDefault();
        if (this.over?.kind !== 'zone') this.over = { kind: 'zone' };
    }

    @action dropOnZone(event) {
        event.preventDefault();
        const drag = this.drag;
        this.endDrag();
        if (drag?.kind === 'item') this.mainNav.pinToTop(drag.id);
    }

    @action endDrag() {
        this.drag = null;
        this.over = null;
    }

    // ── keyboard reorder: ⋯ menu and Alt+↑ / Alt+↓ ──────────────────────────────────────────────────────────────────

    @action toggleEntryMenu(id, event) {
        event.preventDefault();
        event.stopPropagation();
        this.menuFor = this.menuFor === id ? null : id;
    }

    @action moveBy(id, delta, event) {
        event?.preventDefault();
        event?.stopPropagation();
        this.menuFor = null;
        this.mainNav.moveEntryBy(id, delta);
        this.refocus(id);
    }

    @action groupBy(id, delta, event) {
        event?.preventDefault();
        event?.stopPropagation();
        this.menuFor = null;
        this.mainNav.moveGroupBy(id, delta);
        this.refocus(id, 'group');
    }

    @action pin(id, event) {
        event?.preventDefault();
        event?.stopPropagation();
        this.menuFor = null;
        this.mainNav.pinToTop(id);
        this.refocus(id);
    }

    @action moveTo(id, groupId, event) {
        event?.preventDefault();
        event?.stopPropagation();
        this.menuFor = null;
        this.mainNav.moveEntry(id, groupId, null);
        this.refocus(id);
    }

    @action entryKey(id, event) {
        if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || this.layout === 'h') return;
        this.moveBy(id, event.key === 'ArrowUp' ? -1 : 1, event);
    }

    @action groupKey(id, event) {
        if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || this.layout === 'h') return;
        this.groupBy(id, event.key === 'ArrowUp' ? -1 : 1, event);
    }

    /** Keep the keyboard on the entry that moved (it re-renders in its new place). */
    refocus(id, kind = 'entry') {
        requestAnimationFrame(() => document.querySelector(`#sc-nav [data-nav-${kind}="${CSS.escape(id)}"]`)?.focus());
    }

    // ── document listeners ─────────────────────────────────────────────────────────────────────────────────────────

    closeFloating() {
        this.fly = null;
        this.tip = null;
        this.menuFor = null;
    }

    onDocumentKey = (event) => {
        if (event.key === 'Escape') {
            if (this.mainNav.drawerOpen) this.mainNav.setDrawer(false);
            this.closeFloating();
            return;
        }
        if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
        const target = event.target;
        if (target?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], .modal, [role="dialog"]')) return;
        const box = document.querySelector(this.mainNav.isHorizontal && !this.isPhone ? '#sc-nav [data-box="horizontal"]' : '#sc-nav [data-box="vertical"]');
        if (!box || !box.offsetParent) return;
        event.preventDefault();
        box.focus();
        box.select();
    };

    onDocumentClick = (event) => {
        if (!this.fly && !this.menuFor) return;
        if (event.target?.closest?.('.sc-nav-items, .sc-nav-sub-items, .sc-nav-more, .sc-nav-more-menu')) return;
        if (event.target?.closest?.('.sc-nav-gh') && this.layout === 'h') return;
        this.closeFloating();
    };
}
