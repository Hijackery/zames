# Где сейчас замес

Интерактивная карта New Eden: тепловые пятна потерь, крупные бои и летающие ганги по живой ленте zKillboard R2Z2. Неофициальный некоммерческий проект сообщества DarkSide. Только стандартная библиотека Python и один `index.html` без сборки.

## Возможности

- Карта систем и стар-гейтов из SDE, подписи регионов, плавный перелёт, зум/панорама/пинч.
- Бои: от 10 потерь и 20 пилотов в системе за 15 минут (настраивается).
- Ганги: 3–40 пилотов с общими киллами за 30 минут (настраивается).
- Исключение альянса 99004804 (настраивается через `EXCLUDE_ALLIANCES`).
- Поиск системы и фильтр «не дальше N прыжков» (BFS по стар-гейтам).
- Три темы: светлая, тёмная, очень тёмная.
- Опциональный вход через EVE SSO: показывает вашу текущую систему на карте.

## Запуск локально

```sh
# CONTACT обязателен для R2Z2
CONTACT="you@example.com" python3 -u app.py
```

Откройте http://127.0.0.1:8080. SDE грузится при старте (несколько секунд), лента докачивает 10 минут истории (`BACKFILL=600`).

Тесты:

```sh
python3 -m unittest discover -s tests
```

## Деплой на Linux-сервер (systemd + существующий веб-сервер)

Приложение работает как служба `zames.service` от непривилегированного пользователя `zames`, слушает только `127.0.0.1:<PORT>`. Наружу его публикует уже установленный на сервере веб-сервер (Caddy или nginx). Второй веб-сервер, пакеты и Docker не устанавливаются.

### Что лежит в репозитории

- `install.sh` — первичная установка и безопасный повторный запуск.
- `deploy.sh` — обновление из GitHub с проверками, перезапуском, healthcheck и автоматическим откатом.
- `webguard.py` — добавление/восстановление только блока сайта в конфиге существующего веб-сервера, бэкап, проверка конфига, reload и откат при ошибке.
- `systemd/zames.service` — служба приложения.
- `systemd/zames-web-guard.service` и `systemd/zames-web-guard.timer` — проверка блока сайта раз в минуту.
- `deploy/zames.env.example` — шаблон `/etc/zames/zames.env` (настройки и секреты приложения).
- `deploy/deploy.conf.example` — шаблон `/etc/zames/deploy.conf` (домен и параметры веб-сервера).

Файлы `/etc/zames/zames.env` и `/etc/zames/deploy.conf` создаются только на сервере, имеют владельца `root` и режим `0600` и в git не попадают. `Dockerfile`, `docker-compose.yml`, `Caddyfile` и `.env.example` остались от прежнего Docker-варианта; `install.sh` и `deploy.sh` их не используют.

### 1. Доступ сервера к приватному репозиторию (только чтение)

Все команды ниже выполняются на сервере от пользователя с `sudo`. Ключ создаётся для `root`, потому что `install.sh` и `deploy.sh` запускаются через `sudo` и обновляют `/opt/zames`.

```sh
sudo install -d -m 0700 /root/.ssh
sudo ssh-keygen -t ed25519 -C "zames-deploy-root" -f /root/.ssh/zames_deploy -N ""
sudo cat /root/.ssh/zames_deploy.pub
```

В GitHub: репозиторий → Settings → Deploy keys → Add deploy key. Вставьте публичный ключ, **Write access не включайте**. Репозиторий должен быть приватным.

Настройте SSH-алиас (повторный запуск не создаст дубликат):

```sh
sudo sh -c '
  [ -f /root/.ssh/config ] || : > /root/.ssh/config
  chmod 600 /root/.ssh/config
  if ! grep -q "^Host github.com-zames" /root/.ssh/config; then
    cat >> /root/.ssh/config <<"EOF"
Host github.com-zames
  HostName github.com
  User git
  IdentityFile /root/.ssh/zames_deploy
  IdentitiesOnly yes
EOF
  fi
'
sudo ssh -o StrictHostKeyChecking=accept-new -T git@github.com-zames || true
```

Ожидаемое сообщение: `Hi <owner>/<repo>! You've successfully authenticated, but GitHub does not provide shell access.`

Клонируйте репозиторий от `root` в `/opt/zames`:

```sh
sudo git clone git@github.com-zames:OWNER/REPO.git /opt/zames
```

Замените `OWNER/REPO` на реальный приватный репозиторий. Если он уже склонирован в `/opt/zames`, вместо clone выполните `cd /opt/zames && sudo git pull --ff-only`.

