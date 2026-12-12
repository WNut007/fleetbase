<?php

/**
 * F4 routing test organisation (docs/routing-plan.md section 7).
 *
 * Creates one tagged test company "TEST F4 Routing" with a depot in Bang Phli (Samut Prakan),
 * 8 vehicles (2 pickups, 2 four-wheel, 3 six-wheel, 1 ten-wheel) and 40 orders for tomorrow
 * (Bangkok date). Drivers and shifts are not seeded yet (plan step 4).
 *
 * Run it in a throwaway container from the API image, never in the running API:
 *   CAND_TAG=<tag> docker compose -f docker-compose.yml -f docker-compose.override.yml \
 *     -f docs/candidate/cand-api.yml run --rm --no-deps \
 *     -v "$PWD/scripts/routing:/work:ro" -v "<out dir>:/out" --entrypoint php application \
 *     /work/f4-test-org.php seed|token|settings|bulk|check|purge
 *
 * seed  : creates the company (once), its user, depot, vehicles and orders. Re-running
 *         replaces the vehicles, places and orders, keeps the company and user.
 * token : writes a new API token for the test user to /out/f4-token.txt (never printed).
 * check : counts the rows the test company owns in every table with a company_uuid column.
 * bulk  : adds 600 completed orders (last 7 days) so a PDF export runs in the background.
 * settings: saves the test company's own VROOM and Valhalla hosts (compose service names).
 * purge : deletes everything the test company owns, its user, tokens, roles and the company.
 *
 * Every record carries meta.seed = th-routing-f4; the company carries meta.test_tag = f4-routing.
 */

require '/fleetbase/api/vendor/autoload.php';
$app = require '/fleetbase/api/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use Carbon\Carbon;
use Fleetbase\FleetOps\Models\Entity;
use Fleetbase\FleetOps\Models\Order;
use Fleetbase\FleetOps\Models\Payload;
use Fleetbase\FleetOps\Models\Place;
use Fleetbase\FleetOps\Models\Vehicle;
use Fleetbase\FleetOps\Models\Waypoint;
use Fleetbase\LaravelMysqlSpatial\Types\Point;
use Fleetbase\Models\Company;
use Fleetbase\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

const SEED      = 'th-routing-f4';
const TAG       = 'f4-routing';
const COMPANY   = 'TEST F4 Routing';
const EMAIL     = 'f4-routing-test@example.invalid';
const TZ        = 'Asia/Bangkok';

$mode = $argv[1] ?? 'check';

function findCompany(): ?Company
{
    return Company::where('name', COMPANY)->where('meta->test_tag', TAG)->first();
}

function meta(string $id, array $extra = []): array
{
    return array_merge(['seed' => SEED, 'seed_id' => $id], $extra);
}

function companyTables(): array
{
    return collect(DB::select("select table_name t from information_schema.columns where table_schema = database() and column_name = 'company_uuid'"))
        ->pluck('t')->unique()->sort()->values()->all();
}

function check(Company $company): array
{
    $counts = [];
    foreach (companyTables() as $table) {
        $n = DB::table($table)->where('company_uuid', $company->uuid)->count();
        if ($n > 0) {
            $counts[$table] = $n;
        }
    }

    return $counts;
}

/** Local Bangkok time on the plan day, stored as UTC (the app time zone). */
function at(Carbon $day, string $hhmm): Carbon
{
    [$h, $m] = array_map('intval', explode(':', $hhmm));

    return $day->copy()->setTime($h, $m)->utc();
}

if ($mode === 'check') {
    $company = findCompany();
    if (!$company) {
        echo "no test company\n";
        exit(0);
    }
    echo 'company ' . $company->public_id . "\n";
    foreach (check($company) as $table => $n) {
        echo "  $table: $n\n";
    }
    $user = User::where('email', EMAIL)->first();
    echo 'user: ' . ($user ? $user->public_id . ', tokens ' . $user->tokens()->count() : 'none') . "\n";
    exit(0);
}

if ($mode === 'token') {
    $user = User::where('email', EMAIL)->first();
    if (!$user) {
        fwrite(STDERR, "no test user, run seed first\n");
        exit(1);
    }
    $user->tokens()->where('name', 'f4-routing-test')->delete();
    file_put_contents('/out/f4-token.txt', $user->createToken('f4-routing-test')->plainTextToken);
    echo "token written to /out/f4-token.txt\n";
    exit(0);
}

