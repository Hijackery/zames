Тесты:

```sh
python3 -m unittest discover -s tests
```

## Установка на VPS

Нужны: Linux с systemd, `git`, `curl`, `python3` 3.8+, установленный Caddy или nginx с HTTPS и домен, направленный на IP сервера. Вход по SSH под `root` не нужен.

Установщик `install.sh` работает без вопросов. Все значения задаются параметрами или переменными окружения.

Зайдите на сервер обычным пользователем с `sudo` и выполните:

```sh
curl -fsSL https://raw.githubusercontent.com/Hijackery/zames/main/bootstrap.sh | sudo bash -s -- --domain zames.example.com --contact me@example.com --web-server caddy --web-service caddy
```

Скрипт скачает репозиторий в `/opt/zames` и запустит установщик.

Обязательные значения:

| Параметр | Переменная | Что это |
| --- | --- | --- |
| `--domain` | `ZAMES_DOMAIN` | домен сайта, например `zames.example.com` |
| `--contact` | `CONTACT` | email или ник для zKillboard R2Z2 |
| `--web-server` | `ZAMES_WEB_SERVER` | `caddy` или `nginx` |
| `--web-service` | `ZAMES_WEB_SERVICE` | имя systemd-службы веб-сервера, обычно `caddy` или `nginx` |

Если обязательного значения нет, установщик завершается с ошибкой и пишет, что именно указать. Остальные значения необязательны: порт, конфиг веб-сервера, сертификаты nginx, пороги приложения и EVE SSO.

Почти все параметры можно задать и переменными окружения, например:

```sh
sudo ZAMES_DOMAIN=zames.example.com CONTACT=me@example.com ZAMES_WEB_SERVER=caddy ZAMES_WEB_SERVICE=caddy bash install.sh
```

Полный список: `bash install.sh --help`. Проверка значений без установки: `bash install.sh --dry-run ...` с теми же параметрами.

Проверка после установки:

```sh
sudo zames status
curl -I https://<домен>/
```

Можно и вручную: `git clone https://github.com/Hijackery/zames.git ~/zames && cd ~/zames && sudo bash install.sh --domain ... --contact ... --web-server ... --web-service ...`.

Код лежит в `/opt/zames`, настройки — в `/etc/zames`. Служба `zames.service` слушает только `127.0.0.1:<PORT>`.

## Меню управления

Запустите:

```sh
sudo zames
```

Откроется меню:

1. Статус и healthcheck.
2. Обновить из GitHub — запускает `deploy.sh`.
3. Перезапустить приложение с проверкой healthcheck.
4. Откатить на предыдущий коммит.
5. Управлять защитой конфига веб-сервера (таймер `zames-web-guard.timer`): запустить проверку, включить или отключить таймер, посмотреть логи.
6. Показать логи служб.
7. Показать настройки без секретов.
8. Выход.

Те же действия можно запускать одной командой:

```sh
sudo zames status      # статус и healthcheck
sudo zames update      # обновление из GitHub
sudo zames restart     # перезапуск с healthcheck
sudo zames rollback    # откат на выбранный коммит
sudo zames guard       # управление таймером webguard
sudo zames logs        # последние логи
sudo zames config      # настройки без секретов
```

Настройки меняются повторным запуском `install.sh` с новыми параметрами. Текущие значения из `/etc/zames` становятся значениями по умолчанию, служба перезапускается.

## Обновление и откат

```sh
sudo zames update
```

Или напрямую:

```sh
sudo bash /opt/zames/deploy.sh
```

Что делает `deploy.sh`:

1. Проверяет, что в `/opt/zames` нет незакоммиченных изменений, и делает `git fetch`.
2. Перематывает ветку только fast-forward на `origin/<ветка>`.
3. Проверяет код: `py_compile`, тесты, `bash -n` для скриптов.
4. Перезапускает `zames.service` и ждёт `200` от `/healthz` до 3 минут.
5. При ошибке возвращает предыдущий коммит, запускает старую версию и проверяет её health.

Если обновлений нет, служба не перезапускается: скрипт только проверяет, что она активна и здорова.

Если обновление изменило файлы в `systemd/`, один раз выполните `sudo bash /opt/zames/install.sh` с прежними параметрами: установщик заново создаст юниты. Настройки в `/etc/zames` при этом не сбрасываются.

Ручной откат есть в меню или через `sudo zames rollback`. Можно и так:

```sh
sudo git -C /opt/zames log --oneline -5
sudo git -C /opt/zames reset --hard <предыдущий_коммит>
sudo systemctl restart zames.service
```

## Настройки

### `/etc/zames/zames.env`

| Переменная | По умолчанию | Что значит |
| --- | --- | --- |
| `CONTACT` | — | Email или ник для User-Agent zKillboard R2Z2. Обязателен. |
| `PORT` | `18080` | Локальный порт на `127.0.0.1`. |
| `MIN_KILLS` | `10` | Минимум потерь для боя. |
| `MIN_PILOTS` | `20` | Минимум пилотов для боя. |
| `GANG_MIN` | `3` | Минимум пилотов для ганга. |
| `GANG_MAX` | `40` | Максимум пилотов для ганга. |
| `FIGHT_WINDOW` | `900` | Окно боя в секундах. |
| `KEEP` | `21600` | Сколько секунд хранить события (не меньше 21600 — 6 часов для выбора периода потерь). |
| `BACKFILL` | `600` | Сколько секунд истории R2Z2 докачать при старте. |
| `MAX_SESSIONS` | `500` | Максимум активных сессий EVE SSO. |
| `EXCLUDE_ALLIANCES` | `99004804` | Альянсы через запятую, чьи киллы не учитывать. |
| `EVE_CLIENT_ID`, `EVE_CLIENT_SECRET` | пусто | Включают вход через EVE SSO. |
| `EVE_REDIRECT_URI` | — | Например `https://<домен>/auth/callback`. |
| `PUBLIC_URL` | — | Например `https://<домен>`. |

