#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
APP_USER="zames"
ETC_DIR="/etc/zames"
ENV_FILE="$ETC_DIR/zames.env"
CONF_FILE="$ETC_DIR/deploy.conf"
UNIT_DIR="/etc/systemd/system"
SERVICE="zames.service"
GUARD_SERVICE="zames-web-guard.service"
GUARD_TIMER="zames-web-guard.timer"

die() {
    echo "[install] ERROR: $*" >&2
    exit 1
}

if [ "$(id -u)" -ne 0 ]; then
    die "run as root: sudo $0"
fi

if [[ ! "$APP_DIR" =~ ^/[A-Za-z0-9._/-]+$ ]]; then
    die "unsupported install path: $APP_DIR (use /opt/zames)"
fi
case "$APP_DIR" in
    /home/*|/root/*)
        die "clone the repository to /opt/zames; $APP_DIR is hidden by systemd ProtectHome"
        ;;
esac

for file in app.py index.html webguard.py deploy.sh systemd/zames.service \
            systemd/zames-web-guard.service systemd/zames-web-guard.timer \
            deploy/zames.env.example deploy/deploy.conf.example; do
    [ -f "$APP_DIR/$file" ] || die "missing $APP_DIR/$file"
done
[ -d "$APP_DIR/.git" ] || die "$APP_DIR is not a git checkout"
[ "$(stat -c '%u' "$APP_DIR")" = "0" ] || die "repository must be owned by root: sudo chown -R root:root $APP_DIR"

for cmd in systemctl git curl ss useradd install stat sed awk; do
    command -v "$cmd" >/dev/null 2>&1 || die "required command not found: $cmd"
done
PYTHON="$(command -v python3 || true)"
[ -n "$PYTHON" ] || die "python3 not found"
[[ "$PYTHON" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "unsupported python3 path: $PYTHON"
"$PYTHON" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' \
    || die "python3 >= 3.8 is required"

if ! id -u "$APP_USER" >/dev/null 2>&1; then
    NOLOGIN="$(command -v nologin || true)"
    NOLOGIN="${NOLOGIN:-/usr/sbin/nologin}"
    useradd --system --no-create-home --home-dir /var/lib/zames --shell "$NOLOGIN" "$APP_USER" \
        || die "cannot create service user $APP_USER"
    echo "[install] created system user $APP_USER"
fi

install -d -o root -g root -m 0700 "$ETC_DIR"
seeded=0
if [ ! -e "$ENV_FILE" ]; then
    install -o root -g root -m 0600 "$APP_DIR/deploy/zames.env.example" "$ENV_FILE"
    echo "[install] created $ENV_FILE"
    seeded=1
fi
if [ ! -e "$CONF_FILE" ]; then
    install -o root -g root -m 0600 "$APP_DIR/deploy/deploy.conf.example" "$CONF_FILE"
    echo "[install] created $CONF_FILE"
    seeded=1
fi
if [ "$seeded" -eq 1 ]; then
    echo "[install] edit $ENV_FILE and $CONF_FILE, then run install.sh again"
    exit 2
fi

for file in "$ENV_FILE" "$CONF_FILE"; do
    [ -f "$file" ] && [ ! -L "$file" ] || die "$file must be a regular file (not a symlink)"
    [ "$(stat -c '%u' "$file")" = "0" ] || die "$file must be owned by root"
    mode="$(stat -c '%a' "$file")"
    if (( 8#$mode & 0022 )); then
        die "$file is writable by group/others; chmod 600 $file"
    fi
done
chown root:root "$ENV_FILE" "$CONF_FILE"
chmod 0600 "$ENV_FILE" "$CONF_FILE"

read_env_value() {
    sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$ENV_FILE" \
        | tail -n 1 | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

PORT="$(read_env_value PORT)"
CONTACT="$(read_env_value CONTACT)"
[[ "$PORT" =~ ^[0-9]+$ ]] || die "set a numeric PORT in $ENV_FILE"
if [ "$PORT" -lt 1024 ] || [ "$PORT" -gt 65535 ]; then
    die "PORT must be in 1024..65535"
fi
[ -n "$CONTACT" ] && [ "$CONTACT" != "CHANGE_ME" ] && [ "$CONTACT" != "you@example.com" ] \
    || die "set CONTACT in $ENV_FILE (required for zKillboard R2Z2)"
if grep -v '^[[:space:]]*#' "$CONF_FILE" | grep -q 'CHANGE_ME'; then
    die "replace CHANGE_ME values in $CONF_FILE"
fi

"$PYTHON" "$APP_DIR/webguard.py" --check \
    || die "fix $CONF_FILE / $ENV_FILE and retry"

port_busy="$(ss -H -ltnp 2>/dev/null | awk -v suffix=":$PORT" \
    '{ if (substr($4, length($4) - length(suffix) + 1) == suffix) print }' || true)"
if [ -n "$port_busy" ]; then
    main_pid="$(systemctl show -p MainPID --value "$SERVICE" 2>/dev/null || true)"
    if [ -n "$main_pid" ] && [ "$main_pid" != "0" ] \
        && printf '%s\n' "$port_busy" | grep -q "pid=$main_pid,"; then
        echo "[install] port $PORT is already used by $SERVICE"
    else
        die "port $PORT is already in use by another process; choose a free PORT in $ENV_FILE"
    fi
fi

render_unit() {
    local src="$1" dest="$2" tmp
    tmp="$(mktemp)"
    sed -e "s|@APP_DIR@|$APP_DIR|g" -e "s|@PYTHON@|$PYTHON|g" "$src" > "$tmp"
    install -o root -g root -m 0644 "$tmp" "$dest"
    rm -f "$tmp"
}

render_unit "$APP_DIR/systemd/zames.service" "$UNIT_DIR/$SERVICE"
render_unit "$APP_DIR/systemd/zames-web-guard.service" "$UNIT_DIR/$GUARD_SERVICE"
render_unit "$APP_DIR/systemd/zames-web-guard.timer" "$UNIT_DIR/$GUARD_TIMER"
systemctl daemon-reload

systemctl enable "$SERVICE" >/dev/null
if ! systemctl restart "$SERVICE"; then
    journalctl -u "$SERVICE" -n 60 --no-pager >&2 || true
    die "$SERVICE failed to start"
fi

wait_health() {
    local tries="${1:-60}" i=0
    while [ "$i" -lt "$tries" ]; do
        if curl -fsS --max-time 3 "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1; then
            return 0
        fi
        sleep 3
        i=$((i + 1))
    done
    return 1
}

if ! wait_health; then
    journalctl -u "$SERVICE" -n 80 --no-pager >&2 || true
    die "$SERVICE is not healthy on 127.0.0.1:$PORT"
fi

if ! "$PYTHON" "$APP_DIR/webguard.py"; then
    die "web server site block failed; app is running, web guard timer is NOT enabled"
fi

systemctl enable "$GUARD_TIMER" >/dev/null
systemctl restart "$GUARD_TIMER"
echo "[install] OK: $SERVICE is healthy on 127.0.0.1:$PORT; $GUARD_TIMER enabled"
