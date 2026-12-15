/**
 * The console main menu (docs/cc-menu-redesign.md): one QMS-style menu for every module. This file is the catalog:
 * groups, entries, real routes and the permission checks taken from the menus they replace (header extension links,
 * Fleet-Ops / Ledger / IAM / Developers / Extensions sidebars, console settings, account and admin sidebars).
 *
 * Shapes
 *   item  { id, label, icon, route, query?, models?, permission?, visiblePermission?, gate?, admin?, match? }
 *   sub   { id: 'sub:...', label, icon, gate?, admin?, children: [item, ...] }   (a titled list inside a group)
 *   group { id, label, icon, entries: [item | sub, ...] }
 * `label` is the i18n key under console.main-nav.items / .groups / .subs. `gate` = the extension that must be
 * installed and visible (header id: fleet-ops, ledger, iam, developers, registry-bridge). `admin` = system admins only.
 * `match` = extra rule for picking the active item when two share a route (live map vs. orders list).
 *
 * Old menu -> new group: see MENU_MAPPING at the bottom (also listed in the report).
 */

/** groupId of the items above the groups. */
export const TOP = 'top';

export const isSub = (id) => typeof id === 'string' && id.startsWith('sub:');

const FO = 'console.fleet-ops';
const LEDGER = 'console.ledger';
const ADMIN = 'console.admin';

/** Fleet-Ops item: permission + visiblePermission exactly as fleet-ops-sidebar.js createItem() passes them. */
function fo(id, icon, route, resource, extra = {}) {
    return {
        id,
        label: id,
        icon,
        route: `${FO}.${route}`,
        permission: resource.startsWith('view ') ? `fleet-ops ${resource}` : `fleet-ops list ${resource}`,
        visiblePermission: resource.startsWith('view ') ? `fleet-ops see ${resource.slice(5)}` : `fleet-ops see ${resource}`,
        gate: 'fleet-ops',
        ...extra,
    };
}

function ledger(id, icon, route) {
    return { id, label: id, icon, route: `${LEDGER}.${route}`, gate: 'ledger' };
}

function admin(id, icon, route) {
    return { id, label: id, icon, route: `${ADMIN}.${route}`, admin: true };
}

/** The orders page is the live map by default (?layout=map); the list is ?layout=table (or the board). */
const isMapLayout = (queryParams = {}) => !queryParams.layout || queryParams.layout === 'map';

export const TOP_ITEMS = [
    { id: 'dashboard', label: 'dashboard', icon: 'squares-four', route: 'console.home' },
    fo('live-map', 'map-trifold', 'operations.orders.index', 'order', { query: { layout: 'map' }, match: isMapLayout }),
];

