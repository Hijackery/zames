# Безопасность Zames

## Модель развёртывания

- `app.py` слушает `127.0.0.1:<PORT>` и публикуется через Caddy/nginx с HTTPS.
- systemd запускает сервис от пользователя `zames` с `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `ProtectDevices`, пустыми capabilities и `StateDirectory=zames`.
- Единственное изменяемое состояние приложения — `/var/lib/zames/state.json.gz`, инкрементальный журнал `.journal` (checksum каждой строки, компактификация в снапшот), резервная копия `.bak` и checksum `.sha256` (каталог `0700`, файлы `0600`, атомарная запись). Секреты и настройки находятся в `/etc/zames` (`0600`) и в git не попадают.

## Встроенные ограничения

- **Rate limit:** token bucket на клиентский IP (`RATE_LIMIT_PER_MIN=120`, `RATE_BURST=60`); при превышении возвращается `429` и `Retry-After`. `X-Real-IP`/`X-Forwarded-For` учитываются только если соединение пришло с loopback (reverse proxy).
- **Одновременные соединения:** `MAX_CONNECTIONS=64`; при переполнении сервер сразу отвечает `503 Service Unavailable` и закрывает соединение, не создавая поток.
- **Slowloris/зависшие соединения:** таймаут сокета 20 секунд.
- **Заголовки ответов:** строгий `Content-Security-Policy` (`default-src 'self'; script-src 'self'; style-src 'self'`), без inline-скриптов и inline-стилей: CSS и JS вынесены в `app.css`/`app.js`; `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`.
- **State:** ограничение размера сжатого/распакованного файла (64 МБ), journals (4 МБ), числа систем (5000), киллов (300000) и киллов на систему (20000); инкрементальный `.journal` с checksum строк и компактификацией каждые 20 сохранений, общий checksum SHA-256 снапшота, резервная копия `.bak` с восстановлением при повреждении основного файла или журнала, проверка типов и идентификаторов при загрузке.
- **Выход и аудит:** logout только через `POST /auth/logout` с `X-CSRF-Token` (сравнение за постоянное время); GET logout возвращает `405`. События входа, ошибок входа, выхода и CSRF-отказов пишутся в JSON audit-лог; метрика `audit_events` доступна в `/metrics`.
- **Наблюдаемость:** `/api/health` отдаёт детальный статус (без секретов, 503 при деградации), `/metrics` — счётчики в формате Prometheus; на публичном edge их можно ограничить по IP.
- **Авторизация:** SSO state одноразовый, сравнивается за постоянное время, cookie `HttpOnly; SameSite=Lax; Secure` при HTTPS; сессии и OAuth-состояния ограничены по количеству; redirect после входа разрешён только на локальный путь.
- **Внешние данные:** имена из ESI/zKillboard/Dotlan экранируются при выводе в HTML; сервер не исполняет и не сохраняет HTML из внешних источников. Запросы к Dotlan/ESI идут с User-Agent и ограничены таймаутами/размером ответа; фоновое обогащение можно выключить через `DOTLAN_ENABLED=0`.

## Рекомендации для публичного edge

- Держите приложение за Caddy/nginx с TLS; не публикуйте локальный порт наружу.
- Включите штатные лимиты соединений и запросов у reverse proxy (Caddy: `servers`/`limits` или внешний firewall; nginx: `limit_conn`, `limit_req`), а также `client_max_body_size 16k` и таймауты чтения заголовков.
- Используйте внешний anti-DDoS/WAF-провайдер или защиту VPS; одного Python-процесса недостаточно против volumetric-атак.
- Ограничьте доступ к `/auth/*` и `/api/*` по частоте на edge; `/api/fights` и `/api/map` кэшируются приложением, но публичные GET остаются доступными. `/metrics` и `/api/health` при необходимости закройте по IP или оставьте только для мониторинга.
- Не задавайте `EXCLUDE_ALLIANCES=99004804`, если нужна галочка DarkSide в интерфейсе: серверный список — дополнительный фильтр, а не замена UI-переключателю.
- Следите за обновлениями Python и системных пакетов; секреты SSO храните только в `/etc/zames/zames.env`.

## Проверка

```sh
python3 -m unittest discover -s tests -v
node --check app.js
python3 tests/e2e_ui.py       # Playwright на моках
python3 tests/live_smoke.py   # живой R2Z2/ESI/Dotlan
```

Тесты покрывают разбор киллмейлов, локальную группировку сторон и корпораций, Dotlan/ESI-парсеры, DarkSide-флаги, state roundtrip/checksum/резервную копию/лимиты, rate limit, IP за прокси, CSRF/logout, audit, `/metrics`, `/api/health`, заголовки и строгий CSP, UI-контракты, Playwright E2E и живой smoke.