### 2. Что проверить на сервере перед установкой

Выполните и сохраните вывод этих команд (без секретов, токены и приватные ключи не присылайте):

```sh
cat /etc/os-release
python3 --version
git --version
systemctl --version | head -n 1
command -v nginx caddy apache2 httpd || true
systemctl list-units --type=service --state=running --no-pager | grep -Ei 'nginx|caddy|apache|httpd|bot' || true
sudo ss -ltnp
```

Для nginx также нужны реальный путь конфигурации и пути к действующему сертификату:

```sh
sudo nginx -T 2>/dev/null | grep -E '^# configuration file|server_name|listen |include |ssl_certificate' | head -n 120
sudo certbot certificates 2>/dev/null || true
```

Не запускайте установку, пока не выбран свободный локальный порт: `install.sh` проверяет его через `ss` и остановится, если порт занят чужим процессом.

### 3. Настройка вне репозитория

Первый запуск создаёт шаблоны и ничего не запускает:

```sh
sudo /opt/zames/install.sh
```

Отредактируйте оба файла:

```sh
sudoedit /etc/zames/zames.env
sudoedit /etc/zames/deploy.conf
```

В `/etc/zames/zames.env` обязательно задайте:

- `CONTACT` — реальный email или ник для User-Agent zKillboard R2Z2 (не `CHANGE_ME`).
- `PORT` — свободный локальный порт, например `18080` (не 8080, если он занят ботом или другим сервисом). Служба всё равно слушает только `127.0.0.1`.
- При необходимости пороги, `MAX_SESSIONS` и ESI SSO. Для SSO также задайте `EVE_CLIENT_ID`, `EVE_CLIENT_SECRET`, `EVE_REDIRECT_URI=https://<домен>/auth/callback`, `PUBLIC_URL=https://<домен>`.

`HOST` в этом файле не нужен: systemd-служба принудительно запускает приложение с `HOST=127.0.0.1`. Секреты и `.env` не коммитьте.

В `/etc/zames/deploy.conf` задайте домен и параметры уже установленного веб-сервера. Примеры для Caddy и nginx есть в самом файле и в `deploy/deploy.conf.example`:

- **Caddy**: `ZAMES_WEB_SERVER=caddy`, `ZAMES_WEB_CONFIG=/etc/caddy/Caddyfile`, `ZAMES_WEB_SERVICE=caddy`. Caddy сам получает/продлевает HTTPS-сертификат (нужны DNS A/AAAA на сервер и доступные 80/443).
- **nginx, отдельный включаемый файл**: `ZAMES_WEB_SERVER=nginx`, `ZAMES_NGINX_MODE=dropin`, `ZAMES_WEB_CONFIG=/etc/nginx/conf.d/zames.conf`, `ZAMES_WEB_SERVICE=nginx`, `ZAMES_TLS_CERT=...`, `ZAMES_TLS_KEY=...`. Файл должен попадать в итоговую конфигурацию nginx (проверяется через `nginx -T`), иначе установка безопасно откатится.
- **nginx, единственный основной конфиг**: `ZAMES_NGINX_MODE=inline`, `ZAMES_WEB_CONFIG=/etc/nginx/nginx.conf` и те же TLS-пути. Блок вставляется внутрь существующего `http { ... }`, чужие блоки не меняются. Если сторонняя программа перезаписывает основной конфиг nginx и может убрать `include` из `conf.d`, используйте именно `inline`, а не `dropin`.

Для nginx нужны действующие сертификат и ключ (например, от уже настроенного certbot). Скрипт не запускает certbot и не меняет чужие site-блоки. Если домен уже описан в конфиге веб-сервера, сначала уберите/согласуйте дубликат вручную.

Затем запустите установку:

```sh
sudo /opt/zames/install.sh
```

Повторный запуск безопасен: существующие `/etc/zames/*` не перезаписываются, служба перезапускается с актуальными настройками, таймер обновляется, блок сайта не дублируется.

### 4. Проверка после установки

```sh
systemctl status zames.service --no-pager
curl -fsS "http://127.0.0.1:$(sudo sed -n 's/^PORT=//p' /etc/zames/zames.env)/healthz"
curl -fsSI "https://<домен>/"
systemctl list-timers zames-web-guard.timer --no-pager
sudo journalctl -u zames.service -n 50 --no-pager
sudo journalctl -u zames-web-guard.service -n 50 --no-pager
```

`/healthz` возвращает `200`, когда карта загружена и лента R2Z2 свежая; если zKillboard недоступен, возможен `503` с `feed_ok:false`. `curl -I https://<домен>/` должен вернуть ответ приложения (обычно `200`) и заголовки безопасности.