export const GROUPS = [
    {
        id: 'ops',
        label: 'ops',
        icon: 'truck',
        entries: [
            fo('orders', 'package', 'operations.orders.index', 'order', { query: { layout: 'table' }, match: (qp) => !isMapLayout(qp) }),
            fo('scheduler', 'calendar-dots', 'operations.scheduler', 'order'),
            // Route planning lives in the Orchestrator (plan day, depot, truck / auto); /fleet-ops/routes is a dead page.
            fo('orchestrator', 'path', 'operations.orchestrator', 'order'),
            fo('order-config', 'flow-arrow', 'operations.order-config', 'order-config'),
            fo('service-rates', 'tag', 'operations.service-rates', 'service-rate'),
        ],
    },
    {
        id: 'res',
        label: 'res',
        icon: 'warehouse',
        entries: [
            fo('drivers', 'steering-wheel', 'management.drivers', 'driver'),
            fo('vehicles', 'truck', 'management.vehicles', 'vehicle'),
            fo('trailers', 'truck-trailer', 'management.trailers', 'trailer'),
            fo('fleets', 'users-three', 'management.fleets', 'fleet'),
            fo('vendors', 'storefront', 'management.vendors', 'vendor'),
            fo('contacts', 'address-book', 'management.contacts', 'contact'),
            fo('places', 'map-pin', 'management.places', 'place'),
            fo('fuel-reports', 'gas-pump', 'management.fuel-reports', 'fuel-report'),
            fo('fuel-transactions', 'credit-card', 'management.fuel-transactions', 'fuel-provider-transaction'),
            fo('issues', 'warning-circle', 'management.issues', 'issue'),
            // The Fleet-Ops "Radar" hub (management.index): drivers / vehicles overview.
            fo('radar', 'crosshair', 'management.index', 'driver'),
        ],
    },
    {
        id: 'maint',
        label: 'maint',
        icon: 'wrench',
        entries: [
            fo('work-orders', 'clipboard', 'maintenance.work-orders', 'work-order'),
            fo('maintenance-schedules', 'calendar-check', 'maintenance.schedules', 'maintenance-schedule'),
            fo('maintenances', 'clock-counter-clockwise', 'maintenance.maintenances', 'maintenance'),
            fo('inspections', 'list-checks', 'maintenance.inspection-submissions', 'inspection-submission'),
            fo('inspection-forms', 'clipboard-text', 'maintenance.inspection-forms', 'inspection-form'),
            fo('equipment', 'toolbox', 'maintenance.equipment', 'equipment'),
            fo('parts', 'gear-fine', 'maintenance.parts', 'part'),
            fo('maintenance-hub', 'gauge', 'maintenance.index', 'work-order'),
        ],
    },
    {
        id: 'conn',
        label: 'conn',
        icon: 'broadcast',
        entries: [
            fo('devices', 'cpu', 'connectivity.devices', 'device'),
            fo('sensors', 'thermometer', 'connectivity.sensors', 'sensor'),
            fo('telematics', 'plug', 'connectivity.telematics', 'telematic'),
            fo('device-events', 'lightning', 'connectivity.events', 'device-event'),
            fo('fuel-providers', 'gas-can', 'connectivity.fuel-providers', 'fuel-provider-connection'),
        ],
    },
    {
        id: 'ledger',
        label: 'ledger',
        icon: 'book-open',
        entries: [
            ledger('ledger-home', 'chart-pie-slice', 'home'),
            ledger('invoices', 'invoice', 'billing.invoices.index'),
            ledger('invoice-templates', 'file-text', 'billing.invoice-templates.index'),
            ledger('transactions', 'arrows-left-right', 'payments.transactions.index'),
            ledger('wallets', 'wallet', 'payments.wallets.index'),
            ledger('gateways', 'bank', 'payments.gateways.index'),
            ledger('accounts', 'book-open', 'accounting.accounts.index'),
            ledger('journal', 'notebook', 'accounting.journal.index'),
            ledger('general-ledger', 'scroll', 'accounting.general-ledger'),
        ],
    },
    {
        id: 'rep',
        label: 'rep',
        icon: 'chart-bar',
        entries: [
            fo('reports', 'chart-bar', 'analytics.report-centre', 'report', { permission: 'iam list report', visiblePermission: 'iam see report' }),
            fo('analytics', 'chart-line-up', 'analytics.index', 'view analytics'),
            {
                id: 'sub:rep-ledger',
                label: 'rep-ledger',
                icon: 'scales',
                gate: 'ledger',
                children: [
                    ledger('income-statement', 'trend-up', 'reports.income-statement'),
                    ledger('balance-sheet', 'scales', 'reports.balance-sheet'),
                    ledger('trial-balance', 'list-checks', 'reports.trial-balance'),
                    ledger('cash-flow', 'coins', 'reports.cash-flow'),
                    ledger('ar-aging', 'clock', 'reports.ar-aging'),
                    ledger('wallet-summary', 'wallet', 'reports.wallet-summary'),
                ],
            },
        ],
    },
    {
        id: 'settings',
        label: 'settings',
        icon: 'gear',
        entries: [
            {
                id: 'sub:set-iam',
                label: 'set-iam',
                icon: 'users',
                gate: 'iam',
                children: [
                    { id: 'users', label: 'users', icon: 'users', route: 'console.iam.users', permission: 'iam list user', visiblePermission: 'iam see user', gate: 'iam' },
                    {
                        id: 'user-groups',
                        label: 'user-groups',
                        icon: 'users-three',
                        route: 'console.iam.groups',
                        permission: 'iam list group',
                        visiblePermission: 'iam see group',
                        gate: 'iam',
                    },
                    { id: 'roles', label: 'roles', icon: 'shield-check', route: 'console.iam.roles', permission: 'iam list role', visiblePermission: 'iam see role', gate: 'iam' },
                    {
                        id: 'policies',
                        label: 'policies',
                        icon: 'shield-star',
                        route: 'console.iam.policies',
                        permission: 'iam list policy',
                        visiblePermission: 'iam see policy',
                        gate: 'iam',
                    },
                ],
            },
            {
                id: 'sub:set-org',
                label: 'set-org',
                icon: 'buildings',
                registry: 'settings',
                children: [
                    { id: 'organization', label: 'organization', icon: 'buildings', route: 'console.settings.index' },
                    { id: 'notifications', label: 'notifications', icon: 'bell', route: 'console.settings.notifications' },
                    { id: 'two-factor', label: 'two-factor', icon: 'shield-check', route: 'console.settings.two-fa' },
                    { id: 'authentication', label: 'authentication', icon: 'key', route: 'console.settings.auth' },
                ],
            },
            {
                id: 'sub:set-fleet-ops',
                label: 'set-fleet-ops',
                icon: 'truck',
                gate: 'fleet-ops',
                children: [
                    fo('fo-driver-app', 'navigation-arrow', 'settings.navigator-app', 'view navigator-settings'),
                    fo('fo-map', 'map-trifold', 'settings.map', 'view map-settings'),
                    fo('fo-routing', 'path', 'settings.routing', 'view routing-settings'),
                    fo('fo-dispatch', 'paper-plane-tilt', 'settings.dispatch', 'view routing-settings'),
                    fo('fo-orchestrator', 'tree-structure', 'settings.orchestrator', 'view routing-settings'),
                    fo('fo-scheduling', 'calendar-blank', 'settings.scheduling', 'view scheduling-settings'),
                    fo('fo-notifications', 'bell', 'settings.notifications', 'view notification-settings'),
                    fo('fo-payments', 'credit-card', 'settings.payments', 'view payments'),
                    fo('fo-tracking-page', 'magnifying-glass', 'settings.tracking-page', 'view tracking-page-settings'),
                    fo('fo-telematics', 'plug', 'settings.telematics', 'view telematics-settings'),
                    fo('fo-custom-fields', 'textbox', 'settings.custom-fields', 'custom-field'),
                    fo('fo-avatars', 'user-focus', 'settings.avatars', 'avatar'),
                ],
            },
            {
                id: 'sub:set-ledger',
                label: 'set-ledger',
                icon: 'book-open',
                gate: 'ledger',
                children: [
                    ledger('ledger-invoice-settings', 'invoice', 'settings.invoice'),
                    ledger('ledger-payment-settings', 'credit-card', 'settings.payment'),
                    ledger('ledger-accounting-settings', 'book-open', 'settings.accounting'),
                ],
            },
            {
                id: 'sub:set-dev',
                label: 'set-dev',
                icon: 'code',
                gate: 'developers',
                children: [
                    {
                        id: 'api-keys',
                        label: 'api-keys',
                        icon: 'key',
                        route: 'console.developers.api-keys',
                        permission: 'developers list api-key',
                        visiblePermission: 'developers see api-key',
                        gate: 'developers',
                    },
                    {
                        id: 'webhooks',
                        label: 'webhooks',
                        icon: 'webhooks-logo',
                        route: 'console.developers.webhooks',
                        permission: 'developers list webhook',
                        visiblePermission: 'developers see webhook',
                        gate: 'developers',
                    },
                    {
                        id: 'sockets',
                        label: 'sockets',
                        icon: 'plugs-connected',
                        route: 'console.developers.sockets',
                        permission: 'developers list socket',
                        visiblePermission: 'developers see socket',
                        gate: 'developers',
                    },
                    {
                        id: 'api-logs',
                        label: 'api-logs',
                        icon: 'list-magnifying-glass',
                        route: 'console.developers.logs',
                        permission: 'developers list log',
                        visiblePermission: 'developers see log',
                        gate: 'developers',
                    },
                    {
                        id: 'api-events',
                        label: 'api-events',
                        icon: 'pulse',
                        route: 'console.developers.events',
                        permission: 'developers list event',
                        visiblePermission: 'developers see event',
                        gate: 'developers',
                    },
                ],
            },
            {
                id: 'sub:set-ext',
                label: 'set-ext',
                icon: 'puzzle-piece',
                gate: 'registry-bridge',
                children: [
                    {
                        id: 'ext-explore',
                        label: 'ext-explore',
                        icon: 'compass',
                        route: 'console.extensions.explore',
                        permission: 'registry-bridge list extension',
                        visiblePermission: 'registry-bridge see extension',
                        gate: 'registry-bridge',
                    },
                    {
                        id: 'ext-installed',
                        label: 'ext-installed',
                        icon: 'download-simple',
                        route: 'console.extensions.installed',
                        permission: 'registry-bridge list extension',
                        visiblePermission: 'registry-bridge see extension',
                        gate: 'registry-bridge',
                    },
                    {
                        id: 'ext-purchased',
                        label: 'ext-purchased',
                        icon: 'shopping-bag',
                        route: 'console.extensions.purchased',
                        permission: 'registry-bridge list extension',
                        visiblePermission: 'registry-bridge see extension',
                        gate: 'registry-bridge',
                    },
                ],
            },
            {
                id: 'sub:set-account',
                label: 'set-account',
                icon: 'user-circle',
                children: [
                    { id: 'my-profile', label: 'my-profile', icon: 'user-circle', route: 'console.account.index' },
                    { id: 'my-security', label: 'my-security', icon: 'lock-key', route: 'console.account.auth' },
                    { id: 'my-organizations', label: 'my-organizations', icon: 'buildings', route: 'console.account.organizations' },
                ],
            },
            {
                id: 'sub:set-admin',
                label: 'set-admin',
                icon: 'toolbox',
                admin: true,
                registry: 'admin',
                children: [
                    admin('admin-overview', 'squares-four', 'index'),
                    admin('admin-organizations', 'buildings', 'organizations'),
                    admin('admin-branding', 'palette', 'branding'),
                    admin('admin-platform-token', 'key', 'platform-api-token'),
                    admin('admin-schedule-monitor', 'calendar-check', 'schedule-monitor'),
                    admin('admin-api-consumers', 'chart-bar', 'api-consumers'),
                    admin('admin-rate-limits', 'gauge', 'rate-limits'),
                    admin('admin-sms-guard', 'chat-text', 'sms-guard'),
                    admin('admin-backups', 'database', 'database-backups'),
                    admin('admin-oauth', 'sign-in', 'oauth-settings'),
                    admin('admin-oauth-apps', 'app-window', 'oauth-apps'),
                    admin('admin-2fa', 'shield-check', 'two-fa-settings'),
                    admin('admin-services', 'cloud', 'config.services'),
                    admin('admin-mail', 'envelope-simple', 'config.mail'),
                    admin('admin-filesystem', 'hard-drives', 'config.filesystem'),
                    admin('admin-queue', 'stack', 'config.queue'),
                    admin('admin-socket', 'plugs-connected', 'config.socket'),
                    admin('admin-push', 'broadcast', 'config.notification-channels'),
                ],
            },
        ],
    },
];

