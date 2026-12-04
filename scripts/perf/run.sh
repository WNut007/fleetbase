#!/bin/sh
# Live map <-> table performance check in headless Chrome, in a throwaway container.
# Usage (from the fleetbase repo root): sh scripts/perf/run.sh [out-dir] [switches]
# Needs the stack up on localhost:4200/8000 and a credential file "email password"
# (default C:/dev/navigator-apk/test-perf-admin.txt, override with PERF_CRED).
# CONSOLE_PORT=4201 measures a test console on host port 4201 under the localhost:4200 origin.
# Heap snapshots: PERF_SCRIPT=heap-switch.mjs PERF_ANALYZE=heap-diff.mjs sh scripts/perf/run.sh <out> 3
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/out/$(date +%Y%m%d-%H%M%S)}
mkdir -p "$OUT"
CRED=${PERF_CRED:-C:/dev/navigator-apk/test-perf-admin.txt}
w() { command -v cygpath >/dev/null && cygpath -w "$1" || echo "$1"; }
docker image inspect fleetbase-perf:local >/dev/null 2>&1 || docker build -q -t fleetbase-perf:local "$(w "$HERE")"
MSYS_NO_PATHCONV=1 docker run --rm -t   -v "$(w "$HERE"):/perf:ro" -v "$(w "$OUT"):/out" -v "$CRED:/cred:ro"   -e SWITCHES="${2:-10}" -e CONSOLE_PORT="${CONSOLE_PORT:-4200}" -e API_PORT="${API_PORT:-}" -e PRERENDER="${PRERENDER:-}" -e BOARD="${BOARD:-}" -e THAI_BOOT="${THAI_BOOT:-}" -e THEMES="${THEMES:-}" -e AUTH_LOCALE="${AUTH_LOCALE:-}" -e UI_LOCALE="${UI_LOCALE:-th-th}" -e UI_BASE="${UI_BASE:-}" -e PROBE_CSS="${PROBE_CSS:-}" -e ONLY="${ONLY:-}" -e LIMIT="${LIMIT:-}" -e FORMS="${FORMS:-}" -e API_BASE="${API_BASE:-}" -e TRACE_SWITCH="${TRACE_SWITCH:-2}" fleetbase-perf:local sh -c "node /perf/${PERF_SCRIPT:-trace-switch.mjs} && node --max-old-space-size=14000 /perf/${PERF_ANALYZE:-analyze.mjs} /out"
echo "Traces and summary in $OUT"
