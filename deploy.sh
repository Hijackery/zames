#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
SERVICE="zames.service"
ENV_FILE="${ZAMES_ENV_FILE:-/etc/zames/zames.env}"

die() {
    echo "[deploy] ERROR: $*" >&2
    exit 1
}

rollback_and_exit() {
    local reason="$1"
    trap - ERR INT TERM
    set +e
    if [ "${ROLLBACK_ARMED:-0}" -eq 1 ]; then
        echo "[deploy] ERROR: $reason; rolling back $new -> $old" >&2
        if ! git reset --hard "$old"; then
            echo "[deploy] CRITICAL: git reset --hard failed" >&2
            exit 1
        fi
        if [ "${NEED_RESTART:-0}" -eq 1 ]; then
            if systemctl restart "$SERVICE"; then
                if wait_health; then
                    echo "[deploy] rollback OK: previous version is healthy"
                else
                    echo "[deploy] CRITICAL: previous version is not healthy" >&2
                    show_logs 80
                fi
            else
                echo "[deploy] CRITICAL: cannot restart $SERVICE during rollback" >&2
                show_logs 80
            fi
        else
            echo "[deploy] previous files restored; running service was not restarted"
        fi
    else
        echo "[deploy] ERROR: $reason" >&2
    fi
    exit 1
}

on_error() {
    local rc=$?
    trap - ERR
    rollback_and_exit "unexpected command failure (exit $rc)"
}

if [ "$(id -u)" -ne 0 ]; then
    die "run as root: sudo $0"
fi

for cmd in git curl python3 systemctl; do
    command -v "$cmd" >/dev/null 2>&1 || die "required command not found: $cmd"
done
PYTHON="$(command -v python3)"

[ -f "$ENV_FILE" ] || die "missing $ENV_FILE; run install.sh first"
PORT="$(sed -n 's/^[[:space:]]*PORT[[:space:]]*=[[:space:]]*//p' "$ENV_FILE" \
    | tail -n 1 | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")"
[[ "$PORT" =~ ^[0-9]+$ ]] || die "invalid PORT in $ENV_FILE"
if [ "$PORT" -lt 1024 ] || [ "$PORT" -gt 65535 ]; then
    die "PORT must be in 1024..65535"
fi

if command -v flock >/dev/null 2>&1; then
    lock_file="/run/lock/zames-deploy.lock"
    [ -d /run/lock ] || lock_file="/run/zames-deploy.lock"
    exec 9>"$lock_file"
    flock -n 9 || die "another deploy is already running"
fi

show_logs() {
    local lines="${1:-80}"
    if command -v journalctl >/dev/null 2>&1; then
        journalctl -u "$SERVICE" -n "$lines" --no-pager >&2 || true
    fi
}

wait_health() {
    local tries="${1:-${ZAMES_HEALTH_TRIES:-60}}" i=0
    while [ "$i" -lt "$tries" ]; do
        if curl -fsS --max-time 4 "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1; then
            return 0
        fi
        sleep 3
        i=$((i + 1))
    done
    return 1
}

cd "$APP_DIR"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "$APP_DIR is not a git checkout"
branch="$(git symbolic-ref --quiet --short HEAD)" || die "detached HEAD is not supported"
if [ -n "$(git status --porcelain)" ]; then
    die "working tree is not clean; commit/stash local changes first"
fi

git fetch --prune origin || die "git fetch failed; no local files were changed. Проверьте интернет и remote URL: git -C $APP_DIR remote -v"
new="$(git rev-parse --verify "origin/${branch}^{commit}")" \
    || die "cannot resolve origin/${branch}"
old="$(git rev-parse HEAD)"

if [ "$new" = "$old" ]; then
    echo "[deploy] already up to date ($old)"
    systemctl is-active --quiet "$SERVICE" || die "$SERVICE is not active"
    wait_health 5 || die "$SERVICE is not healthy"
    echo "[deploy] OK: service is healthy"
    exit 0
fi

trap on_error ERR
trap 'rollback_and_exit "interrupted"' INT TERM
ROLLBACK_ARMED=1
NEED_RESTART=0

if ! git merge --ff-only --no-edit "$new"; then
    rollback_and_exit "fast-forward merge failed"
fi

check_code() {
    "$PYTHON" -m py_compile app.py webguard.py || return 1
    "$PYTHON" -m unittest discover -s tests || return 1
    bash -n install.sh deploy.sh menu.sh bootstrap.sh || return 1
    return 0
}

if ! check_code; then
    rollback_and_exit "code checks failed"
fi

NEED_RESTART=1
if ! systemctl restart "$SERVICE"; then
    show_logs 80
    rollback_and_exit "systemctl restart failed"
fi

if ! wait_health; then
    show_logs 100
    rollback_and_exit "health check failed on 127.0.0.1:$PORT"
fi

ROLLBACK_ARMED=0
trap - ERR INT TERM
echo "[deploy] OK: updated $old -> $new on branch $branch; service is healthy"
exit 0
