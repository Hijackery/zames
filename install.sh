#!/usr/bin/env bash
set -Eeuo pipefail

# Zames: non-interactive installer.
# All values come from command line options or environment variables.
# See --help for all options and variables.

SOURCE_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
INSTALL_DIR="${ZAMES_INSTALL_DIR:-/opt/zames}"
APP_DIR="$SOURCE_DIR"
APP_USER="zames"
ETC_DIR="/etc/zames"
ENV_FILE="$ETC_DIR/zames.env"
CONF_FILE="$ETC_DIR/deploy.conf"
UNIT_DIR="/etc/systemd/system"
SERVICE="zames.service"
GUARD_SERVICE="zames-web-guard.service"
GUARD_TIMER="zames-web-guard.timer"
REMOTE_URL="${ZAMES_REMOTE_URL:-https://github.com/Hijackery/zames.git}"

die() {
    echo "[install] ERROR: $*" >&2
    exit 1
}

warn() {
    echo "[install] WARNING: $*" >&2
}

usage() {
    cat <<'USAGE'
Установка Zames без вопросов в терминале.
Все значения передаются параметрами или переменными окружения.
Если обязательного значения нет или оно неверное, установка
завершается с ошибкой и пишет, что именно указать.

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
  --dry-run                   Только проверить значения и напечатать настройки.
  -h, --help                  Эта справка.

Необязательные параметры приложения (если не заданы, берутся значения
из уже существующего /etc/zames/zames.env или значения по умолчанию):
  MIN_KILLS (10), MIN_PILOTS (20), GANG_MIN (3), GANG_MAX (40),
  FIGHT_WINDOW (900), KEEP (21600), BACKFILL (600), MAX_SESSIONS (500),
  EXCLUDE_ALLIANCES (99004804),
  EVE_CLIENT_ID, EVE_CLIENT_SECRET, EVE_REDIRECT_URI, PUBLIC_URL (EVE SSO).

Пример:
  sudo ZAMES_DOMAIN=zames.example.com CONTACT=me@example.com \
       ZAMES_WEB_SERVER=caddy ZAMES_WEB_SERVICE=caddy bash install.sh
USAGE
}

# Никаких вопросов в терминале: если скрипт пришёл через curl | bash
# и stdin занят трубой, читать с клавиатуры не нужно и нельзя.
if [ ! -t 0 ]; then
    exec </dev/null
fi

read_file_value() {
    local file="$1" key="$2"
    [ -f "$file" ] || return 0
    sed -n "s/^[[:space:]]*${key}[[:space:]]*=[[:space:]]*//p" "$file" \
        | tail -n 1 | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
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
        --eve-client-id) need_value "$@"; OPT_SSO_ID="$2"; shift 2 ;;
        --eve-client-secret) need_value "$@"; OPT_SSO_SECRET="$2"; shift 2 ;;
        --eve-redirect-uri) need_value "$@"; OPT_SSO_REDIRECT="$2"; shift 2 ;;
        --public-url) need_value "$@"; OPT_SSO_PUBLIC="$2"; shift 2 ;;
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
[ "$KEEP" -lt 21600 ] && KEEP=21600
BACKFILL="${OPT_BACKFILL:-${BACKFILL:-$(int_default "$(read_file_value "$ENV_FILE" BACKFILL)" 600 0)}}"
MAX_SESSIONS="${OPT_MAX_SESSIONS:-${MAX_SESSIONS:-$(int_default "$(read_file_value "$ENV_FILE" MAX_SESSIONS)" 500 1)}}"
EXCLUDE_ALLIANCES="${OPT_EXCLUDE:-${EXCLUDE_ALLIANCES:-$(clean_value "$(read_file_value "$ENV_FILE" EXCLUDE_ALLIANCES)")}}"
[ -n "$EXCLUDE_ALLIANCES" ] || EXCLUDE_ALLIANCES="99004804"
EVE_CLIENT_ID="${OPT_SSO_ID:-${EVE_CLIENT_ID:-$(clean_value "$(read_file_value "$ENV_FILE" EVE_CLIENT_ID)")}}"
EVE_CLIENT_SECRET="${OPT_SSO_SECRET:-${EVE_CLIENT_SECRET:-$(clean_value "$(read_file_value "$ENV_FILE" EVE_CLIENT_SECRET)")}}"
EVE_REDIRECT_URI="${OPT_SSO_REDIRECT:-${EVE_REDIRECT_URI:-$(clean_value "$(read_file_value "$ENV_FILE" EVE_REDIRECT_URI)")}}"
PUBLIC_URL="${OPT_SSO_PUBLIC:-${PUBLIC_URL:-$(clean_value "$(read_file_value "$ENV_FILE" PUBLIC_URL)")}}"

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
check_int MIN_KILLS "$MIN_KILLS" 1
check_int MIN_PILOTS "$MIN_PILOTS" 1
check_int GANG_MIN "$GANG_MIN" 1
check_int GANG_MAX "$GANG_MAX" "$GANG_MIN"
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
for file in app.py index.html webguard.py install.sh deploy.sh menu.sh systemd/zames.service \
            systemd/zames-web-guard.service systemd/zames-web-guard.timer \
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
if [ "$SOURCE_DIR" != "$INSTALL_DIR" ]; then
    echo "[install] клонирую $SOURCE_DIR -> $INSTALL_DIR"
    git -c safe.directory="$SOURCE_DIR" clone --quiet --no-hardlinks "$SOURCE_DIR" "$INSTALL_DIR" \
        || die "cannot copy repository to $INSTALL_DIR"
    chown -R root:root "$INSTALL_DIR"
    APP_DIR="$INSTALL_DIR"