if ($mode === 'bulk') {
    // 600 completed orders over the last 7 days, for background report exports (a PDF of more
    // than 500 rows is queued). Completed orders are never picked up by the Orchestrator.
    $company = findCompany();
    if (!$company) {
        fwrite(STDERR, "no test company, run seed first\n");
        exit(1);
    }
    DB::table('orders')->where('company_uuid', $company->uuid)->where('internal_id', 'like', 'F4-BULK-%')->delete();
    $rows = [];
    for ($i = 1; $i <= 600; $i++) {
        $when   = Carbon::now()->subMinutes($i * 16);
        $rows[] = [
            'uuid'               => (string) Str::uuid(),
            'public_id'          => 'order_' . Str::lower(Str::random(10)),
            'company_uuid'       => $company->uuid,
            'internal_id'        => 'F4-BULK-' . $i,
            'status'             => 'completed',
            'type'               => 'transport',
            'notes'              => 'TEST F4 bulk (report export)',
            'scheduled_at'       => $when,
            'dispatched'         => 1,
            'adhoc'              => 0,
            'started'            => 1,
            'is_route_optimized' => 0,
            'meta'               => json_encode(meta('bulk_' . $i)),
            'created_at'         => $when,
            'updated_at'         => $when,
        ];
    }
    foreach (array_chunk($rows, 200) as $chunk) {
        DB::table('orders')->insert($chunk);
    }
    echo "inserted 600 completed orders\n";
    exit(0);
}

if ($mode === 'settings') {
    $company = findCompany();
    if (!$company) {
        fwrite(STDERR, "no test company, run seed first\n");
        exit(1);
    }
    // Organisation-level hosts: used only by an API with VROOM_ALLOW_PRIVATE_HOSTS / VALHALLA_ALLOW_PRIVATE_HOSTS on
    // (the candidate). Any other API ignores them and keeps the system settings.
    \Fleetbase\Models\Setting::configure('company.' . $company->uuid . '.vroom', ['api_host' => 'http://vroom:3000', 'endpoint_mode' => 'binary']);
    \Fleetbase\Models\Setting::configure('company.' . $company->uuid . '.valhalla', ['api_host' => 'http://valhalla:8002']);
    // The company depot (routing-plan 9.1 decision 2) and VROOM as the engine. Driving limits stay at the
    // decided defaults (8 h a day, 30 min rest after 4 h).
    $depot = \Fleetbase\FleetOps\Models\Place::where('company_uuid', $company->uuid)->where('meta->seed_id', 'place_depot')->first();
    \Fleetbase\Models\Setting::configure('company.' . $company->uuid . '.fleet-ops.allocation-settings', [
        'allocation_engine' => 'vroom',
        'depot_place_uuid'  => $depot?->uuid,
    ]);
    echo "saved vroom + valhalla hosts, engine vroom, depot " . ($depot?->public_id ?? 'NOT FOUND') . " for " . $company->public_id . "\n";
    exit(0);
}

if ($mode === 'purge') {
    $company = findCompany();
    $user    = User::where('email', EMAIL)->first();
    DB::transaction(function () use ($company, $user) {
        // Roles sit on the user and on its company membership rows (model_uuid).
        $memberUuids = $user ? DB::table('company_users')->where('user_uuid', $user->uuid)->pluck('uuid')->all() : [];
        if ($memberUuids) {
            DB::table('model_has_roles')->whereIn('model_uuid', $memberUuids)->delete();
        }
        if ($company) {
            foreach (companyTables() as $table) {
                if ($table === 'users') {
                    continue;
                }
                $n = DB::table($table)->where('company_uuid', $company->uuid)->delete();
                if ($n) {
                    echo "  deleted $table: $n\n";
                }
            }
        }
        if ($user) {
            $user->tokens()->delete();
            DB::table('model_has_roles')->where('model_uuid', $user->uuid)->delete();
            DB::table('company_users')->where('user_uuid', $user->uuid)->delete();
            DB::table('users')->where('uuid', $user->uuid)->delete();
            echo "  deleted user\n";
        }
        if ($company) {
            $n = DB::table('settings')->where('key', 'like', 'company.' . $company->uuid . '.%')->delete();
            echo "  deleted settings: $n\n";
        }
        if ($company) {
            DB::table('companies')->where('uuid', $company->uuid)->delete();
            echo "  deleted company\n";
        }
    });
    echo "purged\n";
    exit(0);
}

