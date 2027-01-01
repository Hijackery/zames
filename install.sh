#!/usr/bin/env bash
set -Eeuo pipefail

# Zames installer: non-interactive options, plus an optional terminal wizard.
# Values can come from command line options or environment variables.
# The wizard runs automatically in a terminal if required values are missing.
# See --help for all options and variables.

SOURCE_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
INSTALL_DIR="${ZAMES_INSTALL_DIR:-/opt/zames}"
APP_DIR="$SOURCE_DIR"
APP_USER="zames"
ETC_DIR="${ZAMES_ETC_DIR:-/etc/zames}"
ENV_FILE="$ETC_DIR/zames.env"
CONF_FILE="$ETC_DIR/deploy.conf"
UNIT_DIR="/etc/systemd/system"
SERVICE="zames.service"
GUARD_SERVICE="zames-web-guard.service"
GUARD_TIMER="zames-web-guard.timer"
REMOTE_URL="${ZAMES_REMOTE_URL:-https://github.com/Hijackery/zames.git}"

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

# Прогресс-бар установки: в терминале одна строка перерисовывается на месте,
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

# Дополнительное пояснение текущего шага.
info() { bar_draw "$(( STEP * 100 / STEPS ))" "· $*"; }

die() {
    bar_end
    printf '%s[install] ERROR: %s%s\n' "$C_RED" "$*" "$C_RESET" >&2
    exit 1
}

warn() {
    bar_end
    printf '%s[install] WARNING: %s%s\n' "$C_RED" "$*" "$C_RESET" >&2
}

usage() {
    cat <<'USAGE'
Установка Zames: параметры или понятный мастер в терминале.
Все значения можно передать параметрами или переменными окружения.
Если обязательного значения нет или оно неверное, установка
завершается с ошибкой и пишет, что именно указать.

В интерактивном терминале без обязательных параметров запускается мастер.
Его можно запросить явно через --wizard; --no-wizard запрещает вопросы.

Обязательные параметры (или переменные окружения):
  --domain <домен>            Домен сайта. Переменная: ZAMES_DOMAIN
  --contact <контакт>         Email или ник для zKillboard R2Z2. Переменная: CONTACT
  --web-server <caddy|nginx>  Уже установленный веб-сервер. Переменная: ZAMES_WEB_SERVER
  --web-service <служба>      Имя systemd-службы веб-сервера (caddy/nginx). Переменная: ZAMES_WEB_SERVICE

Необязательные параметры:
  --comment <текст>           Комментарий в заголовке созданных файлов. Переменная: ZAMES_COMMENT
  --port <порт>               Локальный порт 127.0.0.1 (1024..65535). Переменная: PORT
  --web-config <путь>         Путь к конфигу веб-сервера. Переменная: ZAMES_WEB_CONFIG
                              По умолчанию: caddy -> /etc/caddy/Caddyfile,
                              nginx inline -> /etc/nginx/nginx.conf,
                              nginx dropin -> /etc/nginx/conf.d/zames.conf
  --nginx-mode <inline|dropin> Режим nginx (по умолчанию inline). Переменная: ZAMES_NGINX_MODE
  --tls-cert <путь>           fullchain.pem для nginx. Переменная: ZAMES_TLS_CERT
  --tls-key <путь>            privkey.pem для nginx. Переменная: ZAMES_TLS_KEY
  --install-dir <путь>        Каталог установки (по умолчанию /opt/zames). Переменная: ZAMES_INSTALL_DIR
  --remote-url <url>          Git remote для обновлений. Переменная: ZAMES_REMOTE_URL
  --wizard                    Провести через мастер в интерактивном терминале.
  --no-wizard                 Не запускать мастер, только параметры/переменные.
  --dry-run                   Только проверить значения и напечатать настройки.
  -h, --help                  Эта справка.

Необязательные параметры приложения (если не заданы, берутся значения
из уже существующего /etc/zames/zames.env или значения по умолчанию):
  MIN_KILLS (10), MIN_PILOTS (20), GANG_MIN (3), GANG_MAX (40),
  FIGHT_WINDOW (900), KEEP (21600), BACKFILL (600), MAX_SESSIONS (500),
  EXCLUDE_ALLIANCES (пусто; опциональный список),
  DOTLAN_ENABLED (1; 0 отключает фоновое обогащение Dotlan/ESI),
  EVE_CLIENT_ID, EVE_CLIENT_SECRET, EVE_REDIRECT_URI, PUBLIC_URL (EVE SSO),
  --dotlan-enabled <1|0>      Переменная: DOTLAN_ENABLED.

Пример:
  sudo ZAMES_DOMAIN=zames.example.com CONTACT=me@example.com \
       ZAMES_WEB_SERVER=caddy ZAMES_WEB_SERVICE=caddy bash install.sh
USAGE
}

tty_available() {
    [ -t 0 ] && [ -t 1 ]
}

ask_default() {
    local prompt="$1" default="$2" __var="$3" input
    if [ -n "$default" ]; then
        printf '%s [%s]: ' "$prompt" "$default"
    else
        printf '%s: ' "$prompt"
    fi
    IFS= read -r input || die "ввод прерван (Ctrl+D)"
    [ -n "$input" ] || input="$default"
    printf -v "$__var" '%s' "$input"
}

ask_yes_no() {
    local prompt="$1" default="$2" input
    printf '%s [%s]: ' "$prompt" "$default"
    IFS= read -r input || die "ввод прерван (Ctrl+D)"
    [ -n "$input" ] || input="$default"
    case "$input" in
        y|Y|yes|YES|д|Д|да|ДА) return 0 ;;
        *) return 1 ;;
    esac
}

