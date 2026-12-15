import Component from '@glimmer/component';
import { tracked, cached } from '@glimmer/tracking';
import { inject as service } from '@ember/service';
import { action } from '@ember/object';
import { htmlSafe } from '@ember/template';
import { splitMatch } from '../utils/main-nav/search';

const PHONE = '(max-width: 800px)';

/**
 * The console main menu (docs/cc-menu-redesign.md), like the ShipCode QMS sidebar: vertical 248px, icon rail 64px
 * (html.nav-mini) or a horizontal bar (html.nav-h); an off-canvas drawer on phones. State lives in services/main-nav;
 * this component only holds what the pointer is doing (flyout, label tip).
 */
export default class MainNavComponent extends Component {
    @service mainNav;
    @service router;
    @service intl;

    @tracked fly = null; // group id (horizontal drop-down) or sub id (rail flyout)
    @tracked flyTop = 0;
    @tracked tip = null;
    @tracked tipTop = 0;
    findInput = null;

    constructor() {
        super(...arguments);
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

    @cached
    get topItems() {
        return this.menu.top.map((item) => this.itemView(item));
    }

    @cached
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
            };
        });
        if (groups.length) groups[groups.length - 1].last = true;
        return groups;
    }

    /** Horizontal bar search results (a drop-down under the box). */
    @cached
    get results() {
        const nav = this.mainNav;
        if (!nav.hits.q) return [];
        const byId = new Map(nav.rows.map((r) => [r.id, r]));
        return nav.hits.list.map((id) => ({ ...this.itemView(byId.get(id)), groupLabel: byId.get(id).groupLabel }));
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
        if (this.layout !== 'mini') return;
        const r = event.currentTarget.getBoundingClientRect();
        this.tip = label;
        this.tipTop = Math.round(r.top + r.height / 2);
    }

    @action hideTip() {
        this.tip = null;
    }

    @action openSubFly(subId, event) {
        if (this.layout !== 'mini') return;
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

    // ── document listeners ─────────────────────────────────────────────────────────────────────────────────────────

    closeFloating() {
        if (this.fly !== null) this.fly = null;
        if (this.tip !== null) this.tip = null;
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
        if (!this.fly) return;
        if (event.target?.closest?.('.sc-nav-items, .sc-nav-sub-items')) return;
        if (event.target?.closest?.('.sc-nav-gh') && this.layout === 'h') return;
        this.closeFloating();
    };
}
