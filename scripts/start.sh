#!/usr/bin/env bash
# start.sh
# Description: Start the machinenstuermer Vite dev server on the reserved port and open it in the browser.
#
# Script:     scripts/start.sh
# Purpose:    Zero-config local entry point for the dev server. Binds
#             127.0.0.1:5197 (reserved in ~/devel/port-map/ports-private.yaml)
#             and opens the URL it actually bound. For the production bundle
#             use ./scripts/preview.sh (builds dist/ first, then serves it).
# Created:    2026-12-24
# Updated:    2026-12-24
# Usage:      ./scripts/start.sh [-h|--help] [-p|--port PORT] [--strict-port]
#             [--no-open] [--force] [--no-color]
# Notes:      Port defaults to 5197 (env: PORT or --port). If it is taken by
#             another process the script moves to the next free port (unless
#             --strict-port) and opens the URL it actually bound, so the
#             browser never lands on a stray server. Vite allows only one dev
#             server per project: when one is already running this script
#             reuses it; --force starts another one.
#
# Exit codes:
#   0    the dev server was stopped normally (or an existing one was reused)
#   1    general failure (missing toolchain, no free port, server died)
#   2    misuse (unknown option, invalid port)
#   130  interrupted (Ctrl-C)

# -e: exit immediately on error
# -u: treat unset variables as an error
# -o pipefail: fail the pipeline on any stage
set -euo pipefail

readonly SCRIPT_NAME="start.sh"
readonly DEFAULT_PORT=5197
# How many ports above the requested one to probe before giving up.
readonly PORT_SCAN_LIMIT=20
readonly BIND_HOST="127.0.0.1"
readonly ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
# Vite writes one JSON record per running command here (config.cacheDir).
readonly LOCK_DIR="$ROOT/node_modules/.vite/lock"

# -- output helpers

# Color is structural only (status markers) and never reaches a pipe.
setup_colors() {
    local use_color=0
    if [[ -t 1 && -t 2 && -z "${NO_COLOR:-}" && "${TERM:-dumb}" != "dumb" ]]; then
        use_color=1
    fi
    if (( use_color )); then
        readonly C_ACCENT=$'\033[36m' C_WARN=$'\033[33m' C_ERR=$'\033[31m' C_OFF=$'\033[0m'
    else
        readonly C_ACCENT="" C_WARN="" C_ERR="" C_OFF=""
    fi
}

# info MESSAGE: print a status line to stderr, keeping URLs on stdout.
info() { printf '%s==>%s %s\n' "$C_ACCENT" "$C_OFF" "$*" >&2; }

# warn MESSAGE: print a non-fatal warning to stderr.
warn() { printf '%s[!]%s %s\n' "$C_WARN" "$C_OFF" "$*" >&2; }

# die CODE MESSAGE: print an error to stderr and exit with CODE.
die() {
    local code="$1"; shift
    printf '%s[x]%s %s\n' "$C_ERR" "$C_OFF" "$*" >&2
    exit "$code"
}

print_help() {
    cat <<EOF
Usage: $SCRIPT_NAME [OPTIONS]

Start the machinenstuermer Vite dev server and open it in a browser.

Options:
  -p, --port PORT   Port to listen on (default: $DEFAULT_PORT, env: PORT)
  --strict-port     Fail if the port is taken instead of using the next free one
  --no-open         Do not attempt to open a browser
  --force           Start a new server even if one is already running for this
                    project (passes --bypass-lock to Vite)
  --no-color        Disable ANSI colour (also honoured: NO_COLOR)
  -h, --help        Show this help and exit

Examples:
  $SCRIPT_NAME
  $SCRIPT_NAME --port 5200
  PORT=5200 $SCRIPT_NAME --no-open
  $SCRIPT_NAME --strict-port   # for scripts/CI: never pick another port

Production (builds dist/ first, then serves it on http://127.0.0.1:4173/):
  ./scripts/preview.sh
EOF
}

# -- port helpers

# port_in_use PORT: succeeds when something accepts connections on the port.
port_in_use() {
    local port="$1"
    (exec 3<>"/dev/tcp/$BIND_HOST/$port") 2>/dev/null
}

# port_owner PORT: best-effort "who holds this port" for the warning message.
port_owner() {
    local port="$1" line=""
    line="$(ss -ltnpH "sport = :$port" 2>/dev/null | head -n1)" || true
    case "$line" in
        *users:*) printf '%s' "${line##*users:}" ;;
        *) printf 'unknown process' ;;
    esac
}

# wait_for_port PORT: block until the dev server accepts connections.
wait_for_port() {
    local port="$1" attempt
    for (( attempt = 0; attempt < 80; attempt++ )); do
        port_in_use "$port" && return 0
        sleep 0.25
    done
    return 1
}