ask_int() {
    local label="$1" default="$2" minimum="$3" maximum="$4" __var="$5" reply
    while true; do
        ask_default "$label (${minimum}..${maximum})" "$default" reply
        if [[ "$reply" =~ ^(0|[1-9][0-9]{0,8})$ ]] && [ "$reply" -ge "$minimum" ] && [ "$reply" -le "$maximum" ]; then
            printf -v "$__var" '%s' "$reply"
            return 0
        fi
        echo "  Нужно целое число от $minimum до $maximum." >&2
    done
}

read_file_value() {
    local file="$1" key="$2"
    [ -f "$file" ] || return 0
    sed -n "s/^[[:space:]]*${key}[[:space:]]*=[[:space:]]*//p" "$file" \
        | tail -n 1 | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

upsert_env_line() {
    local file="$1" key="$2" value="$3" tmp
    [ -f "$file" ] || return 1
    tmp="$(mktemp "${file}.tmp.XXXXXX")" || return 1
    if ! KEY="$key" VALUE="$value" awk '
        BEGIN { done = 0 }
        $0 ~ "^[[:space:]]*" ENVIRON["KEY"] "=" {
            if (!done) { print ENVIRON["KEY"] "=" ENVIRON["VALUE"]; done = 1 }
            next
        }
        { print }
        END { if (!done) print ENVIRON["KEY"] "=" ENVIRON["VALUE"] }
    ' "$file" > "$tmp"; then
        rm -f "$tmp"
        return 1
    fi
    mv "$tmp" "$file"
}

clean_value() {
    case "${1:-}" in
        ""|CHANGE_ME|/CHANGE_ME|you@example.com) : ;;
        *) printf '%s' "$1" ;;
    esac
}

int_default() {
    local value="${1:-}" fallback="$2" minimum="${3:-0}"
    if [[ "$value" =~ ^[0-9]+$ ]] && [ "$value" -ge "$minimum" ]; then
        printf '%s' "$value"
    else
        printf '%s' "$fallback"
    fi
}

validate_domain() {
    [[ "$1" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || return 1
    [[ "$1" != *..* ]]
}

validate_service() {
    [[ "$1" =~ ^[A-Za-z0-9_.@-]+$ ]]
}

assert_single_line() {
    case "${2:-}" in
        *$'\n'*|*$'\r'*) die "$1 не должен содержать перевод строки" ;;
    esac
}

port_in_use() {
    local port="$1" suffix=":$1"
    ss -H -ltnp 2>/dev/null | awk -v suffix="$suffix" '
        { if (substr($4, length($4) - length(suffix) + 1) == suffix) found = 1 }
        END { exit found ? 0 : 1 }
    '
}

port_is_zames() {
    local port="$1" main_pid busy suffix=":$1"
    main_pid="$(systemctl show -p MainPID --value "$SERVICE" 2>/dev/null || true)"
    [ -n "$main_pid" ] && [ "$main_pid" != "0" ] || return 1
    busy="$(ss -H -ltnp 2>/dev/null | awk -v suffix="$suffix" '
        { if (substr($4, length($4) - length(suffix) + 1) == suffix) print }
    ' || true)"
    printf '%s\n' "$busy" | grep -q "pid=${main_pid},"
}

port_usable() {
    local port="$1"
    if ! port_in_use "$port"; then
        return 0
    fi
    port_is_zames "$port"
}

find_free_port() {
    local port
    for port in {18080..18099}; do
        if ! port_in_use "$port"; then
            printf '%s' "$port"
            return 0
        fi
    done
    printf '18080'
}

detect_default_server() {
    local caddy_active=0 nginx_active=0
    if systemctl is-active --quiet caddy 2>/dev/null; then caddy_active=1; fi
    if systemctl is-active --quiet nginx 2>/dev/null; then nginx_active=1; fi
    if [ "$caddy_active" -eq 1 ] && [ "$nginx_active" -eq 0 ]; then
        printf 'caddy'
    elif [ "$nginx_active" -eq 1 ] && [ "$caddy_active" -eq 0 ]; then
        printf 'nginx'
    fi
}

# --- Параметры командной строки ---
DRY_RUN=0
WIZARD_FLAG=0
OPT_DOMAIN=""
OPT_CONTACT=""
OPT_WEB_SERVER=""
OPT_WEB_SERVICE=""
OPT_WEB_CONFIG=""
OPT_NGINX_MODE=""
OPT_TLS_CERT=""
OPT_TLS_KEY=""
OPT_INSTALL_DIR=""
OPT_REMOTE_URL=""
OPT_PORT=""
OPT_COMMENT=""
OPT_MIN_KILLS=""
OPT_MIN_PILOTS=""
OPT_GANG_MIN=""
OPT_GANG_MAX=""
OPT_FIGHT_WINDOW=""
OPT_KEEP=""
OPT_BACKFILL=""
OPT_MAX_SESSIONS=""
OPT_EXCLUDE=""
OPT_DOTLAN=""
OPT_SSO_ID=""
OPT_SSO_SECRET=""
OPT_SSO_REDIRECT=""
OPT_SSO_PUBLIC=""

need_value() {
    [ "$#" -ge 2 ] || die "параметру $1 нужно значение (см. --help)"
}

while [ "$#" -gt 0 ]; do
    case "$1" in
        --domain) need_value "$@"; OPT_DOMAIN="$2"; shift 2 ;;
        --contact) need_value "$@"; OPT_CONTACT="$2"; shift 2 ;;
        --web-server) need_value "$@"; OPT_WEB_SERVER="$2"; shift 2 ;;
        --web-service) need_value "$@"; OPT_WEB_SERVICE="$2"; shift 2 ;;
        --web-config) need_value "$@"; OPT_WEB_CONFIG="$2"; shift 2 ;;
        --nginx-mode) need_value "$@"; OPT_NGINX_MODE="$2"; shift 2 ;;
        --tls-cert) need_value "$@"; OPT_TLS_CERT="$2"; shift 2 ;;
        --tls-key) need_value "$@"; OPT_TLS_KEY="$2"; shift 2 ;;
        --install-dir) need_value "$@"; OPT_INSTALL_DIR="$2"; shift 2 ;;
        --remote-url) need_value "$@"; OPT_REMOTE_URL="$2"; shift 2 ;;
        --port) need_value "$@"; OPT_PORT="$2"; shift 2 ;;
        --comment) need_value "$@"; OPT_COMMENT="$2"; shift 2 ;;
        --min-kills) need_value "$@"; OPT_MIN_KILLS="$2"; shift 2 ;;
        --min-pilots) need_value "$@"; OPT_MIN_PILOTS="$2"; shift 2 ;;
        --gang-min) need_value "$@"; OPT_GANG_MIN="$2"; shift 2 ;;
        --gang-max) need_value "$@"; OPT_GANG_MAX="$2"; shift 2 ;;
        --fight-window) need_value "$@"; OPT_FIGHT_WINDOW="$2"; shift 2 ;;
        --keep) need_value "$@"; OPT_KEEP="$2"; shift 2 ;;
        --backfill) need_value "$@"; OPT_BACKFILL="$2"; shift 2 ;;
        --max-sessions) need_value "$@"; OPT_MAX_SESSIONS="$2"; shift 2 ;;
        --exclude-alliances) need_value "$@"; OPT_EXCLUDE="$2"; shift 2 ;;
        --dotlan-enabled) need_value "$@"; OPT_DOTLAN="$2"; shift 2 ;;
        --eve-client-id) need_value "$@"; OPT_SSO_ID="$2"; shift 2 ;;
        --eve-client-secret) need_value "$@"; OPT_SSO_SECRET="$2"; shift 2 ;;
        --eve-redirect-uri) need_value "$@"; OPT_SSO_REDIRECT="$2"; shift 2 ;;
        --public-url) need_value "$@"; OPT_SSO_PUBLIC="$2"; shift 2 ;;
        --wizard) WIZARD_FLAG=1; shift ;;
        --no-wizard) WIZARD_FLAG=-1; shift ;;
        --dry-run) DRY_RUN=1; shift ;;
        -h|--help) usage; exit 0 ;;
        *) die "неизвестный параметр: $1 (см. --help)" ;;
    esac