`HOST` в файле не нужен: служба всегда запускает приложение с `HOST=127.0.0.1`.

### `/etc/zames/deploy.conf`

Здесь хранятся домен и параметры веб-сервера, которые не передаются приложению:

| Переменная | Пример |
| --- | --- |
| `ZAMES_DOMAIN` | `zames.example.com` |
| `ZAMES_WEB_SERVER` | `caddy` или `nginx` |
| `ZAMES_NGINX_MODE` | `inline` или `dropin` (только для nginx) |
| `ZAMES_WEB_CONFIG` | `/etc/caddy/Caddyfile`, `/etc/nginx/nginx.conf` или `/etc/nginx/conf.d/zames.conf` |
| `ZAMES_WEB_SERVICE` | `caddy` или `nginx` |
| `ZAMES_TLS_CERT` | `/etc/letsencrypt/live/<домен>/fullchain.pem` (для nginx) |
| `ZAMES_TLS_KEY` | `/etc/letsencrypt/live/<домен>/privkey.pem` (для nginx) |

Настройки в `/etc/zames` создаются только на сервере. Они принадлежат `root`, имеют права `0600` и не попадают в git.

### Caddy и nginx

- **Caddy** сам получает и продлевает HTTPS-сертификат. Нужны DNS-записи на сервер и открытые порты 80 и 443.
- **nginx, режим `dropin`**: блок сайта пишется в отдельный файл, например `/etc/nginx/conf.d/zames.conf`. Этот файл должен подключаться в основном конфиге nginx.
- **nginx, режим `inline`**: блок сайта вставляется в основной конфиг `/etc/nginx/nginx.conf` внутрь `http { ... }`. Чужие блоки не меняются. Если какая-то программа перезаписывает основной конфиг nginx, используйте этот режим.

Скрипт не запускает certbot и не трогает чужие сайты. Если домен уже описан в конфиге веб-сервера, уберите дубликат вручную. Перед изменением конфига делается копия в `/etc/zames/backups/`, после изменения проверяется конфиг и делается reload. При ошибке конфиг возвращается из копии.

`webguard.py` управляет только своим блоком между маркерами:

```text
# BEGIN zames managed block (do not edit; restored by zames-web-guard.timer)
...
# END zames managed block
```

Раз в минуту таймер проверяет, что блок на месте. Если блок пропал или устарел, `webguard.py` вернёт его и перезагрузит веб-сервер. Если всё в порядке, он ничего не делает.

## EVE SSO

Вход по желанию. Без него кнопка входа скрыта.

1. Зарегистрируйте приложение на https://developers.eveonline.com/.
2. Redirect URI: `https://<домен>/auth/callback`.
3. Scopes: `esi-location.read_location.v1 esi-location.read_ship_type.v1`.
4. Укажите значения при запуске `install.sh`: `--eve-client-id`, `--eve-client-secret`, `--eve-redirect-uri`, `--public-url` (или переменные `EVE_CLIENT_ID`, `EVE_CLIENT_SECRET`, `EVE_REDIRECT_URI`, `PUBLIC_URL`), затем перезапустите службу.

Токены и сессии хранятся только в памяти процесса. После перезапуска нужно войти снова.

## Безопасность и ограничения

- Служба работает от системного пользователя `zames` без login shell. В systemd-юните включены `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `PrivateDevices`, `RestrictSUIDSGID`, `MemoryDenyWriteExecute` и пустые наборы capability.
- Приложение не пишет на диск. Настройки и секреты лежат в `/etc/zames` с правами `0600`.
- R2Z2: непустой User-Agent с контактом, не больше 10 запросов в секунду. После 404 пауза 6 секунд, после 403 или 429 — долгая пауза.
- Внешние названия экранируются перед выводом в HTML. Заголовки безопасности и CSP задаёт блок веб-сервера.
- Не коммитьте `.env`, `zames.env`, `deploy.conf`, токены и приватные ключи.
- Docker-файлы (`Dockerfile`, `docker-compose.yml`, `Caddyfile`, `.env.example`) остались от старого варианта. Новый `install.sh` их не использует.

## Файлы в репозитории

- `app.py` — сервер на Python: загрузка SDE, лента R2Z2, API, EVE SSO.
- `index.html` — вся страница: карта, список, темы, поиск.
- `bootstrap.sh` — установка одной командой через `curl`: скачивает репозиторий в `/opt/zames` и запускает `install.sh`.
- `install.sh` — установщик и первичная настройка без вопросов, по параметрам и переменным окружения.
- `deploy.sh` — обновление из GitHub с проверками и откатом.
- `menu.sh` — интерактивное меню `zames`.
- `webguard.py` — добавление и восстановление блока сайта в конфиге Caddy или nginx.
- `systemd/` — шаблоны службы и таймера.
- `deploy/` — примеры файлов настроек.
- `tests/` — тесты на Python.
- `docs/screenshots/` — скриншоты для этого описания.