fi
[ "$(stat -c '%u' "$APP_DIR")" = "0" ] || die "repository must be owned by root: sudo chown -R root:root $APP_DIR"
git -C "$APP_DIR" remote set-url origin "$REMOTE_URL"
git -C "$APP_DIR" checkout --quiet "$BRANCH" 2>/dev/null || true
git -C "$APP_DIR" branch --set-upstream-to="origin/$BRANCH" "$BRANCH" >/dev/null 2>&1 || true

for file in app.py index.html webguard.py install.sh deploy.sh menu.sh systemd/zames.service \
            systemd/zames-web-guard.service systemd/zames-web-guard.timer; do
    [ -f "$APP_DIR/$file" ] || die "missing $APP_DIR/$file after install copy"
done

# --- Пользователь и конфиги ---
if ! id -u "$APP_USER" >/dev/null 2>&1; then
    NOLOGIN="$(command -v nologin || true)"
    NOLOGIN="${NOLOGIN:-/usr/sbin/nologin}"
    useradd --system --no-create-home --home-dir /var/lib/zames --shell "$NOLOGIN" "$APP_USER" \
        || die "cannot create service user $APP_USER"
    echo "[install] created system user $APP_USER"
fi

umask 077
install -d -o root -g root -m 0700 "$ETC_DIR"

HEADER="Generated by install.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ)."
if [ -n "$COMMENT" ]; then
    HEADER="$HEADER $COMMENT"
fi

{
    echo "# $HEADER"
    echo "# Do not commit this file. Settings and secrets live outside the repository."
    echo "CONTACT=$CONTACT"
    echo "PORT=$PORT"
    echo "MIN_KILLS=$MIN_KILLS"
    echo "MIN_PILOTS=$MIN_PILOTS"
    echo "GANG_MIN=$GANG_MIN"
    echo "GANG_MAX=$GANG_MAX"
    echo "FIGHT_WINDOW=$FIGHT_WINDOW"
    echo "KEEP=$KEEP"
    echo "BACKFILL=$BACKFILL"
    echo "MAX_SESSIONS=$MAX_SESSIONS"
    echo "EXCLUDE_ALLIANCES=$EXCLUDE_ALLIANCES"
    echo "EVE_CLIENT_ID=$EVE_CLIENT_ID"
    echo "EVE_CLIENT_SECRET=$EVE_CLIENT_SECRET"
    echo "EVE_REDIRECT_URI=$EVE_REDIRECT_URI"
    echo "PUBLIC_URL=$PUBLIC_URL"
} > "$ENV_FILE"
chown root:root "$ENV_FILE"
chmod 0600 "$ENV_FILE"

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
} > "$CONF_FILE"
chown root:root "$CONF_FILE"
chmod 0600 "$CONF_FILE"

"$PYTHON" "$APP_DIR/webguard.py" --check \
    || die "проверка конфигурации не прошла; исправьте $CONF_FILE/$ENV_FILE и запустите install.sh снова"

# --- Проверка порта ---
if port_in_use "$PORT" && ! port_is_zames "$PORT"; then
    die "port $PORT is already in use by another process; choose a free PORT in $ENV_FILE"
fi
if port_is_zames "$PORT"; then
    echo "[install] port $PORT is already used by $SERVICE"
fi

# --- systemd ---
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
echo "[install] сайт: https://$DOMAIN (после обновления DNS/сертификата проверьте curl -I https://$DOMAIN/)"
echo "[install] настройки меняются параметрами install.sh (см. --help); меню управления: sudo zames"
echo "[install] обновление: sudo zames update (или sudo bash $APP_DIR/deploy.sh)"
