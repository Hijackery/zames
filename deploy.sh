#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
SERVICE="zames.service"
UNIT_DIR="/etc/systemd/system"
UNIT_FILES=(zames.service zames-web-guard.service zames-web-guard.timer)
UNIT_BACKUP_DIR=""
ENV_FILE="${ZAMES_ENV_FILE:-/etc/zames/zames.env}"

# Цвета и прогресс-бар включаются только в терминале; NO_COLOR отключает их вручную.
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-dumb}" != "dumb" ]; then
    C_RESET=$'\033[0m'; C_BOLD=$'\033[1m'; C_DIM=$'\033[2m'
    C_RED=$'\033[31m'; C_GREEN=$'\033[32m'; C_CYAN=$'\033[36m'
    BAR_TTY=1
else
    C_RESET=''; C_BOLD=''; C_DIM=''; C_RED=''; C_GREEN=''; C_CYAN=''
    BAR_TTY=0
fi
STEP=0
STEPS=7
BAR_WIDTH=24
BAR_OPEN=0

# Прогресс-бар: в терминале одна строка перерисовывается на месте,
# в логах и при NO_COLOR выводится обычной строкой на каждый шаг.
bar_draw() {
    local pct="$1" text="$2" fill i block="" cols avail
    if [ "$pct" -lt 0 ]; then pct=0; fi
    if [ "$pct" -gt 100 ]; then pct=100; fi
    if [ "$BAR_TTY" -eq 0 ]; then
        printf '%s[%3d%%]%s %s\n' "$C_DIM" "$pct" "$C_RESET" "$text"
        return 0
    fi
    fill=$((pct * BAR_WIDTH / 100))
    for ((i = 0; i < BAR_WIDTH; i++)); do
        if [ "$i" -lt "$fill" ]; then block="${block}█"; else block="${block}░"; fi
    done
    cols="${COLUMNS:-0}"
    if ! [ "$cols" -ge 20 ] 2>/dev/null; then cols=80; fi
    avail=$((cols - BAR_WIDTH - 8))
    if [ "${#text}" -gt "$avail" ] && [ "$avail" -ge 3 ]; then
        text="${text:0:$((avail - 1))}…"
    fi
    printf '\r\033[2K%s%s%s %s%3d%%%s %s%s%s' \
        "$C_CYAN" "$block" "$C_RESET" "$C_BOLD" "$pct" "$C_RESET" "$C_DIM" "$text" "$C_RESET"
    BAR_OPEN=1
}

# Закрывает строку прогресс-бара перед обычным выводом или выходом.
bar_end() { if [ "$BAR_TTY" -eq 1 ] && [ "$BAR_OPEN" -eq 1 ]; then printf '\n'; BAR_OPEN=0; fi; return 0; }

# Новый шаг: заполнение отражает долю уже завершённых шагов.
step() {
    STEP=$((STEP + 1))
    bar_draw "$(( (STEP - 1) * 100 / STEPS ))" "$*"
}

# Текущий шаг завершён: бар дозаполняется, в строке остаётся краткий итог.
ok() { bar_draw "$(( STEP * 100 / STEPS ))" "✔ $*"; }
info() { bar_draw "$(( STEP * 100 / STEPS ))" "· $*"; }

die() {
    bar_end
    printf '%s[deploy] ERROR: %s%s\n' "$C_RED" "$*" "$C_RESET" >&2
    exit 1
}