if ($mode !== 'seed') {
    fwrite(STDERR, "mode must be seed, token, settings, bulk, check or purge\n");
    exit(1);
}

// ── Company and user ─────────────────────────────────────────────────────────
$company = findCompany();
if (!$company) {
    $company = Company::create([
        'name'                    => COMPANY,
        'timezone'                => TZ,
        'country'                 => 'TH',
        'currency'                => 'THB',
        'status'                  => 'active',
        'onboarding_completed_at' => now(),
        'meta'                    => ['test_tag' => TAG, 'note' => 'F4 routing test data. Remove with scripts/routing/f4-test-org.php purge.'],
    ]);
    echo 'created company ' . $company->public_id . "\n";
}

$user = User::where('email', EMAIL)->first();
if (!$user) {
    $user = User::create([
        'name'         => 'F4 Routing Test',
        'email'        => EMAIL,
        'username'     => 'f4_routing_test_' . Str::lower(Str::random(4)),
        'company_uuid' => $company->uuid,
        'timezone'     => TZ,
        'status'       => 'active',
        'meta'         => ['test_tag' => TAG],
    ]);
    $user->setUserType('user');
    $company->setOwner($user, true)->save();
    $user->assignCompany($company, 'Administrator');
    $user->assignSingleRole('Administrator');
    echo 'created user ' . $user->public_id . " (no password; API token only)\n";
}

session(['company' => $company->uuid, 'user' => $user->uuid]);

// ── Places ───────────────────────────────────────────────────────────────────
$placeDefs = [
    'depot'      => ['คลังทดสอบ บางพลี', 'Bang Phli', 13.6100, 100.7300],
    'siam'       => ['สยาม', 'Bangkok', 13.7466, 100.5347],
    'silom'      => ['สีลม', 'Bangkok', 13.7286, 100.5340],
    'chatuchak'  => ['จตุจักร', 'Bangkok', 13.7999, 100.5537],
    'bangna'     => ['บางนา', 'Bangkok', 13.6680, 100.6050],
    'latphrao'   => ['ลาดพร้าว', 'Bangkok', 13.8160, 100.5930],
    'minburi'    => ['มีนบุรี', 'Bangkok', 13.8130, 100.7280],
    'bangkapi'   => ['บางกะปิ', 'Bangkok', 13.7650, 100.6470],
    'wongwian'   => ['วงเวียนใหญ่', 'Bangkok', 13.7230, 100.4860],
    'bangkhae'   => ['บางแค', 'Bangkok', 13.7130, 100.4060],
    'donmueang'  => ['ดอนเมือง', 'Bangkok', 13.9126, 100.6068],
    'rangsit'    => ['รังสิต', 'Pathum Thani', 13.9860, 100.6180],
    'nonthaburi' => ['นนทบุรี', 'Nonthaburi', 13.8590, 100.5210],
    'pakkret'    => ['ปากเกร็ด', 'Nonthaburi', 13.9130, 100.4980],
    'bangbuathong' => ['บางบัวทอง', 'Nonthaburi', 13.9100, 100.4250],
    'samutprakan' => ['เมืองสมุทรปราการ', 'Samut Prakan', 13.5991, 100.5998],
    'bangphli'   => ['บางพลีใหญ่', 'Samut Prakan', 13.6060, 100.7060],
    'latkrabang' => ['ลาดกระบัง', 'Bangkok', 13.7230, 100.7590],
    'suvarnabhumi' => ['สุวรรณภูมิ', 'Samut Prakan', 13.6900, 100.7500],
    'phrapradaeng' => ['พระประแดง', 'Samut Prakan', 13.6590, 100.5330],
    'rama9'      => ['พระราม 9', 'Bangkok', 13.7570, 100.5650],
    'ekkamai'    => ['เอกมัย', 'Bangkok', 13.7200, 100.5850],
    'onnut'      => ['อ่อนนุช', 'Bangkok', 13.7050, 100.6010],
    'bangsue'    => ['บางซื่อ', 'Bangkok', 13.8030, 100.5370],
    'talingchan' => ['ตลิ่งชัน', 'Bangkok', 13.7836, 100.4660],
    'mahachai'   => ['มหาชัย', 'Samut Sakhon', 13.5470, 100.2740],
    'bangbo'     => ['บางบ่อ', 'Samut Prakan', 13.5840, 100.8480],
    'chachoengsao' => ['ฉะเชิงเทรา', 'Chachoengsao', 13.6900, 101.0700],
    'pathumthani' => ['เมืองปทุมธานี', 'Pathum Thani', 14.0200, 100.5250],
    'nakhonpathom' => ['นครปฐม', 'Nakhon Pathom', 13.8199, 100.0622],
    'ayutthaya'  => ['อยุธยา', 'Ayutthaya', 14.3532, 100.5689],
    'rayong'     => ['ระยอง', 'Rayong', 12.6814, 101.2816],
    'korat'      => ['นครราชสีมา', 'Nakhon Ratchasima', 14.9799, 102.0977],
    'chiangmai'  => ['เชียงใหม่', 'Chiang Mai', 18.7883, 98.9853],
];

