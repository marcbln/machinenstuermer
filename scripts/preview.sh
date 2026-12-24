#!/usr/bin/env bash
# preview.sh
# Description: Build machinenstuermer and serve the production bundle on http://127.0.0.1:4173/.
#
# Script:     scripts/preview.sh
# Purpose:    Builds dist/ first, then starts `vite preview` bound to
#             127.0.0.1:4173 and opens the exact URL. Building first avoids the
#             404 you get from serving a missing or stale dist/ directory.
# Created:    2026-12-24
# Updated:    2026-12-24
# Usage:      ./scripts/preview.sh [-h|--help] [-p|--port PORT] [--strict-port]
#             [--no-open] [--no-build] [--no-color]
# Notes:      Port defaults to 4173 (env: PORT or --port), Vite's preview default
#             that Playwright's webServer also uses. If it is taken by another
#             process the script moves to the next free port (unless
#             --strict-port) and prints/opens the URL it actually bound.
#             Pass --no-build to serve an existing dist/ unchanged.
#
# Exit codes:
#   0    the preview server was stopped normally
#   1    general failure (missing toolchain, build error, no dist/index.html, no free port)
#   2    misuse (unknown option, invalid port)
#   130  interrupted (Ctrl-C)

# -e: exit immediately on error
# -u: treat unset variables as an error
# -o pipefail: fail the pipeline on any stage
set -euo pipefail

readonly SCRIPT_NAME="preview.sh"
readonly DEFAULT_PORT=4173
# How many ports above the requested one to probe before giving up.
readonly PORT_SCAN_LIMIT=20
readonly BIND_HOST="127.0.0.1"
readonly ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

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

Build the production bundle and serve it with Vite preview, then open it.

Options:
  -p, --port PORT   Port to listen on (default: $DEFAULT_PORT, env: PORT)
  --strict-port     Fail if the port is taken instead of using the next free one
  --no-open         Do not attempt to open a browser
  --no-build        Serve the existing dist/ without rebuilding
  --no-color        Disable ANSI colour (also honoured: NO_COLOR)
  -h, --help        Show this help and exit

Examples:
  $SCRIPT_NAME
  $SCRIPT_NAME --port 4180 --no-open
  $SCRIPT_NAME --no-build
  $SCRIPT_NAME --strict-port   # for scripts/CI: never pick another port

Development server (HMR, no build):
  ./scripts/start.sh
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

# wait_for_port PORT: block until the preview server accepts connections.
wait_for_port() {
    local port="$1" attempt
    for (( attempt = 0; attempt < 80; attempt++ )); do
        port_in_use "$port" && return 0
        sleep 0.25
    done
    return 1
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
BUILD=1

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
        --no-build)    BUILD=0; shift ;;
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

# -- build first so preview never serves a missing or stale bundle
if (( BUILD == 1 )); then
    info "building production bundle (npm run build) ..."
    ( cd "$ROOT" && npm run build ) || die 1 "production build failed"
fi

if [[ ! -f "$ROOT/dist/index.html" ]]; then
    die 1 "dist/index.html not found in $ROOT/dist — run ./scripts/preview.sh without --no-build"
fi

# -- pick a port Vite will actually bind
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
info "serving the machinenstuermer production bundle (press Ctrl-C to stop)"

if (( OPEN_BROWSER == 1 )); then
    # Wait for the port to answer, then open that exact URL.
    (
        wait_for_port "$PORT" || exit 0
        open_url "$TARGET" || warn "no browser opener found; open the URL above yourself"
    ) &
fi

# -- serve
# exec so the preview server owns the terminal and receives Ctrl-C directly.
cd "$ROOT"
exec npm run preview -- --port "$PORT" --host "$BIND_HOST" --strictPort
