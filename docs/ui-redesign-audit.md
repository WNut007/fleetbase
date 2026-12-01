# Ship Code console UI redesign — Phase 0 audit (2026-12-02)

Read-only audit; no code changed. Sources: console `C:\dev\fleetbase\console`, ember-ui fork `C:\dev\ember-ui`,
fleetops fork `C:\dev\fleetops`, ember-core / core-api / engines under `C:\dev\fleetbase\packages`. Line numbers
as of this read. Items marked *(code reading)* were not confirmed at runtime.

Mockups in `docs/ui-mockups` are saved under other names: the two identical `*.txt` files are PNGs
(= mockup-v3-phosphor: profile menu, fleet tree, order panel header, vehicle table), `preview.webp` =
shipcode-receivx-themes (note: its Light Paper accent is still green; the spec's navy #0B1F3A wins),
`preview (1).webp` = menu-fleet-table-mockup-v2 (Lucide variant), `preview (2).webp` = icon-sets-compare.

## 1. Fonts

- Font: `console/app/styles/app.css:4` `@import 'inter-ui/inter.css'` (`inter-ui` ^3.19.3). No Google Fonts, no
  `@font-face` in console / ember-ui / fleetops source. Tailwind `fontFamily` is not configured.
- Base: `ember-ui/addon/styles/layout/legacy.css:1-17` `html, body { font-family: 'Inter UI', Arial, Helvetica,
  sans-serif; font-size: 16px; line-height: 1.5 }`; lines 19-101 repeat the family on almost every element and add
  `letter-spacing: 0.02rem`. Other families: calendar 'Open Sans', template-builder `Inter, system-ui`, fleetops
  `system-ui` / monospace in places, SVG map markers set `Inter` in JS (google.js:87, route-preview-map.js:483,
  route-colors.js:128).
- **Probable bug** *(code reading)*: inter-ui 3.x registers the family as `'Inter'`, the CSS asks for `'Inter UI'`
  -> the console may be rendering Arial today. Moot once Anuphan lands; check the before-screenshots.
- Thai-clipping risk spots (fixed line-heights): `.btn*` `leading-4` (button.css:1-57), badge `leading-4` / `.status-badge-xxs
  leading-3 text-[10px]` (badge.css), `.form-input-sm/md leading-4`, `.ui-unit-input-selector` / country / money
  selectors `height: 38px`, `.next-table-wrapper tbody tr, td { height: 37px; max-height: 40px }`
  (next.css:2172-2176), td `leading-4`. These need `leading-5`+ or min-heights for ปู่ / ญี่ / ที่.

## 2. Colours and the "primary blue"

- **One Tailwind config drives everything**: `ember-ui/lib/postcss-options.js:15` -> `ember-ui/tailwind.config.js`;
  the console's `tailwind.config.js` is a near-duplicate that is most likely unused. fleetops has no Tailwind config;
  its classes come from ember-ui's content scan (`ember-ui/lib/tailwind-content.js`).
- `darkMode: ['class', '[data-theme="dark"]']`; custom `sky` (500 #3485e2), `night`, `midnight`, `moregray`;
  `gray` and `blue` are Tailwind defaults; no `primary` palette, no CSS variables.
- Two blues: primary buttons `bg-sky-500` (#3485e2, button.css:94-136); active nav / dropdown / selection use default
  `blue-500` (#3b82f6): `.next-sidebar .next-nav-item.active` (next.css:1559), light-theme hover + dropdown active
  (light-theme.css:19-33), pill tabs / tab indicator (#3b82f6), `.aside-item-link.active` blue-400.
  The newer `sidebar-navigator` active item is already gray (`bg-gray-200`).
- Selected rows: `.table-wrapper tbody tr.is-selected td bg-blue-300`, expandable rows `bg-blue-500`; normal
  `Table::Row` never gets a selected class.
- Live-map order panel selected order: `fleetops-engine.css:2027-2046` solid `#1e3a8a` + white text (both themes) ->
  must become `--accent-bg` + `--accent` text.
- Usage volume: `bg-blue-*` 264, `text-blue-*` 408, `border-blue-*` 200, `#2563eb` 59, `#3b82f6` 52, `#3485e2` 29.
  => Mapping Tailwind `blue` / `sky` / `gray` onto CSS variables (spec §2) is the only practical route.

## 3. Dark mode, profile menu, attribution

- Dark mode = `body[data-theme="dark"|"light"]` + `dark-theme`/`light-theme` body class (nothing on `<html>`), set by
  ember-core `services/theme.js` (activeTheme :37-54, applyTheme :222-233, initialize from console
  `routes/application.js:104-112`). Theme CSS is written as `body[data-theme='dark'] …`.
- Persistence: **localStorage only** (ember-local-storage key `@fleetbase/storage:user-options`, entry
  `<userId>:theme`). `currentUser.setOption/getOption` (current-user.js:274-287) never reaches the server; the user
  model has a `meta` attribute but nothing writes options there. => Theme persists per user in localStorage (spec
  fallback). Brand `default_theme` exists but is never passed to `initialize()`.
- Profile dropdown: built in `ember-ui/addon/components/layout/header.js` `mergeUserMenuItems()` (:191-307):
  dark-mode toggle component `layout/header/dark-mode-toggle` (:286-289), **Discord** item (:240-246), help (:247-254),
  **เอกสาร** docs (:255-262, docsPanel). Thai strings in `console/translations/th-th.yaml` (:4971, :5619-5624).
- Attribution: `ember-ui/addon/components/fleetbase-attribution.*` (link, version, legal notice modal) in the sidebar
  footer (`layout/sidebar.hbs:18`) and auth/onboarding pages. Kept as is (AGPL).

## 4. Icons

- `<FaIcon>` = `@fortawesome/ember-fontawesome` 2.0.0 (+ console patch), inline SVG. `console/config/icons.js`
  bundles **all** FA6 free solid + all brands. No other icon system (16 hand-written inline SVGs, FA font
  pseudo-elements for `.badge-online/.badge-offline`, SVG-string map markers in JS).
- Counts (hbs in console, ember-ui, fleetops, packages engines): `<FaIcon>` 1,356 (1,093 static, 263 dynamic);
  **238 distinct static FaIcon names**. Including other components' `@icon` args: 2,263 static + 434 dynamic, 330
  distinct names; JS `icon: '…'` properties ≈1,290 more (menus, widgets, registries).
- FA5/FA6 duplicate names in use: times/xmark, exclamation-triangle/triangle-exclamation, info-circle/circle-info,
  check-circle/circle-check, search/magnifying-glass, edit/pen/pencil, refresh/rotate.
- FA Pro names used (render nothing today): grid-2, brackets-curly, function, stars, file-spreadsheet, steering-wheel.

### Proposed FaIcon -> Phosphor mapping layer (ember-ui)

- `<FaIcon>` stays the public API. ember-ui overrides the `fa-icon` component: if `PHOSPHOR_MAP[name]` exists, render
  `<svg><use href="#ph-<name>"></use></svg>` (or an inline component) at `1em`, `fill: currentColor`, weight
  Regular (Bold when `@size` ≤ xs / explicit `@weight="bold"`); else render the FA icon and, in development,
  `console.warn` once per unmapped name.
- Sprite: build-time script reads the map + `@phosphor-icons/core` SVGs (regular + bold) and emits one sprite with only
  mapped icons, injected once into `index.html` / loaded as a cached asset.
- Initial map (FA names incl. aliases -> Phosphor; Phosphor names checked against `@phosphor-icons/core` when built):

| FA | Phosphor | FA | Phosphor |
|---|---|---|---|
| truck | truck | users | users |
| user | user | user-plus | user-plus |
| location-dot, map-marker-alt | map-pin | map | map-trifold |
| magnifying-glass, search | magnifying-glass | gear, cog | gear |
| plus | plus | minus | minus |
| trash | trash | bell | bell |
| clock | clock | clock-rotate-left | clock-counter-clockwise |
| box | package | box-archive | archive |
| route | path | right-from-bracket, sign-out | sign-out |
| filter | funnel | ellipsis-h, ellipsis | dots-three |
| chevron-*/caret-* | caret-* | arrow-left/right | arrow-left/right |
| check | check | circle-check, check-circle | check-circle |
| times, xmark | x | times-circle, circle-xmark | x-circle |
| triangle-exclamation, exclamation-triangle | warning | circle-exclamation, exclamation-circle | warning-circle |
| info-circle, circle-info | info | ban | prohibit |
| rotate, refresh, sync | arrows-clockwise | rotate-left | arrow-counter-clockwise |
| arrow-up-right-from-square | arrow-square-out | link | link |
| pen, pencil, edit | pencil-simple | copy | copy |
| eye | eye | lock | lock |
| folder-open | folder-open | image | image |
| layer-group | stack | sliders | sliders-horizontal |
| envelope | envelope | phone | phone |
| paperclip | paperclip | book-open | book-open |
| building | buildings | store | storefront |
| warehouse | warehouse | calendar | calendar-blank |
| calendar-check | calendar-check | clipboard-list | clipboard-text |
| credit-card | credit-card | wallet | wallet |
| receipt | receipt | file-invoice | file-text |
| tag, tags | tag | qrcode | qr-code |
| id-card | identification-card | headset | headset |
| message | chat-text | comments | chats |
| inbox | tray | thumbtack | push-pin |
| table | table | database | database |
| car | car | camera | camera |
| wrench | wrench | gas-pump | gas-pump |
| plug | plug | bolt | lightning |
| code | code | hashtag | hash |
| grip-vertical | dots-six-vertical | expand | arrows-out |
| download | download-simple | file-import | file-arrow-down |
| microchip | cpu | network-wired | network |
| binoculars | binoculars | arrow-trend-up | trend-up |
| shield-halved | shield | paper-plane | paper-plane-tilt |
| save, floppy-disk | floppy-disk | spinner | spinner-gap (spin via CSS) |

Bundle note: dropping FA "all" is out of scope (unmapped icons still need it), but the sprite only adds mapped icons.

## 5. Status colours

- Badge (`ember-ui/addon/components/badge.*`) class `<status>-status-badge`; colours all in
  `ember-ui/addon/styles/components/badge.css` (644 lines): dark saturated fills, identical in both themes; several
  statuses are re-coloured by later rules (e.g. created/in-progress blue, dispatched/assigned indigo, in-transit /
  idle / offline / pending yellow). JS dot tones: `ember-ui/addon/utils/resource-identity.js:15-65`, online flag ->
  `text-green-500` / **`text-yellow-200`** (statusToneClass :168-171).
- **Pale-yellow offline dot** sources: `fleetops/addon/components/fleet-listing-panel.hbs:24`,
  `layout/fleet-ops-sidebar/driver-listing.hbs:20-22`, forced by `fleetops-engine.css:52-62` (`!important`);
  `operations-monitor.hbs:56,121,227,248` and `fleet/hierarchy-tree.hbs:111,129` (`bg-yellow-300`);
  `map/order-list-overlay/order.hbs:107`, `order/kanban-card.hbs:89`; ember-ui table cells `driver-name.hbs:7`,
  `vehicle-name.hbs:21`, `media-name.hbs:15`, `base.hbs:16`, `resource-identity.js:145`, `resource/pill.hbs:37`,
  `resource/summary.hbs:14`, `pill/body.hbs:15`; fleetops `fleet-panel/*-listing.hbs:62`, `fleet-*-listing.hbs:62`.

## 6. Dashboard KPI cards

- `fleetops/addon/components/widget/kpi-tile.*` (`cardAccentClass` -> `kpi-accent-good|bad|neutral`), wrappers
  `widget/kpi-*.hbs`, registered in `fleetops/addon/extension.js:270-516`; tint gradients in
  `ember-ui/addon/styles/components/dashboard.css:100-154`. Also connectivity hub tiles
  (`fleetops-engine.css:178-232`) and dead `.fleet-ops-hub-kpi-accent-*` CSS.

## 7. Tables and lists

Core API (`packages/core-api/src/Traits/HasApiModelBehavior.php`): default limit 30, **clamped to 1..100** (:191-193),
**but `limit=-1` becomes PHP_INT_MAX** (:206-207) -> unbounded; same in `HasApiModelCache.php:81-122`.
`searchRecordFromRequest` (:860-866) has no clamp. `sort=-col` / `a,-b`; **no allow-list** — unknown sort columns
go straight to `orderBy` (`qualifySortColumn` :1423-1432).

Shared components (ember-ui): `Pagination` (emits page only; **no rows-per-page picker**), `Table` (`column.sortable`,
`handleSort` asc -> desc -> off, Shift multi-sort, `@onSort(sortString)`), `Layout::Resource::Tabular` (sets
`controller.sort` only if defined; **never passes `@sortBy`, so the active/default sort is not shown**; **does not reset
`page` on sort**). Standard pattern = route `queryParams {page, limit, sort, query, filters} refreshModel` +
`store.query`.

### 7.1 Already server-side paged + sorted (≈70)
Fleet-Ops: orders table, service rates, 11 management tables (drivers, vehicles, trailers, fleets, places, contacts,
customers, vendors, fuel reports, issues, fuel transactions), 7 maintenance (work orders, maintenances, schedules,
equipment, parts, inspection forms, inspection submissions), ~10 connectivity (devices, events, sensors, telematics,
fuel providers, telematic detail tabs, fuel-provider transactions), reports list — all default 30 / max 100.
Ledger 6, Pallet ~18, Storefront orders + customers, console admin organizations. IAM groups/roles/policies and
dev-engine API keys/webhooks/events/logs are paged but have **no sortable columns**.

### 7.2 Paged, sort broken / missing
- Orders table: sortable keys `driver_assigned`, `pickupName`, `dropoffName`, `customer.name`,
  `vehicle_assigned.display_name`, `facilitator.name` have no server handler (OrderFilter handles tracking,
  customer, facilitator, pickup, dropoff) -> likely SQL error or ignored *(code reading)*.
- Device detail events/sensors tabs (prefixed `events_page/sensors_page`; no `sort` property -> header sort ignored).
- IAM users (`<Table>` without `@onSort`); console nested organization users.
- All Tabular tables: active sort not shown, page not reset on sort.

### 7.3 Live-map drawer tabs (spec must-cover)

| Tab | Data | Paging | Sort | Filter | Max rows |
|---|---|---|---|---|---|
| Vehicles | reuses live-map `fleet-ops/live/vehicles?bounds&limit=500` (viewport) | client "show more" 25 | none | client search | 500 (server max 1000) |
| Drivers | reuses `live/drivers` | client show-more | none | client | 500 / 1000 |
| Places | reuses `live/places` | client show-more | none | client | 500 / 1000 |
| Positions | own `store.query('position', {limit:900, sort:'created_at', subject, order?, created_at range})` | none | fixed asc | server (subject/order/date) | **bounded to 100 by the server clamp — silently the OLDEST 100 of the range**; clearing the date filter removes the range |
| Geofences | `geofences/events?per_page=20` + socket feed (kept to 100) | none | none | none | 20 / 100 |
| Events | own `store.query('device-event', {limit:900, …})` | none | 9 columns look sortable, no `@onSort` | server | 100 (oldest first). **Bug: result is stored in `this.positions` (device-event-listing.js:181) but the template renders `this.events` -> tab always empty** |

Positions and events are therefore not unbounded today, but they are wrong (oldest 100, silent). Phase 6 makes them
server-paged, newest-first by default, with a required date range.

### 7.4 Not server-paged / broken (needs work, ≈45)
- Live map: order panel (load-more stays per spec; **its search box filters nothing** — `overlay.searchQuery` unread);
  operations monitor (`LiveController@operationsMonitor` :320-360 loads every driver/vehicle/fleet, no limit);
  service areas on the map (`findAll` -> only 30).
- Fleet-Ops: management hub Radar (custom pager, page not in URL, no sort); **Settings -> Payments ignores page**
  (server `PaymentController.php:128` no cap); integrated vendors (no model — dead page); scheduler (≤500 orders,
  drivers 200 -> 100); orchestrator (500 / 300 -> 100); telematic attachments (up to 10,000 devices client-side);
  telematic logs; vehicle / trailer / issue / inspection / schedule sub-lists (silently 30, no pager);
  fleet driver/vehicle listings + hierarchy tree + inspection photos (**`limit:-1` unbounded**).
- Report result table: renders all rows; unbounded unless `query_config.limit` (≤50,000).
- Other engines (upstream npm packages, not forked here): IAM users sort, dev-engine sockets console (grows
  unbounded in memory), Storefront (~10 `limit:-1` call sites, promotions/catalogs/food trucks), customer portal
  lists (`{{#each}}`, portal `OrderController` limit uncapped, `DocumentController` loads all orders), registry
  bridge (explore pages never pass page; payments ignore page), Pallet low/expired stock, Ledger gateways.
- Console: schedule monitor (no paging), nested org users (uncapped server limit).

## 8. Decisions needed later (not blocking Phase 1)

1. **Engines outside our forks** (IAM, dev-engine, ledger, storefront, pallet, customer-portal, registry-bridge) are
   built from upstream packages. Converting their tables (spec §6 "every table") needs forks of those packages or
   upstream PRs. Proposal: fix the shared pieces in ember-ui (rows-per-page, sort indicator, page reset, footer
   format) so every engine benefits, convert Fleet-Ops + console tables fully, and list engine-specific gaps for a
   decision.
2. **Unbounded `limit=-1` / uncapped limits** live in core-api (`HasApiModelBehavior`, `HasApiModelCache`) and
   other upstream controllers. Fixing at the source means patching core-api (not forked). Proposal: fix our callers
   (fleetops) to page instead; ask before patching core-api.
3. **Sort allow-list**: unknown sort columns reach `orderBy`. Server-side sort for derived columns (driver name,
   pickup/dropoff name, vehicle) needs explicit Filter sort handlers (fleetops server, ours) — and possibly indexes
   (EXPLAIN first; DB changes need approval).
4. Fleet-Ops "last position" address: no stored reverse-geocoded address field was found in this audit; Phase 6 will
   confirm and fall back to 4-decimal coordinates as specified.
