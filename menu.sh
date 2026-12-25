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

ask_yes_no() {
    local prompt="$1" default="${2:-n}" answer
    while true; do
        if ! IFS= read -r -p "$prompt [$default]: " answer; then
            echo
            return 1
        fi
        answer="${answer:-$default}"
        case "$answer" in
            y|Y|yes|YES|Yes|д|Д|да|ДА|Да) return 0 ;;
            n|N|no|NO|No|н|Н|нет|НЕТ|Нет) return 1 ;;
            *) echo "Введите да или нет." ;;
        esac
    done
}

pause() {
    local _unused
    IFS= read -r -p "Нажмите Enter для продолжения..." _unused || true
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
    if ! ask_yes_no "Сбросить $APP_DIR с $old на $target и перезапустить службу?" n; then
        echo "Отменено."
        return 0
    fi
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
        echo "=== Защита site-блока (webguard) ==="
        echo "Таймер: $(systemctl is-active "$GUARD_TIMER" 2>/dev/null || echo unknown)"
        echo "1) Запустить проверку/восстановление сейчас"
        echo "2) Включить таймер (раз в минуту)"
        echo "3) Отключить таймер"
        echo "4) Показать последние логи webguard"
        echo "5) Назад"
        IFS= read -r -p "Выбор: " choice || return 0
        case "$choice" in
            1)
                if systemctl start "$GUARD_SERVICE"; then
                    echo "[zames] проверка выполнена"
                else
                    warn "webguard завершился с ошибкой; смотрите логи"
                fi
                journalctl -u "$GUARD_SERVICE" -n 20 --no-pager 2>&1 || true
                pause
                ;;
            2)
                if systemctl enable --now "$GUARD_TIMER"; then
                    echo "[zames] таймер включён"
                else
                    warn "не удалось включить таймер"
                fi
                pause
                ;;
            3)
                if systemctl disable --now "$GUARD_TIMER"; then
                    echo "[zames] таймер отключён; блок сайта остаётся в конфиге веб-сервера"
                else
                    warn "не удалось отключить таймер"
                fi
                pause
                ;;
            4)
                journalctl -u "$GUARD_SERVICE" -n 40 --no-pager 2>&1 || true
                pause
                ;;
            5|"") return 0 ;;
            *) echo "Неверный выбор." ;;
        esac
    done
}

menu_loop() {
    local choice
    while true; do
        echo
        echo "=== Zames: меню управления ==="
        echo "1) Статус и healthcheck"
        echo "2) Изменить настройки (мастер установки)"
        echo "3) Обновить из GitHub"
        echo "4) Перезапустить приложение"
        echo "5) Откатить на предыдущий коммит"
        echo "6) Защита конфига веб-сервера (таймер)"
        echo "7) Логи"
        echo "8) Показать настройки без секретов"
        echo "9) Выход"
        IFS= read -r -p "Выбор: " choice || break
        case "$choice" in
            1) show_status; pause ;;
            2)
                if ! ZAMES_INSTALL_DIR="$APP_DIR" bash "$APP_DIR/install.sh"; then
                    warn "мастер установки завершился с ошибкой"
                fi
                pause
                ;;
            3)
                if ! bash "$APP_DIR/deploy.sh"; then
                    warn "обновление не удалось; проверьте вывод выше"
                fi
                pause
                ;;
            4) restart_app || true; pause ;;
            5) rollback_app || true; pause ;;
            6) manage_guard ;;
            7) show_logs; pause ;;
            8) show_config; pause ;;
            9|q|Q|"") break ;;
            *) echo "Неверный выбор." ;;
        esac
    done
}

usage() {
    cat <<'EOF'
Использование:
  sudo zames                 интерактивное меню
  sudo zames status          статус и healthcheck
  sudo zames settings        мастер изменения настроек и переустановки
  sudo zames update          обновление из GitHub (deploy.sh)
  sudo zames restart         перезапуск приложения с healthcheck
  sudo zames rollback        ручной откат на выбранный коммит
  sudo zames guard           управление таймером webguard
  sudo zames logs            последние логи
  sudo zames config          настройки без секретов
EOF
}

if [ "$(id -u)" -ne 0 ]; then
    if command -v sudo >/dev/null 2>&1; then
        exec sudo -- "$SELF" "$@"
    fi
    die "запустите через sudo"
fi

[ -d "$APP_DIR/.git" ] || die "не найден git-репозиторий в $APP_DIR"
[ -f "$ENV_FILE" ] || die "не найден $ENV_FILE; сначала выполните install.sh"

case "${1:-}" in
    ""|menu) menu_loop ;;
    status) show_status ;;
    settings) ZAMES_INSTALL_DIR="$APP_DIR" exec bash "$APP_DIR/install.sh" ;;
    update) exec bash "$APP_DIR/deploy.sh" ;;
    restart) restart_app ;;
    rollback) rollback_app ;;
    guard) manage_guard ;;
    logs) show_logs ;;
    config) show_config ;;
    -h|--help|help) usage ;;
    *) usage >&2; exit 2 ;;
esac