done

# Значения: параметр командной строки, затем переменная окружения,
# затем существующий конфиг, затем значение по умолчанию.
OLD_DOMAIN="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_DOMAIN)")"
OLD_SERVER="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_WEB_SERVER)")"
OLD_CONFIG="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_WEB_CONFIG)")"
OLD_WEB_SERVICE="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_WEB_SERVICE)")"
OLD_NGINX_MODE="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_NGINX_MODE)")"
OLD_CERT="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_TLS_CERT)")"
OLD_KEY="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_TLS_KEY)")"
OLD_CONTACT="$(clean_value "$(read_file_value "$ENV_FILE" CONTACT)")"
OLD_PORT="$(read_file_value "$ENV_FILE" PORT)"

DOMAIN="${OPT_DOMAIN:-${ZAMES_DOMAIN:-$OLD_DOMAIN}}"
CONTACT="${OPT_CONTACT:-${CONTACT:-$OLD_CONTACT}}"
WEB_SERVER="${OPT_WEB_SERVER:-${ZAMES_WEB_SERVER:-$OLD_SERVER}}"
WEB_SERVICE="${OPT_WEB_SERVICE:-${ZAMES_WEB_SERVICE:-$OLD_WEB_SERVICE}}"
WEB_CONFIG="${OPT_WEB_CONFIG:-${ZAMES_WEB_CONFIG:-$OLD_CONFIG}}"
WEB_MODE="${OPT_NGINX_MODE:-${ZAMES_NGINX_MODE:-$OLD_NGINX_MODE}}"
TLS_CERT="${OPT_TLS_CERT:-${ZAMES_TLS_CERT:-$OLD_CERT}}"
TLS_KEY="${OPT_TLS_KEY:-${ZAMES_TLS_KEY:-$OLD_KEY}}"
INSTALL_DIR="${OPT_INSTALL_DIR:-$INSTALL_DIR}"
REMOTE_URL="${OPT_REMOTE_URL:-$REMOTE_URL}"
COMMENT="${OPT_COMMENT:-${ZAMES_COMMENT:-}}"
PORT="${OPT_PORT:-${PORT:-$OLD_PORT}}"

MIN_KILLS="${OPT_MIN_KILLS:-${MIN_KILLS:-$(int_default "$(read_file_value "$ENV_FILE" MIN_KILLS)" 10 1)}}"
MIN_PILOTS="${OPT_MIN_PILOTS:-${MIN_PILOTS:-$(int_default "$(read_file_value "$ENV_FILE" MIN_PILOTS)" 20 1)}}"
GANG_MIN="${OPT_GANG_MIN:-${GANG_MIN:-$(int_default "$(read_file_value "$ENV_FILE" GANG_MIN)" 3 1)}}"
GANG_MAX="${OPT_GANG_MAX:-${GANG_MAX:-$(int_default "$(read_file_value "$ENV_FILE" GANG_MAX)" 40 1)}}"
FIGHT_WINDOW="${OPT_FIGHT_WINDOW:-${FIGHT_WINDOW:-$(int_default "$(read_file_value "$ENV_FILE" FIGHT_WINDOW)" 900 60)}}"
KEEP="${OPT_KEEP:-${KEEP:-$(int_default "$(read_file_value "$ENV_FILE" KEEP)" 21600 60)}}"
BACKFILL="${OPT_BACKFILL:-${BACKFILL:-$(int_default "$(read_file_value "$ENV_FILE" BACKFILL)" 600 0)}}"
MAX_SESSIONS="${OPT_MAX_SESSIONS:-${MAX_SESSIONS:-$(int_default "$(read_file_value "$ENV_FILE" MAX_SESSIONS)" 500 1)}}"
strip_legacy_exclude() {
    local list="${1:-}" out="" id
    local -a ids=()
    IFS=, read -ra ids <<< "$list" || true
    for id in "${ids[@]}"; do
        [[ "$id" = "99004804" ]] && continue
        [ -n "$id" ] && out="${out:+$out,}$id"
    done
    printf '%s' "$out"
}
OLD_EXCLUDE="$(clean_value "$(read_file_value "$ENV_FILE" EXCLUDE_ALLIANCES)")"
if [ -z "${OPT_EXCLUDE:-}" ] && [ -z "${EXCLUDE_ALLIANCES:-}" ]; then
    OLD_EXCLUDE="$(strip_legacy_exclude "$OLD_EXCLUDE")"
