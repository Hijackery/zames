#!/usr/bin/env bash
set -Eeuo pipefail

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

die() {
    echo "[install] ERROR: $*" >&2
    exit 1
}

warn() {
    echo "[install] WARNING: $*" >&2
}

hint() {
    printf '  Подсказка: %s\n' "$*"
}

ask_value() {
    local __resultvar="$1" __prompt="$2" __default="${3:-}" __answer
    while true; do
        if [ -n "$__default" ]; then
            if ! IFS= read -r -p "$__prompt [$__default]: " __answer; then
                echo
                die "установка отменена"
            fi
            __answer="${__answer:-$__default}"
        else
            if ! IFS= read -r -p "$__prompt: " __answer; then
                echo
                die "установка отменена"
            fi
        fi
        if [ -n "$__answer" ]; then
            printf -v "$__resultvar" '%s' "$__answer"
            return 0
        fi
        echo "Значение не может быть пустым."
    done
}

ask_yes_no() {
    local __prompt="$1" __default="${2:-n}" __answer
    while true; do
        if ! IFS= read -r -p "$__prompt [$__default]: " __answer; then
            echo
            die "установка отменена"
        fi
        __answer="${__answer:-$__default}"
        case "$__answer" in
            y|Y|yes|YES|Yes|д|Д|да|ДА|Да) return 0 ;;
            n|N|no|NO|No|н|Н|нет|НЕТ|Нет) return 1 ;;
            *) echo "Введите да или нет." ;;
        esac
    done
}

ask_allow_empty() {
    local __resultvar="$1" __prompt="$2" __default="${3:-}" __answer
    if [ -n "$__default" ]; then
        if ! IFS= read -r -p "$__prompt [$__default]: " __answer; then
            echo
            die "установка отменена"
        fi
        __answer="${__answer:-$__default}"
    else
        if ! IFS= read -r -p "$__prompt: " __answer; then
            echo
            die "установка отменена"
        fi
    fi
    printf -v "$__resultvar" '%s' "$__answer"
}

ask_secret_keep() {
    local __resultvar="$1" __prompt="$2" __existing="${3:-}" __answer
    while true; do
        printf '%s: ' "$__prompt" >&2
        if ! IFS= read -r -s __answer; then
            echo >&2
            die "установка отменена"
        fi
        echo >&2
        if [ -z "$__answer" ] && [ -n "$__existing" ]; then
            __answer="$__existing"
        fi
        if [ -n "$__answer" ]; then
            printf -v "$__resultvar" '%s' "$__answer"
            return 0
        fi
        echo "Значение не может быть пустым (Enter — оставить текущее, если оно есть)." >&2
    done
}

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
    elif [ "$caddy_active" -eq 0 ] && [ "$nginx_active" -eq 0 ]; then
        if command -v caddy >/dev/null 2>&1 && ! command -v nginx >/dev/null 2>&1; then
            printf 'caddy'
        elif command -v nginx >/dev/null 2>&1 && ! command -v caddy >/dev/null 2>&1; then
            printf 'nginx'
        fi
    fi
}

if [ "$(id -u)" -ne 0 ]; then
    die "run with sudo: sudo $0"
fi

if [[ ! "$INSTALL_DIR" =~ ^/[A-Za-z0-9._/-]+$ ]]; then
    die "unsupported install path: $INSTALL_DIR"
