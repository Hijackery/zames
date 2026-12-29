#!/usr/bin/env bash
set -Eeuo pipefail

# Zames: установка на VPS одной командой.
#
#   curl -fsSL https://raw.githubusercontent.com/Hijackery/zames/main/bootstrap.sh | sudo bash
#
# В терминале без параметров запустится мастер установки.
# Можно передать все параметры сразу:
#   curl -fsSL https://raw.githubusercontent.com/Hijackery/zames/main/bootstrap.sh | sudo bash -s -- --domain zames.example.com --contact me@example.com --web-server caddy --web-service caddy
#
# Скрипт скачивает репозиторий в /opt/zames и запускает install.sh.

REPO_OWNER="Hijackery"
REPO_NAME="zames"
REPO_URL="https://github.com/${REPO_OWNER}/${REPO_NAME}.git"
INSTALL_DIR="${ZAMES_INSTALL_DIR:-/opt/zames}"

die() {
    echo "[bootstrap] ERROR: $*" >&2
    exit 1
}

usage() {
    cat <<EOF
Установка Zames на VPS одной командой.

  curl -fsSL https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/main/bootstrap.sh | sudo bash

В терминале скрипт откроет мастер: домен, контакт, веб-сервер,
служба и при желании порт/пороги. Если все параметры переданы сразу,
мастер не задаёт вопросов:

  curl -fsSL https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/main/bootstrap.sh | sudo bash -s -- --domain <домен> --contact <email> --web-server <caddy|nginx> --web-service <служба>

Параметры bootstrap:
  --dir <путь>      каталог установки (по умолчанию /opt/zames)
  -h, --help        эта справка
  --                всё, что идёт после, передаётся install.sh (см. install.sh --help)

Переменные окружения: ZAMES_DOMAIN, CONTACT, ZAMES_WEB_SERVER,
ZAMES_WEB_SERVICE и другие параметры install.sh (см. install.sh --help).

Скрипт скачивает публичный репозиторий ${REPO_OWNER}/${REPO_NAME}
в каталог установки и запускает установщик install.sh.
EOF
}

INSTALL_ARGS=()
while [ "$#" -gt 0 ]; do
    case "$1" in
        --dir)
            [ "$#" -ge 2 ] || die "--dir требует значение"
            INSTALL_DIR="$2"
            shift 2
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        --)
            shift
            INSTALL_ARGS+=("$@")
            break
            ;;
        *)
            INSTALL_ARGS+=("$1")
            shift
            ;;
    esac
done

[ "$(id -u)" -eq 0 ] || die "запустите через sudo: curl -fsSL https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/main/bootstrap.sh | sudo bash -s -- --help"
[[ "$INSTALL_DIR" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "недопустимый путь установки: $INSTALL_DIR"
case "/$INSTALL_DIR/" in
    */../*) die "недопустимый путь установки: $INSTALL_DIR" ;;
esac

for cmd in git curl; do
    command -v "$cmd" >/dev/null 2>&1 || die "не найдена команда: $cmd (установите: sudo apt install $cmd)"
done

exec_install() {
    local stdin_src="/dev/null"
    if [ -t 1 ] && ( : </dev/tty && : >/dev/tty ) 2>/dev/null; then
        stdin_src="/dev/tty"
    fi
    export ZAMES_INSTALL_DIR="$INSTALL_DIR"
    exec bash "$INSTALL_DIR/install.sh" ${INSTALL_ARGS[@]+"${INSTALL_ARGS[@]}"} < "$stdin_src"
}

if [ -d "$INSTALL_DIR/.git" ]; then
    echo "[bootstrap] репозиторий уже есть: $INSTALL_DIR"
    chown -R root:root "$INSTALL_DIR"
    exec_install
fi

if [ -e "$INSTALL_DIR" ]; then
    die "$INSTALL_DIR уже существует и не является git-репозиторием; уберите его вручную или укажите --dir"
fi

echo "[bootstrap] скачиваю ${REPO_OWNER}/${REPO_NAME} -> $INSTALL_DIR"
if ! output="$(GIT_TERMINAL_PROMPT=0 git clone --quiet "$REPO_URL" "$INSTALL_DIR" 2>&1)"; then
    printf '%s\n' "$output" >&2
    die "не удалось скачать репозиторий. Проверьте интернет на сервере: git clone $REPO_URL"
fi

chown -R root:root "$INSTALL_DIR"

echo "[bootstrap] репозиторий готов, запускаю установщик install.sh"
echo
exec_install