### 5. Обновление и откат

```sh
sudo /opt/zames/deploy.sh
```

Порядок работы `deploy.sh`:

1. Проверяет, что рабочее дерево чистое, и делает `git fetch`.
2. Перематывает текущую ветку только fast-forward на `origin/<ветка>`.
3. Проверяет код: `py_compile`, unit-тесты, `bash -n` для `install.sh`/`deploy.sh`.
4. Перезапускает `zames.service` и до 180 секунд ждёт `200` от `/healthz` на `127.0.0.1:<PORT>`.
5. При любой ошибке после перемотки возвращает предыдущий commit через `git reset --hard`, перезапускает службу на старой версии (если перезапуск уже был) и проверяет её health. Логи новой версии печатаются в stderr.

Если обновлений нет, скрипт не перезапускает службу, а только проверяет, что она активна и здорова.

Ручной откат:

```sh
sudo git -C /opt/zames log --oneline -5
sudo git -C /opt/zames reset --hard <предыдущий_commit>
sudo systemctl restart zames.service
curl -fsS "http://127.0.0.1:<PORT>/healthz"
```

Изменения шаблонов systemd-юнитов или `webguard.py` в репозитории: `deploy.sh` обновит `webguard.py` автоматически (таймер запускает его из `/opt/zames`), а для изменений в `systemd/*` нужно повторно выполнить `sudo /opt/zames/install.sh`. Настройки в `/etc/zames/*` при этом не перезаписываются.

### 6. Защита site-блока и HTTPS

`webguard.py` управляет только блоком между маркерами:

```text
# BEGIN zames managed block (do not edit; restored by zames-web-guard.timer)
...
# END zames managed block
```

При каждом запуске (установка, ручной запуск, таймер раз в минуту):

- если блок уже на месте и не изменился — ничего не делает, не делает reload;
- если блока нет или он устарел — сохраняет копию конфига в `/etc/zames/backups/`, добавляет/заменяет **только свой** блок, чужие блоки остаются нетронутыми;
- проверяет конфиг (`nginx -t` / `caddy validate` и для nginx `nginx -T` на включённость файла), затем делает `systemctl reload <web-service>`;
- при ошибке проверки или reload возвращает конфиг из копии (или удаляет созданный файл), не оставляет сломанную конфигурацию. Если reload новой конфигурации не удался, пытается вернуть старую и перезагрузить её.

Ручной запуск и отключение таймера:

```sh
sudo systemctl start zames-web-guard.service
sudo journalctl -u zames-web-guard.service -n 50 --no-pager
sudo systemctl disable --now zames-web-guard.timer
```

После отключения таймера служба приложения продолжает работать; блок сайта остаётся в конфиге веб-сервера, но перестаёт автоматически восстанавливаться при перезаписи конфига сторонней программой. Включить обратно: `sudo systemctl enable --now zames-web-guard.timer`.

### 7. Безопасность и ограничения

- Служба работает от системного пользователя `zames` без login shell; systemd-юнит включает `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `PrivateDevices`, `RestrictSUIDSGID`, `MemoryDenyWriteExecute`, пустые capability-наборы и `HOST=127.0.0.1`.
- Приложение не пишет на диск; настройки и секреты находятся в `/etc/zames/` с режимом `0600` и владельцем `root`.
- R2Z2: непустой User-Agent с контактом, не больше 10 запросов/с, пауза 6 с после 404, долгая пауза после 403/429.
- Внешние названия экранируются при выводе в HTML; security-заголовки и CSP задаются в блоке веб-сервера.
- Не коммитьте `.env`, `zames.env`, `deploy.conf`, токены и приватные ключи. Для проверки перед push используйте `git status --short` и `git diff --cached`.
- Docker-файлы в репозитории не используются системным деплоем; Docker Compose при необходимости остаётся отдельным ручным вариантом.

## ESI SSO (опционально)

1. Зарегистрируйте приложение на https://developers.eveonline.com/.
2. Redirect URI: `https://<домен>/auth/callback`.
3. Scopes: `esi-location.read_location.v1 esi-location.read_ship_type.v1`.
4. Пропишите в `/etc/zames/zames.env`: `EVE_CLIENT_ID`, `EVE_CLIENT_SECRET`, `EVE_REDIRECT_URI`, `PUBLIC_URL` и перезапустите `sudo systemctl restart zames.service`.
5. Токены и сессии хранятся только в памяти процесса; после рестарта нужно войти заново.