fi
case "/$INSTALL_DIR/" in
    */../*) die "unsupported install path: $INSTALL_DIR" ;;
esac

for file in app.py index.html webguard.py install.sh deploy.sh menu.sh systemd/zames.service \
            systemd/zames-web-guard.service systemd/zames-web-guard.timer \
            deploy/zames.env.example deploy/deploy.conf.example; do
    [ -f "$SOURCE_DIR/$file" ] || die "missing $SOURCE_DIR/$file"
done
[ -d "$SOURCE_DIR/.git" ] || die "$SOURCE_DIR is not a git checkout; clone the repository first"

for cmd in systemctl git curl ss useradd install stat sed awk grep tr mktemp; do
    command -v "$cmd" >/dev/null 2>&1 || die "required command not found: $cmd"
done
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
BRANCH="$(git -c safe.directory="$SOURCE_DIR" -C "$SOURCE_DIR" symbolic-ref --quiet --short HEAD)" \
    || die "detached HEAD is not supported; checkout a branch first"

echo
echo "=== Zames: мастер установки ==="
echo "Исходный репозиторий: $SOURCE_DIR (ветка $BRANCH)"
echo "Каталог установки:    $INSTALL_DIR"
echo "Перед каждым вопросом мастер пишет, где взять значение. Значение в [скобках] — по умолчанию, Enter оставит его."
echo

# Значения по умолчанию из уже существующей конфигурации (повторный запуск).
OLD_DOMAIN="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_DOMAIN)")"
OLD_SERVER="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_WEB_SERVER)")"
OLD_CONFIG="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_WEB_CONFIG)")"
OLD_WEB_SERVICE="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_WEB_SERVICE)")"
OLD_NGINX_MODE="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_NGINX_MODE)")"
OLD_CERT="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_TLS_CERT)")"
OLD_KEY="$(clean_value "$(read_file_value "$CONF_FILE" ZAMES_TLS_KEY)")"
OLD_CONTACT="$(clean_value "$(read_file_value "$ENV_FILE" CONTACT)")"
OLD_PORT="$(read_file_value "$ENV_FILE" PORT)"
OLD_MIN_KILLS="$(int_default "$(read_file_value "$ENV_FILE" MIN_KILLS)" 10 1)"
OLD_MIN_PILOTS="$(int_default "$(read_file_value "$ENV_FILE" MIN_PILOTS)" 20 1)"
OLD_GANG_MIN="$(int_default "$(read_file_value "$ENV_FILE" GANG_MIN)" 3 1)"
OLD_GANG_MAX="$(int_default "$(read_file_value "$ENV_FILE" GANG_MAX)" 40 1)"
OLD_FIGHT_WINDOW="$(int_default "$(read_file_value "$ENV_FILE" FIGHT_WINDOW)" 900 60)"
OLD_KEEP="$(int_default "$(read_file_value "$ENV_FILE" KEEP)" 21600 60)"
[ "$OLD_KEEP" -lt 21600 ] && OLD_KEEP=21600
OLD_BACKFILL="$(int_default "$(read_file_value "$ENV_FILE" BACKFILL)" 600 0)"
OLD_MAX_SESSIONS="$(int_default "$(read_file_value "$ENV_FILE" MAX_SESSIONS)" 500 1)"
OLD_EXCLUDE="$(clean_value "$(read_file_value "$ENV_FILE" EXCLUDE_ALLIANCES)")"
[ -n "$OLD_EXCLUDE" ] || OLD_EXCLUDE="99004804"
OLD_SSO_ID="$(clean_value "$(read_file_value "$ENV_FILE" EVE_CLIENT_ID)")"
OLD_SSO_SECRET="$(clean_value "$(read_file_value "$ENV_FILE" EVE_CLIENT_SECRET)")"
OLD_SSO_REDIRECT="$(clean_value "$(read_file_value "$ENV_FILE" EVE_REDIRECT_URI)")"
OLD_SSO_PUBLIC="$(clean_value "$(read_file_value "$ENV_FILE" PUBLIC_URL)")"

if systemctl is-active --quiet apache2 2>/dev/null || systemctl is-active --quiet httpd 2>/dev/null; then
    warn "на сервере активен Apache; этот установщик поддерживает только Caddy и nginx."
fi

# --- Домен ---
DEFAULT_DOMAIN="$OLD_DOMAIN"
hint "Домен — это адрес, под которым сайт уже открывается по HTTPS. A-запись домена в DNS должна указывать на IP этого сервера. Пример: zames.example.com"
while true; do
    ask_value DOMAIN "Домен сайта (без https://, например zames.example.com)" "$DEFAULT_DOMAIN"
    if validate_domain "$DOMAIN"; then
        break
    fi
    echo "Некорректный домен: $DOMAIN"
    DEFAULT_DOMAIN=""
done

# --- Контакт для R2Z2 ---
DEFAULT_CONTACT="$OLD_CONTACT"
hint "Контакт попадает в User-Agent при запросах к ленте zKillboard. Укажите свой email или ник в EVE. На сайте он не показывается."
while true; do
    ask_value CONTACT "Контакт для zKillboard R2Z2 (email или ник)" "$DEFAULT_CONTACT"
    if [ "$CONTACT" != "CHANGE_ME" ] && [ "$CONTACT" != "you@example.com" ]; then
        break
    fi
    echo "Укажите реальный контакт, а не CHANGE_ME."
    DEFAULT_CONTACT=""
done

# --- Локальный порт ---
DEFAULT_PORT="$OLD_PORT"
if ! [[ "$DEFAULT_PORT" =~ ^[0-9]+$ ]] || [ "$DEFAULT_PORT" -lt 1024 ] || [ "$DEFAULT_PORT" -gt 65535 ]; then
    DEFAULT_PORT="$(find_free_port)"
fi
hint "Порт, на котором приложение будет слушать только 127.0.0.1. Открывать его в firewall не нужно. По умолчанию берётся свободный из 18080–18099."
while true; do
    ask_value PORT "Локальный порт приложения на 127.0.0.1" "$DEFAULT_PORT"
    if ! [[ "$PORT" =~ ^[0-9]+$ ]] || [ "$PORT" -lt 1024 ] || [ "$PORT" -gt 65535 ]; then
        echo "PORT должен быть целым числом в диапазоне 1024..65535."
        continue
    fi
    if port_usable "$PORT"; then
        break
    fi
    echo "Порт $PORT уже занят другим процессом; выберите другой."
done

# --- Веб-сервер и его конфигурация ---
DETECTED_SERVER="$(detect_default_server || true)"
DEFAULT_SERVER="$OLD_SERVER"
[ -n "$DEFAULT_SERVER" ] || DEFAULT_SERVER="$DETECTED_SERVER"
if [ -n "$DETECTED_SERVER" ]; then
    hint "На сервере уже запущен $DETECTED_SERVER. Обычно это и есть нужный вариант."
else
    hint "Мастер не нашёл запущенный Caddy или nginx. Укажите веб-сервер, который обслуживает сайт: caddy или nginx. Посмотреть: systemctl status caddy или systemctl status nginx."
fi
while true; do
    ask_value WEB_SERVER "Существующий веб-сервер (caddy/nginx)" "$DEFAULT_SERVER"
    case "$WEB_SERVER" in
        caddy|nginx) break ;;
        *) echo "Поддерживаются только caddy и nginx."; DEFAULT_SERVER="" ;;
    esac
done

DEFAULT_WEB_SERVICE="$OLD_WEB_SERVICE"
[ -n "$DEFAULT_WEB_SERVICE" ] || DEFAULT_WEB_SERVICE="$WEB_SERVER"
hint "Имя службы веб-сервера в systemd. Обычно совпадает с названием: caddy или nginx. Посмотреть: systemctl list-units --type=service | grep -E 'caddy|nginx'"
while true; do
    ask_value WEB_SERVICE "Имя systemd-службы веб-сервера" "$DEFAULT_WEB_SERVICE"
    if validate_service "$WEB_SERVICE"; then
        break
    fi
    echo "Некорректное имя службы."
    DEFAULT_WEB_SERVICE="$WEB_SERVER"
done

WEB_MODE=""
if [ "$WEB_SERVER" = "nginx" ]; then
    echo
    echo "Режим nginx:"
    echo "  inline — блок вставляется в основной конфиг (устойчиво к перезаписи nginx.conf)"
    echo "  dropin — отдельный файл сайта, который должен быть включён в основной конфиг"
    echo "  Если не знаете — оставьте inline."
    DEFAULT_MODE="$OLD_NGINX_MODE"
    case "$DEFAULT_MODE" in
        inline|dropin) ;;
        *) DEFAULT_MODE="inline" ;;
    esac
    while true; do
        ask_value WEB_MODE "Режим nginx (inline/dropin)" "$DEFAULT_MODE"
        case "$WEB_MODE" in
            inline|dropin) break ;;
            *) echo "Введите inline или dropin."; DEFAULT_MODE="inline" ;;
        esac
    done
fi

case "$WEB_SERVER:$WEB_MODE" in
    caddy:*) DEFAULT_CONFIG="/etc/caddy/Caddyfile" ;;
    nginx:inline) DEFAULT_CONFIG="/etc/nginx/nginx.conf" ;;
    nginx:dropin) DEFAULT_CONFIG="/etc/nginx/conf.d/zames.conf" ;;
esac
[ -n "$OLD_CONFIG" ] && DEFAULT_CONFIG="$OLD_CONFIG"
if [ "$WEB_SERVER" = "caddy" ]; then
    hint "Файл, в который мастер добавит блок сайта. Для Caddy это обычно /etc/caddy/Caddyfile. Посмотреть: systemctl cat caddy | grep ExecStart"
elif [ "$WEB_MODE" = "dropin" ]; then
    hint "Отдельный файл сайта в каталоге, который подключается в основном конфиге nginx (include /etc/nginx/conf.d/*.conf). Обычно /etc/nginx/conf.d/zames.conf"
else
    hint "Основной конфиг nginx. Обычно /etc/nginx/nginx.conf. Посмотреть: nginx -T | head -n 5"
fi
while true; do
    ask_value WEB_CONFIG "Путь к конфигу веб-сервера" "$DEFAULT_CONFIG"
    if [[ "$WEB_CONFIG" != /* ]]; then
        echo "Нужен абсолютный путь."
        continue
    fi
    if [ "$WEB_SERVER" = "caddy" ] || [ "$WEB_SERVER:${WEB_MODE}" = "nginx:inline" ]; then
        if [ -f "$WEB_CONFIG" ]; then
            break
        fi
        echo "Файл не найден: $WEB_CONFIG"
    else
        if [ -d "$(dirname "$WEB_CONFIG")" ]; then
            break
        fi
        echo "Каталог для drop-in файла не найден: $(dirname "$WEB_CONFIG")"
    fi
done

TLS_CERT=""
TLS_KEY=""
if [ "$WEB_SERVER" = "nginx" ]; then
    hint "Сертификат уже должен быть на сервере. Обычно это /etc/letsencrypt/live/$DOMAIN/fullchain.pem от certbot. Посмотреть: grep -r ssl_certificate /etc/nginx"
    CERT_DEFAULT="$OLD_CERT"
    if [ -z "$CERT_DEFAULT" ] && [ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
        CERT_DEFAULT="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
    fi
    while true; do
        if [ -n "$CERT_DEFAULT" ]; then
            ask_value TLS_CERT "Путь к fullchain.pem" "$CERT_DEFAULT"
        else
            ask_value TLS_CERT "Путь к fullchain.pem (сертификат уже должен существовать)"
        fi
        if [ -f "$TLS_CERT" ]; then
            break
        fi
        echo "Сертификат не найден: $TLS_CERT. Получите его (например, certbot) и повторите."
        CERT_DEFAULT=""
    done

    hint "Приватный ключ сайта. Обычно /etc/letsencrypt/live/$DOMAIN/privkey.pem. Посмотреть: grep -r ssl_certificate_key /etc/nginx"
    KEY_DEFAULT="$OLD_KEY"
    if [ -z "$KEY_DEFAULT" ] && [ -f "/etc/letsencrypt/live/$DOMAIN/privkey.pem" ]; then
        KEY_DEFAULT="/etc/letsencrypt/live/$DOMAIN/privkey.pem"
    fi
    while true; do
        if [ -n "$KEY_DEFAULT" ]; then
            ask_value TLS_KEY "Путь к privkey.pem" "$KEY_DEFAULT"
        else
            ask_value TLS_KEY "Путь к privkey.pem"
        fi
        if [ -f "$TLS_KEY" ]; then
            break
        fi
        echo "Приватный ключ не найден: $TLS_KEY"
        KEY_DEFAULT=""
    done
fi

# --- Пороги и лимиты (необязательно) ---
MIN_KILLS="$OLD_MIN_KILLS"
MIN_PILOTS="$OLD_MIN_PILOTS"
GANG_MIN="$OLD_GANG_MIN"
GANG_MAX="$OLD_GANG_MAX"
FIGHT_WINDOW="$OLD_FIGHT_WINDOW"
KEEP="$OLD_KEEP"
BACKFILL="$OLD_BACKFILL"
MAX_SESSIONS="$OLD_MAX_SESSIONS"
EXCLUDE_ALLIANCES="$OLD_EXCLUDE"
if ask_yes_no "Изменить пороги и лимиты приложения? (Enter — оставить как есть)" n; then
    hint "Эти значения можно не менять. Enter оставляет число в скобках."
    while true; do
        ask_value MIN_KILLS "Минимум потерь для боя" "$MIN_KILLS"
        [[ "$MIN_KILLS" =~ ^[0-9]+$ ]] && [ "$MIN_KILLS" -ge 1 ] && break
        echo "Нужно целое число >= 1."
    done
    while true; do
        ask_value MIN_PILOTS "Минимум пилотов для боя" "$MIN_PILOTS"
        [[ "$MIN_PILOTS" =~ ^[0-9]+$ ]] && [ "$MIN_PILOTS" -ge 1 ] && break
        echo "Нужно целое число >= 1."
    done
    while true; do
        ask_value GANG_MIN "Минимум пилотов для ганга" "$GANG_MIN"
        [[ "$GANG_MIN" =~ ^[0-9]+$ ]] && [ "$GANG_MIN" -ge 1 ] && break
        echo "Нужно целое число >= 1."
    done
    while true; do
        ask_value GANG_MAX "Максимум пилотов для ганга" "$GANG_MAX"
        if [[ "$GANG_MAX" =~ ^[0-9]+$ ]] && [ "$GANG_MAX" -ge "$GANG_MIN" ]; then
            break
        fi
        echo "Нужно целое число >= $GANG_MIN."
    done
    while true; do
        ask_value FIGHT_WINDOW "Окно боя, секунд" "$FIGHT_WINDOW"
        [[ "$FIGHT_WINDOW" =~ ^[0-9]+$ ]] && [ "$FIGHT_WINDOW" -ge 60 ] && break
        echo "Нужно целое число >= 60."
    done
    while true; do
        ask_value KEEP "Хранить события, секунд (от 21600 — 6 часов)" "$KEEP"
        [[ "$KEEP" =~ ^[0-9]+$ ]] && [ "$KEEP" -ge 21600 ] && break
        echo "Нужно целое число >= 21600."
    done
    while true; do
        ask_value BACKFILL "История R2Z2 при старте, секунд" "$BACKFILL"
        [[ "$BACKFILL" =~ ^[0-9]+$ ]] && [ "$BACKFILL" -ge 0 ] && break
        echo "Нужно целое число >= 0."
    done
    while true; do
        ask_value MAX_SESSIONS "Максимум активных сессий EVE SSO" "$MAX_SESSIONS"
        [[ "$MAX_SESSIONS" =~ ^[0-9]+$ ]] && [ "$MAX_SESSIONS" -ge 1 ] && break
        echo "Нужно целое число >= 1."
    done
    ask_allow_empty EXCLUDE_ALLIANCES "Исключаемые альянсы через запятую (можно пусто)" "$EXCLUDE_ALLIANCES"
fi

# --- EVE SSO (необязательно) ---
EVE_CLIENT_ID="$OLD_SSO_ID"
EVE_CLIENT_SECRET="$OLD_SSO_SECRET"
EVE_REDIRECT_URI="$OLD_SSO_REDIRECT"
PUBLIC_URL="$OLD_SSO_PUBLIC"
SSO_DEFAULT="n"
if [ -n "$EVE_CLIENT_ID" ] || [ -n "$EVE_CLIENT_SECRET" ]; then
    SSO_DEFAULT="y"
fi
if ask_yes_no "Настроить вход через EVE SSO?" "$SSO_DEFAULT"; then
    hint "Client ID и Client Secret покажет https://developers.eveonline.com/ в карточке приложения: Applications -> Create New Application. Redirect URI: https://$DOMAIN/auth/callback, scopes: esi-location.read_location.v1 esi-location.read_ship_type.v1. Без SSO вход на сайт просто не показывается."
    ask_value EVE_CLIENT_ID "EVE Client ID" "$EVE_CLIENT_ID"
    if [ -n "$EVE_CLIENT_SECRET" ]; then
        ask_secret_keep EVE_CLIENT_SECRET "EVE Client Secret (Enter — оставить текущий)" "$EVE_CLIENT_SECRET"
    else
        ask_secret_keep EVE_CLIENT_SECRET "EVE Client Secret" ""
    fi
    REDIRECT_DEFAULT="$EVE_REDIRECT_URI"
    [ -n "$REDIRECT_DEFAULT" ] || REDIRECT_DEFAULT="https://$DOMAIN/auth/callback"
    hint "Redirect URI — тот же адрес, который вы указали в приложении на developers.eveonline.com."
    ask_value EVE_REDIRECT_URI "EVE Redirect URI" "$REDIRECT_DEFAULT"
    PUBLIC_DEFAULT="$PUBLIC_URL"
    [ -n "$PUBLIC_DEFAULT" ] || PUBLIC_DEFAULT="https://$DOMAIN"
    hint "PUBLIC_URL — адрес сайта с https, обычно https://$DOMAIN"
    ask_value PUBLIC_URL "PUBLIC_URL" "$PUBLIC_DEFAULT"
else
    EVE_CLIENT_ID=""
    EVE_CLIENT_SECRET=""
    EVE_REDIRECT_URI=""
    PUBLIC_URL=""
fi

# --- Git remote для будущих обновлений ---
REMOTE_DEFAULT="https://github.com/Hijackery/zames.git"
echo
echo "Обновления забираются из публичного репозитория по HTTPS. Ключи и доступы не нужны."
hint "Адрес репозитория, из которого брать обновления. Обычно менять не нужно: Enter — по умолчанию."
while true; do
    ask_value REMOTE_URL "Git remote URL для обновлений" "$REMOTE_DEFAULT"
    if [[ "$REMOTE_URL" =~ ^(https://|ssh://|git@)[^[:space:][:cntrl:]]+$ ]]; then
        break
    fi
    echo "Нужен адрес https://, ssh:// или git@ без пробелов."
    REMOTE_DEFAULT=""
done

cat <<EOF

Проверьте настройки:
  Домен:            $DOMAIN
  Контакт R2Z2:     $CONTACT
  Локальный порт:   127.0.0.1:$PORT
  Веб-сервер:       $WEB_SERVER (служба $WEB_SERVICE)
  Конфиг:           $WEB_CONFIG${WEB_MODE:+ (режим $WEB_MODE)}
  TLS:              ${TLS_CERT:-автоматически (Caddy)}${TLS_KEY:+ / $TLS_KEY}
  Установка:        $INSTALL_DIR
  Git remote:       $REMOTE_URL (ветка $BRANCH)
  EVE SSO:          $([ -n "$EVE_CLIENT_ID" ] && echo да || echo нет)
EOF
echo
if ! ask_yes_no "Продолжить установку?" y; then
    echo "[install] отменено; изменения не вносились."
    exit 0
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

{
    echo "# Generated by install.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ)."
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
    echo "# Generated by install.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ)."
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
echo "[install] меню управления: sudo zames"
echo "[install] обновление: sudo zames update (или sudo bash $APP_DIR/deploy.sh)"