// ── Vehicles: [id, name, type, wheels, kg, m3, height cm, width cm, length cm, gvwr kg] ──
$vehicleDefs = [
    ['pickup_1', 'ทดสอบ กระบะ 1', 'pickup', 4, 1000, 3, 180, 180, 530, 2800],
    ['pickup_2', 'ทดสอบ กระบะ 2', 'pickup', 4, 1000, 3, 180, 180, 530, 2800],
    ['w4_1', 'ทดสอบ 4 ล้อ 1', 'truck', 4, 2000, 10, 250, 200, 600, 5000],
    ['w4_2', 'ทดสอบ 4 ล้อ 2', 'truck', 4, 2000, 10, 250, 200, 600, 5000],
    ['w6_1', 'ทดสอบ 6 ล้อ 1', 'truck', 6, 5500, 28, 330, 240, 850, 11000],
    ['w6_2', 'ทดสอบ 6 ล้อ 2', 'truck', 6, 5500, 28, 330, 240, 850, 11000],
    ['w6_3', 'ทดสอบ 6 ล้อ 3', 'truck', 6, 5500, 28, 330, 240, 850, 11000],
    ['w10_1', 'ทดสอบ 10 ล้อ 1', 'truck', 10, 13000, 45, 380, 250, 1100, 25000],
];

$day = Carbon::now(TZ)->addDay()->startOfDay();

