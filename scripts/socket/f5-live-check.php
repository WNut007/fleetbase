<?php

/**
 * F5 live tracking check (docs/socket-findings.md section 7): two throwaway drivers in the
 * F4 test organisation ("TEST F4 Routing", scripts/routing/f4-test-org.php seed first).
 *
 * Run it in a throwaway container from the API image, never in the running API:
 *   CAND_TAG=<tag> docker compose -f docker-compose.yml -f docker-compose.override.yml \
 *     -f docs/candidate/cand-api.yml run --rm --no-deps \
 *     -v "$PWD/scripts/socket:/work:ro" -v "<out dir>:/out" --entrypoint php application \
 *     /work/f5-live-check.php setup|tokens|check|purge
 *
 * setup : creates drivers A and B (each with its own user, on two of the test org's vehicles),
 *         online, placed at the depot. Re-running keeps them.
 * tokens: writes /out/f5-tokens.json (never printed): a 2-hour driver-app token for A and B and
 *         a console token for the test org's user, plus the public ids the probe needs.
 * check : counts what the drivers own (positions, tokens).
 * purge : deletes both drivers, their users, tokens and positions. Vehicles are only unassigned.
 *
 * Every record carries meta.seed = th-socket-f5.
 */

require '/fleetbase/api/vendor/autoload.php';
$app = require '/fleetbase/api/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use Fleetbase\FleetOps\Models\Driver;
use Fleetbase\FleetOps\Models\Position;
use Fleetbase\FleetOps\Models\Vehicle;
use Fleetbase\FleetOps\Support\DriverAppToken;
use Fleetbase\LaravelMysqlSpatial\Types\Point;
use Fleetbase\Models\Company;
use Fleetbase\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

const SEED    = 'th-socket-f5';
const COMPANY = 'TEST F4 Routing';
const TAG     = 'f4-routing';
const DRIVERS = [
    'A' => ['name' => 'ทดสอบ F5 คนขับ A', 'email' => 'f5-driver-a@example.invalid'],
    'B' => ['name' => 'ทดสอบ F5 คนขับ B', 'email' => 'f5-driver-b@example.invalid'],
];

$mode    = $argv[1] ?? 'check';
$company = Company::where('name', COMPANY)->where('meta->test_tag', TAG)->first();
if (!$company) {
    fwrite(STDERR, "test company not found: run scripts/routing/f4-test-org.php seed first\n");
    exit(1);
}

function seededUsers(Company $company)
{
    return User::where('company_uuid', $company->uuid)->where('meta->seed', SEED)->get();
}

function seededDrivers(Company $company)
{
    return Driver::where('company_uuid', $company->uuid)->where('meta->seed', SEED)->get();
}

if ($mode === 'setup') {
    $vehicles = Vehicle::where('company_uuid', $company->uuid)->orderBy('id')->limit(2)->get();
    if ($vehicles->count() < 2) {
        fwrite(STDERR, "need 2 vehicles in the test company\n");
        exit(1);
    }
    $depot = new Point(13.6045, 100.7062); // Bang Phli, near the F4 depot

    DB::transaction(function () use ($company, $vehicles, $depot) {
        $i = 0;
        foreach (DRIVERS as $key => $def) {
            $user = User::where('email', $def['email'])->first();
            if (!$user) {
                $user = new User();
                $user->forceFill([
                    'uuid'         => (string) Str::uuid(),
                    'company_uuid' => $company->uuid,
                    'name'         => $def['name'],
                    'email'        => $def['email'],
                    'type'         => 'driver',
                    'status'       => 'active',
                    'meta'         => ['seed' => SEED, 'seed_id' => $key],
                ])->save();
            }
            $driver = Driver::where('user_uuid', $user->uuid)->where('company_uuid', $company->uuid)->first();
            if (!$driver) {
                $driver = Driver::create([
                    'user_uuid'    => $user->uuid,
                    'company_uuid' => $company->uuid,
                    'vehicle_uuid' => $vehicles[$i]->uuid,
                    'location'     => $depot,
                    'online'       => 1,
                    'status'       => 'active',
                    'meta'         => ['seed' => SEED, 'seed_id' => $key],
                ]);
            }
            $i++;
            echo "driver {$key}: {$driver->public_id} vehicle " . ($driver->vehicle?->public_id ?? '-') . "\n";
        }
    });
    exit(0);
}

if ($mode === 'tokens') {
    $out = ['company' => $company->public_id, 'drivers' => []];
    foreach (seededDrivers($company) as $driver) {
        $user = User::where('uuid', $driver->user_uuid)->first();
        $key  = $driver->meta['seed_id'] ?? '?';
        // Replace this script's earlier tokens for the driver
        $user->tokens()->where('name', DriverAppToken::nameFor($driver->uuid))->delete();
        $token = $user->createToken(DriverAppToken::nameFor($driver->uuid), [DriverAppToken::ABILITY], now()->addHours(2));
        $out['drivers'][$key] = [
            'driver'  => $driver->public_id,
            'uuid'    => $driver->uuid,
            'user'    => $user->public_id,
            'vehicle' => $driver->vehicle?->public_id,
            'vehicle_uuid' => $driver->vehicle_uuid,
            'token'   => $token->plainTextToken,
        ];
    }
    $consoleUser = User::where('company_uuid', $company->uuid)->where('email', 'f4-routing-test@example.invalid')->first();
    if ($consoleUser) {
        $consoleUser->tokens()->where('name', 'f5-console')->delete();
        $out['console'] = ['user' => $consoleUser->public_id, 'token' => $consoleUser->createToken('f5-console')->plainTextToken];
    }
    file_put_contents('/out/f5-tokens.json', json_encode($out, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    echo 'tokens written for ' . count($out['drivers']) . ' drivers' . (isset($out['console']) ? ' + console' : '') . "\n";
    exit(0);
}

if ($mode === 'check' || $mode === 'purge') {
    $drivers = seededDrivers($company);
    $users   = seededUsers($company);
    $counts  = [
        'drivers'   => $drivers->count(),
        'users'     => $users->count(),
        'positions' => Position::whereIn('subject_uuid', $drivers->pluck('uuid'))->count(),
        'tokens'    => DB::table('personal_access_tokens')->where('tokenable_type', User::class)->whereIn('tokenable_id', $users->pluck('uuid'))->count(),
    ];
    echo json_encode($counts) . "\n";
    if ($mode === 'purge') {
        DB::transaction(function () use ($drivers, $users, $company) {
            Position::whereIn('subject_uuid', $drivers->pluck('uuid'))->forceDelete();
            DB::table('personal_access_tokens')->where('tokenable_type', User::class)->whereIn('tokenable_id', $users->pluck('uuid'))->delete();
            foreach ($drivers as $d) {
                $d->forceDelete();
            }
            foreach ($users as $u) {
                DB::table('company_users')->where('user_uuid', $u->uuid)->delete();
                $u->forceDelete();
            }
            $console = User::where('company_uuid', $company->uuid)->where('email', 'f4-routing-test@example.invalid')->first();
            $console?->tokens()->where('name', 'f5-console')->delete();
        });
        echo "purged\n";
    }
    exit(0);
}

fwrite(STDERR, "unknown mode {$mode}\n");
exit(1);