fi
EXCLUDE_ALLIANCES="${OPT_EXCLUDE:-${EXCLUDE_ALLIANCES:-$OLD_EXCLUDE}}"
DOTLAN_ENABLED="${OPT_DOTLAN:-${DOTLAN_ENABLED:-$(clean_value "$(read_file_value "$ENV_FILE" DOTLAN_ENABLED)")}}"
[ -n "$DOTLAN_ENABLED" ] || DOTLAN_ENABLED=1
EVE_CLIENT_ID="${OPT_SSO_ID:-${EVE_CLIENT_ID:-$(clean_value "$(read_file_value "$ENV_FILE" EVE_CLIENT_ID)")}}"
EVE_CLIENT_SECRET="${OPT_SSO_SECRET:-${EVE_CLIENT_SECRET:-$(clean_value "$(read_file_value "$ENV_FILE" EVE_CLIENT_SECRET)")}}"
EVE_REDIRECT_URI="${OPT_SSO_REDIRECT:-${EVE_REDIRECT_URI:-$(clean_value "$(read_file_value "$ENV_FILE" EVE_REDIRECT_URI)")}}"
PUBLIC_URL="${OPT_SSO_PUBLIC:-${PUBLIC_URL:-$(clean_value "$(read_file_value "$ENV_FILE" PUBLIC_URL)")}}"
DARKSIDE_PASSWORD="${DARKSIDE_PASSWORD:-$(read_file_value "$ENV_FILE" DARKSIDE_PASSWORD)}"
ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-$(read_file_value "$ENV_FILE" ALERT_WEBHOOK_URL)}"
ALERT_SYSTEMS="${ALERT_SYSTEMS:-$(read_file_value "$ENV_FILE" ALERT_SYSTEMS)}"
SSE_MAX="${SSE_MAX:-$(read_file_value "$ENV_FILE" SSE_MAX)}"
MAX_CONNECTIONS="${MAX_CONNECTIONS:-$(read_file_value "$ENV_FILE" MAX_CONNECTIONS)}"

run_wizard() {
    local detected def_server def_service def_port def_window def_keep answer
    echo
    echo "=== Zames: мастер установки ==="
    echo "Enter оставляет значение в квадратных скобках. Ctrl+C — отмена."
    echo

    while true; do
        ask_default "Домен сайта (например, zames.example.com)" "$DOMAIN" answer
        if validate_domain "$answer"; then DOMAIN="$answer"; break; fi
        echo "  Некорректный домен: укажите имя без https://, пробелов и лишних точек." >&2
    done

    local def_contact="$CONTACT"
    case "$def_contact" in ""|CHANGE_ME|you@example.com) def_contact="" ;; esac
    while true; do
        ask_default "Контакт для zKillboard R2Z2 (email или ник)" "$def_contact" answer
        case "$answer" in ""|CHANGE_ME|you@example.com)
            echo "  Контакт обязателен: он нужен для доступа к ленте zKillboard." >&2
            ;;
        *) CONTACT="$answer"; break ;;
        esac
    done

    detected="$(detect_default_server || true)"
    case "$WEB_SERVER" in
        caddy|nginx) def_server="$WEB_SERVER" ;;
        *) def_server="${detected:-caddy}" ;;
    esac
    if [ -n "$detected" ]; then
        echo "  Обнаружен активный веб-сервер: $detected."
    fi
    while true; do
        ask_default "Веб-сервер (caddy или nginx)" "$def_server" answer
        case "$answer" in
            caddy|nginx) WEB_SERVER="$answer"; break ;;
            *) echo "  Введите caddy или nginx." >&2 ;;
        esac
    done

    def_service="$WEB_SERVICE"
    if [ -z "$def_service" ] || { [ -n "$OLD_SERVER" ] && [ "$WEB_SERVER" != "$OLD_SERVER" ] && { [ "$def_service" = "$OLD_SERVER" ] || [ "$def_service" = "$OLD_SERVER.service" ]; }; }; then
        def_service="$WEB_SERVER"
    fi
    while true; do
        ask_default "Systemd-служба веб-сервера" "$def_service" answer
        if validate_service "$answer"; then WEB_SERVICE="$answer"; break; fi
        echo "  Допустимы буквы, цифры, точки, _, @ и -." >&2
    done

    def_port="$PORT"
    if ! [[ "$def_port" =~ ^[0-9]+$ ]] || [ "$def_port" -lt 1024 ] || [ "$def_port" -gt 65535 ]; then
        def_port="$(find_free_port)"
    elif command -v ss >/dev/null 2>&1 && ! port_usable "$def_port"; then
        def_port="$(find_free_port)"
    fi
    PORT="$def_port"

    echo
    if ask_yes_no "Изменить порт и пороги боя? (обычно не нужно)" "n"; then
        while true; do
            ask_default "Локальный порт приложения" "$def_port" answer
            if [[ ! "$answer" =~ ^[0-9]+$ ]] || [ "$answer" -lt 1024 ] || [ "$answer" -gt 65535 ]; then
                echo "  Порт должен быть целым числом 1024..65535." >&2
                continue
            fi
            if command -v ss >/dev/null 2>&1 && ! port_usable "$answer"; then
                echo "  Порт $answer уже занят другим процессом; выберите свободный." >&2
                continue
            fi
            PORT="$answer"
            break
        done
        ask_int "Минимум потерь для боя" "$MIN_KILLS" 1 100000 MIN_KILLS
        ask_int "Минимум пилотов для боя" "$MIN_PILOTS" 1 100000 MIN_PILOTS
        ask_int "Минимум пилотов для ганга" "$GANG_MIN" 1 10000 GANG_MIN
        while true; do
            ask_int "Максимум пилотов для ганга" "$GANG_MAX" 1 10000 GANG_MAX
            [ "$GANG_MAX" -ge "$GANG_MIN" ] && break
            echo "  Максимум должен быть не меньше минимума ($GANG_MIN)." >&2
        done
        def_window=15
        if [[ "$FIGHT_WINDOW" =~ ^[0-9]+$ ]] && [ "$FIGHT_WINDOW" -ge 60 ]; then
            def_window="$((FIGHT_WINDOW / 60))"
        fi
        ask_int "Окно боя, минут" "$def_window" 1 10080 answer
        FIGHT_WINDOW="$((answer * 60))"
        def_keep=6
        if [[ "$KEEP" =~ ^[0-9]+$ ]] && [ "$KEEP" -ge 21600 ]; then
            def_keep="$((KEEP / 3600))"
        fi
        ask_int "Хранить историю потерь, часов" "$def_keep" 6 720 answer
        KEEP="$((answer * 3600))"
    fi

    echo
    echo "Проверьте настройки:"
    echo "  Домен:         $DOMAIN"
    echo "  Контакт:       $CONTACT"
    echo "  Веб-сервер:    $WEB_SERVER (служба $WEB_SERVICE)"
    echo "  Локальный порт: $PORT"
    echo "  Пороги:        бой от ${MIN_KILLS} потерь / ${MIN_PILOTS} пилотов; ганг ${GANG_MIN}–${GANG_MAX} пилотов"
    echo "  Окно боя:      $((FIGHT_WINDOW / 60)) мин; история потерь: $((KEEP / 3600)) ч"
    if [ "$DRY_RUN" -eq 1 ]; then
        echo "  Режим:         только проверка (--dry-run)"
    fi
    if ! ask_yes_no "Продолжить" "y"; then
        echo "Установка отменена."
        exit 0
    fi
    echo
}

