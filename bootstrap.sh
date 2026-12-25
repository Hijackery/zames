#!/usr/bin/env bash
set -Eeuo pipefail

# Zames: установка на VPS одной командой.
#
#   curl -fsSL https://raw.githubusercontent.com/Hijackery/zames/main/bootstrap.sh | sudo bash
#
# Скрипт скачивает репозиторий в /opt/zames и запускает мастер установки.
# Репозиторий публичный: токены, SSH-ключи и deploy key не нужны.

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

Параметры (после bash -s -- ...):
  --dir <путь>      каталог установки (по умолчанию /opt/zames)
  -h, --help        эта справка

Скрипт скачивает публичный репозиторий ${REPO_OWNER}/${REPO_NAME}
в каталог установки и запускает мастер install.sh.
EOF
}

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
        *)
            die "неизвестный параметр: $1 (см. --help)"
            ;;
    esac
done

[ "$(id -u)" -eq 0 ] || die "запустите через sudo: curl -fsSL https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/main/bootstrap.sh | sudo bash"
[[ "$INSTALL_DIR" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "недопустимый путь установки: $INSTALL_DIR"
case "/$INSTALL_DIR/" in
    */../*) die "недопустимый путь установки: $INSTALL_DIR" ;;
esac

for cmd in git curl; do
    command -v "$cmd" >/dev/null 2>&1 || die "не найдена команда: $cmd (установите: sudo apt install $cmd)"
done

# Свой терминал: когда скрипт пришёл через curl | bash, stdin занят трубой,
# а мастеру установки нужно читать ответы с клавиатуры.
if exec 3</dev/tty 2>/dev/null; then
    exec <&3
    exec 3<&-
else
    die "нужен терминал: запустите команду в SSH-сессии, а не из скрипта"
fi

if [ -d "$INSTALL_DIR/.git" ]; then
    echo "[bootstrap] репозиторий уже есть: $INSTALL_DIR"
    echo "[bootstrap] запускаю мастер изменения настроек"
    chown -R root:root "$INSTALL_DIR"
    export ZAMES_INSTALL_DIR="$INSTALL_DIR"
    exec bash "$INSTALL_DIR/install.sh"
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

echo "[bootstrap] репозиторий готов, запускаю мастер установки"
echo
export ZAMES_INSTALL_DIR="$INSTALL_DIR"
exec bash "$INSTALL_DIR/install.sh"
