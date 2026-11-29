<?php

/*
 |--------------------------------------------------------------------------
 | Ship Code branding defaults
 |--------------------------------------------------------------------------
 |
 | core-api merges its own config/fleetbase.php under this file (top-level keys here win), so only
 | `branding` is overridden; every other fleetbase.* setting still comes from core-api.
 |
 | These are the defaults when nothing is saved in Console > Admin > Branding (an upload there
 | still takes precedence). The files are served by the console from the Ship Code brand kit:
 |   - icon_url: square TMS app icon (header, login fallbacks)
 |   - logo_url: full TMS logo as PNG, because it is also used in e-mails, where SVG is not shown
 */

$consoleHost = rtrim((string) env('CONSOLE_HOST', ''), '/');

return [
    'branding' => [
        'logo_url' => $consoleHost . '/images/shipcode-tms-logo.png',
        'icon_url' => $consoleHost . '/images/shipcode-tms-app-icon.svg',
    ],
];