// ── Orders ───────────────────────────────────────────────────────────────────
// [id, group, drops (place keys, last = dropoff), kg, window [from, to] local, extra]
$orderDefs = [];
$simple    = ['siam', 'silom', 'chatuchak', 'bangna', 'latphrao', 'minburi', 'bangkapi', 'wongwian', 'bangkhae', 'donmueang', 'rangsit', 'nonthaburi', 'pakkret', 'bangbuathong', 'samutprakan', 'bangphli'];
foreach ($simple as $i => $p) {
    $orderDefs[] = ['simple_' . ($i + 1), 'simple', [$p], 80 + ($i * 37) % 520, ['08:00', '17:00']];
}
$multi = [
    ['latkrabang', 'suvarnabhumi', 'bangbo'],
    ['rama9', 'ekkamai', 'onnut', 'bangna'],
    ['bangsue', 'chatuchak', 'latphrao', 'bangkapi', 'minburi'],
    ['talingchan', 'bangkhae', 'wongwian', 'phrapradaeng', 'samutprakan', 'bangphli'],
    ['nonthaburi', 'pakkret', 'bangbuathong'],
    ['donmueang', 'rangsit', 'pathumthani', 'ayutthaya'],
    ['mahachai', 'nakhonpathom', 'talingchan'],
    ['siam', 'silom', 'rama9', 'ekkamai', 'onnut'],
    ['chachoengsao', 'bangbo', 'suvarnabhumi'],
    ['phrapradaeng', 'wongwian', 'silom', 'siam', 'bangsue', 'chatuchak'],
];
foreach ($multi as $i => $drops) {
    $orderDefs[] = ['multi_' . ($i + 1), 'multi_drop', $drops, 300 + $i * 120, ['08:00', '18:00']];
}
$tight = [['rama9', '09:00', '11:00'], ['ekkamai', '10:00', '12:00'], ['onnut', '13:00', '15:00'], ['bangsue', '14:00', '16:00'], ['talingchan', '15:00', '17:00']];
foreach ($tight as $i => [$p, $from, $to]) {
    $orderDefs[] = ['tight_' . ($i + 1), 'tight_window', [$p], 150 + $i * 50, [$from, $to]];
}
$orderDefs[] = ['heavy_1', 'heavy', ['latkrabang'], 4000, ['08:00', '17:00']];
$orderDefs[] = ['heavy_2', 'heavy', ['nonthaburi'], 9000, ['08:00', '17:00']];
$orderDefs[] = ['bulky_1', 'heavy', ['bangkapi'], 2000, ['08:00', '17:00'], ['bulky' => true]];
$orderDefs[] = ['long_rayong', 'long_distance', ['rayong'], 1500, ['06:00', '22:00']];
$orderDefs[] = ['long_korat', 'long_distance', ['korat'], 1500, ['06:00', '22:00']];
$orderDefs[] = ['long_chiangmai', 'long_distance', ['chiangmai'], 1500, ['06:00', '22:00']];
$orderDefs[] = ['fail_no_coords', 'must_fail', ['siam'], 100, ['08:00', '17:00'], ['dangling_waypoint' => true]];
$orderDefs[] = ['fail_too_heavy', 'must_fail', ['bangna'], 20000, ['08:00', '17:00']];
$orderDefs[] = ['fail_skill', 'must_fail', ['silom'], 100, ['08:00', '17:00'], ['skills' => ['hazmat']]];

