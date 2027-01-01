#!/usr/bin/env bash
set -Eeuo pipefail

SELF="${BASH_SOURCE[0]}"
if command -v readlink >/dev/null 2>&1; then
    resolved="$(readlink -f -- "$SELF" 2>/dev/null || true)"
    if [ -n "$resolved" ]; then
        SELF="$resolved"
    fi
fi
APP_DIR="$(cd -- "$(dirname -- "$SELF")" && pwd -P)"
ENV_FILE="/etc/zames/zames.env"
CONF_FILE="/etc/zames/deploy.conf"
SERVICE="zames.service"
GUARD_SERVICE="zames-web-guard.service"
GUARD_TIMER="zames-web-guard.timer"
PORT=""

die() {
    echo "[zames] ERROR: $*" >&2
    exit 1
}

warn() {
    echo "[zames] WARNING: $*" >&2
}

read_file_value() {
    local file="$1" key="$2"
    [ -f "$file" ] || return 0
    sed -n "s/^[[:space:]]*${key}[[:space:]]*=[[:space:]]*//p" "$file" \
        | tail -n 1 | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

ensure_tty() {
    [ -t 0 ] || die "меню вводит команды с клавиатуры; запустите его в терминале: sudo zames"
}

load_port() {
    PORT="$(read_file_value "$ENV_FILE" PORT)"
    if ! [[ "$PORT" =~ ^[0-9]+$ ]]; then
        PORT=""
    fi
}

wait_health() {
    local tries="${1:-40}" i=0
    [ -n "$PORT" ] || return 1
    while [ "$i" -lt "$tries" ]; do
        if curl -fsS --max-time 4 "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1; then
            return 0
        fi
        sleep 3
        i=$((i + 1))
    done
    return 1
}

show_status() {
    load_port
    local active timer domain server port_line health commit branch
    active="$(systemctl is-active "$SERVICE" 2>/dev/null || true)"
    timer="$(systemctl is-active "$GUARD_TIMER" 2>/dev/null || true)"
    domain="$(read_file_value "$CONF_FILE" ZAMES_DOMAIN)"
    server="$(read_file_value "$CONF_FILE" ZAMES_WEB_SERVER)"
    echo
    echo "=== Zames: статус ==="
    echo "Приложение:   ${active:-unknown} ($SERVICE)"
    echo "Порт:         127.0.0.1:${PORT:-<не задан>}"
    echo "Домен:        ${domain:-<не задан>}"
    echo "Веб-сервер:   ${server:-<не задан>}"
    echo "Таймер:       ${timer:-unknown} ($GUARD_TIMER)"
    if [ -n "$PORT" ]; then
        health="$(curl -fsS --max-time 4 "http://127.0.0.1:${PORT}/healthz" 2>/dev/null || true)"
        if [ -n "$health" ]; then
            echo "Health:       $health"
        else
            echo "Health:       недоступен"
        fi
    fi
    if [ -d "$APP_DIR/.git" ]; then
        branch="$(git -C "$APP_DIR" symbolic-ref --quiet --short HEAD 2>/dev/null || echo '?')"
        commit="$(git -C "$APP_DIR" log -1 --format='%h %s' 2>/dev/null || true)"
        echo "Ветка:        $branch"
        echo "Коммит:       ${commit:-?}"
    fi
    echo
}

show_config() {
    echo
    echo "=== /etc/zames/zames.env (секрет скрыт) ==="
    if [ -f "$ENV_FILE" ]; then
        sed -E 's/^(EVE_CLIENT_SECRET=).*/\1<hidden>/' "$ENV_FILE"
    else
        echo "файл не найден"
    fi
    echo
    echo "=== /etc/zames/deploy.conf ==="
    if [ -f "$CONF_FILE" ]; then
        cat "$CONF_FILE"
    else
        echo "файл не найден"
    fi
    echo
}

show_logs() {
    echo
    echo "=== zames.service (последние 60 строк) ==="
    journalctl -u "$SERVICE" -n 60 --no-pager 2>&1 || true
    echo
    echo "=== zames-web-guard.service (последние 20 строк) ==="
    journalctl -u "$GUARD_SERVICE" -n 20 --no-pager 2>&1 || true
    echo
}

set_file_value() {
    local file="$1" key="$2" value="$3" tmp line found=0
    tmp="$(mktemp "${file}.XXXXXX")" || return 1
    while IFS= read -r line || [ -n "$line" ]; do
        if [[ "$line" =~ ^[[:space:]]*${key}[[:space:]]*= ]]; then
            if [ "$found" -eq 0 ]; then
                printf '%s=%s\n' "$key" "$value"
                found=1
            fi
        else
            printf '%s\n' "$line"
        fi
    done < "$file" > "$tmp"
    if [ "$found" -eq 0 ]; then
        printf '%s=%s\n' "$key" "$value" >> "$tmp"
    fi
    chown root:root "$tmp" 2>/dev/null || true
    chmod 0600 "$tmp" || { rm -f "$tmp"; return 1; }
    mv -f "$tmp" "$file"
}

prompt_new_value() {
    local label="$1" current="$2" secret="${3:-0}"
    if [ "$secret" -eq 1 ]; then
        printf '%s%s (пусто — отмена): ' "$label" "${current:+ [скрыто]}"
        if ! IFS= read -r -s REPLY; then
            printf '\n'
            return 1
        fi
        printf '\n'
    else
        if [ -n "$current" ]; then
            printf '%s [%s] (пусто — отмена): ' "$label" "$current"
        else
            printf '%s (пусто — отмена): ' "$label"
        fi
        IFS= read -r REPLY || return 1
    fi
    case "$REPLY" in *$'\r'*) echo "  Недопустимый символ." >&2; return 1 ;; esac
    [ -n "$REPLY" ] || return 1
    return 0
}