restore_systemd_unit() {
    if [ -n "${UNIT_BACKUP_DIR:-}" ] && [ -d "$UNIT_BACKUP_DIR" ]; then
        local b name
        for b in "$UNIT_BACKUP_DIR"/*.unit; do
            [ -f "$b" ] || continue
            name="$(basename "$b" .unit)"
            install -m 0644 "$b" "$UNIT_DIR/$name" || true
        done
        rm -rf "$UNIT_BACKUP_DIR"
        UNIT_BACKUP_DIR=""
        systemctl daemon-reload >/dev/null 2>&1 || true
    fi
}

rollback_and_exit() {
    local reason="$1"
    trap - ERR INT TERM
    set +e
    bar_end
    if [ "${ROLLBACK_ARMED:-0}" -eq 1 ]; then
        echo "[deploy] ERROR: $reason; rolling back $new -> $old" >&2
        if ! git reset --hard "$old"; then
            echo "[deploy] CRITICAL: git reset --hard failed" >&2
            exit 1
        fi
        restore_systemd_unit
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

# Применяет обновление к рабочему дереву.
# 0 — успех (APPLY_MODE=ff — быстрая перемотка, reset — жёсткий сброс на origin);
# 2 — история разошлась с origin, а ZAMES_ALLOW_RESET не включён; 1/3 — прочие ошибки.
apply_update() {
    local new="$1" old
    if git merge --ff-only --quiet --no-edit "$new" >/dev/null 2>&1; then
        APPLY_MODE=ff
        return 0
    fi
    old="$(git rev-parse HEAD)"
    git merge --abort >/dev/null 2>&1 || true
    git merge-base --is-ancestor "$old" "$new" >/dev/null 2>&1 && return 1
    [ "${ZAMES_ALLOW_RESET:-0}" = "1" ] || return 2
    echo "[deploy] история upstream разошлась с ${old:0:7}; сбрасываю ветку на ${new:0:7}" >&2
    git reset --hard "$new" >/dev/null 2>&1 || return 3
    APPLY_MODE=reset
    return 0
}

printf '%s%sZames · обновление%s  %s%s%s\n' "$C_BOLD" "$C_CYAN" "$C_RESET" "$C_DIM" "$APP_DIR" "$C_RESET"

step "Проверяю репозиторий"
cd "$APP_DIR"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "$APP_DIR is not a git checkout"
branch="$(git symbolic-ref --quiet --short HEAD)" || die "detached HEAD is not supported"
if [ -n "$(git status --porcelain)" ]; then
    die "working tree is not clean; commit/stash local changes first"
fi
ok "ветка $branch, рабочее дерево чистое"

step "Получаю изменения из GitHub"
if ! fetch_out="$(git fetch --prune --quiet origin 2>&1)"; then
    printf '%s\n' "$fetch_out" >&2
    die "git fetch failed; no local files were changed. Проверьте интернет и remote URL: git -C $APP_DIR remote -v"
fi
new="$(git rev-parse --verify "origin/${branch}^{commit}")" \
    || die "cannot resolve origin/${branch}"
old="$(git rev-parse HEAD)"

if [ "$new" = "$old" ]; then
    STEPS=3
    ok "обновлений нет · $old"
    step "Проверяю службу"
    systemctl is-active --quiet "$SERVICE" || die "$SERVICE is not active"
    wait_health 20 || die "$SERVICE is not healthy"
    ok "служба $SERVICE активна, healthcheck пройден"
    bar_end
    printf '\n%s✔ Уже установлена последняя версия.%s\n\n' "$C_GREEN" "$C_RESET"
    exit 0
fi

commits="$(git rev-list --count "$old..$new" 2>/dev/null || echo '?')"
numstat="$(git diff --numstat "$old" "$new" 2>/dev/null | awk '{f++; a+=$1; d+=$2} END {if (f) printf "%d файл(ов) · +%d −%d", f, a, d}' || true)"
info "новых коммитов: $commits · ${old:0:7} → ${new:0:7}"
[ -n "$numstat" ] && info "изменения: $numstat"

step "Применяю обновление"
trap on_error ERR
trap 'rollback_and_exit "interrupted"' INT TERM
ROLLBACK_ARMED=1
NEED_RESTART=0

APPLY_MODE=ff
apply_rc=0
apply_update "$new" || apply_rc=$?
if [ "$apply_rc" -ne 0 ]; then
    if [ "$apply_rc" -eq 2 ]; then
        rollback_and_exit "история расходится с origin/${branch}; исправьте один раз: git -C $APP_DIR reset --hard origin/$branch (или запустите с ZAMES_ALLOW_RESET=1)"
    fi
    rollback_and_exit "fast-forward merge failed"
fi
if [ "$APPLY_MODE" = "reset" ]; then
    ok "файлы обновлены до ${new:0:7} (история перезаписана reset --hard)"
else
    ok "файлы обновлены до ${new:0:7}"
fi

check_code() {
    "$PYTHON" -m py_compile app.py webguard.py || return 1
    local log n rc=0
    log="$(mktemp)"
    if ! "$PYTHON" -m unittest discover -s tests >"$log" 2>&1; then
        cat "$log" >&2
        rc=1
    else
        n="$(sed -n 's/^Ran \([0-9][0-9]*\) test[s]* in .*/\1/p' "$log" | tail -n 1)"
    fi
    rm -f "$log"
    [ "$rc" -eq 0 ] || return 1
    bash -n install.sh deploy.sh menu.sh bootstrap.sh || return 1
    ok "код и тесты в порядке${n:+ · тестов: $n}"
    return 0
}