DB::transaction(function () use ($company, $placeDefs, $vehicleDefs, $orderDefs, $day) {
    // Replace earlier seed rows of this company (orders and their payload rows first).
    $payloadUuids = DB::table('payloads')->where('company_uuid', $company->uuid)->pluck('uuid');
    DB::table('entities')->whereIn('payload_uuid', $payloadUuids)->delete();
    DB::table('waypoints')->whereIn('payload_uuid', $payloadUuids)->delete();
    DB::table('orders')->where('company_uuid', $company->uuid)->delete();
    DB::table('tracking_statuses')->where('company_uuid', $company->uuid)->delete();
    DB::table('tracking_numbers')->where('company_uuid', $company->uuid)->delete();
    DB::table('payloads')->where('company_uuid', $company->uuid)->delete();
    DB::table('vehicles')->where('company_uuid', $company->uuid)->delete();
    DB::table('places')->where('company_uuid', $company->uuid)->delete();

    $places = [];
    foreach ($placeDefs as $key => [$name, $city, $lat, $lng]) {
        $place = new Place();
        $place->forceFill([
            'uuid'         => (string) Str::uuid(),
            'company_uuid' => $company->uuid,
            'name'         => 'TEST ' . $name,
            'city'         => $city,
            'country'      => 'TH',
            'location'     => new Point($lat, $lng),
            'meta'         => meta('place_' . $key),
        ])->save();
        $places[$key] = $place;
    }
    $depot = $places['depot'];

    // A stop whose place was deleted: the planner sees no place for it (must-fail order).
    $gone = new Place();
    $gone->forceFill([
        'uuid'         => (string) Str::uuid(),
        'company_uuid' => $company->uuid,
        'name'         => 'TEST deleted place',
        'country'      => 'TH',
        'location'     => new Point(13.75, 100.5),
        'meta'         => meta('place_deleted'),
    ])->save();
    $gone->delete();

    foreach ($vehicleDefs as [$id, $name, $type, $wheels, $kg, $m3, $h, $w, $l, $gvwr]) {
        $vehicle = new Vehicle();
        $vehicle->forceFill([
            'uuid'                     => (string) Str::uuid(),
            'company_uuid'             => $company->uuid,
            'name'                     => $name,
            'internal_id'              => 'F4-' . strtoupper($id),
            'make'                     => 'Isuzu',
            'model'                    => 'TEST',
            'year'                     => '2024',
            'type'                     => $type,
            'status'                   => 'available',
            'online'                   => true,
            'location'                 => new Point($depot->location->getLat(), $depot->location->getLng()),
            'skills'                   => [],
            'payload_capacity'         => $kg,
            'payload_capacity_volume'  => $m3,
            'payload_capacity_pallets' => 0,
            'payload_capacity_parcels' => 100,
            'height'                   => $h,
            'width'                    => $w,
            'length'                   => $l,
            'gvwr'                     => $gvwr,
            'max_tasks'                => 20,
            'return_to_depot'          => true,
            'meta'                     => meta('vehicle_' . $id, ['wheels' => $wheels]),
        ])->save();
    }

    $n = 0;
    foreach ($orderDefs as $def) {
        [$id, $group, $drops, $kg, [$from, $to]] = $def;
        $extra = $def[5] ?? [];

        $payload = new Payload();
        $payload->forceFill([
            'uuid'         => (string) Str::uuid(),
            'company_uuid' => $company->uuid,
            'pickup_uuid'  => $depot->uuid,
            'dropoff_uuid' => $places[end($drops)]->uuid,
            'type'         => 'transport',
            'meta'         => meta('payload_' . $id),
        ])->save();

        $middle = array_slice($drops, 0, -1);
        if (!empty($extra['dangling_waypoint'])) {
            $middle = ['__missing__'];
        }
        foreach ($middle as $i => $key) {
            $waypoint = new Waypoint();
            $waypoint->forceFill([
                'uuid'         => (string) Str::uuid(),
                '_import_id'   => SEED . ':' . $id . ':' . ($i + 1),
                'company_uuid' => $company->uuid,
                'payload_uuid' => $payload->uuid,
                'place_uuid'   => $key === '__missing__' ? $gone->uuid : $places[$key]->uuid,
                'type'         => 'dropoff',
                'order'        => $i + 1,
                'service_time' => 600,
            ]);
            Waypoint::withoutEvents(fn () => $waypoint->save());
        }

        // Items: one line per drop, weight split evenly; the bulky order is one 30 m³ crate.
        $lines = max(1, count($drops));
        for ($i = 0; $i < $lines; $i++) {
            $bulky  = !empty($extra['bulky']);
            $entity = new Entity();
            $entity->forceFill([
                'uuid'            => (string) Str::uuid(),
                'company_uuid'    => $company->uuid,
                'payload_uuid'    => $payload->uuid,
                'name'            => $bulky ? 'ลังใหญ่ทดสอบ' : 'สินค้าทดสอบ ' . ($i + 1),
                'type'            => $bulky ? 'freight' : 'parcel',
                'weight'          => round($kg / $lines, 1),
                'weight_unit'     => 'kg',
                'length'          => $bulky ? 600 : 60,
                'width'           => $bulky ? 250 : 40,
                'height'          => $bulky ? 200 : 40,
                'dimensions_unit' => 'cm',
                'meta'            => meta('entity_' . $id . '_' . ($i + 1)),
            ]);
            Entity::withoutEvents(fn () => $entity->save());
        }

        $order = new Order();
        $order->forceFill([
            'uuid'                  => (string) Str::uuid(),
            'internal_id'           => 'F4-' . strtoupper($id),
            'company_uuid'          => $company->uuid,
            'payload_uuid'          => $payload->uuid,
            'status'                => 'created',
            'type'                  => 'transport',
            'notes'                 => 'TEST F4 ' . $group,
            'scheduled_at'          => at($day, $from),
            'time_window_start'     => at($day, $from),
            'time_window_end'       => at($day, $to),
            'orchestrator_priority' => 50,
            'required_skills'       => $extra['skills'] ?? [],
            'meta'                  => meta($id, ['group' => $group, 'service_time_seconds' => 600]),
        ])->save();
        $n++;
    }

    echo 'seeded ' . count($places) . ' places, ' . count($vehicleDefs) . " vehicles, $n orders for " . $day->toDateString() . " (Bangkok)\n";
});