validate_uint() {
    local label="$1" value="$2" minimum="$3" maximum="$4"
    if [[ ! "$value" =~ ^(0|[1-9][0-9]{0,8})$ ]]; then
        echo "  $label: нужно целое число." >&2
        return 1
    fi
    if [ "$value" -lt "$minimum" ] || [ "$value" -gt "$maximum" ]; then
        echo "  $label: допустимо от $minimum до $maximum." >&2
        return 1
    fi
    return 0
}

validate_domain() {
    [[ "$1" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] && [[ "$1" != *..* ]]
}

validate_service() {
    [[ "$1" =~ ^[A-Za-z0-9_.@-]+$ ]]
}

save_env_setting() {
    local key="$1" value="$2" tmpdir old_env old_conf
    tmpdir="$(mktemp -d "${TMPDIR:-/tmp}/zames-settings.XXXXXX")" || {
        warn "не удалось создать временный каталог"
        return 1
    }
    chmod 0700 "$tmpdir"
    cp -p "$ENV_FILE" "$tmpdir/zames.env"
    cp -p "$CONF_FILE" "$tmpdir/deploy.conf"
    cp -p "$ENV_FILE" "$tmpdir/old.env"
    cp -p "$CONF_FILE" "$tmpdir/old.conf"
    if ! set_file_value "$tmpdir/zames.env" "$key" "$value"; then
        warn "не удалось подготовить новый $ENV_FILE"
        rm -rf "$tmpdir"
        return 1
    fi
    if ! python3 "$APP_DIR/webguard.py" --check --conf "$tmpdir/deploy.conf" --env "$tmpdir/zames.env"; then
        warn "проверка настроек не прошла; изменения не применены"
        rm -rf "$tmpdir"
        return 1
    fi
    if ! install -o root -g root -m 0600 "$tmpdir/zames.env" "$ENV_FILE"; then
        warn "не удалось записать $ENV_FILE"
        rm -rf "$tmpdir"
        return 1
    fi
    local web_changed=0
    if [ "$key" = "PORT" ]; then
        if ! python3 "$APP_DIR/webguard.py" --conf "$CONF_FILE" --env "$ENV_FILE"; then
            warn "веб-сервер не принял новый порт; возвращаю прежние настройки"
            install -o root -g root -m 0600 "$tmpdir/old.env" "$ENV_FILE" || true
            install -o root -g root -m 0600 "$tmpdir/old.conf" "$CONF_FILE" || true
            python3 "$APP_DIR/webguard.py" --conf "$CONF_FILE" --env "$ENV_FILE" >/dev/null 2>&1 || true
            rm -rf "$tmpdir"
            return 1
        fi
        web_changed=1
    fi
    if ! restart_app; then
        warn "приложение не запустилось с новой настройкой; возвращаю прежнюю"
        install -o root -g root -m 0600 "$tmpdir/old.env" "$ENV_FILE" || true
        install -o root -g root -m 0600 "$tmpdir/old.conf" "$CONF_FILE" || true
        if [ "$web_changed" -eq 1 ]; then
            python3 "$APP_DIR/webguard.py" --conf "$CONF_FILE" --env "$ENV_FILE" >/dev/null 2>&1 || true
        fi
        restart_app || true
        rm -rf "$tmpdir"
        return 1
    fi
    rm -rf "$tmpdir"
    echo "[zames] настройка $key сохранена"
    return 0
}

save_deploy_setting() {
    local key="$1" value="$2" tmpdir
    tmpdir="$(mktemp -d "${TMPDIR:-/tmp}/zames-settings.XXXXXX")" || {
        warn "не удалось создать временный каталог"
        return 1
    }
    chmod 0700 "$tmpdir"
    cp -p "$ENV_FILE" "$tmpdir/zames.env"
    cp -p "$CONF_FILE" "$tmpdir/deploy.conf"
    cp -p "$ENV_FILE" "$tmpdir/old.env"
    cp -p "$CONF_FILE" "$tmpdir/old.conf"
    if ! set_file_value "$tmpdir/deploy.conf" "$key" "$value"; then
        warn "не удалось подготовить новый $CONF_FILE"
        rm -rf "$tmpdir"
        return 1
    fi
    if ! python3 "$APP_DIR/webguard.py" --check --conf "$tmpdir/deploy.conf" --env "$tmpdir/zames.env"; then
        warn "проверка настроек веб-сервера не прошла; изменения не применены"
        rm -rf "$tmpdir"
        return 1
    fi
    if ! install -o root -g root -m 0600 "$tmpdir/deploy.conf" "$CONF_FILE"; then
        warn "не удалось записать $CONF_FILE"
        rm -rf "$tmpdir"
        return 1
    fi
    if ! python3 "$APP_DIR/webguard.py" --conf "$CONF_FILE" --env "$ENV_FILE"; then
        warn "веб-сервер не принял изменения; возвращаю прежние настройки"
        install -o root -g root -m 0600 "$tmpdir/old.env" "$ENV_FILE" || true
        install -o root -g root -m 0600 "$tmpdir/old.conf" "$CONF_FILE" || true
        python3 "$APP_DIR/webguard.py" --conf "$CONF_FILE" --env "$ENV_FILE" >/dev/null 2>&1 || true
        rm -rf "$tmpdir"
        return 1
    fi
    rm -rf "$tmpdir"
    echo "[zames] настройка $key сохранена"
    return 0
}

edit_env_setting() {
    local key="$1" label="$2" kind="$3" p1="${4:-}" p2="${5:-}" p3="${6:-}"
    local current display new raw max min secret=0
    current="$(read_file_value "$ENV_FILE" "$key")"
    display="$current"
    case "$kind" in
        secret)
            secret=1
            display=""
            ;;
        factor)
            if [[ "$current" =~ ^[0-9]+$ ]] && [ "$p3" -gt 0 ]; then
                display="$((current / p3))"
            fi
            ;;
    esac
    while true; do
        if ! prompt_new_value "$label" "$display" "$secret"; then
            echo "Без изменений."
            return 0
        fi
        raw="$REPLY"
        case "$kind" in
            contact)
                if [ "$raw" = "CHANGE_ME" ] || [ "$raw" = "you@example.com" ]; then
                    echo "  Укажите реальный контакт для zKillboard." >&2
                    continue
                fi
                new="$raw"
                ;;
            text)
                new="$raw"
                ;;
            optional|secret)
                if [ "$raw" = "-" ]; then new=""; else new="$raw"; fi
                ;;
            exclude)
                if [ "$raw" = "-" ]; then new=""; else new="$raw"; fi
                if [ -n "$new" ] && [[ ! "$new" =~ ^[0-9]+(,[0-9]+)*$ ]]; then
                    echo "  Укажите числовые ID через запятую или - чтобы очистить." >&2
                    continue
                fi
                ;;
            int)
                validate_uint "$label" "$raw" "$p1" "$p2" || continue
                new="$raw"
                ;;
            factor)
                validate_uint "$label" "$raw" "$p1" "$p2" || continue
                new="$((raw * p3))"
                ;;
        esac
        case "$key" in
            GANG_MIN)
                max="$(read_file_value "$ENV_FILE" GANG_MAX)"
                if [[ "$max" =~ ^[0-9]+$ ]] && [ "$new" -gt "$max" ]; then
                    echo "  GANG_MIN не может быть больше GANG_MAX ($max). Сначала увеличьте GANG_MAX." >&2
                    continue
                fi
                ;;
            GANG_MAX)
                min="$(read_file_value "$ENV_FILE" GANG_MIN)"
                if [[ "$min" =~ ^[0-9]+$ ]] && [ "$new" -lt "$min" ]; then
                    echo "  GANG_MAX не может быть меньше GANG_MIN ($min)." >&2
                    continue
                fi
                ;;
        esac
        save_env_setting "$key" "$new"
        return $?
    done
}