/** Registry routes for items other extensions register at run time (settings / admin panels). */
export const REGISTRY_ROUTES = { settings: 'console.settings.virtual', admin: 'console.admin.virtual' };

/**
 * Old menu -> new place (docs/cc-menu-redesign.md §1 asks for this list). Not placed: the IAM / Developers / Fleet-Ops
 * settings hub pages (home dashboards with only links), /fleet-ops/routes (a dead page), Storefront (hidden module),
 * AI (no pages of its own besides its admin panel), and the Fleet-Ops sidebar's operations monitor panel.
 */
export const MENU_MAPPING = {
    'header: Fleet-Ops (+ Orders, Radar, Places, Drivers, Vehicles, Trailers, Fleets, Service Rates, Devices, Reports, Orchestrator shortcuts)': 'top / ops / res / conn / rep',
    'fleet-ops sidebar: Operations': 'ops (orders, scheduler, orchestrator, order-config, service-rates) + top (live map)',
    'fleet-ops sidebar: Resources': 'res',
    'fleet-ops sidebar: Maintenance': 'maint',
    'fleet-ops sidebar: Connectivity': 'conn',
    'fleet-ops sidebar: Analytics': 'rep',
    'fleet-ops sidebar: Settings': 'settings › sub:set-fleet-ops',
    'ledger sidebar: dashboard, Billing, Payments, Accounting': 'ledger',
    'ledger sidebar: Reports': 'rep › sub:rep-ledger',
    'ledger sidebar: Settings': 'settings › sub:set-ledger',
    'iam sidebar (header IAM)': 'settings › sub:set-iam',
    'developers sidebar (header Developers)': 'settings › sub:set-dev',
    'extensions sidebar (header Extensions)': 'settings › sub:set-ext',
    'console settings sidebar (+ registered settings items)': 'settings › sub:set-org',
    'console account sidebar': 'settings › sub:set-account',
    'console admin sidebar (+ registered admin panels)': 'settings › sub:set-admin',
};