# running_dev_url: print the URL of a live Vite dev server for this project.
# Reads Vite's own command-lock records and verifies each PID is still alive.
running_dev_url() {
    [[ -d "$LOCK_DIR" ]] || return 1
    node -e '
const fs = require("fs"), path = require("path");
const dir = process.argv[1];
for (const file of fs.readdirSync(dir)) {
  if (!file.endsWith(".json")) continue;
  try {
    const record = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    if (record.command !== "dev" || !record.pid) continue;
    try { process.kill(record.pid, 0); } catch { continue; }
    const urls = record.urls || {};
    const url = (urls.local || [])[0] || (urls.network || [])[0];
    if (url) { console.log(url); process.exit(0); }
  } catch { /* ignore unreadable or partial records */ }
}
process.exit(1);
' "$LOCK_DIR"
}

# open_url TARGET: hand the URL to the first available browser opener.
# Best-effort; a missing or slow browser never fails the server run.
open_url() {
    local target="$1" opener
    for opener in xdg-open open sensible-browser; do
        if command -v "$opener" >/dev/null 2>&1; then
            "$opener" "$target" >/dev/null 2>&1 && return 0
        fi
    done
    return 1
}

# -- defaults
PORT="${PORT:-$DEFAULT_PORT}"
OPEN_BROWSER="${OPEN_BROWSER:-1}"
STRICT_PORT=0
FORCE=0

# -- parse arguments
while (( $# > 0 )); do
    case "$1" in
        -p|--port)
            if (( $# < 2 )); then
                setup_colors
                die 2 "--port requires a value"
            fi
            PORT="$2"
            shift 2
            ;;
        --no-open)     OPEN_BROWSER=0; shift ;;
        --force)       FORCE=1; shift ;;
        --no-color)    NO_COLOR=1; shift ;;
        --strict-port) STRICT_PORT=1; shift ;;
        -h|--help)     setup_colors; print_help; exit 0 ;;
        *)             setup_colors; print_help >&2; die 2 "unknown option '$1'" ;;
    esac
done

setup_colors

# -- validate the port
if ! [[ "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
    die 2 "invalid port '$PORT' (expected 1-65535)"
fi

# -- validate the toolchain
command -v node >/dev/null 2>&1 || die 1 "node is not on PATH"
command -v npm >/dev/null 2>&1 || die 1 "npm is not on PATH"
[[ -f "$ROOT/package.json" ]] || die 1 "package.json not found in $ROOT"

if [[ ! -d "$ROOT/node_modules" ]]; then
    info "node_modules missing; installing dependencies ..."
    ( cd "$ROOT" && npm install --no-audit --no-fund ) || die 1 "npm install failed"
fi

# -- reuse a running dev server unless the caller insists on a new one
if (( FORCE == 0 )) && existing_url="$(running_dev_url)"; then
    printf '%s\n' "$existing_url"
    info "a dev server for this project is already running; reusing it"
    info "pass --force to start another instance"
    if (( OPEN_BROWSER == 1 )); then
        ( open_url "$existing_url" || warn "no browser opener found; open the URL above yourself" ) &
    fi
    exit 0
fi

# -- pick a port Vite will actually bind
# Vite silently moves to the next free port when the requested one is busy, but
# an already-opened browser tab keeps pointing at the old port. Resolve the port
# here, then pin Vite with --strictPort so the printed and opened URLs agree.
REQUESTED_PORT="$PORT"
if port_in_use "$PORT"; then
    owner="$(port_owner "$PORT")"
    if (( STRICT_PORT == 1 )); then
        die 1 "port $PORT is already in use by $owner (stop it or pass --port PORT)"
    fi
    warn "port $PORT is already in use by $owner"
    for (( offset = 1; offset <= PORT_SCAN_LIMIT; offset++ )); do
        candidate=$(( REQUESTED_PORT + offset ))
        (( candidate > 65535 )) && break
        if ! port_in_use "$candidate"; then
            PORT="$candidate"
            break
        fi
    done
    if [[ "$PORT" == "$REQUESTED_PORT" ]]; then
        die 1 "no free port in range $REQUESTED_PORT-$(( REQUESTED_PORT + PORT_SCAN_LIMIT ))"
    fi
    info "using http://$BIND_HOST:$PORT instead"
fi

TARGET="http://$BIND_HOST:$PORT/"
printf '%s\n' "$TARGET"
info "starting the machinenstuermer dev server (press Ctrl-C to stop)"

if (( OPEN_BROWSER == 1 )); then
    # Wait for the port to answer, then open that exact URL.
    (
        wait_for_port "$PORT" || exit 0
        open_url "$TARGET" || warn "no browser opener found; open the URL above yourself"
    ) &
fi

# -- serve
# --bypass-lock is only needed when overriding Vite's one-dev-server-per-project rule.
VITE_ARGS=(--port "$PORT" --host "$BIND_HOST" --strictPort)
(( FORCE == 1 )) && VITE_ARGS+=(--bypass-lock)

# exec so the dev server owns the terminal and receives Ctrl-C directly.
cd "$ROOT"
exec npm run dev -- "${VITE_ARGS[@]}"
