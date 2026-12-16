import { tracked } from '@glimmer/tracking';

/** Asks the API for the last page: a page past the end is answered with the last one. */
const LAST_PAGE = 1000000;

/**
 * An editable list of organization overrides that the API hands out one page at a time.
 *
 * Edits, additions and removals are kept while paging, and only those are saved: the list
 * never sends back rows it did not load, and the API keeps whatever it is not told about. An
 * API that answers without paging details gave the complete list, which is saved as a whole.
 */
export default class PagedOverrides {
    @tracked rows = [];
    @tracked meta = null;
    @tracked page = 1;

    /** Unsaved rows by organization, so a page shows the edited row when it is opened again. */
    edited = new Map();
    added = new Set();
    removed = new Set();

    constructor(Row, limit = 25) {
        this.Row = Row;
        this.limit = limit;
    }

    get isPaged() {
        return this.meta !== null;
    }

    get isEmpty() {
        return this.rows.length === 0 && !(this.meta?.total > 0);
    }

    get query() {
        return { overrides_page: this.page, overrides_limit: this.limit };
    }

    /** A page read from the API, with the unsaved edits laid over it. */
    show(overrides = [], meta = null) {
        const rows = (overrides ?? []).filter((override) => !this.removed.has(override.company_uuid)).map((override) => this.edited.get(override.company_uuid) ?? new this.Row(override));
        const listed = new Set(rows.map((row) => row.company_uuid));
        // Additions are on no page of the API yet, so every page shows them.
        const additions = [...this.added].filter((companyUuid) => !listed.has(companyUuid)).map((companyUuid) => this.edited.get(companyUuid));

        this.meta = meta ?? null;
        this.page = meta?.current_page ?? 1;
        this.rows = [...rows, ...additions];
    }

    /** What the API answered to a save or a reset: nothing is unsaved any more. */
    replace(overrides, meta) {
        this.edited.clear();
        this.added.clear();
        this.removed.clear();
        this.show(overrides, meta);
    }

    has(companyUuid) {
        return this.rows.some((row) => row.company_uuid === companyUuid);
    }

    add(row) {
        this.edited.set(row.company_uuid, row);
        this.added.add(row.company_uuid);
        this.rows = [...this.rows, row];
    }

    /** A stored override from another page, brought onto this one to be edited. */
    bring(override) {
        const row = this.edited.get(override.company_uuid) ?? new this.Row(override);
        this.rows = [...this.rows, row];
    }

    update(row, key, value) {
        row[key] = value;
        this.edited.set(row.company_uuid, row);
    }

    remove(row) {
        this.edited.delete(row.company_uuid);
        // An organization added here and removed again was never stored, unless it replaced a removed one.
        this.added.delete(row.company_uuid);
        this.removed.add(row.company_uuid);
        this.rows = this.rows.filter((existing) => existing !== row);
    }

    /** The part of a save that carries the overrides; `serialize` shapes one row for the API. */
    payload(serialize) {
        if (!this.isPaged) {
            return { overrides: this.rows.map(serialize) };
        }

        return {
            overrides_changed: [...this.edited.values()].map(serialize),
            overrides_removed: [...this.removed].filter((companyUuid) => !this.edited.has(companyUuid)),
            // Additions are stored at the end: show them after the save instead of losing sight of them.
            ...this.query,
            overrides_page: this.added.size ? LAST_PAGE : this.page,
        };
    }
}
