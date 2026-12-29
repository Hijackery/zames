# Zames handoff

## Состояние
- Ветка `main`, remote `origin git@github-zames:Hijackery/zames.git`; последний запушенный коммит `4645b69`, новые правки пока не закоммичены.
- Backend: локальные стороны боя по киллмейлам (локальные атаки/жертвы, union `co > hos` и общих атакующих), корпорации, флаг `estimated`, вкладки «Флот / Потери / Корпорации»; Dotlan/ESI-профили альянсов и войны (`DOTLAN_ENABLED`, TTL, `alliance_profiles` в `/api/fights`).
- Storage: `state.json.gz` + инкрементальный `.journal` (checksum строк, компактификация каждые 20 сохранений/при 4 МБ) + `.bak` + `.sha256`, checksum SHA-256, атомарная запись, восстановление из `.bak`, лимиты `MAX_STATE_SYSTEMS=5000`, `MAX_STATE_KILLS=300000`, `MAX_KILLS_PER_SYSTEM=20000`.
- Наблюдаемость/безопасность: JSON-логи `log_json`, audit-события, `/api/health`, `/metrics`, CSRF logout `POST /auth/logout`, строгий CSP без `unsafe-inline`, статика вынесена в `app.css`/`app.js`.
- UI: вкладки battle report, профили/войны, SR-таблица, focus/Escape в map popup, кнопка logout, CSSOM-высоты spark через `data-spark`.
- Deploy/install: `deploy.sh` синхронизирует все systemd-юниты и чистит `99004804` из `EXCLUDE_ALLIANCES`; `install.sh` проверяет/копирует `app.css`/`app.js`, сохраняет и валидирует `DOTLAN_ENABLED`; `menu.sh` умеет менять `DOTLAN_ENABLED` (п. 22).
- Тесты: `python3 -m unittest discover -s tests` — 68 OK; `node --check app.js`; `bash -n`; `python3 tests/e2e_ui.py` (Playwright на моках, локально OK); `python3 tests/live_smoke.py` (живой R2Z2/ESI/Dotlan, локально OK).
- CI: `test` (py_compile, node --check, bash -n, unittest на 3.8/3.13), `e2e` (Playwright chromium), `live-smoke` (R2Z2/ESI/Dotlan).

## Важное для деплоя
- `deploy.sh` сам обновляет все юниты из `systemd/` при изменении шаблонов, делает `daemon-reload` и очищает `99004804` из `EXCLUDE_ALLIANCES`; при откате возвращает прежние юниты.
- `install.sh` проверяет наличие `app.py app.js app.css index.html webguard.py install.sh deploy.sh menu.sh` и всех systemd-юнитов; `DOTLAN_ENABLED=1` по умолчанию, `0` отключает фоновое обогащение.
- Для UI-галочки DarkSide серверный `EXCLUDE_ALLIANCES` должен быть пуст.
- State хранится в `/var/lib/zames/state.json.gz` (systemd) с `.bak`/`.sha256`; локально `~/.local/state/zames/state.json.gz` или `ZAMES_STATE_FILE`.

## Ограничения и что дальше
- Нет живого VPS/systemd/Caddy/nginx и реального EVE SSO в этой среде; edge anti-DDoS, рестарт сервиса и `/var/lib/zames` проверять на сервере.
- Хранилище: gzip-снапшот + инкрементальный журнал с компактификацией; SQLite/WAL не внедрялся (инкрементальный журнал закрывает требование без смены формата).
- Playwright локально запускать с `executable_path="/usr/bin/chromium"` при наличии, иначе обычный bundled chromium; моки не требуют внешней сети.
- Live smoke и CI `live-smoke` зависят от доступности R2Z2/ESI/Dotlan; при сбое внешнего сервиса перезапустить job.