wizard_needed=0
if [ "$WIZARD_FLAG" -eq 1 ]; then
    wizard_needed=1
elif [ "$WIZARD_FLAG" -eq 0 ] && tty_available \
     && { [ -z "$DOMAIN" ] || [ -z "$CONTACT" ] || [ -z "$WEB_SERVER" ] || [ -z "$WEB_SERVICE" ]; }; then
    wizard_needed=1
fi
if [ "$wizard_needed" -eq 1 ]; then
    [ -t 0 ] || die "мастеру нужен интерактивный терминал; передайте --domain, --contact, --web-server и --web-service (см. --help)"
    run_wizard
fi

# --- Проверка обязательных значений ---
if [ -z "$DOMAIN" ]; then
    die "не задан домен. Укажите --domain <домен> или ZAMES_DOMAIN=<домен>"
fi
if ! validate_domain "$DOMAIN"; then
    die "некорректный домен: $DOMAIN (пример: zames.example.com, без https://)"
fi
if [ -z "$CONTACT" ]; then
    die "не задан контакт. Укажите --contact <email или ник> или CONTACT=<email или ник>"
fi
if [ "$CONTACT" = "CHANGE_ME" ] || [ "$CONTACT" = "you@example.com" ]; then
    die "укажите реальный контакт для zKillboard, а не $CONTACT"
fi
assert_single_line "CONTACT" "$CONTACT"
assert_single_line "--comment" "$COMMENT"
assert_single_line "EXCLUDE_ALLIANCES" "$EXCLUDE_ALLIANCES"
assert_single_line "EVE_CLIENT_ID" "$EVE_CLIENT_ID"
assert_single_line "EVE_CLIENT_SECRET" "$EVE_CLIENT_SECRET"
assert_single_line "EVE_REDIRECT_URI" "$EVE_REDIRECT_URI"
assert_single_line "PUBLIC_URL" "$PUBLIC_URL"
if [ -n "$EXCLUDE_ALLIANCES" ] && [[ ! "$EXCLUDE_ALLIANCES" =~ ^[0-9]+(,[0-9]+)*$ ]]; then
    die "EXCLUDE_ALLIANCES должен быть пустым или списком числовых ID через запятую: $EXCLUDE_ALLIANCES"
fi
case "$DOTLAN_ENABLED" in
    1|0|true|false|yes|no|on|off) ;;
    *) die "DOTLAN_ENABLED должен быть 1 или 0: $DOTLAN_ENABLED" ;;
esac
if [ -z "$WEB_SERVER" ]; then
    DETECTED="$(detect_default_server || true)"
    if [ -n "$DETECTED" ]; then
        die "не задан веб-сервер. На сервере запущен $DETECTED. Укажите --web-server $DETECTED или ZAMES_WEB_SERVER=$DETECTED"
    fi
    die "не задан веб-сервер. Укажите --web-server caddy или --web-server nginx"
fi
case "$WEB_SERVER" in
    caddy|nginx) ;;
    *) die "некорректный веб-сервер: $WEB_SERVER. Допустимо: caddy или nginx" ;;
esac
if [ -z "$WEB_SERVICE" ]; then
    die "не задано имя службы веб-сервера. Укажите --web-service $WEB_SERVER или ZAMES_WEB_SERVICE=$WEB_SERVER"