edit_deploy_setting() {
    local key="$1" label="$2" kind="$3" current new raw
    current="$(read_file_value "$CONF_FILE" "$key")"
    while true; do
        if ! prompt_new_value "$label" "$current"; then
            echo "Без изменений."
            return 0
        fi
        raw="$REPLY"
        case "$kind" in
            domain)
                if ! validate_domain "$raw"; then
                    echo "  Некорректный домен (без https:// и пробелов)." >&2
                    continue
                fi
                new="$raw"
                ;;
            service)
                if ! validate_service "$raw"; then
                    echo "  Допустимы буквы, цифры, точки, _, @ и -." >&2
                    continue
                fi
                new="$raw"
                ;;
            mode)
                if [ "$raw" != "inline" ] && [ "$raw" != "dropin" ]; then
                    echo "  Допустимо inline или dropin." >&2
                    continue
                fi
                new="$raw"
                ;;
            path)
                if [[ "$raw" != /* ]]; then
                    echo "  Нужен абсолютный путь, начинающийся с /." >&2
                    continue
                fi
                new="$raw"
                ;;
            optional_path)
                if [ "$raw" = "-" ]; then new=""; else
                    if [[ "$raw" != /* ]]; then
                        echo "  Нужен абсолютный путь, начинающийся с / (или - чтобы очистить)." >&2
                        continue
                    fi
                    new="$raw"
                fi
                ;;
        esac
        save_deploy_setting "$key" "$new"
        return $?
    done
}

show_settings_menu() {
    load_port
    local contact min_kills min_pilots gang_min gang_max fight_window keep backfill max_sessions exclude dotlan sse_max
    local sso_id sso_secret redirect public_url darkside domain server service web_config nginx_mode tls_cert tls_key
    local fw_min keep_h backfill_min
    contact="$(read_file_value "$ENV_FILE" CONTACT)"
    min_kills="$(read_file_value "$ENV_FILE" MIN_KILLS)"
    min_pilots="$(read_file_value "$ENV_FILE" MIN_PILOTS)"
    gang_min="$(read_file_value "$ENV_FILE" GANG_MIN)"
    gang_max="$(read_file_value "$ENV_FILE" GANG_MAX)"
    fight_window="$(read_file_value "$ENV_FILE" FIGHT_WINDOW)"
    keep="$(read_file_value "$ENV_FILE" KEEP)"
    backfill="$(read_file_value "$ENV_FILE" BACKFILL)"
    max_sessions="$(read_file_value "$ENV_FILE" MAX_SESSIONS)"
sse_max="$(read_file_value "$ENV_FILE" SSE_MAX)"
    exclude="$(read_file_value "$ENV_FILE" EXCLUDE_ALLIANCES)"
    dotlan="$(read_file_value "$ENV_FILE" DOTLAN_ENABLED)"
    sso_id="$(read_file_value "$ENV_FILE" EVE_CLIENT_ID)"
    sso_secret="$(read_file_value "$ENV_FILE" EVE_CLIENT_SECRET)"
    redirect="$(read_file_value "$ENV_FILE" EVE_REDIRECT_URI)"
    public_url="$(read_file_value "$ENV_FILE" PUBLIC_URL)"
    darkside="$(read_file_value "$ENV_FILE" DARKSIDE_PASSWORD)"
    domain="$(read_file_value "$CONF_FILE" ZAMES_DOMAIN)"
    server="$(read_file_value "$CONF_FILE" ZAMES_WEB_SERVER)"
    service="$(read_file_value "$CONF_FILE" ZAMES_WEB_SERVICE)"
    web_config="$(read_file_value "$CONF_FILE" ZAMES_WEB_CONFIG)"
    nginx_mode="$(read_file_value "$CONF_FILE" ZAMES_NGINX_MODE)"
    tls_cert="$(read_file_value "$CONF_FILE" ZAMES_TLS_CERT)"
    tls_key="$(read_file_value "$CONF_FILE" ZAMES_TLS_KEY)"
    fw_min="$fight_window"
    keep_h="$keep"
    backfill_min="$backfill"
    if [[ "$fight_window" =~ ^[0-9]+$ ]]; then fw_min="$((fight_window / 60))"; fi
    if [[ "$keep" =~ ^[0-9]+$ ]]; then keep_h="$((keep / 3600))"; fi
    if [[ "$backfill" =~ ^[0-9]+$ ]]; then backfill_min="$((backfill / 60))"; fi
    echo
    echo "=== Настройки Zames ==="
    echo
    echo "-- Приложение и сбор данных --"
    echo " 1) Контакт R2Z2:             ${contact:-<не задан>}"
    echo " 2) Порт приложения:          ${PORT:-<не задан>}"
    echo " 3) Минимум потерь для боя:   $min_kills"
    echo " 4) Минимум пилотов для боя:  $min_pilots"
    echo " 5) Минимум пилотов для ганга: $gang_min"
    echo " 6) Максимум пилотов для ганга: $gang_max"
    echo " 7) Окно боя, минут:          $fw_min"
    echo " 8) История потерь, часов:    $keep_h"
    echo " 9) Догрузка истории, минут:  $backfill_min"
    echo "10) Максимум сессий:          $max_sessions"
echo "11) Максимум SSE-соединений:  ${sse_max:-<не задан>}"
    echo "11) Исключённые альянсы:      ${exclude:-<нет>}"
    echo
    echo "-- Вход через EVE (SSO) --"
    echo "12) EVE Client ID (SSO):      ${sso_id:-<не задан>}"
    echo "13) EVE Client Secret (SSO):  $([ -n "$sso_secret" ] && echo '<задан, скрыт>' || echo '<не задан>')"
    echo "14) EVE Redirect URI:         ${redirect:-<не задан>}"
    echo "15) Public URL:               ${public_url:-<не задан>}"
    echo
    echo "-- Веб-сервер --"
    echo "     Текущий: $server"
    echo "16) Домен:                    ${domain:-<не задан>}"
    echo "17) Служба веб-сервера:       ${service:-<не задана>}"
    echo "18) Конфиг веб-сервера:       ${web_config:-<не задан>}"
    if [ "$server" = "nginx" ]; then
        echo "19) Режим nginx:              ${nginx_mode:-dropin}"
    else
        echo "19) Режим nginx:              не используется (нужен nginx)"
    fi
    echo "20) TLS сертификат:           ${tls_cert:-<не задан>}"
    echo "21) TLS ключ:                 ${tls_key:-<не задан>}"
    echo "22) Обогащение Dotlan/ESI:    ${dotlan:-1} (1 — включено, 0 — выключено)"
    echo
    echo "-- Доступ --"
    echo "23) Пароль полного доступа:   $([ -n "$darkside" ] && echo '<задан, скрыт>' || echo '<не задан>')"
    echo
    echo "Сменить веб-сервер (caddy/nginx) целиком удобнее мастером: sudo zames wizard"
    echo " 0) Назад"
    echo
}

edit_settings() {
    local choice
    while true; do
        show_settings_menu
        IFS= read -r -p "Номер настройки (0 — назад): " choice || return 0
        case "$choice" in
            0|q|Q|"") return 0 ;;
            1) edit_env_setting CONTACT "Контакт R2Z2" contact ;;
            2) edit_env_setting PORT "Порт приложения" int 1024 65535 ;;
            3) edit_env_setting MIN_KILLS "Минимум потерь для боя" int 1 100000 ;;
            4) edit_env_setting MIN_PILOTS "Минимум пилотов для боя" int 1 100000 ;;
            5) edit_env_setting GANG_MIN "Минимум пилотов для ганга" int 1 10000 ;;
            6) edit_env_setting GANG_MAX "Максимум пилотов для ганга" int 1 10000 ;;
            7) edit_env_setting FIGHT_WINDOW "Окно боя, минут" factor 1 10080 60 ;;
            8) edit_env_setting KEEP "История потерь, часов" factor 6 720 3600 ;;
            9) edit_env_setting BACKFILL "Догрузка истории, минут" factor 0 10080 60 ;;
            10) edit_env_setting MAX_SESSIONS "Максимум сессий" int 1 100000 ;;
            11) edit_env_setting EXCLUDE_ALLIANCES "Исключённые альянсы (ID через запятую, - очистить)" exclude ;;
            12) edit_env_setting EVE_CLIENT_ID "EVE Client ID (SSO, - очистить)" optional ;;
            13) edit_env_setting EVE_CLIENT_SECRET "EVE Client Secret (SSO, - очистить)" secret ;;
            14) edit_env_setting EVE_REDIRECT_URI "EVE Redirect URI (- очистить)" optional ;;
            15) edit_env_setting PUBLIC_URL "Public URL (- очистить)" optional ;;
            16) edit_deploy_setting ZAMES_DOMAIN "Домен" domain ;;
            17) edit_deploy_setting ZAMES_WEB_SERVICE "Служба веб-сервера" service ;;
            18) edit_deploy_setting ZAMES_WEB_CONFIG "Конфиг веб-сервера" path ;;
            19)
                if [ "$(read_file_value "$CONF_FILE" ZAMES_WEB_SERVER)" = "nginx" ]; then
                    edit_deploy_setting ZAMES_NGINX_MODE "Режим nginx" mode
                else
                    echo "Режим nginx используется только с nginx; смените веб-сервер через sudo zames wizard."
                fi
                ;;
            20) edit_deploy_setting ZAMES_TLS_CERT "TLS сертификат (- очистить)" optional_path ;;
            21) edit_deploy_setting ZAMES_TLS_KEY "TLS ключ (- очистить)" optional_path ;;
            22) edit_env_setting DOTLAN_ENABLED "Обогащение Dotlan/ESI (1/0)" int 0 1 ;;
            23) edit_env_setting DARKSIDE_PASSWORD "Пароль полного доступа DarkSide (- очистить)" secret ;;
24) edit_env_setting SSE_MAX "Максимум SSE-соединений" int 1 100000 ;;
            *) echo "Неверный выбор." ;;
        esac
    done
}

restart_app() {
    load_port
    echo "[zames] перезапускаю $SERVICE..."
    if ! systemctl restart "$SERVICE"; then
        warn "не удалось перезапустить $SERVICE"
        journalctl -u "$SERVICE" -n 50 --no-pager >&2 || true
        return 1
    fi
    if wait_health 40; then
        echo "[zames] $SERVICE здоров на 127.0.0.1:$PORT"
        return 0
    fi
    warn "$SERVICE не прошёл healthcheck на 127.0.0.1:$PORT"
    journalctl -u "$SERVICE" -n 80 --no-pager >&2 || true
    return 1
}

rollback_app() {
    local branch target raw_target old
    echo
    echo "Последние коммиты:"
    git -C "$APP_DIR" log --oneline --decorate -10 2>/dev/null || {
        warn "не удалось прочитать историю git"
        return 1
    }
    echo
    IFS= read -r -p "Введите commit для отката (или пусто для отмены): " raw_target || return 1
    [ -n "$raw_target" ] || { echo "Отменено."; return 0; }
    target="$(git -C "$APP_DIR" rev-parse --verify "${raw_target}^{commit}" 2>/dev/null)" || {
        warn "коммит не найден: $raw_target"
        return 1
    }
    old="$(git -C "$APP_DIR" rev-parse HEAD)"
    branch="$(git -C "$APP_DIR" symbolic-ref --quiet --short HEAD 2>/dev/null || echo '?')"
    IFS= read -r -p "Сбросить $APP_DIR с $old на $target и перезапустить службу? [n]: " answer || return 1
    case "${answer:-n}" in
        y|Y|yes|YES|д|Д|да|ДА) ;;
        *) echo "Отменено."; return 0 ;;
    esac
    if ! git -C "$APP_DIR" reset --hard "$target"; then
        warn "git reset --hard не удался"
        return 1
    fi
    if ! restart_app; then
        warn "откат не запустился; возвращаю $old"
        git -C "$APP_DIR" reset --hard "$old" || true
        restart_app || true
        return 1
    fi
    echo "[zames] откат выполнен: $old -> $target"
    echo "[zames] ВНИМАНИЕ: следующий deploy.sh снова обновит ветку $branch до origin/$branch."
    echo "[zames] Чтобы закрепить откат, сделайте revert и push в репозиторий."
}

manage_guard() {
    local choice
    while true; do
        echo
        echo "=== Защита конфига веб-сервера (webguard) ==="
        echo "Таймер: $(systemctl is-active "$GUARD_TIMER" 2>/dev/null || echo unknown)"
        echo "  1) Запустить проверку/восстановление сейчас"
        echo "  2) Включить таймер (раз в минуту)"
        echo "  3) Отключить таймер"
        echo "  4) Показать последние логи webguard"
        echo "  0) Назад"
        IFS= read -r -p "Выбор: " choice || return 0
        case "$choice" in
            1)
                if systemctl start "$GUARD_SERVICE"; then
                    echo "[zames] проверка выполнена"
                else
                    warn "webguard завершился с ошибкой; смотрите логи"
                fi
                journalctl -u "$GUARD_SERVICE" -n 20 --no-pager 2>&1 || true
                ;;
            2)
                if systemctl enable --now "$GUARD_TIMER"; then
                    echo "[zames] таймер включён"
                else
                    warn "не удалось включить таймер"
                fi
                ;;
            3)
                if systemctl disable --now "$GUARD_TIMER"; then
                    echo "[zames] таймер отключён; блок сайта остаётся в конфиге веб-сервера"
                else
                    warn "не удалось отключить таймер"
                fi
                ;;
            4)
                journalctl -u "$GUARD_SERVICE" -n 40 --no-pager 2>&1 || true
                ;;
            0|q|Q|"") return 0 ;;
            *) echo "Неверный выбор." ;;
        esac
    done
}

menu_header() {
    load_port
    local active timer domain
    active="$(systemctl is-active "$SERVICE" 2>/dev/null || true)"
    timer="$(systemctl is-active "$GUARD_TIMER" 2>/dev/null || true)"
    domain="$(read_file_value "$CONF_FILE" ZAMES_DOMAIN)"
    echo
    echo "=== Zames: меню управления ==="
    echo "Служба: ${active:-unknown}  ·  Порт: ${PORT:-<не задан>}  ·  Таймер: ${timer:-unknown}"
    echo "Домен:  ${domain:-<не задан>}"
}

menu_loop() {
    local choice
    while true; do
        menu_header
        echo
        echo "-- Мониторинг --"
        echo "  1) Статус и healthcheck"
        echo "  2) Логи (приложение и webguard)"
        echo
        echo "-- Обслуживание --"
        echo "  3) Перезапустить приложение"
        echo "  4) Обновить из GitHub"
        echo "  5) Откатить на предыдущий коммит"
        echo
        echo "-- Настройка --"
        echo "  6) Редактировать настройки"
        echo "  7) Мастер установки (домен, веб-сервер, TLS)"
        echo "  8) Показать файлы настроек (секреты скрыты)"
        echo
        echo "-- Безопасность --"
        echo "  9) Защита конфига веб-сервера (таймер)"
        echo
        echo "  0) Выход"
        IFS= read -r -p "Выбор: " choice || break
        case "$choice" in
            1) show_status ;;
            2) show_logs ;;
            3) restart_app || true ;;
            4)
                if ! bash "$APP_DIR/deploy.sh"; then
                    warn "обновление не удалось; проверьте вывод выше"
                fi
                ;;
            5) rollback_app || true ;;
            6) edit_settings ;;
            7)
                if ! bash "$APP_DIR/install.sh" --wizard; then
                    warn "мастер установки завершился с ошибкой; проверьте вывод выше"
                fi
                ;;
            8) show_config ;;
            9) manage_guard ;;
            0|q|Q|"") break ;;
            *) echo "Неверный выбор." ;;
        esac
    done
}

usage() {
    cat <<'EOF'
Использование:
  sudo zames                 интерактивное меню (группы: мониторинг, обслуживание, настройка)
  sudo zames settings        редактировать настройки из /etc/zames
  sudo zames wizard          мастер установки (домен, веб-сервер, TLS)
  sudo zames status          статус и healthcheck
  sudo zames update          обновление из GitHub (deploy.sh)
  sudo zames restart         перезапуск приложения с healthcheck
  sudo zames rollback        ручной откат на выбранный коммит
  sudo zames guard           управление таймером webguard
  sudo zames logs            последние логи
  sudo zames config          настройки без секретов

В интерактивном меню: 1–2 — мониторинг, 3–5 — обслуживание,
6–8 — настройка, 9 — безопасность, 0 — выход.
Настройки можно менять номерным меню (пункт 6), мастером (пункт 7)
или параметрами install.sh без вопросов, например:
  sudo bash /opt/zames/install.sh --domain zames.example.com --contact me@example.com \
       --web-server caddy --web-service caddy
Подробнее: sudo bash /opt/zames/install.sh --help
EOF
}

# --- Конец функций; ниже запуск скрипта ---
case "${1:-}" in
    -h|--help|help) usage; exit 0 ;;
esac

if [ "$(id -u)" -ne 0 ]; then
    if command -v sudo >/dev/null 2>&1; then
        exec sudo -- "$SELF" "$@"
    fi
    die "запустите через sudo"
fi

[ -d "$APP_DIR/.git" ] || die "не найден git-репозиторий в $APP_DIR"
[ -f "$ENV_FILE" ] || die "не найден $ENV_FILE; сначала выполните install.sh"
[ -f "$CONF_FILE" ] || die "не найден $CONF_FILE; сначала выполните install.sh"

case "${1:-}" in
    ""|menu) ensure_tty; menu_loop ;;
    settings|edit) ensure_tty; edit_settings ;;
    wizard) exec bash "$APP_DIR/install.sh" --wizard ;;
    status) show_status ;;
    update) exec bash "$APP_DIR/deploy.sh" ;;
    restart) restart_app ;;
    rollback) rollback_app ;;
    guard) manage_guard ;;
    logs) show_logs ;;
    config) show_config ;;
    *) usage >&2; exit 2 ;;
esac