sync_systemd_units() {
    local src dest tmp name
    if [ -z "${UNIT_BACKUP_DIR:-}" ]; then
        UNIT_BACKUP_DIR="$(mktemp -d)"
        for name in "${UNIT_FILES[@]}"; do
            [ -f "$UNIT_DIR/$name" ] && cp -p "$UNIT_DIR/$name" "$UNIT_BACKUP_DIR/$name.unit"
        done
    fi
    for name in "${UNIT_FILES[@]}"; do
        src="$APP_DIR/systemd/$name"
        dest="$UNIT_DIR/$name"
        [ -f "$src" ] || continue
        tmp="$(mktemp)"
        sed -e "s|@APP_DIR@|$APP_DIR|g" -e "s|@PYTHON@|$PYTHON|g" "$src" > "$tmp"
        install -m 0644 "$tmp" "$dest"
        rm -f "$tmp"
        echo "[deploy] updated systemd unit $dest"
    done
    systemctl daemon-reload
}

migrate_legacy_exclude() {
    [ -f "$ENV_FILE" ] || return 0
    grep -Eq '^[[:space:]]*EXCLUDE_ALLIANCES=.*99004804' "$ENV_FILE" || return 0
    local tmp
    tmp="$(mktemp)"
    awk '
        /^[[:space:]]*EXCLUDE_ALLIANCES=/ {
            line=$0
            sub(/^[[:space:]]*EXCLUDE_ALLIANCES=/, "", line)
            n=split(line, a, /[,[:space:]]+/)
            out=""
            for (i=1; i<=n; i++) {
                gsub(/["\047]/, "", a[i])
                if (a[i] != "" && a[i] != "99004804") out=out (out=="" ? "" : ",") a[i]
            }
            print "EXCLUDE_ALLIANCES=" out
            next
        }
        { print }
    ' "$ENV_FILE" > "$tmp"
    if cmp -s "$tmp" "$ENV_FILE"; then
        rm -f "$tmp"
        return 0
    fi
    install -m 0600 "$tmp" "$ENV_FILE"
    rm -f "$tmp"
    echo "[deploy] removed legacy 99004804 from EXCLUDE_ALLIANCES; DarkSide is controlled by the UI filter"
}

step "Проверяю код и тесты"
if ! check_code; then
    rollback_and_exit "code checks failed"
fi

step "Синхронизирую systemd и настройки"
if ! git diff --quiet "$old" "$new" -- systemd/; then
    NEED_RESTART=1
    sync_systemd_units
else
    info "юниты systemd не изменились"
fi
migrate_legacy_exclude

step "Перезапускаю службу $SERVICE"
NEED_RESTART=1
if ! systemctl restart "$SERVICE"; then
    show_logs 80
    rollback_and_exit "systemctl restart failed"
fi
ok "служба перезапущена"

step "Жду healthcheck на 127.0.0.1:$PORT"
if ! wait_health; then
    show_logs 100
    rollback_and_exit "health check failed on 127.0.0.1:$PORT"
fi
ok "служба отвечает"

ROLLBACK_ARMED=0
trap - ERR INT TERM
if [ -n "${UNIT_BACKUP_DIR:-}" ]; then
    rm -rf "$UNIT_BACKUP_DIR"
    UNIT_BACKUP_DIR=""
fi
bar_end
printf '\n%s✔ Обновление завершено%s\n' "$C_GREEN" "$C_RESET"
printf '  версия   %s → %s%s%s\n' "${old:0:7}" "$C_BOLD" "${new:0:7}" "$C_RESET"
printf '  ветка    %s\n' "$branch"
printf '  служба   %s активна, healthcheck пройден\n\n' "$SERVICE"
exit 0