fi
if ! validate_service "$WEB_SERVICE"; then
    die "некорректное имя службы веб-сервера: $WEB_SERVICE (допустимы буквы, цифры, . _ @ -)"
fi

if [ "$WEB_SERVER" = "nginx" ]; then
    if [ -z "$WEB_MODE" ]; then
        WEB_MODE="inline"
    fi
    case "$WEB_MODE" in
        inline|dropin) ;;
        *) die "некорректный режим nginx: $WEB_MODE. Допустимо: inline или dropin" ;;
    esac
else
    WEB_MODE=""
fi

if [ -z "$WEB_CONFIG" ]; then
    case "$WEB_SERVER:$WEB_MODE" in
        caddy:*) WEB_CONFIG="/etc/caddy/Caddyfile" ;;
        nginx:inline) WEB_CONFIG="/etc/nginx/nginx.conf" ;;
        nginx:dropin) WEB_CONFIG="/etc/nginx/conf.d/zames.conf" ;;
    esac
fi
if [[ "$WEB_CONFIG" != /* ]]; then
    die "нужен абсолютный путь к конфигу веб-сервера: $WEB_CONFIG"
fi
assert_single_line "ZAMES_WEB_CONFIG" "$WEB_CONFIG"
assert_single_line "ZAMES_TLS_CERT" "$TLS_CERT"
assert_single_line "ZAMES_TLS_KEY" "$TLS_KEY"
if [ "$WEB_SERVER" = "caddy" ] || [ "$WEB_SERVER:$WEB_MODE" = "nginx:inline" ]; then
    [ -f "$WEB_CONFIG" ] || die "конфиг веб-сервера не найден: $WEB_CONFIG"
else
    [ -d "$(dirname "$WEB_CONFIG")" ] || die "каталог для конфига не найден: $(dirname "$WEB_CONFIG")"
fi

if [ "$WEB_SERVER" = "nginx" ]; then
    if [ -z "$TLS_CERT" ] && [ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
        TLS_CERT="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
    fi
    if [ -z "$TLS_KEY" ] && [ -f "/etc/letsencrypt/live/$DOMAIN/privkey.pem" ]; then
        TLS_KEY="/etc/letsencrypt/live/$DOMAIN/privkey.pem"
    fi
    [ -n "$TLS_CERT" ] || die "для nginx не задан сертификат. Укажите --tls-cert <путь к fullchain.pem> или ZAMES_TLS_CERT=<путь>"
    [ -n "$TLS_KEY" ] || die "для nginx не задан ключ. Укажите --tls-key <путь к privkey.pem> или ZAMES_TLS_KEY=<путь>"
    [ -f "$TLS_CERT" ] || die "сертификат не найден: $TLS_CERT"
    [ -f "$TLS_KEY" ] || die "приватный ключ не найден: $TLS_KEY"
else
    TLS_CERT=""
    TLS_KEY=""
fi

check_int() {
    local name="$1" value="$2" minimum="$3"
    [[ "$value" =~ ^[0-9]+$ ]] || die "$name должен быть целым числом: $value"
    [ "$value" -ge "$minimum" ] || die "$name должен быть >= $minimum: $value"
}
if [[ "$KEEP" =~ ^[0-9]+$ ]] && [ "$KEEP" -lt 21600 ]; then
    warn "KEEP=$KEEP меньше 21600; использую 21600 (6 часов)"
    KEEP=21600
fi
check_int MIN_KILLS "$MIN_KILLS" 1
check_int MIN_PILOTS "$MIN_PILOTS" 1
check_int GANG_MIN "$GANG_MIN" 1
check_int GANG_MAX "$GANG_MAX" 1
[ "$GANG_MAX" -ge "$GANG_MIN" ] || die "GANG_MAX должен быть >= GANG_MIN ($GANG_MIN): $GANG_MAX"
check_int FIGHT_WINDOW "$FIGHT_WINDOW" 60
check_int KEEP "$KEEP" 21600
check_int BACKFILL "$BACKFILL" 0
check_int MAX_SESSIONS "$MAX_SESSIONS" 1

if [ -n "$EVE_CLIENT_ID" ] && [ -z "$EVE_CLIENT_SECRET" ]; then
    die "задан EVE_CLIENT_ID без EVE_CLIENT_SECRET. Укажите --eve-client-secret или EVE_CLIENT_SECRET"
fi
if [ -n "$EVE_CLIENT_ID" ]; then
    [ -n "$EVE_REDIRECT_URI" ] || EVE_REDIRECT_URI="https://$DOMAIN/auth/callback"
    [ -n "$PUBLIC_URL" ] || PUBLIC_URL="https://$DOMAIN"
fi
if [[ "$REMOTE_URL" != https://* && "$REMOTE_URL" != ssh://* && "$REMOTE_URL" != git@* ]] \
   || [[ "$REMOTE_URL" =~ [[:space:][:cntrl:]] ]]; then
    die "некорректный адрес git remote: $REMOTE_URL (нужен https://, ssh:// или git@)"
fi

if [ -z "$PORT" ]; then
    if [[ "$OLD_PORT" =~ ^[0-9]+$ ]] && [ "$OLD_PORT" -ge 1024 ] && [ "$OLD_PORT" -le 65535 ]; then
        PORT="$OLD_PORT"
    else
        PORT="$(find_free_port)"
    fi
fi
if ! [[ "$PORT" =~ ^[0-9]+$ ]] || [ "$PORT" -lt 1024 ] || [ "$PORT" -gt 65535 ]; then
    die "PORT должен быть целым числом 1024..65535: $PORT"
fi

[[ "$INSTALL_DIR" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "недопустимый путь установки: $INSTALL_DIR"
case "/$INSTALL_DIR/" in
    */../*) die "недопустимый путь установки: $INSTALL_DIR" ;;
esac

if [ "$(id -u)" -eq 0 ] && [ "$DRY_RUN" -eq 0 ]; then
    for cmd in systemctl git curl ss useradd install stat sed awk grep tr mktemp python3; do
        command -v "$cmd" >/dev/null 2>&1 || die "не найдена команда: $cmd"
    done
fi

BRANCH=""
if [ -d "$SOURCE_DIR/.git" ]; then
    BRANCH="$(git -c safe.directory="$SOURCE_DIR" -C "$SOURCE_DIR" symbolic-ref --quiet --short HEAD)" \
        || die "detached HEAD is not supported; checkout a branch first: $SOURCE_DIR"
fi

cat <<EOF

Настройки:
  Домен:            $DOMAIN
  Контакт R2Z2:     $CONTACT
  Локальный порт:   $PORT
  Веб-сервер:       $WEB_SERVER (служба $WEB_SERVICE)
  Конфиг:           $WEB_CONFIG${WEB_MODE:+ (режим $WEB_MODE)}
  TLS:              ${TLS_CERT:-автоматически (Caddy)}${TLS_KEY:+ / $TLS_KEY}
  Установка:        $INSTALL_DIR
  Git remote:       $REMOTE_URL (ветка ${BRANCH:-?})
  EVE SSO:          $([ -n "$EVE_CLIENT_ID" ] && echo да || echo нет)
EOF

if [ "$DRY_RUN" -eq 1 ]; then
    echo
    echo "[install] проверка без установки: OK"
    exit 0
fi

# --- Проверка окружения ---
for file in app.py app.js app.css index.html manifest.json sw.js icon.svg webguard.py install.sh deploy.sh menu.sh \
            systemd/zames.service systemd/zames-web-guard.service systemd/zames-web-guard.timer \
            deploy/zames.env.example deploy/deploy.conf.example; do
    [ -f "$SOURCE_DIR/$file" ] || die "missing $SOURCE_DIR/$file"
done
[ -d "$SOURCE_DIR/.git" ] || die "$SOURCE_DIR is not a git checkout; clone the repository first"

PYTHON="$(command -v python3 || true)"
[ -n "$PYTHON" ] || die "python3 not found"
[[ "$PYTHON" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "unsupported python3 path: $PYTHON"
"$PYTHON" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' \
    || die "python3 >= 3.8 is required"

if [ "$SOURCE_DIR" != "$INSTALL_DIR" ] && [ -e "$INSTALL_DIR" ]; then
    die "$INSTALL_DIR already exists. Run: sudo bash $INSTALL_DIR/install.sh"
fi
if [ -n "$(git -c safe.directory="$SOURCE_DIR" -C "$SOURCE_DIR" status --porcelain)" ]; then
    die "source checkout has uncommitted changes; commit/stash them first: $SOURCE_DIR"
fi
if [ "$(id -u)" -ne 0 ]; then
    die "нужны права root: запустите через sudo bash $0 (или sudo zames с параметрами)"
fi

if systemctl is-active --quiet apache2 2>/dev/null || systemctl is-active --quiet httpd 2>/dev/null; then
    warn "на сервере активен Apache; этот установщик поддерживает только Caddy и nginx."
fi

# --- Перенос/клон репозитория в /opt/zames ---
step "Копирую файлы в $INSTALL_DIR"
if [ "$SOURCE_DIR" != "$INSTALL_DIR" ]; then
    git -c safe.directory="$SOURCE_DIR" clone --quiet --no-hardlinks "$SOURCE_DIR" "$INSTALL_DIR" \
        || die "cannot copy repository to $INSTALL_DIR"
    chown -R root:root "$INSTALL_DIR"
    APP_DIR="$INSTALL_DIR"
fi
[ "$(stat -c '%u' "$APP_DIR")" = "0" ] || die "repository must be owned by root: sudo chown -R root:root $APP_DIR"
git -C "$APP_DIR" remote set-url origin "$REMOTE_URL"
git -C "$APP_DIR" checkout --quiet "$BRANCH" 2>/dev/null || true
git -C "$APP_DIR" branch --set-upstream-to="origin/$BRANCH" "$BRANCH" >/dev/null 2>&1 || true

for file in app.py app.js app.css index.html manifest.json sw.js icon.svg webguard.py install.sh deploy.sh menu.sh \
            systemd/zames.service systemd/zames-web-guard.service systemd/zames-web-guard.timer; do
    [ -f "$APP_DIR/$file" ] || die "missing $APP_DIR/$file after install copy"
done
ok "Файлы скопированы в $INSTALL_DIR"

# --- Пользователь и конфиги ---
step "Создаю пользователя и настройки"
if ! id -u "$APP_USER" >/dev/null 2>&1; then
    NOLOGIN="$(command -v nologin || true)"
    NOLOGIN="${NOLOGIN:-/usr/sbin/nologin}"
    useradd --system --no-create-home --home-dir /var/lib/zames --shell "$NOLOGIN" "$APP_USER" \
        || die "cannot create service user $APP_USER"
    info "создан системный пользователь $APP_USER"
fi

umask 077
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/zames-install.XXXXXX")" \
    || die "cannot create temporary directory for config validation"
trap 'rm -rf "$TMP_DIR"' EXIT
TMP_ENV="$TMP_DIR/zames.env"
TMP_CONF="$TMP_DIR/deploy.conf"
install -d -o root -g root -m 0700 "$ETC_DIR"

HEADER="Generated by install.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ)."
if [ -n "$COMMENT" ]; then
    HEADER="$HEADER $COMMENT"
fi

{
    echo "# $HEADER"
    echo "# Do not commit this file. Settings and secrets live outside the repository."
    if [ -f "$ENV_FILE" ]; then
        cat "$ENV_FILE"
    fi
} > "$TMP_ENV"

upsert_env_line "$TMP_ENV" CONTACT "$CONTACT"
upsert_env_line "$TMP_ENV" PORT "$PORT"
upsert_env_line "$TMP_ENV" MIN_KILLS "$MIN_KILLS"
upsert_env_line "$TMP_ENV" MIN_PILOTS "$MIN_PILOTS"
upsert_env_line "$TMP_ENV" GANG_MIN "$GANG_MIN"
upsert_env_line "$TMP_ENV" GANG_MAX "$GANG_MAX"
upsert_env_line "$TMP_ENV" FIGHT_WINDOW "$FIGHT_WINDOW"
upsert_env_line "$TMP_ENV" KEEP "$KEEP"
upsert_env_line "$TMP_ENV" BACKFILL "$BACKFILL"
upsert_env_line "$TMP_ENV" MAX_SESSIONS "$MAX_SESSIONS"
upsert_env_line "$TMP_ENV" EXCLUDE_ALLIANCES "$EXCLUDE_ALLIANCES"
upsert_env_line "$TMP_ENV" DOTLAN_ENABLED "$DOTLAN_ENABLED"
upsert_env_line "$TMP_ENV" EVE_CLIENT_ID "$EVE_CLIENT_ID"
upsert_env_line "$TMP_ENV" EVE_CLIENT_SECRET "$EVE_CLIENT_SECRET"
upsert_env_line "$TMP_ENV" EVE_REDIRECT_URI "$EVE_REDIRECT_URI"
upsert_env_line "$TMP_ENV" PUBLIC_URL "$PUBLIC_URL"
upsert_env_line "$TMP_ENV" DARKSIDE_PASSWORD "$DARKSIDE_PASSWORD"
upsert_env_line "$TMP_ENV" ALERT_WEBHOOK_URL "$ALERT_WEBHOOK_URL"
upsert_env_line "$TMP_ENV" ALERT_SYSTEMS "$ALERT_SYSTEMS"
[ -n "$SSE_MAX" ] && upsert_env_line "$TMP_ENV" SSE_MAX "$SSE_MAX"
[ -n "$MAX_CONNECTIONS" ] && upsert_env_line "$TMP_ENV" MAX_CONNECTIONS "$MAX_CONNECTIONS"

{
    echo "# $HEADER"
    echo "# Web server settings; not passed to the application."
    echo "ZAMES_DOMAIN=$DOMAIN"
    echo "ZAMES_WEB_SERVER=$WEB_SERVER"
    if [ "$WEB_SERVER" = "nginx" ]; then
        echo "ZAMES_NGINX_MODE=$WEB_MODE"
    fi
    echo "ZAMES_WEB_CONFIG=$WEB_CONFIG"
    echo "ZAMES_WEB_SERVICE=$WEB_SERVICE"
    echo "ZAMES_TLS_CERT=$TLS_CERT"
    echo "ZAMES_TLS_KEY=$TLS_KEY"
} > "$TMP_CONF"

"$PYTHON" "$APP_DIR/webguard.py" --check --conf "$TMP_CONF" --env "$TMP_ENV" \
    || die "проверка конфигурации не прошла; существующие файлы в $ETC_DIR не изменены"

install -o root -g root -m 0600 "$TMP_ENV" "$ENV_FILE" \
    || die "не удалось записать $ENV_FILE"
install -o root -g root -m 0600 "$TMP_CONF" "$CONF_FILE" \
    || die "не удалось записать $CONF_FILE"
ok "Настройки записаны в $ETC_DIR"

# --- Проверка порта ---
step "Проверяю порт $PORT"
if port_in_use "$PORT" && ! port_is_zames "$PORT"; then
    die "port $PORT is already in use by another process; choose a free PORT in $ENV_FILE"
fi
if port_is_zames "$PORT"; then
    info "порт $PORT уже обслуживается службой $SERVICE"
fi
ok "Порт $PORT свободен"

# --- systemd ---
step "Устанавливаю службы systemd"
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
install -d -o root -g root -m 0755 /usr/local/bin
if ! printf '#!/bin/sh\nexec bash %s/menu.sh "$@"\n' "$APP_DIR" > /usr/local/bin/zames; then
    die "cannot write /usr/local/bin/zames"
fi
chmod 0755 /usr/local/bin/zames
systemctl daemon-reload
ok "Службы systemd установлены"

step "Запускаю службу $SERVICE"
systemctl enable "$SERVICE" >/dev/null
if ! systemctl restart "$SERVICE"; then
    journalctl -u "$SERVICE" -n 60 --no-pager >&2 || true
    die "$SERVICE failed to start"
fi
ok "Служба $SERVICE запущена"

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

step "Жду healthcheck на 127.0.0.1:$PORT"
if ! wait_health; then
    journalctl -u "$SERVICE" -n 80 --no-pager >&2 || true
    die "$SERVICE is not healthy on 127.0.0.1:$PORT"
fi
ok "Служба отвечает на 127.0.0.1:$PORT"

step "Настраиваю веб-сервер"
if ! "$PYTHON" "$APP_DIR/webguard.py"; then
    die "web server site block failed; app is running, web guard timer is NOT enabled"
fi

systemctl enable "$GUARD_TIMER" >/dev/null
systemctl restart "$GUARD_TIMER"
ok "Веб-сервер настроен, таймер $GUARD_TIMER включён"

bar_end
printf '%s✔ Установка завершена%s\n' "$C_GREEN$C_BOLD" "$C_RESET"
echo "[install] $SERVICE работает на 127.0.0.1:$PORT; $GUARD_TIMER включён"
echo "[install] сайт: https://$DOMAIN (после обновления DNS/сертификата проверьте curl -I https://$DOMAIN/)"
echo "[install] настройки: sudo zames settings (или пункт 7 в sudo zames); параметры установки: bash $0 --help"
echo "[install] мастер первичной настройки и домена: sudo zames wizard"
echo "[install] обновление: sudo zames update (или sudo bash $APP_DIR/deploy.sh)"
