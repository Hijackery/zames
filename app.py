"""Замес: веб-страница о крупных боях в EVE Online. Только stdlib."""
import atexit, base64, gzip, hashlib, html as html_lib, ipaddress, json, math, os, re, secrets, signal, socket, sys, threading, time, urllib.error, urllib.request, xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timezone
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlencode, urljoin, urlparse, parse_qs

FEED = "https://r2z2.zkillboard.com/ephemeral"
ESI = "https://esi.evetech.net"
CONTACT = os.getenv("CONTACT", "no-contact").strip() or "no-contact"
APP_VERSION = os.getenv("APP_VERSION", "2.6").strip() or "2.6"
UA = f"zames/{APP_VERSION} (+https://github.com/Hijackery/zames; {CONTACT})"
SDE = "https://sde.evetech.net/tranquility/latest/"
WINDOW = int(os.getenv("FIGHT_WINDOW", 15 * 60))
KEEP = int(os.getenv("KEEP", 6 * 60 * 60))
BACKFILL = int(os.getenv("BACKFILL", 120))
FEED_404_RESYNC = 30
MIN_KILLS = int(os.getenv("MIN_KILLS", 10))
MIN_PILOTS = int(os.getenv("MIN_PILOTS", 20))
GANG_MIN = int(os.getenv("GANG_MIN", 3))
GANG_MAX = int(os.getenv("GANG_MAX", 40))
GANG_DETOUR_SEC = int(os.getenv("GANG_DETOUR_SEC", 180))
CAMP_WINDOW = int(os.getenv("CAMP_WINDOW", 10 * 60))
CAMP_MIN_KILLS = int(os.getenv("CAMP_MIN_KILLS", 2))
CAMP_MIN_COMMON = int(os.getenv("CAMP_MIN_COMMON", 2))
CAMP_MAX = int(os.getenv("CAMP_MAX", GANG_MAX))
CAMP_HOT_KILLS = max(CAMP_MIN_KILLS, int(os.getenv("CAMP_HOT_KILLS", 4)))
CAMP_HOT_PILOTS = max(CAMP_MIN_COMMON, int(os.getenv("CAMP_HOT_PILOTS", 6)))
STATS_HOURS = max(1, int(os.getenv("STATS_HOURS", 6)))
STATS_PERIODS = (6, 24, 168)
STATS_KEEP_HOURS = 168
STATS_SAVE_INTERVAL = 60
NAME_RETRY_TTL = 300
EVE_STATUS_SUMMARY = "https://status.eveonline.com/api/v2/summary.json"
EVE_STATUS_PAGE = "https://status.eveonline.com/"
STATUS_TTL = int(os.getenv("EVE_STATUS_TTL", 60))
HEAT_KEEP = int(os.getenv("HEAT_KEEP", 30 * 60))
HEAT_PERIODS = (15, 30, 60, 180, 360)
KEEP = max(KEEP, max(HEAT_PERIODS) * 60)
EXCLUDE = {int(x) for x in os.getenv("EXCLUDE_ALLIANCES", "").split(",") if x.strip().isdigit()}
HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", 8080))
STARTED_AT = time.time()
DOTLAN = "https://evemaps.dotlan.net"
EVE_NEWS = "https://www.eveonline.com/rss"
NEWS_FEEDS = {
    "news": ("https://www.eveonline.com/rss", "Новости"),
    "patch-notes": ("https://www.eveonline.com/rss/patch-notes", "Патчноуты"),
    "community": ("https://www.eveonline.com/rss/community", "Сообщество"),
}
NEWS_DEFAULT = "news"
ALLIANCE_TTL = 6 * 3600
NEWS_TTL = 30 * 60
PLEX_TYPE_ID = int(os.getenv("PLEX_TYPE_ID", 44992))
MARKET_TTL = max(60, int(os.getenv("MARKET_TTL", 300)))
MARKET_ITEMS = [(PLEX_TYPE_ID, "PLEX"), (40520, "Large Skill Injector")]
# SDE 20261217: группы Titan, Dreadnought, Carrier, Supercarrier, Capital Industrial Ship,
# Force Auxiliary, Lancer Dreadnought и Command Carrier.
CAPITAL_TYPES = frozenset((
    671, 3514, 3764, 11567, 19720, 19722, 19724, 19726, 22852, 23757, 23773, 23911,
    23913, 23915, 23917, 23919, 24483, 28352, 37604, 37605, 37606, 37607, 42124, 42125,
    42126, 42241, 42242, 42243, 45645, 45647, 45649, 52907, 73787, 73790, 73792, 73793,
    77281, 77283, 77284, 77288, 78576, 87381, 92822, 92823, 92824, 92825,
))
# Роли кораблей по группам SDE (категория Ship = 6).
ROLE_GROUPS = {
    "Логистика": ("Logistics",),
    "Интердикторы": ("Interdictor", "Heavy Interdiction Cruiser"),
    "EWAR": ("Electronic Attack Ship", "Combat Recon Ship", "Force Recon Ship"),
    "Бустеры": ("Command Ship", "Command Destroyer", "Industrial Command Ship",
                "Expedition Command Ship"),
    "Капиталы": ("Titan", "Dreadnought", "Carrier", "Supercarrier", "Force Auxiliary",
                "Capital Industrial Ship", "Lancer Dreadnought", "Command Carrier"),
    "Такл": ("Interceptor",),
}
_ROLE_BY_GROUP = {name.casefold(): role for role, names in ROLE_GROUPS.items() for name in names}
FORECAST_LABELS = {"high": "высокий", "medium": "средний", "low": "низкий"}
ESI_MARKET_PRICES = f"{ESI}/latest/markets/prices/?datasource=tranquility"
DOTLAN_ENABLED = os.getenv("DOTLAN_ENABLED", "1").strip().lower() not in ("0", "false", "no", "off")
MAX_SESSIONS = int(os.getenv("MAX_SESSIONS", 500))
MAX_AUTH_STATES = 1000
RATE_LIMIT_PER_MIN = max(1, int(os.getenv("RATE_LIMIT_PER_MIN", "120")))
RATE_BURST = max(1, int(os.getenv("RATE_BURST", "60")))
MAX_CONNECTIONS = max(1, int(os.getenv("MAX_CONNECTIONS", "64")))
SSE_MAX = max(2, int(os.getenv("SSE_MAX", str(max(2, MAX_CONNECTIONS // 2)))))
SSE_SECONDS = max(5, int(os.getenv("SSE_SECONDS", 120)))
STATE_FILE = os.getenv("ZAMES_STATE_FILE", "").strip()
if not STATE_FILE:
    _state_dir = os.getenv("STATE_DIRECTORY", "").strip() or os.path.join(
        os.path.expanduser("~"), ".local", "state", "zames")
    STATE_FILE = os.path.join(_state_dir, "state.json.gz")
MAX_STATE_BYTES = 64 * 1024 * 1024
MAX_STATE_SYSTEMS = 5000
MAX_STATE_KILLS = 300000
MAX_KILLS_PER_SYSTEM = 20000
STATE_COMPACT_EVERY = 20
MAX_STATE_JOURNAL = 4 * 1024 * 1024
_state_baseline = None
FULL_ACCESS_FILE = os.path.join(os.path.dirname(STATE_FILE) or ".", "full_access.json")
RATE_LIMIT_FILE = os.path.join(os.path.dirname(STATE_FILE) or ".", "rate_limits.json")
full_access_chars = {}

EVE_CLIENT_ID = os.getenv("EVE_CLIENT_ID", "").strip()
EVE_CLIENT_SECRET = os.getenv("EVE_CLIENT_SECRET", "").strip()
EVE_REDIRECT_URI = os.getenv("EVE_REDIRECT_URI", "").strip()
PUBLIC_URL = os.getenv("PUBLIC_URL", "").strip().rstrip("/")
APP_CHANGELOG = [
    {"version": "2.6", "title": "Установка с прогрессом и порядок в настройках",
     "items": ["Установщик и обновление показывают прогресс-бар вместо длинного списка строк",
               "Подпись под лентой больше не перекрывается плавающей кнопкой «К карте»",
               "Тема оформления осталась только в шапке",
               "В настройках появился выбор языка интерфейса и сброс списка отслеживаемых систем"]},
    {"version": "2.5", "title": "Подробные карточки и карта",
     "items": ["В карточках и на карте видны участники боя — альянсы и корпорации со ссылками на zKillboard",
               "Добавлены детали системы: секьюрити, регион, расстояние в прыжках и класс червоточины",
               "К системе ведут прямые ссылки на zKillboard и Dotlan",
               "Последние киллы системы можно открыть прямо из карточек боёв, как и из карточки на карте"]},
    {"version": "2.4", "title": "Отзывчивые фильтры и порядок в шапке",
     "items": ["Кнопки типа, секьюрити и сброса точки отсчёта в фильтре снова реагируют на нажатие",
               "В разделе дополнительных условий видно, сколько условий включено",
               "Переключатель New Eden / Wormholes переехал к названию, а действия и иконки в шапке выстроены по смыслу"]},
    {"version": "2.3", "title": "Постоянный адрес страницы",
     "items": ["Работа с лентой, картой и фильтрами больше не переписывает адрес в браузере",
               "Отдельный адрес получают только отчёты, открываемые в новой вкладке"]},
    {"version": "2.2", "title": "Доступность и наблюдаемость",
     "items": ["Окно ввода пароля DarkSide управляется с клавиатуры: фокус остаётся внутри окна",
               "В служебных метриках /metrics виден счётчик событий аудита"]},
    {"version": "2.1", "title": "Надёжность ленты и хранения",
     "items": ["Лента сама догоняет поток после сбоев и пропусков, карта не замирает",
               "Отчёты выдерживают перезапуск и перегрузку",
               "Состояние пишется на диск только при изменениях",
               "Уже несуществующие имена из ESI не запрашиваются повторно",
               "В справке видны версия и история изменений"]},
    {"version": "2.0", "title": "Сохранённые отчёты, периоды статистики и настройки",
     "items": ["Сохраняемые ссылки на Battle report (/r/<id>)", "Статистика за 6 ч, 24 ч и 7 дней",
               "Панель настроек уведомлений и отображения", "PWA-кэш и офлайн-оболочка",
               "Вебхуки для алертов о новых боях"]},
    {"version": "1.9", "title": "Поиск, Battle report и экспорт",
     "items": ["Подсветка найденной системы", "Кликабельные участники отчёта", "Экспорт PNG и JPEG"]},
]
SSO_ENABLED = bool(EVE_CLIENT_ID and EVE_CLIENT_SECRET)
SSO_SCOPES = "esi-location.read_location.v1 esi-location.read_ship_type.v1"
SSO_FALLBACK = ("https://login.eveonline.com/v2/oauth/authorize",
                "https://login.eveonline.com/v2/oauth/token")
DARKSIDE_PASSWORD = os.getenv("DARKSIDE_PASSWORD", "").strip()
DARKSIDE_MAX_FAILS = max(1, int(os.getenv("DARKSIDE_MAX_FAILS", 5)))
DARKSIDE_FAIL_WINDOW = max(30, int(os.getenv("DARKSIDE_FAIL_WINDOW", 300)))
MAX_BODY = max(1024, int(os.getenv("MAX_BODY", 64 * 1024)))
MAX_REPORT_BODY = max(4096, int(os.getenv("MAX_REPORT_BODY", 2 * 1024 * 1024)))
REPORT_TTL = max(3600, int(os.getenv("REPORT_TTL", 30 * 86400)))
REPORT_MAX = max(10, int(os.getenv("REPORT_MAX", 500)))
ALERT_WEBHOOK_URL = os.getenv("ALERT_WEBHOOK_URL", "").strip()
ALERT_SYSTEMS = {int(x) for x in os.getenv("ALERT_SYSTEMS", "").split(",") if x.strip().isdigit()}
REPORTS_FILE = os.path.join(os.path.dirname(STATE_FILE) or ".", "reports.json")
STATS_FILE = os.path.join(os.path.dirname(STATE_FILE) or ".", "stats_history.json")
sso_meta = {"urls": None, "ts": 0}
sessions, auth_states = {}, {}
types_cache = {}
ship_groups = {}
type_names = {}
neighbors = {}
news_cache = {cat: {"ts": 0, "tried": 0, "items": []} for cat in NEWS_FEEDS}
status_cache = {"ts": 0, "tried": 0, "data": None}
market_cache = {"ts": 0, "tried": 0, "prev": {}, "data": None}
pilot_names = {}
name_retry = {}
blob_salt = secrets.token_hex(8)

map_gz = None
map_raw = None
lock = threading.RLock()
recent = {}
active, ended = {}, []
systems, names = {}, {}
status = {"last_ok": 0, "seq": 0, "map": False}
fights_cache = {"ts": 0, "raw": b"", "gz": b""}
sse_slots = threading.Semaphore(SSE_MAX)
alliance_profiles = {}
co_attack, hostility = Counter(), Counter()
state_dirty = threading.Event()
stats_dirty = threading.Event()
save_lock = threading.Lock()
stats_hourly = {}
reports_cache = None
reports_lock = threading.RLock()
reports_save_lock = threading.Lock()
_alert_sent = {}
rate_buckets, rate_lock = {}, threading.Lock()
_rate_last_save = 0.0
try:
    with open(RATE_LIMIT_FILE, "r", encoding="utf-8") as _f:
        _loaded = json.load(_f)
    if isinstance(_loaded, dict):
        for _ip, _v in _loaded.items():
            if isinstance(_v, (list, tuple)) and len(_v) == 2:
                try:
                    rate_buckets[str(_ip)] = (float(_v[0]), float(_v[1]))
                except (TypeError, ValueError):
                    pass
except (OSError, ValueError, json.JSONDecodeError):
    pass

def _save_rate_limits():
    try:
        with rate_lock:
            snapshot = dict(rate_buckets)
        os.makedirs(os.path.dirname(RATE_LIMIT_FILE) or ".", mode=0o700, exist_ok=True)
        tmp = RATE_LIMIT_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as _f:
            json.dump(snapshot, _f, separators=(",", ":"))
            _f.flush()
            os.fsync(_f.fileno())
        os.replace(tmp, RATE_LIMIT_FILE)
        try:
            os.chmod(RATE_LIMIT_FILE, 0o600)
        except OSError:
            pass
    except Exception:
        pass

atexit.register(_save_rate_limits)
darkside_fails, darkside_lock = {}, threading.Lock()
metrics_counts = {"requests": 0, "rate_limited": 0, "state_saved": 0, "state_failed": 0, "feed_errors": 0, "audit_events": 0}


def log_json(level, event, **fields):
    rec = {"ts": round(time.time(), 3), "level": level, "event": event}
    rec.update(fields)
    print(json.dumps(rec, ensure_ascii=False, separators=(",", ":")), flush=True)


def audit(event, **fields):
    metrics_counts["audit_events"] += 1
    rec = {"ts": round(time.time(), 3), "audit": True, "event": event}
    rec.update(fields)
    print(json.dumps(rec, ensure_ascii=False, separators=(",", ":")), flush=True)



def http(url, data=None, headers=None, timeout=15, limit=2_000_000):
    h = {"User-Agent": UA, "Content-Type": "application/json",
         "X-Compatibility-Date": "2026-08-01"}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, data, h)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read(limit + 1)
    if len(raw) > limit:
        raise ValueError("response too large")
    return json.loads(raw)


def fetch_text(url, timeout=12, limit=2_000_000):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read(limit + 1)
        final = r.geturl()
    if len(raw) > limit:
        raise ValueError("response too large")
    return raw.decode("utf-8", "replace"), final


def esi_names(ids):
    out = {}
    clean = sorted({i for i in ids if valid_id(i)})
    for i in range(0, len(clean), 1000):
        got = http(f"{ESI}/universe/names/", json.dumps(clean[i:i + 1000]).encode())
        if not isinstance(got, list):
            continue
        for n in got:
            if isinstance(n, dict) and valid_id(n.get("id")) and isinstance(n.get("name"), str):
                out[n["id"]] = n["name"][:256]
    return out


def _html_text(raw):
    return re.sub(r"\s+", " ", html_lib.unescape(re.sub(r"<[^>]+>", " ", raw or ""))).strip()


def parse_dotlan_overview(raw):
    def cell(label):
        m = re.search(r"<td[^>]*>\s*<b>\s*" + re.escape(label) +
                      r"\s*</b>\s*</td>\s*<td[^>]*>(.*?)</td>", raw or "", re.I | re.S)
        return _html_text(m.group(1)) if m else None
    members, corp_count = cell("Members"), cell("Corporations")
    path_m = re.search(r'href="(/alliance/[^"#?]+)"', raw or "")
    return {"name": cell("Name"), "ticker": cell("Ticker"), "founded": cell("Founded"),
            "members": int(members) if members and members.isdigit() else None,
            "corporation_count": int(corp_count) if corp_count and corp_count.isdigit() else None,
            "path": path_m.group(1) if path_m else None}


def parse_eve_news(raw, limit=6, source=None):
    try:
        root = ET.fromstring(raw)
    except ET.ParseError:
        return []
    out = []
    for item in root.findall(".//item"):
        title = " ".join((item.findtext("title") or "").split())
        link = (item.findtext("link") or "").strip()
        date = " ".join((item.findtext("pubDate") or "").split())
        category = " ".join((item.findtext("category") or "").split())
        if not title or not link.startswith("https://www.eveonline.com/") and not link.startswith("https://eveonline.com/"):
            continue
        out.append({"title": title[:240], "link": link, "date": date[:64],
                    "category": (source or category)[:48]})
        if len(out) >= limit:
            break
    return out


def news_categories():
    return [{"id": cat, "label": label} for cat, (_, label) in NEWS_FEEDS.items()]


def eve_news(category=NEWS_DEFAULT):
    if category not in NEWS_FEEDS:
        category = NEWS_DEFAULT
    now = time.time()
    with lock:
        c = dict(news_cache[category])
    if c["items"] and now - c["ts"] < NEWS_TTL:
        return c["items"]
    if now - c["tried"] < 60:
        return c["items"]
    with lock:
        news_cache[category]["tried"] = now
    try:
        url, label = NEWS_FEEDS[category]
        raw, _ = fetch_text(url, timeout=8, limit=1_500_000)
        items = parse_eve_news(raw, 6, source=category)
        if items:
            with lock:
                news_cache[category].update(ts=now, items=items)
            return items
        log_json("warn", "news.empty", category=category)
    except Exception as e:
        log_json("warn", "news.fetch_failed", category=category, error=type(e).__name__)
    return c["items"]


def _status_empty(now, description):
    return {"ok": False, "source": "status.eveonline.com", "url": EVE_STATUS_PAGE,
            "indicator": "unknown", "description": description, "tranquility": None,
            "components": [], "incidents": [], "scheduled_maintenances": [],
            "fetched_at": int(now)}


def parse_eve_status(data, now=None):
    now = time.time() if now is None else now
    data = data if isinstance(data, dict) else {}
    page = data.get("page") if isinstance(data.get("page"), dict) else {}
    st = data.get("status") if isinstance(data.get("status"), dict) else {}
    raw_comps = data.get("components") if isinstance(data.get("components"), list) else []

    def cut(v, n):
        return str(v or "")[:n]

    names_by_id = {c["id"]: c["name"] for c in raw_comps
                   if isinstance(c, dict) and isinstance(c.get("id"), str)
                   and isinstance(c.get("name"), str)}
    components = []
    for c in raw_comps:
        if not isinstance(c, dict) or not isinstance(c.get("name"), str):
            continue
        components.append({
            "id": cut(c.get("id"), 80),
            "name": c["name"][:120],
            "status": cut(c.get("status"), 40) or "unknown",
            "group": cut(names_by_id.get(c.get("group_id")), 120),
            "is_group": bool(c.get("group")),
            "updated_at": cut(c.get("updated_at"), 64),
            "description": cut(c.get("description"), 240),
        })
    tranquility = next((c for c in components if c["name"].lower() == "tranquility"), None)
    if not tranquility:
        tranquility = next((c for c in components if c["name"].lower() == "game server"), None)

    def items(key, fields):
        raw = data.get(key) if isinstance(data.get(key), list) else []
        return [{f: cut(x.get(f), n) for f, n in fields}
                for x in raw[:6] if isinstance(x, dict)]

    return {
        "ok": True, "source": "status.eveonline.com", "url": EVE_STATUS_PAGE,
        "indicator": cut(st.get("indicator"), 40) or "unknown",
        "description": cut(st.get("description"), 200),
        "updated_at": cut(page.get("updated_at"), 64),
        "tranquility": tranquility,
        "components": components,
        "incidents": items("incidents", (("name", 200), ("status", 40), ("impact", 40),
                                        ("shortlink", 300), ("updated_at", 64))),
        "scheduled_maintenances": items("scheduled_maintenances", (
            ("name", 200), ("status", 40), ("impact", 40), ("shortlink", 300),
            ("scheduled_for", 64), ("scheduled_until", 64))),
        "fetched_at": int(now),
    }


def eve_status():
    now = time.time()
    with lock:
        cached = status_cache["data"]
        if cached and now - status_cache["ts"] < STATUS_TTL:
            return cached
        if now - status_cache["tried"] < 10:
            return cached or _status_empty(now, "Статус EVE Online загружается")
        status_cache["tried"] = now
    try:
        raw, _ = fetch_text(EVE_STATUS_SUMMARY, timeout=8, limit=500_000)
        parsed = parse_eve_status(json.loads(raw), now)
        with lock:
            status_cache.update(ts=now, data=parsed)
        return parsed
    except Exception as e:
        log_json("warn", "eve_status.failed", error=type(e).__name__)
    with lock:
        cached = status_cache["data"]
    if cached:
        return {**cached, "ok": False, "stale": True,
                "description": "status.eveonline.com временно недоступен — показаны последние данные"}
    return _status_empty(now, "Статус EVE Online временно недоступен")


def system_kills(sid, limit=30):
    now = time.time()
    with lock:
        bucket = list((recent.get(sid) or {}).values())
        rows = []
        for k in sorted(bucket, key=lambda x: (-x.get("ts", 0), -x.get("id", 0)))[:limit]:
            ship_id = k.get("vship")
            ally_id = k.get("v_ally")
            corp_id = k.get("v_corp")
            rows.append({
                "id": k.get("id"), "ts": k.get("ts", 0),
                "age": max(0, int(now - k.get("ts", now))),
                "isk": k.get("isk", 0),
                "ship_id": ship_id,
                "ship": names.get(ship_id, str(ship_id or "?")),
                "victim_alliance_id": ally_id,
                "victim_alliance": names.get(ally_id, "Без альянса") if ally_id else "Без альянса",
                "victim_corp": names.get(corp_id, "") if corp_id else "",
                "attacker_count": len(k.get("attackers") or ()),
                "url": f"https://zkillboard.com/kill/{int(k.get('id', 0))}/",
            })
    return rows


def parse_dotlan_wars(raw, limit=6):
    table = re.search(r'<table[^>]*class="[^"]*hoverlist[^"]*"[^>]*>(.*?)</table>',
                      raw or "", re.I | re.S)
    if not table:
        return []
    rows = re.findall(r'<tr[^>]*class="tlr\d+"[^>]*>(.*?)</tr>', table.group(1), re.I | re.S)
    out = []
    for row in rows:
        if len(out) >= limit:
            break
        wid = re.search(r"/war/(\d+)", row)
        if not wid:
            continue
        date = re.search(r'<span class="small">(\d{4}-\d{2}-\d{2})</span>', row)
        links = re.findall(r'<a[^>]*href="/(alliance|corp)/[^"]+"[^>]*>(.*?)</a>', row, re.I | re.S)
        parts = []
        for kind, label in links[:2]:
            name = _html_text(label)
            if name:
                parts.append({"kind": "alliance" if kind.lower() == "alliance" else "corp", "name": name})
        item = {"id": int(wid.group(1)), "date": date.group(1) if date else None}
        if len(parts) > 0:
            item["aggressor"] = parts[0]
        if len(parts) > 1:
            item["defender"] = parts[1]
        out.append(item)
    return out


def alliance_profile(aid):
    if not valid_id(aid):
        return None
    now = time.time()
    profile = {"id": aid, "name": names.get(aid, str(aid)), "fetched_at": now,
               "source": [], "corporations": [], "wars": []}
    try:
        info = http(f"{ESI}/alliances/{aid}/", timeout=12)
        if isinstance(info, dict):
            profile["name"] = info.get("name") or profile["name"]
            profile["ticker"] = info.get("ticker")
            profile["founded"] = str(info.get("date_founded") or "")[:10] or None
            profile["executor_corporation_id"] = info.get("executor_corporation_id")
            profile["source"].append("ESI")
    except Exception as e:
        log_json("warn", "esi.alliance_failed", alliance_id=aid, error=type(e).__name__)
    try:
        ids = http(f"{ESI}/alliances/{aid}/corporations/", timeout=12)
        ids = [i for i in ids if valid_id(i)] if isinstance(ids, list) else []
        try:
            found = esi_names(ids)
        except Exception as e:
            log_json("warn", "esi.corp_names_failed", alliance_id=aid, error=type(e).__name__)
            found = {}
        with lock:
            names.update(found)
            profile["corporations"] = [{"id": i, "name": names.get(i, str(i))} for i in ids]
    except Exception as e:
        log_json("warn", "esi.alliance_corps_failed", alliance_id=aid, error=type(e).__name__)
    if DOTLAN_ENABLED:
        try:
            overview_raw, _ = fetch_text(f"{DOTLAN}/alliance/{aid}")
            ov = parse_dotlan_overview(overview_raw)
            if ov.get("name") and profile["name"] == str(aid):
                profile["name"] = ov["name"]
            profile["dotlan"] = {"members": ov.get("members"),
                                 "corporation_count": ov.get("corporation_count"),
                                 "founded": ov.get("founded"), "ticker": ov.get("ticker")}
            path = ov.get("path") or f"/alliance/{aid}"
            profile["dotlan_url"] = urljoin(DOTLAN, path)
            profile["wars_url"] = urljoin(DOTLAN, path.rstrip("/") + "/wars")
            try:
                wars_raw, _ = fetch_text(profile["wars_url"])
                profile["wars"] = parse_dotlan_wars(wars_raw, 6)
            except Exception as e:
                log_json("warn", "dotlan.wars_failed", alliance_id=aid, error=type(e).__name__)
            profile["source"].append("Dotlan")
        except Exception as e:
            log_json("warn", "dotlan.alliance_failed", alliance_id=aid, error=type(e).__name__)
    profile["source"] = "+".join(profile["source"]) or "none"
    return profile


def enrich_alliances_once(limit=6, max_fetch=2):
    with lock:
        counts = Counter()
        for f in list(active.values()) + list(ended):
            for k in f["kills"].values():
                counts.update(a for a in (k.get("alliances") or ()) if a)
        ids = [a for a, _ in counts.most_common(limit)]
    now, done = time.time(), 0
    for aid in ids:
        old = alliance_profiles.get(aid)
        if old and now - old.get("fetched_at", 0) < ALLIANCE_TTL:
            continue
        prof = alliance_profile(aid)
        if not prof:
            continue
        with lock:
            alliance_profiles[aid] = prof
            if aid not in names:
                names[aid] = prof.get("name") or str(aid)
                state_dirty.set()
            for c in prof.get("corporations", []):
                if names.get(c["id"]) != c["name"]:
                    names[c["id"]] = c["name"]
                    state_dirty.set()
        done += 1
        if done >= max_fetch:
            break
    return done


def enrich_loop():
    time.sleep(15)
    while True:
        try:
            enrich_alliances_once()
        except Exception as e:
            log_json("error", "enrich.failed", error=type(e).__name__, detail=str(e)[:200])
        time.sleep(180)


def health_detail():
    now = time.time()
    with lock:
        rec_kills = sum(len(w) for w in recent.values())
        payload = {"ok": now - status.get("last_ok", 0) < 120,
                   "feed_ok": now - status.get("last_ok", 0) < 120,
                   "map": bool(status.get("map")), "seq": int(status.get("seq") or 0),
                   "systems": len(systems), "recent_systems": len(recent),
                   "recent_kills": rec_kills, "active_fights": len(active),
                   "ended_fights": len(ended), "names": len(names),
                   "alliance_profiles": len(alliance_profiles),
                   "state_dirty": state_dirty.is_set()}
    try:
        payload["state_size_bytes"] = os.path.getsize(STATE_FILE)
    except OSError:
        payload["state_size_bytes"] = 0
    payload["uptime_seconds"] = int(max(0, now - STARTED_AT))
    return payload


def prometheus_metrics():
    d = health_detail()
    lines = [
        "# HELP zames_feed_ok Whether the R2Z2 feed was recently reachable.",
        "# TYPE zames_feed_ok gauge",
        f"zames_feed_ok {1 if d['feed_ok'] else 0}",
        "# TYPE zames_map_ready gauge",
        f"zames_map_ready {1 if d['map'] else 0}",
        "# TYPE zames_recent_kills gauge",
        f"zames_recent_kills {d['recent_kills']}",
        "# TYPE zames_recent_systems gauge",
        f"zames_recent_systems {d['recent_systems']}",
        "# TYPE zames_active_fights gauge",
        f"zames_active_fights {d['active_fights']}",
        "# TYPE zames_ended_fights gauge",
        f"zames_ended_fights {d['ended_fights']}",
        "# TYPE zames_alliance_profiles gauge",
        f"zames_alliance_profiles {d['alliance_profiles']}",
        "# TYPE zames_state_size_bytes gauge",
        f"zames_state_size_bytes {d['state_size_bytes']}",
        "# TYPE zames_feed_seq gauge",
        f"zames_feed_seq {d['seq']}",
        "# TYPE zames_uptime_seconds gauge",
        f"zames_uptime_seconds {d['uptime_seconds']}",
        "# TYPE zames_requests_total counter",
        f"zames_requests_total {metrics_counts['requests']}",
        "# TYPE zames_rate_limited_total counter",
        f"zames_rate_limited_total {metrics_counts['rate_limited']}",
        "# TYPE zames_state_saved_total counter",
        f"zames_state_saved_total {metrics_counts['state_saved']}",
        "# TYPE zames_state_failed_total counter",
        f"zames_state_failed_total {metrics_counts['state_failed']}",
        "# TYPE zames_feed_errors_total counter",
        f"zames_feed_errors_total {metrics_counts['feed_errors']}",
        "# TYPE zames_audit_events_total counter",
        f"zames_audit_events_total {metrics_counts['audit_events']}",
    ]
    return "\n".join(lines) + "\n"


def _jsonable(v):
    if isinstance(v, dict):
        return {str(k): _jsonable(val) for k, val in v.items()}
    if isinstance(v, (set, tuple)):
        return [_jsonable(x) for x in v]
    if isinstance(v, list):
        return [_jsonable(x) for x in v]
    return v


def _id_set(v):
    if not isinstance(v, list) or len(v) > 100000:
        return set()
    out = set()
    for x in v:
        if valid_id(x):
            out.add(x)
    return out


def _ship_counts(v, limit=100000):
    if not isinstance(v, dict) or len(v) > limit:
        return {}
    out = {}
    for t, n in list(v.items())[:limit]:
        try:
            ti, ni = int(t), int(n)
        except Exception:
            continue
        if valid_id(ti) and 0 < ni <= 1000000:
            out[ti] = ni
    return out


def _decode_kill(x):
    try:
        if not isinstance(x, dict):
            return None
        kid, sid, ts, isk = x.get("id"), x.get("system"), x.get("ts"), x.get("isk", 0)
        if not valid_id(kid) or not valid_id(sid):
            return None
        if isinstance(ts, bool) or not isinstance(ts, (int, float)) or not math.isfinite(ts) or ts <= 0:
            return None
        if isinstance(isk, bool) or not isinstance(isk, (int, float)) or not math.isfinite(isk) or isk < 0:
            isk = 0
        vship = x.get("vship")
        v_ally = x.get("v_ally")
        v_corp = x.get("v_corp")
        victim = x.get("victim")
        if not valid_id(vship):
            vship = None
        if not valid_id(v_ally):
            v_ally = None
        if not valid_id(v_corp):
            v_corp = None
        if not valid_id(victim):
            victim = None
        aships = _ship_counts(x.get("aships") or {})
        att_raw = x.get("att_allyships")
        att = {}
        if isinstance(att_raw, dict):
            for a, sc in list(att_raw.items())[:1000]:
                try:
                    ai = int(a)
                except Exception:
                    continue
                if ai < 0:
                    continue
                sc = _ship_counts(sc, 5000)
                if sc:
                    att[ai] = sc
        if not att and aships:
            att[0] = dict(aships)
        corp_raw = x.get("att_allycorps")
        att_corps = {}
        if isinstance(corp_raw, dict):
            for a, cs in list(corp_raw.items())[:1000]:
                try:
                    ai = int(a)
                except Exception:
                    continue
                if ai < 0 or not isinstance(cs, list):
                    continue
                ids = {c for c in (int(v) for v in cs[:1000] if isinstance(v, int) and not isinstance(v, bool)) if c > 0}
                if ids:
                    att_corps[ai] = ids
        att_pilots = {}
        raw_pilots = x.get("att_pilots")
        if isinstance(raw_pilots, dict):
            for a, plist in list(raw_pilots.items())[:1000]:
                try:
                    ai = int(a)
                except Exception:
                    continue
                if ai < 0 or not isinstance(plist, list):
                    continue
                rows = []
                for p in plist[:2000]:
                    if not isinstance(p, dict):
                        continue
                    pid, ship = p.get("id"), p.get("ship")
                    if not valid_id(pid) or not valid_id(ship):
                        continue
                    corp = p.get("corp")
                    if not valid_id(corp):
                        corp = None
                    dmg = p.get("damage")
                    if isinstance(dmg, bool) or not isinstance(dmg, (int, float)) or not math.isfinite(dmg) or dmg < 0:
                        dmg = None
                    weapon = p.get("weapon")
                    if not valid_id(weapon):
                        weapon = None
                    rows.append({"id": pid, "corp": corp, "ship": ship,
                                 "damage": dmg, "weapon": weapon})
                if rows:
                    att_pilots[ai] = rows
        v_dmg = x.get("victim_damage_taken")
        if isinstance(v_dmg, bool) or not isinstance(v_dmg, (int, float)) or not math.isfinite(v_dmg) or v_dmg < 0:
            v_dmg = None
        v_items = []
        raw_items = x.get("victim_items")
        if isinstance(raw_items, list):
            for it in raw_items[:1000]:
                if not isinstance(it, dict):
                    continue
                tid = it.get("type_id")
                if not valid_id(tid):
                    continue
                v_items.append({"type_id": tid, "flag": it.get("flag"),
                                "destroyed": it.get("destroyed", 0),
                                "dropped": it.get("dropped", 0)})
        final_blow = x.get("final_blow")
        if not valid_id(final_blow):
            final_blow = None
        return {"id": kid, "system": sid, "ts": float(ts), "isk": isk,
                "victim": victim, "vship": vship, "v_ally": v_ally, "v_corp": v_corp,
                "aships": aships, "att_allyships": att, "att_allycorps": att_corps,
                "att_pilots": att_pilots,
                "victim_damage_taken": v_dmg, "victim_items": v_items,
                "final_blow": final_blow,
                "attacker_alliances": _id_set(x.get("attacker_alliances") or []),
                "pilots": _id_set(x.get("pilots") or []),
                "attackers": _id_set(x.get("attackers") or []),
                "alliances": _id_set(x.get("alliances") or [])}
    except Exception:
        return None


def state_payload():
    with lock:
        rec, total = {}, 0
        systems_sorted = sorted(
            recent.items(),
            key=lambda kv: max((k.get("ts", 0) for k in kv[1].values()), default=0),
            reverse=True,
        )
        for sid, bucket in systems_sorted:
            if len(rec) >= MAX_STATE_SYSTEMS or total >= MAX_STATE_KILLS:
                break
            items = sorted(bucket.items(), key=lambda kv: kv[1].get("ts", 0), reverse=True)[:MAX_KILLS_PER_SYSTEM]
            left = MAX_STATE_KILLS - total
            if left <= 0:
                break
            items = items[:left]
            if items:
                rec[str(sid)] = {str(kid): k for kid, k in items}
                total += len(items)
        ended_view = _jsonable(ended)
        return {"version": 1, "saved": time.time(), "seq": int(status.get("seq") or 0),
                "recent": _jsonable(rec), "ended": ended_view,
                "names": _jsonable(names), "pilot_names": _jsonable(pilot_names),
                "limits": {"systems": MAX_STATE_SYSTEMS, "kills": MAX_STATE_KILLS,
                           "per_system": MAX_KILLS_PER_SYSTEM}}


def _write_atomic(path, data, mode=0o600):
    directory = os.path.dirname(path) or "."
    os.makedirs(directory, mode=0o700, exist_ok=True)
    tmp = f"{path}.tmp.{os.getpid()}.{threading.get_ident()}"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        try:
            if os.path.exists(tmp):
                os.unlink(tmp)
        except OSError:
            pass


def _hour_bucket(ts):
    try:
        return int(float(ts) // 3600)
    except Exception:
        return int(time.time() // 3600)


def _hourly_record(k):
    if not isinstance(k, dict):
        return
    hour = _hour_bucket(k.get("ts", time.time()))
    sid = str(k.get("system") or k.get("system_id") or 0)
    if sid == "0":
        return
    bucket = stats_hourly.setdefault(str(hour), {})
    row = bucket.setdefault(sid, {"n": 0, "a": {}})
    row["n"] = int(row.get("n", 0)) + 1
    for aid in (k.get("alliances") or ()):
        key = str(aid)
        row.setdefault("a", {})[key] = int(row.get("a", {}).get(key, 0)) + 1
    cutoff = int(time.time() // 3600) - STATS_KEEP_HOURS - 1
    for h in list(stats_hourly):
        try:
            if int(h) < cutoff:
                stats_hourly.pop(h, None)
        except Exception:
            stats_hourly.pop(h, None)
    stats_dirty.set()


def _merge_recent_hourly():
    buckets = {}
    with lock:
        for sid, items in recent.items():
            for k in items.values():
                hour = _hour_bucket(k.get("ts", time.time()))
                bucket = buckets.setdefault(str(hour), {})
                row = bucket.setdefault(str(sid), {"n": 0, "a": {}})
                row["n"] += 1
                for aid in (k.get("alliances") or ()):
                    key = str(aid)
                    row["a"][key] = row["a"].get(key, 0) + 1
        changed = False
        for hour, bucket in buckets.items():
            existing = stats_hourly.get(hour)
            if not isinstance(existing, dict):
                stats_hourly[hour] = bucket
                changed = True
                continue
            for sid, row in bucket.items():
                current = existing.get(sid)
                if not isinstance(current, dict):
                    existing[sid] = row
                    changed = True
                    continue
                try:
                    current_n = int(current.get("n", 0))
                except Exception:
                    current_n = 0
                if row["n"] > current_n:
                    existing[sid] = row
                    changed = True
        if changed:
            stats_dirty.set()


def load_stats_history():
    try:
        with open(STATS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
    except FileNotFoundError:
        return
    except Exception as e:
        log_json("warn", "stats.load_failed", error=type(e).__name__)
        return
    raw = data.get("hours") if isinstance(data, dict) else None
    if not isinstance(raw, dict):
        return
    cleaned = {}
    for h, bucket in raw.items():
        try:
            hi = int(h)
        except Exception:
            continue
        if not isinstance(bucket, dict):
            continue
        rows = {}
        for sid, row in bucket.items():
            if not isinstance(row, dict):
                continue
            n = row.get("n")
            if not isinstance(n, int) or isinstance(n, bool) or n <= 0:
                continue
            allies = {}
            if isinstance(row.get("a"), dict):
                for aid, cnt in row["a"].items():
                    if isinstance(cnt, int) and not isinstance(cnt, bool) and cnt > 0:
                        allies[str(aid)] = cnt
            rows[str(sid)] = {"n": n, "a": allies}
        if rows:
            cleaned[str(hi)] = rows
    stats_hourly.clear()
    stats_hourly.update(cleaned)


def save_stats_history():
    try:
        with save_lock:
            with lock:
                cutoff = int(time.time() // 3600) - STATS_KEEP_HOURS - 1
                payload = {"version": 1, "saved": time.time(),
                           "hours": {h: b for h, b in stats_hourly.items() if int(h) >= cutoff}}
                raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()
                stats_dirty.clear()
            try:
                _write_atomic(STATS_FILE, raw)
            except Exception:
                stats_dirty.set()
                raise
        return True
    except Exception as e:
        log_json("warn", "stats.save_failed", error=type(e).__name__)
        return False


def _reports_load():
    global reports_cache
    if reports_cache is not None:
        return reports_cache
    data = {}
    try:
        with open(REPORTS_FILE, "r", encoding="utf-8") as f:
            raw = json.load(f)
        if isinstance(raw, dict) and isinstance(raw.get("reports"), dict):
            data = raw["reports"]
    except FileNotFoundError:
        pass
    except Exception as e:
        log_json("warn", "reports.load_failed", error=type(e).__name__)
    reports_cache = data
    return reports_cache


def _reports_save():
    with reports_save_lock:
        with reports_lock:
            payload = {"version": 1, "saved": time.time(), "reports": reports_cache or {}}
            data = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()
        _write_atomic(REPORTS_FILE, data)


def _sanitize_report(v, depth=0):
    if depth > 12:
        return None
    if v is None or isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        return v if math.isfinite(v) else None
    if isinstance(v, str):
        text = "".join(ch for ch in v if ord(ch) >= 32 or ch in "\n\t")[:512]
        return text.replace("<", "‹").replace(">", "›")
    if isinstance(v, list):
        return [_sanitize_report(x, depth + 1) for x in v[:5000]]
    if isinstance(v, dict):
        out = {}
        for i, (k, val) in enumerate(v.items()):
            if i >= 500:
                break
            key = str(k)[:80].replace("<", "‹").replace(">", "›")
            if key.lower() in {"url", "dotlan_url"} and isinstance(val, str):
                try:
                    if urlparse(val).scheme != "https":
                        continue
                except Exception:
                    continue
            out[key] = _sanitize_report(val, depth + 1)
        return out
    return None


def save_report(event, kind="f", now=None, manual=None):
    now = time.time() if now is None else now
    if not isinstance(event, dict):
        return None
    try:
        sid = int(event.get("system_id") or 0)
    except Exception:
        sid = 0
    if not valid_id(sid):
        return None
    if kind not in ("f", "g", "c"):
        kind = "f"
    event = _sanitize_report(event)
    if not isinstance(event, dict):
        return None
    event["system_id"] = sid
    encoded = json.dumps(event, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(encoded) > MAX_REPORT_BODY:
        return None
    rid = secrets.token_hex(8)
    with reports_lock:
        reports = _reports_load()
        for key in list(reports):
            rec = reports.get(key)
            if not isinstance(rec, dict) or now - float(rec.get("created") or 0) > REPORT_TTL:
                reports.pop(key, None)
        while len(reports) >= REPORT_MAX:
            oldest = min(reports, key=lambda k: float((reports[k] or {}).get("created") or 0))
            reports.pop(oldest, None)
        rec = {"id": rid, "created": now, "system_id": sid, "kind": kind, "event": event}
        if isinstance(manual, dict):
            rec["manual"] = _sanitize_report(manual)
            rec["updated"] = now
            rec["refreshed"] = now
            try:
                end_ts = _parse_report_time(rec["manual"].get("end"))
            except Exception:
                end_ts = None
            rec["live"] = bool(end_ts and end_ts > now)
        reports[rid] = rec
    _reports_save()
    return rid


def get_report(rid, now=None):
    now = time.time() if now is None else now
    if not isinstance(rid, str) or not re.fullmatch(r"[A-Za-z0-9_-]{6,32}", rid):
        return None
    rec = None
    need_save = False
    with reports_lock:
        reports = _reports_load()
        rec = reports.get(rid)
        if not isinstance(rec, dict):
            return None
        if now - float(rec.get("created") or 0) > REPORT_TTL:
            reports.pop(rid, None)
            rec = None
            need_save = True
        else:
            try:
                if _rebuild_manual(rec, force=False, now=now):
                    need_save = True
            except Exception:
                pass
    if need_save:
        try:
            _reports_save()
        except Exception:
            pass
    return rec


def get_shared_report(token, now=None):
    now = time.time() if now is None else now
    if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9_-]{6,32}", token):
        return None
    rec = None
    need_save = False
    with reports_lock:
        reports = _reports_load()
        for key, candidate in list(reports.items()):
            if not isinstance(candidate, dict):
                continue
            share = candidate.get("share")
            if not isinstance(share, str) or not secrets.compare_digest(share, token):
                continue
            if now - float(candidate.get("created") or 0) > REPORT_TTL:
                reports.pop(key, None)
                need_save = True
                break
            try:
                if _rebuild_manual(candidate, force=False, now=now):
                    need_save = True
            except Exception:
                pass
            rec = candidate
            break
    if need_save:
        try:
            _reports_save()
        except Exception:
            pass
    return rec


def _rebuild_manual(rec, force=False, now=None):
    """Rebuild a time-range report from current kills. Future end time = live report."""
    meta = rec.get("manual") if isinstance(rec, dict) else None
    if not isinstance(meta, dict):
        return False
    now = time.time() if now is None else now
    start_ts = _parse_report_time(meta.get("start"))
    end_ts = _parse_report_time(meta.get("end"))
    if start_ts is None or end_ts is None or end_ts <= start_ts:
        return False
    live = end_ts > now
    if not force and not live:
        return False
    built = float(rec.get("refreshed") or 0)
    if not force and now - built < 5:
        return False
    sid = int(meta.get("system_id") or rec.get("system_id") or 0)
    if not valid_id(sid):
        return False
    eff_end = min(end_ts, now)
    kills = collect_report_kills(sid, start_ts, eff_end)
    if not kills:
        if not live:
            return False
        prev = rec.get("event") if isinstance(rec.get("event"), dict) else {}
        if prev.get("kill_list"):
            return False
    try:
        with lock:
            report = view({"system": sid, "kills": {k.get("id"): k for k in kills}, "ended": eff_end})
    except Exception:
        return False
    report["title"] = str(meta.get("title") or rec.get("title") or "Battle report").strip() or "Battle report"
    report["start"] = _report_iso(start_ts)
    report["end"] = _report_iso(end_ts)
    report["notes"] = str(meta.get("notes") or "")
    rec["event"] = _sanitize_report(report)
    rec["system_id"] = sid
    rec["updated"] = now
    rec["refreshed"] = now
    rec["live"] = live
    return True


def _report_rec_by_key(reports, key):
    rec = reports.get(key)
    if isinstance(rec, dict):
        return rec
    for r in reports.values():
        if isinstance(r, dict) and isinstance(r.get("share"), str) and secrets.compare_digest(r["share"], key):
            return r
    return None


def update_report(key, data, now=None):
    now = time.time() if now is None else now
    if not isinstance(data, dict):
        return None, "Неверные данные отчёта"
    if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_-]{6,32}", key):
        return None, "Отчёт не найден"
    with reports_lock:
        rec, err, changed = _update_report_locked(key, data, now)
    if changed:
        _reports_save()
    return rec, err


def _update_report_locked(key, data, now):
    reports = _reports_load()
    rec = _report_rec_by_key(reports, key)
    if not isinstance(rec, dict) or now - float(rec.get("created") or 0) > REPORT_TTL:
        return None, "Отчёт не найден", False
    kind = rec.get("kind")
    ev = rec.get("event") if isinstance(rec.get("event"), dict) else {}
    meta = rec.get("manual") if isinstance(rec.get("manual"), dict) else None
    title = str(data.get("title") if data.get("title") is not None
                else (meta or {}).get("title") or ev.get("title") or "Battle report").strip()[:120] or "Battle report"
    notes = str(data.get("notes") if data.get("notes") is not None
                else (meta or {}).get("notes") or ev.get("notes") or "")[:1000]
    has_time = any(k in data for k in ("start", "end")) or meta is not None
    if kind == "c" and not has_time:
        ev["title"] = title
        ev["notes"] = notes
        rec["event"] = _sanitize_report(ev)
        rec["updated"] = now
        return rec, None, True
    start_raw = data.get("start") if data.get("start") is not None else (meta or {}).get("start")
    end_raw = data.get("end") if data.get("end") is not None else (meta or {}).get("end")
    if start_raw is None or end_raw is None:
        return None, "Укажите начало и конец интервала", False
    start_ts = _parse_report_time(start_raw)
    end_ts = _parse_report_time(end_raw)
    if start_ts is None or end_ts is None:
        return None, "Неверный формат времени", False
    if end_ts <= start_ts:
        return None, "Конец должен быть позже начала", False
    if start_ts < now - KEEP:
        return None, ("Интервал старше доступного диапазона "
                      f"({KEEP // 3600} ч). Доступно с {_report_iso(now - KEEP)}"), False
    sid = int((meta or {}).get("system_id") or rec.get("system_id") or 0)
    if not valid_id(sid):
        return None, "Система не найдена", False
    new_meta = {"system_id": sid, "start": _report_iso(start_ts), "end": _report_iso(end_ts),
                "title": title, "notes": notes}
    same_window = bool(meta) and _parse_report_time(meta.get("start")) == start_ts and _parse_report_time(meta.get("end")) == end_ts
    if data.get("refresh") and same_window and ev:
        rec["manual"] = new_meta
        rebuilt = False
        try:
            rebuilt = _rebuild_manual(rec, force=True, now=now)
        except Exception:
            rebuilt = False
        if not rebuilt:
            ev2 = dict(ev)
            ev2["title"] = title
            ev2["notes"] = notes
            rec["event"] = _sanitize_report(ev2)
        rec["updated"] = now
        rec["refreshed"] = now
        rec["live"] = end_ts > now
        return rec, None, True
    report, err = build_manual_report(new_meta, allow_empty=True, now=now)
    if err:
        return None, err, False
    rec["manual"] = {"system_id": report["system_id"], "start": report["start"],
                     "end": report["end"], "title": title, "notes": notes}
    rec["event"] = _sanitize_report(report)
    rec["system_id"] = report["system_id"]
    rec["kind"] = "f"
    rec["updated"] = now
    rec["refreshed"] = now
    rec["live"] = end_ts > now
    return rec, None, True


def list_reports(now=None):
    now = time.time() if now is None else now
    with reports_lock:
        reports = _reports_load()
        changed = False
        out = []
        for key in list(reports):
            rec = reports.get(key)
            if not isinstance(rec, dict) or now - float(rec.get("created") or 0) > REPORT_TTL:
                reports.pop(key, None)
                changed = True
                continue
            if isinstance(rec.get("manual"), dict):
                try:
                    if _rebuild_manual(rec, force=False, now=now):
                        changed = True
                except Exception:
                    pass
            ev = rec.get("event") if isinstance(rec.get("event"), dict) else {}
            meta = rec.get("manual") if isinstance(rec.get("manual"), dict) else {}
            out.append({"id": key, "created": rec.get("created"),
                        "updated": rec.get("updated") or rec.get("created"),
                        "system_id": rec.get("system_id"), "kind": rec.get("kind") or "f",
                        "name": ev.get("name") or meta.get("name") or "",
                        "title": ev.get("title") or meta.get("title") or "",
                        "notes": meta.get("notes") or ev.get("notes") or "",
                        "custom": bool(meta) or (rec.get("kind") or "f") == "c",
                        "shared": bool(rec.get("share")), "manual": bool(meta),
                        "live": bool(rec.get("live")),
                        "start": meta.get("start") or ev.get("start"),
                        "end": meta.get("end") or ev.get("end"),
                        "kills": max(0, int(ev.get("kills") or 0)),
                        "pilots": max(0, int(ev.get("pilots") or 0)),
                        "isk": max(0, int(ev.get("isk") or 0))})
    if changed:
        try:
            _reports_save()
        except Exception:
            pass
    out.sort(key=lambda r: float(r.get("updated") or r.get("created") or 0), reverse=True)
    return out


def set_report_shared(key, shared=True, now=None):
    now = time.time() if now is None else now
    if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_-]{6,32}", key):
        return None
    with reports_lock:
        reports = _reports_load()
        rec = reports.get(key)
        if not isinstance(rec, dict):
            for r in reports.values():
                if isinstance(r, dict) and isinstance(r.get("share"), str) and secrets.compare_digest(r["share"], key):
                    rec = r
                    break
        if not isinstance(rec, dict):
            return None
        if now - float(rec.get("created") or 0) > REPORT_TTL:
            return None
        if shared:
            token = rec.get("share")
            if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9_-]{6,32}", token):
                token = secrets.token_urlsafe(18)
                rec["share"] = token
        else:
            rec.pop("share", None)
            token = ""
    _reports_save()
    return token


def meta_payload():
    return {"version": APP_VERSION, "changelog": APP_CHANGELOG,
            "stats_periods": list(STATS_PERIODS), "stats_default_hours": STATS_HOURS,
            "report_max": REPORT_MAX, "report_ttl_days": REPORT_TTL // 86400,
            "alerts_configured": bool(ALERT_WEBHOOK_URL),
            "alert_systems": sorted(ALERT_SYSTEMS),
            "endpoints": ["/api/fights", "/api/status", "/api/news", "/api/stats", "/api/map",
"/api/health", "/api/help", "/api/meta",
                           "/api/reports"]}


def _webhook_send(url, payload):
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(url, data=raw, headers={"User-Agent": UA, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=8) as r:
        r.read(1024)


def alert_new_fights(now=None):
    if not ALERT_WEBHOOK_URL:
        return 0
    now = time.time() if now is None else now
    with lock:
        current = {}
        for sid, f in active.items():
            if ALERT_SYSTEMS and sid not in ALERT_SYSTEMS:
                continue
            if not f.get("kills"):
                continue
            current[sid] = f
        new_ids = [sid for sid in current if sid not in _alert_sent]
        for sid in list(_alert_sent):
            if sid not in active:
                _alert_sent.pop(sid, None)
        if not new_ids:
            return 0
        events = []
        for sid in sorted(new_ids, key=lambda s: -len((current[s].get("kills") or {}))):
            f = current[sid]
            kills = list((f.get("kills") or {}).values())
            pilots = set().union(*(k.get("pilots") or set() for k in kills)) if kills else set()
            isk = sum(float(k.get("isk") or 0) for k in kills)
            s = systems.get(sid) or {}
            name = s.get("name") or names.get(sid) or str(sid)
            events.append({"system_id": sid, "system": name,
                           "region": s.get("region", ""), "kills": len(kills),
                           "pilots": len(pilots), "isk": isk})
    for ev in events[:5]:
        text = (f"Новый бой: {ev['system']} ({ev['region'] or '—'}) · "
                f"{ev['kills']} потерь · {ev['pilots']} пилотов · {int(ev['isk'])} ISK")
        try:
            _webhook_send(ALERT_WEBHOOK_URL, {"content": text, "text": text, "event": ev})
            with lock:
                _alert_sent[ev["system_id"]] = now
        except Exception as e:
            log_json("warn", "alerts.webhook_failed", error=type(e).__name__)
            break
    return len(events)


def alert_loop():
    while True:
        try:
            alert_new_fights()
        except Exception as e:
            log_json("warn", "alerts.loop_failed", error=type(e).__name__)
        time.sleep(10)


def _pw_fingerprint(cid):
    if not DARKSIDE_PASSWORD or not cid:
        return ""
    return hashlib.sha256(f"{DARKSIDE_PASSWORD}:{cid}".encode("utf-8")).hexdigest()[:32]


def load_full_access():
    global full_access_chars
    try:
        with open(FULL_ACCESS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
    except FileNotFoundError:
        full_access_chars = {}
        return
    except Exception as e:
        log_json("warn", "full_access.load_failed", error=type(e).__name__)
        full_access_chars = {}
        return
    out = {}
    chars = data.get("characters") if isinstance(data, dict) else None
    if isinstance(chars, dict):
        for k, v in chars.items():
            try:
                cid = int(k)
            except Exception:
                continue
            if isinstance(v, str) and v and v == _pw_fingerprint(cid):
                out[cid] = v
    full_access_chars = out
    if out:
        log_json("info", "full_access.loaded", count=len(out))


def save_full_access():
    payload = {"version": 1, "characters": {str(cid): fp for cid, fp in full_access_chars.items()}}
    try:
        _write_atomic(FULL_ACCESS_FILE, json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    except Exception as e:
        log_json("warn", "full_access.save_failed", error=type(e).__name__)


def char_has_full_access(cid):
    fp = _pw_fingerprint(cid)
    return bool(fp) and full_access_chars.get(cid) == fp


def grant_full_access(cid):
    fp = _pw_fingerprint(cid)
    if not fp:
        return
    with lock:
        if full_access_chars.get(cid) == fp:
            return
        full_access_chars[cid] = fp
    save_full_access()


def _read_sha256(path):
    side = path + ".sha256"
    if not os.path.exists(side):
        return None
    try:
        with open(side, "r", encoding="utf-8") as f:
            return f.read(128).split()[0].lower()
    except Exception:
        return None


def _file_sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _canonical(v):
    if isinstance(v, dict):
        return {str(k): _canonical(v[k]) for k in sorted(v, key=lambda x: str(x))}
    if isinstance(v, (set, frozenset, tuple)):
        return [_canonical(x) for x in sorted(v, key=lambda x: str(x))]
    if isinstance(v, list):
        return [_canonical(x) for x in v]
    return v


def _state_sig(v):
    return json.dumps(_canonical(v), sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _kill_sig(raw):
    k = _decode_kill(raw)
    return _state_sig(k) if k else None


def _journal_path(path):
    return path + ".journal"


def _build_baseline(payload, gen, path):
    kills, names, pilot_names = {}, {}, {}
    raw_recent = payload.get("recent") if isinstance(payload.get("recent"), dict) else {}
    for sid, bucket in raw_recent.items():
        if not isinstance(bucket, dict):
            continue
        for kid, item in bucket.items():
            sig = _kill_sig(item)
            if sig:
                kills[f"{sid}:{kid}"] = sig
    raw_names = payload.get("names") if isinstance(payload.get("names"), dict) else {}
    for k, v in raw_names.items():
        if isinstance(v, str):
            names[str(k)] = v
    raw_pilot = payload.get("pilot_names") if isinstance(payload.get("pilot_names"), dict) else {}
    for k, v in raw_pilot.items():
        if isinstance(v, str):
            pilot_names[str(k)] = v
    return {"path": path, "gen": gen, "kills": kills, "names": names,
            "pilot_names": pilot_names,
            "ended": _state_sig(payload.get("ended", [])),
            "seq": payload.get("seq", 0), "saves": 0}


def _write_snapshot(payload):
    raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()
    if len(raw) > MAX_STATE_BYTES:
        raise ValueError("state too large")
    packed = gzip.compress(raw, 5)
    if os.path.exists(STATE_FILE):
        try:
            _decode_state_file(STATE_FILE)
            with open(STATE_FILE, "rb") as f:
                old = f.read(MAX_STATE_BYTES * 2 + 1)
            _write_atomic(STATE_FILE + ".bak", old)
            old_side = _read_sha256(STATE_FILE)
            if old_side:
                _write_atomic(STATE_FILE + ".bak.sha256",
                              f"{old_side}  {os.path.basename(STATE_FILE)}.bak\n".encode())
        except Exception as e:
            log_json("warn", "state.backup_failed", path=STATE_FILE + ".bak", error=type(e).__name__)
    _write_atomic(STATE_FILE, packed)
    digest = hashlib.sha256(packed).hexdigest()
    _write_atomic(STATE_FILE + ".sha256",
                  f"{digest}  {os.path.basename(STATE_FILE)}\n".encode())
    try:
        os.unlink(_journal_path(STATE_FILE))
    except FileNotFoundError:
        pass
    return payload.get("gen", "")


def save_state():
    global _state_baseline
    with save_lock:
        try:
            payload = state_payload()
            base = _state_baseline
            need_snapshot = (
                not base
                or base.get("path") != STATE_FILE
                or not isinstance(base.get("gen"), str)
                or not os.path.exists(STATE_FILE)
                or base.get("saves", 0) + 1 >= STATE_COMPACT_EVERY
            )
            if need_snapshot:
                gen = secrets.token_hex(12)
                payload["gen"] = gen
                _write_snapshot(payload)
                _state_baseline = _build_baseline(payload, gen, STATE_FILE)
            else:
                kills_sig, upserts, deletes = {}, {}, []
                raw_recent = payload.get("recent") if isinstance(payload.get("recent"), dict) else {}
                for sid, bucket in raw_recent.items():
                    if not isinstance(bucket, dict):
                        continue
                    for kid, item in bucket.items():
                        sig = _kill_sig(item)
                        if not sig:
                            continue
                        key = f"{sid}:{kid}"
                        kills_sig[key] = sig
                        if base["kills"].get(key) != sig:
                            upserts.setdefault(str(sid), {})[str(kid)] = item
                for key in base["kills"]:
                    if key not in kills_sig:
                        sid, kid = key.split(":", 1)
                        deletes.append([sid, kid])
                names_now = {str(k): v for k, v in (payload.get("names") or {}).items()
                             if isinstance(v, str)}
                names_set = {k: v for k, v in names_now.items() if base["names"].get(k) != v}
                names_del = [k for k in base["names"] if k not in names_now]
                pilots_now = {str(k): v for k, v in (payload.get("pilot_names") or {}).items()
                              if isinstance(v, str)}
                pilots_set = {k: v for k, v in pilots_now.items()
                              if base.get("pilot_names", {}).get(k) != v}
                pilots_del = [k for k in base.get("pilot_names", {}) if k not in pilots_now]
                ended_sig = _state_sig(payload.get("ended", []))
                ended_changed = ended_sig != base["ended"]
                seq = payload.get("seq", 0)
                if not (upserts or deletes or names_set or names_del or pilots_set or pilots_del
                        or ended_changed or seq != base["seq"]):
                    metrics_counts["state_saved"] += 1
                    state_dirty.clear()
                    return True
                body = {"gen": base["gen"], "saved": payload.get("saved"), "seq": seq,
                        "limits": payload.get("limits")}
                if upserts:
                    body["recent_set"] = upserts
                if deletes:
                    body["recent_del"] = deletes
                if names_set:
                    body["names_set"] = names_set
                if names_del:
                    body["names_del"] = names_del
                if pilots_set:
                    body["pilot_names_set"] = pilots_set
                if pilots_del:
                    body["pilot_names_del"] = pilots_del
                if ended_changed:
                    body["ended"] = payload.get("ended", [])
                crc = hashlib.sha256(_state_sig(body).encode()).hexdigest()
                line = json.dumps({**body, "crc": crc}, separators=(",", ":"),
                                  ensure_ascii=False).encode() + b"\n"
                jpath = _journal_path(STATE_FILE)
                if os.path.exists(jpath) and os.path.getsize(jpath) + len(line) > MAX_STATE_JOURNAL:
                    gen = secrets.token_hex(12)
                    payload["gen"] = gen
                    _write_snapshot(payload)
                    _state_baseline = _build_baseline(payload, gen, STATE_FILE)
                else:
                    directory = os.path.dirname(STATE_FILE) or "."
                    os.makedirs(directory, mode=0o700, exist_ok=True)
                    fd = os.open(jpath, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
                    try:
                        with os.fdopen(fd, "ab") as f:
                            f.write(line)
                            f.flush()
                            os.fsync(f.fileno())
                    finally:
                        pass
                    base["kills"] = kills_sig
                    base["names"] = names_now
                    base["pilot_names"] = pilots_now
                    base["ended"] = ended_sig
                    base["seq"] = seq
                    base["saves"] = base.get("saves", 0) + 1
            metrics_counts["state_saved"] += 1
            state_dirty.clear()
            return True
        except Exception as e:
            metrics_counts["state_failed"] += 1
            log_json("error", "state.save_failed", path=STATE_FILE, error=type(e).__name__)
            return False


def _decode_state_file(path):
    if os.path.getsize(path) > MAX_STATE_BYTES * 2:
        raise ValueError("state file too large")
    expected = _read_sha256(path)
    if expected and _file_sha256(path) != expected:
        raise ValueError("state checksum mismatch")
    with gzip.open(path, "rt", encoding="utf-8") as f:
        raw = f.read(MAX_STATE_BYTES + 1)
    if len(raw) > MAX_STATE_BYTES:
        raise ValueError("state too large")
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("version") != 1:
        raise ValueError("state version")
    return data


def _apply_state(data):
    global co_attack, hostility
    rec, end, nms = {}, [], {}
    raw_recent = data.get("recent") if isinstance(data.get("recent"), dict) else {}
    seen = set()
    total = 0
    for sid, bucket in list(raw_recent.items())[:MAX_STATE_SYSTEMS]:
        try:
            sid_i = int(sid)
        except Exception:
            continue
        if not valid_id(sid_i) or not isinstance(bucket, dict):
            continue
        kd = {}
        for kid, item in list(bucket.items())[:MAX_KILLS_PER_SYSTEM]:
            if total >= MAX_STATE_KILLS:
                break
            k = _decode_kill(item)
            if k and k["system"] == sid_i and k["id"] not in seen:
                kd[k["id"]] = k
                seen.add(k["id"])
                total += 1
        if kd:
            rec[sid_i] = kd
    for item in (data.get("ended") if isinstance(data.get("ended"), list) else [])[:20]:
        if not isinstance(item, dict) or not isinstance(item.get("kills"), dict):
            continue
        try:
            sid_i = int(item.get("system"))
            ended_ts = float(item.get("ended", 0))
        except Exception:
            continue
        if not valid_id(sid_i) or not math.isfinite(ended_ts):
            continue
        kd = {}
        for kid, rawk in list(item["kills"].items())[:MAX_KILLS_PER_SYSTEM]:
            k = _decode_kill(rawk)
            if k and k["system"] == sid_i:
                kd[k["id"]] = k
        if kd:
            end.append({"system": sid_i, "kills": kd, "ended": ended_ts})
    raw_names = data.get("names") if isinstance(data.get("names"), dict) else {}
    for k, v in list(raw_names.items())[:200000]:
        try:
            ki = int(k)
        except Exception:
            continue
        if valid_id(ki) and isinstance(v, str) and len(v) <= 256:
            nms[ki] = v
    pns = {}
    raw_pilots = data.get("pilot_names") if isinstance(data.get("pilot_names"), dict) else {}
    for k, v in list(raw_pilots.items())[:20000]:
        try:
            ki = int(k)
        except Exception:
            continue
        if valid_id(ki) and isinstance(v, str) and len(v) <= 256:
            pns[ki] = v
    with lock:
        recent.clear(); recent.update(rec)
        ended[:] = end
        names.clear(); names.update(nms)
        pilot_names.clear(); pilot_names.update(pns)
        seq = data.get("seq", 0)
        if isinstance(seq, int) and not isinstance(seq, bool) and seq >= 0:
            status["seq"] = seq
        co_attack, hostility = Counter(), Counter()
        seen_k = set()
        for w in rec.values():
            for k in w.values():
                if k["id"] in seen_k:
                    continue
                seen_k.add(k["id"])
                note_affinity(k)
    state_dirty.clear()
    return True


def _apply_journal(data, path, gen):
    jpath = _journal_path(path)
    if not os.path.exists(jpath):
        return 0
    try:
        if os.path.getsize(jpath) > MAX_STATE_BYTES:
            raise ValueError("journal too large")
        with open(jpath, "r", encoding="utf-8") as f:
            lines = f.read().splitlines()
    except Exception as e:
        log_json("warn", "state.journal_read_failed", path=jpath, error=type(e).__name__)
        return 0
    applied = 0
    for raw in lines:
        if not raw.strip():
            continue
        try:
            rec = json.loads(raw)
            if not isinstance(rec, dict):
                raise ValueError("journal entry")
            if rec.get("gen") != gen:
                break
            crc = rec.get("crc")
            body = {k: v for k, v in rec.items() if k != "crc"}
            if not isinstance(crc, str) or not secrets.compare_digest(
                    crc, hashlib.sha256(_state_sig(body).encode()).hexdigest()):
                log_json("warn", "state.journal_crc_failed", path=jpath)
                break
            raw_recent = data.get("recent")
            if not isinstance(raw_recent, dict):
                raw_recent = {}
                data["recent"] = raw_recent
            for sid, bucket in (body.get("recent_set") or {}).items():
                if not isinstance(bucket, dict):
                    continue
                target = raw_recent.get(sid)
                if not isinstance(target, dict):
                    target = {}
                    raw_recent[sid] = target
                for kid, item in bucket.items():
                    target[kid] = item
            for pair in body.get("recent_del") or []:
                if isinstance(pair, list) and len(pair) == 2:
                    bucket = raw_recent.get(str(pair[0]))
                    if isinstance(bucket, dict):
                        bucket.pop(str(pair[1]), None)
                        if not bucket:
                            raw_recent.pop(str(pair[0]), None)
            raw_names = data.get("names")
            if not isinstance(raw_names, dict):
                raw_names = {}
                data["names"] = raw_names
            for k, v in (body.get("names_set") or {}).items():
                if isinstance(v, str):
                    raw_names[str(k)] = v
            for k in body.get("names_del") or []:
                raw_names.pop(str(k), None)
            raw_pilots = data.get("pilot_names")
            if not isinstance(raw_pilots, dict):
                raw_pilots = {}
                data["pilot_names"] = raw_pilots
            for k, v in (body.get("pilot_names_set") or {}).items():
                if isinstance(v, str):
                    raw_pilots[str(k)] = v
            for k in body.get("pilot_names_del") or []:
                raw_pilots.pop(str(k), None)
            if "ended" in body:
                data["ended"] = body["ended"]
            if isinstance(body.get("seq"), int) and not isinstance(body.get("seq"), bool):
                data["seq"] = body["seq"]
            if isinstance(body.get("limits"), dict):
                data["limits"] = body["limits"]
            if body.get("saved") is not None:
                data["saved"] = body.get("saved")
            applied += 1
        except Exception as e:
            log_json("warn", "state.journal_failed", path=jpath, error=type(e).__name__)
            break
    return applied


def load_state():
    global _state_baseline
    candidates = [STATE_FILE, STATE_FILE + ".bak"]
    last_err = None
    with save_lock:
        _state_baseline = None
        for path in candidates:
            if not os.path.exists(path):
                continue
            try:
                data = _decode_state_file(path)
                gen = data.get("gen") if isinstance(data.get("gen"), str) else _file_sha256(path)[:24]
                applied = _apply_journal(data, path, gen) if path == STATE_FILE else 0
                ok = _apply_state(data)
                if path == STATE_FILE:
                    _state_baseline = _build_baseline(data, gen, path)
                    _state_baseline["saves"] = min(applied, STATE_COMPACT_EVERY - 1)
                    _merge_recent_hourly()
                    log_json("info", "state.loaded", path=path, systems=len(recent),
                             ended=len(ended), journal=applied)
                else:
                    log_json("warn", "state.restored_backup", path=path)
                return ok
            except Exception as e:
                last_err = e
                log_json("warn", "state.load_failed", path=path, error=type(e).__name__, detail=str(e)[:200])
        if last_err is not None:
            return False
        return False


def excluded(k):
    return bool(k.get("alliances") & EXCLUDE)


def valid_id(value):
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def safe_return(ret):
    if not isinstance(ret, str) or not ret.startswith("/") or ret.startswith("//"):
        return "/"
    if "\\" in ret or any(ord(ch) < 32 or ord(ch) == 127 for ch in ret):
        return "/"
    return ret


def parse(msg, now=None):
    try:
        if not isinstance(msg, dict):
            return None
        esi, zkb = msg.get("esi"), msg.get("zkb")
        if not isinstance(esi, dict) or not isinstance(zkb, dict) or not esi or zkb.get("npc"):
            return None
        tm = esi.get("killmail_time")
        if not isinstance(tm, str) or len(tm) > 64:
            return None
        when = datetime.fromisoformat(tm.replace("Z", "+00:00"))
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        ts = when.timestamp()
        now_ts = time.time() if now is None else now
        if now_ts - ts > KEEP or ts - now_ts > 300:
            return None
        raw_attackers = esi.get("attackers")
        attackers = [p for p in raw_attackers if isinstance(p, dict)] if isinstance(raw_attackers, list) else []
        victim = esi.get("victim") if isinstance(esi.get("victim"), dict) else {}
        sid = esi.get("solar_system_id")
        kid = msg.get("killmail_id")
        if not valid_id(sid) or not valid_id(kid):
            return None
        isk = zkb.get("totalValue", 0)
        if isinstance(isk, bool) or not isinstance(isk, (int, float)) or not math.isfinite(isk) or isk < 0:
            isk = 0
        vship = victim.get("ship_type_id")
        if not valid_id(vship):
            vship = None
        v_ally = victim.get("alliance_id")
        if not valid_id(v_ally):
            v_ally = None
        people = [victim] + attackers
        aships, att_ships, att_alliances, att_corps = Counter(), {}, set(), {}
        att_pilots = {}
        for p in attackers:
            t = p.get("ship_type_id")
            if not valid_id(t):
                continue
            aships[t] += 1
            a = p.get("alliance_id") if valid_id(p.get("alliance_id")) else 0
            c = p.get("corporation_id") if valid_id(p.get("corporation_id")) else 0
            if a:
                att_alliances.add(a)
            d = att_ships.setdefault(a, Counter())
            d[t] += 1
            if c:
                att_corps.setdefault(a, set()).add(c)
            if valid_id(p.get("character_id")):
                att_pilots.setdefault(a, []).append({"id": p["character_id"], "corp": c if c else None, "ship": t,
                                                     "damage": p.get("damage_done") if isinstance(p.get("damage_done"), (int, float)) else None,
                                                     "weapon": p.get("weapon_type_id") if valid_id(p.get("weapon_type_id")) else None})
        v_corp = victim.get("corporation_id") if valid_id(victim.get("corporation_id")) else None
        v_damage = victim.get("damage_taken") if isinstance(victim.get("damage_taken"), (int, float)) else None
        v_items = []
        for it in (victim.get("items") or []):
            if not isinstance(it, dict):
                continue
            tid = it.get("item_type_id")
            if not valid_id(tid):
                continue
            v_items.append({"type_id": tid, "flag": it.get("flag"),
                            "destroyed": it.get("quantity_destroyed", 0),
                            "dropped": it.get("quantity_dropped", 0)})
        k = {"id": kid, "system": sid, "ts": ts, "isk": isk,
             "victim": victim.get("character_id") if valid_id(victim.get("character_id")) else None,
             "vship": vship, "v_ally": v_ally, "v_corp": v_corp,
             "aships": dict(aships),
             "att_allyships": {a: dict(c) for a, c in att_ships.items()},
             "att_pilots": att_pilots,
"att_allycorps": att_corps,
             "victim_damage_taken": v_damage,
             "victim_items": v_items,
             "attacker_alliances": att_alliances,
             "final_blow": (next((p.get("character_id") for p in attackers if p.get("final_blow") and valid_id(p.get("character_id"))), None)),
             "pilots": {p["character_id"] for p in people if valid_id(p.get("character_id"))},
             "attackers": {p["character_id"] for p in attackers if valid_id(p.get("character_id"))},
             "alliances": {p["alliance_id"] for p in people if valid_id(p.get("alliance_id"))}}
        if excluded(k):
            return None
        return k
    except Exception:
        return None


def note_affinity(k):
    als = sorted(k.get("attacker_alliances") or ())
    for i, a in enumerate(als):
        for b in als[i + 1:]:
            co_attack[(a, b)] += 1
    v = k.get("v_ally")
    if v:
        for a in als:
            if a != v:
                hostility[(min(a, v), max(a, v))] += 1


def add(k):
    with lock:
        if k["id"] in (active.get(k["system"], {}).get("kills") or {}) or k["id"] in (recent.get(k["system"], {}) or {}):
            return
        recent.setdefault(k["system"], {})[k["id"]] = k
        _hourly_record(k)
        if k["system"] in active:
            active[k["system"]]["kills"][k["id"]] = k
        note_affinity(k)
        state_dirty.set()
        if len(co_attack) > 200000 or len(hostility) > 200000:
            co_attack.clear()
            hostility.clear()


def evaluate(now=None):
    now = time.time() if now is None else now
    with lock:
        changed = False
        for sid in set(recent) | set(active):
            old = recent.get(sid, {})
            keep = {i: k for i, k in old.items() if now - k["ts"] <= KEEP}
            if keep:
                if len(keep) != len(old):
                    changed = True
                recent[sid] = keep
            else:
                if sid in recent:
                    changed = True
                    recent.pop(sid, None)
            win = {i: k for i, k in keep.items() if now - k["ts"] <= WINDOW}
            pilots = set().union(*(k["pilots"] for k in win.values())) if win else set()
            hot = len(win) >= MIN_KILLS and len(pilots) >= MIN_PILOTS
            if sid not in active:
                if hot:
                    active[sid] = {"system": sid, "kills": dict(win)}
            elif hot:
                active[sid]["kills"] = dict(win)
            else:
                ended.insert(0, {**active.pop(sid), "ended": now})
                del ended[20:]
                changed = True
        if changed:
            state_dirty.set()


def resolve():
    aids, tids, cids = set(), set(), set()
    with lock:
        kills = [k for f in list(active.values()) + list(ended) for k in f["kills"].values()]
        kills += [k for w in recent.values() for k in w.values()]
        for k in kills:
            aids |= k["alliances"]
            if k.get("v_corp"):
                cids.add(k["v_corp"])
            for cs in (k.get("att_allycorps") or {}).values():
                cids.update(cs)
            if k.get("vship"):
                tids.add(k["vship"])
            tids.update((k.get("aships") or {}).keys())
        aids -= names.keys()
        tids -= names.keys()
        cids -= names.keys()
    now = time.time()
    for i in list(name_retry):
        if name_retry[i] <= now:
            name_retry.pop(i, None)
    with lock:
        recent_pids = set()
        for w in recent.values():
            for k in w.values():
                if now - k.get("ts", 0) <= CAMP_WINDOW:
                    recent_pids.update(k.get("attackers") or ())
                    if k.get("victim"):
                        recent_pids.add(k["victim"])
        recent_pids -= pilot_names.keys()
    for ids in (aids, tids, cids):
        batch = sorted(i for i in ids if name_retry.get(i, 0) <= now)[:1000]
        if not batch:
            continue
        try:
            got = http(f"{ESI}/universe/names/", json.dumps(batch).encode())
            changed = False
            returned = set()
            with lock:
                for n in got:
                    returned.add(n["id"])
                    if names.get(n["id"]) != n["name"]:
                        names[n["id"]] = n["name"]
                        changed = True
            for i in batch:
                if i in returned:
                    name_retry.pop(i, None)
                else:
                    name_retry[i] = now + NAME_RETRY_TTL
            if changed:
                state_dirty.set()
        except Exception as e:
            log_json("warn", "esi.names_failed", error=type(e).__name__)
    pending_pids = {p for p in recent_pids if name_retry.get(p, 0) <= now}
    if pending_pids:
        try:
            got = esi_names(pending_pids)
            changed = False
            with lock:
                for pid, name in got.items():
                    if pilot_names.get(pid) != name:
                        pilot_names[pid] = name
                        changed = True
                if len(pilot_names) > 8000:
                    for pid in list(pilot_names):
                        if pid not in recent_pids:
                            pilot_names.pop(pid, None)
                            changed = True
            for pid in pending_pids:
                if pid in got:
                    name_retry.pop(pid, None)
                else:
                    name_retry[pid] = now + NAME_RETRY_TTL
            if changed:
                state_dirty.set()
        except Exception as e:
            log_json("warn", "esi.pilot_names_failed", error=type(e).__name__)


def event_corps(kills):
    ids = set()
    for k in kills:
        if k.get("v_corp"):
            ids.add(k["v_corp"])
        for cs in (k.get("att_allycorps") or {}).values():
            ids.update(cs or ())
    return [{"id": c, "name": names.get(c, str(c))} for c in sorted(ids)]


def event_alliances(kills):
    ids = set()
    for k in kills:
        ids.update(a for a in (k.get("alliances") or ()) if a)
    return [{"id": a, "name": names.get(a, str(a))} for a in sorted(ids)]


def parse_market_prices(rows, type_id=PLEX_TYPE_ID):
    """Средняя цена типа из ответа ESI /markets/prices/; None, если данных нет."""
    if not isinstance(rows, list):
        return None
    for row in rows:
        if not isinstance(row, dict) or row.get("type_id") != type_id:
            continue
        for key in ("average_price", "adjusted_price"):
            v = row.get(key)
            if isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0 and math.isfinite(v):
                return round(float(v), 2)
    return None


def market_snapshot(now=None):
    now = time.time() if now is None else now
    c = market_cache
    d = c.get("data") or {}
    items = d.get("items")
    if not items and d.get("plex"):
        items = [{"id": PLEX_TYPE_ID, "name": "PLEX", "price": d["plex"], "change": d.get("change")}]
    return {"plex": d.get("plex"), "plex_change": d.get("change"), "items": items or [],
            "updated": c.get("ts") or None, "stale": bool(c.get("tried") and d and now - c["tried"] > MARKET_TTL * 3),
            "type_id": PLEX_TYPE_ID, "source": "ESI"}


def market_loop():
    while True:
        now = time.time()
        if now - market_cache["tried"] >= MARKET_TTL:
            market_cache["tried"] = now
            try:
                rows = http(ESI_MARKET_PRICES, timeout=20, limit=8_000_000)
                prev = market_cache.get("prev")
                if not isinstance(prev, dict):
                    prev = {}
                items = []
                for tid, label in MARKET_ITEMS:
                    p = parse_market_prices(rows, tid)
                    if not p:
                        continue
                    old = prev.get(tid)
                    change = round((p - old) / old * 100, 2) if old else None
                    items.append({"id": tid, "name": label, "price": p, "change": change})
                if items:
                    main = next((i for i in items if i["id"] == PLEX_TYPE_ID), items[0])
                    new_prev = dict(prev)
                    new_prev.update({i["id"]: i["price"] for i in items})
                    market_cache.update(prev=new_prev, ts=now,
                                        data={"plex": main["price"], "change": main["change"], "items": items})
                    log_json("info", "market.updated", plex=main["price"], items=len(items))
            except Exception as e:
                log_json("warn", "market.failed", error=type(e).__name__)
        time.sleep(60)


def hour_activity(now=None):
    """Сводка потерь за последний час: киллы, ISK, топ кораблей, систем и альянсов."""
    now = time.time() if now is None else now
    count = 0
    isk_total = 0
    prev_count = 0
    prev_isk = 0
    ships_c, sys_c, ally_c = Counter(), Counter(), Counter()
    ally_isk = Counter()
    biggest = None
    with lock:
        rows = [(sid, k) for sid, w in recent.items() for k in w.values()
                if now - k.get("ts", 0) <= 7200]
    for sid, k in rows:
        age = now - k.get("ts", 0)
        isk = k.get("isk", 0) or 0
        if age > 3600:
            prev_count += 1
            prev_isk += isk
            continue
        count += 1
        isk_total += isk
        if k.get("vship"):
            ships_c[k["vship"]] += 1
        sys_c[sid] += 1
        for a in (k.get("alliances") or ()):
            ally_c[a] += 1
            ally_isk[a] += isk
        if isk > 0 and (biggest is None or isk > biggest["isk"]):
            s = systems.get(sid) or {}
            ship = k.get("vship")
            biggest = {"ship": names.get(ship, str(ship)) if ship else "Корабль не определён",
                       "system_id": sid, "system": s.get("name", str(sid)),
                       "region": s.get("region", ""), "isk": isk}
    top_ships = [{"id": t, "name": names.get(t, str(t)), "n": n} for t, n in ships_c.most_common(4)]
    top_systems = []
    for sid, n in sys_c.most_common(3):
        s = systems.get(sid) or {}
        top_systems.append({"system_id": sid, "name": s.get("name", str(sid)), "kills": n})
    top_allies = [{"id": a, "name": names.get(a, str(a)), "n": n, "isk": ally_isk.get(a, 0)}
                  for a, n in ally_c.most_common(3)]
    kills_change = round((count - prev_count) / prev_count * 100) if prev_count else None
    isk_change = round((isk_total - prev_isk) / prev_isk * 100) if prev_isk else None
    return {"kills": count, "isk": isk_total, "top_ships": top_ships,
            "top_systems": top_systems, "top_allies": top_allies, "biggest": biggest,
            "prev_kills": prev_count, "kills_change": kills_change, "isk_change": isk_change,
            "hour": int(now // 3600)}


def loss_stats(region="", ally="", now=None, hours=None):
    """Потери по часам за выбранный период и топ-5 систем для региона/альянса."""
    now = time.time() if now is None else now
    try:
        period = int(hours) if hours is not None else STATS_HOURS
    except Exception:
        period = STATS_HOURS
    if period not in STATS_PERIODS and period != STATS_HOURS:
        period = STATS_HOURS
    period = max(1, min(STATS_KEEP_HOURS, period))
    hour = 3600
    end = int(now // hour + 1) * hour
    start = end - period * hour
    counts = [0] * period
    starts = [start + i * hour for i in range(period)]
    top = Counter()
    q = (ally or "").strip().casefold()
    region = (region or "").strip()
    use_hourly = period > STATS_HOURS and bool(stats_hourly)
    if not use_hourly:
        with lock:
            rows = [(sid, k) for sid, w in recent.items() for k in w.values()
                    if start <= k.get("ts", 0) < end]
        for sid, k in rows:
            if region and (systems.get(sid) or {}).get("region", "") != region:
                continue
            if q:
                ids = k.get("alliances") or ()
                if not any(q in str(names.get(a, "")).casefold() for a in ids):
                    continue
            idx = min(period - 1, max(0, int((k.get("ts", 0) - start) // hour)))
            counts[idx] += 1
            top[sid] += 1
    else:
        first_hour = int(start // hour)
        for hi in range(period):
            bucket = stats_hourly.get(str(first_hour + hi))
            if not isinstance(bucket, dict):
                continue
            for sid_raw, row in bucket.items():
                if not isinstance(row, dict):
                    continue
                try:
                    sid = int(sid_raw)
                except Exception:
                    continue
                n = row.get("n") if isinstance(row.get("n"), int) else 0
                if n <= 0:
                    continue
                if region and (systems.get(sid) or {}).get("region", "") != region:
                    continue
                if q:
                    matched = 0
                    allies = row.get("a") if isinstance(row.get("a"), dict) else {}
                    for aid_raw, cnt in allies.items():
                        try:
                            aid = int(aid_raw)
                        except Exception:
                            aid = 0
                        if aid and q in str(names.get(aid, "")).casefold():
                            matched += int(cnt) if isinstance(cnt, int) else 0
                    n = matched
                    if n <= 0:
                        continue
                counts[hi] += n
                top[sid] += n
    top_systems = []
    for sid, n in top.most_common(5):
        s = systems.get(sid) or {}
        top_systems.append({"system_id": sid, "name": s.get("name", str(sid)),
                            "region": s.get("region", ""), "sec": s.get("sec"), "kills": n})
    return {"hours": period, "starts": starts, "counts": counts, "total": sum(counts),
            "top": top_systems, "region": region, "ally": ally or ""}


def role_for_group(group):
    return _ROLE_BY_GROUP.get(str(group or "").strip().casefold(), "Прочее")


def ship_role(type_id):
    if not valid_id(type_id):
        return None
    with lock:
        group = ship_groups.get(type_id)
    return role_for_group(group) if group else None


def battle_forecast(sid, kills, now=None):
    """Оценка риска повторной встречи в системе по факторам. Не вероятность."""
    now = time.time() if now is None else now
    with lock:
        rec = [k for k in (recent.get(sid) or {}).values() if isinstance(k, dict)]
        active_now = sid in active
        nb = sorted(neighbors.get(sid) or ())
        nb_rec = [k for n in nb for k in (recent.get(n) or {}).values() if isinstance(k, dict)]
    merged = {}
    for k in list(kills or []) + rec:
        key = k.get("id") if k.get("id") is not None else id(k)
        merged[key] = k
    allk = list(merged.values())
    ts_values = [float(k.get("ts") or 0) for k in allk if k.get("ts")]
    last_ago = int(max(0, now - max(ts_values))) if ts_values else None
    k30 = sum(1 for k in allk if now - float(k.get("ts") or 0) <= 1800)
    nb15 = sum(1 for k in nb_rec if now - float(k.get("ts") or 0) <= 900)
    pilots30 = set()
    for k in allk:
        if now - float(k.get("ts") or 0) <= 1800:
            pilots30.update(k.get("attackers") or ())
    gang_on = len(pilots30) >= GANG_MIN and k30 >= CAMP_MIN_KILLS
    caps = 0
    for k in kills or []:
        if k.get("vship") in CAPITAL_TYPES:
            caps += 1
        caps += sum(n for t, n in (k.get("aships") or {}).items() if t in CAPITAL_TYPES)
    score = 0
    if active_now:
        score += 4
    if k30 >= 5:
        score += 2
    elif k30 >= 1:
        score += 1
    if last_ago is not None and last_ago <= 15 * 60:
        score += 1
    if nb15 >= 3:
        score += 1
    if gang_on:
        score += 1
    if caps:
        score += 1
    level = "high" if score >= 4 else "medium" if score >= 2 else "low"
    factors = [
        {"key": "active", "label": "Активный бой в системе сейчас",
         "value": "да" if active_now else "нет", "on": active_now},
        {"key": "last_kill", "label": "Последний килл в системе",
         "value": (str(last_ago // 60) + " мин назад") if last_ago is not None else "нет данных",
         "on": last_ago is not None and last_ago <= 15 * 60},
        {"key": "kills30", "label": "Киллов в системе за 30 мин",
         "value": str(k30), "on": k30 >= 1},
        {"key": "neighbors", "label": "Киллов у соседних систем за 15 мин",
         "value": str(nb15) if nb else "нет данных SDE", "on": nb15 >= 3},
        {"key": "gang", "label": "Ганг или кемп в системе",
         "value": (str(len(pilots30)) + " атакующих за 30 мин") if k30 else "нет данных",
         "on": gang_on},
        {"key": "capitals", "label": "Капиталы в составе боя",
         "value": str(caps) if caps else "нет", "on": caps > 0},
    ]
    return {"level": level, "label": FORECAST_LABELS[level], "score": score,
            "at": int(now), "factors": factors, "neighbors": len(nb)}


def ships(kills):
    lost, used, sides = Counter(), Counter(), {}
    used_keys = set()
    for k in kills:
        if k.get("vship"):
            lost[k["vship"]] += 1
        # unique attacker pairs pilot+ship; unknown pilots counted per kill
        known = Counter()
        for aid, pilots in (k.get("att_pilots") or {}).items():
            for p in pilots or []:
                if valid_id(p.get("id")) and valid_id(p.get("ship")):
                    known[p["ship"]] += 1
                    key = (p["id"], p["ship"])
                    if key not in used_keys:
                        used_keys.add(key)
                        used[p["ship"]] += 1
        for ship, n in (k.get("aships") or {}).items():
            unk = n - known.get(ship, 0)
            if unk > 0:
                used[ship] += unk
        aid = k.get("v_ally") or 0
        side = sides.setdefault(aid, {"id": aid, "kills": 0, "isk": 0, "ships": Counter()})
        side["kills"] += 1
        side["isk"] += k.get("isk", 0)
        if k.get("vship"):
            side["ships"][k["vship"]] += 1
    pack = lambda c, n=None: [{"id": t, "name": names.get(t, str(t)), "n": c,
                              "role": ship_role(t)}
                              for t, c in (c.most_common(n) if n else c.most_common())]
    loss_sides = []
    for aid, side in sorted(sides.items(), key=lambda kv: (-kv[1]["isk"], -kv[1]["kills"], kv[0]))[:8]:
        loss_sides.append({"id": aid, "name": names.get(aid, "Без альянса") if aid else "Без альянса",
                           "kills": side["kills"], "isk": side["isk"],
                           "ships": pack(side["ships"])})
    return {"lost": pack(lost), "used": pack(used),
            "lost_total": sum(lost.values()), "used_total": sum(used.values()),
            "loss_sides": loss_sides, "battle_sides": battle_sides(kills)}


def _id_key(x):
    return (0, x) if isinstance(x, int) else (1, str(x))


def _pair_key(a, b):
    return (a, b) if _id_key(a) <= _id_key(b) else (b, a)


def _affinity(a, b, stable=False):
    if not a or not b or a == b:
        return False
    key = _pair_key(a, b)
    co, hos = co_attack.get(key, 0), hostility.get(key, 0)
    return co >= (3 if stable else 1) and co > hos


def battle_sides(kills):
    ids = set()
    for k in kills:
        v = k.get("v_ally") or 0
        if v == 0 and k.get("v_corp"):
            ids.add(("corp", k["v_corp"]))
        else:
            ids.add(v)
        ids.update((k.get("att_allyships") or {}).keys())
    with lock:
        missing = {k.get("victim") for k in kills if k.get("victim") and k.get("victim") not in pilot_names}
        for k in kills:
            fb = k.get("final_blow")
            if fb and fb not in pilot_names:
                missing.add(fb)
            for p in (k.get("att_pilots") or {}).values():
                for x in p or []:
                    if x.get("id") and x["id"] not in pilot_names:
                        missing.add(x["id"])
    if missing:
        try:
            got = esi_names(missing)
            changed = False
            with lock:
                for pid, name in got.items():
                    if pilot_names.get(pid) != name:
                        pilot_names[pid] = name
                        changed = True
            if changed:
                state_dirty.set()
        except Exception:
            pass
    if not ids:
        return []
    parent = {i: i for i in ids}

    def find(x):
        while parent.get(x, x) != x:
            parent[x] = parent.get(parent[x], parent[x])
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    local_co, local_hos = Counter(), Counter()
    attackers_of = {}
    for k in kills:
        als = sorted({a for a in (k.get("att_allyships") or {}) if a}, key=_id_key)
        for i, a in enumerate(als):
            for b in als[i + 1:]:
                local_co[_pair_key(a, b)] += 1
        v = k.get("v_ally") or 0
        if v == 0 and k.get("v_corp"):
            v = ("corp", k["v_corp"])
        if v:
            if isinstance(v, int):
                for a in als:
                    if a != v:
                        local_hos[_pair_key(a, v)] += 1
            attackers_of.setdefault(v, set()).update(als)

    for (a, b), co in local_co.items():
        if co > local_hos.get((a, b), 0):
            union(a, b)
    victims = [v for v in ids if v and v in attackers_of]
    for i, a in enumerate(victims):
        for b in victims[i + 1:]:
            if not (attackers_of[a] & attackers_of[b]):
                continue
            key = _pair_key(a, b)
            if local_hos.get(key, 0) == 0:
                union(a, b)

    groups = {}

    def group(root):
        return groups.setdefault(root, {"ids": set(), "corps": set(), "corp_counts": Counter(), "kills": 0, "isk": 0, "isk_destroyed": 0,
                                        "isk_kills": set(), "lost": Counter(), "used": Counter(), "used_keys": set(),
                                        "pilots_lost": [], "pilots_attacked": []})

    for k in kills:
        v = k.get("v_ally") or 0
        if v == 0 and k.get("v_corp"):
            v = ("corp", k["v_corp"])
        g = group(find(v))
        if isinstance(v, int) and v:
            g["ids"].add(v)
        if k.get("v_corp"):
            g["corps"].add(k["v_corp"])
            g["corp_counts"][k["v_corp"]] += 1
        g["kills"] += 1
        g["isk"] += k.get("isk", 0)
        if k.get("vship"):
            g["lost"][k["vship"]] += 1
        if k.get("victim"):
            g["pilots_lost"].append({"id": k["victim"], "corp": k.get("v_corp"), "ship": k.get("vship"),
                                     "kill_id": k.get("id"), "isk": k.get("isk", 0),
                                     "damage": 0, "damage_taken": k.get("victim_damage_taken")})
        for aid, sc in (k.get("att_allyships") or {}).items():
            h = group(find(aid))
            if aid:
                h["ids"].add(aid)
            # unique attacker pairs
            known = Counter()
            for p in (k.get("att_pilots") or {}).get(aid, []):
                if valid_id(p.get("id")) and valid_id(p.get("ship")):
                    known[p["ship"]] += 1
                    key = (p["id"], p["ship"])
                    if key not in h["used_keys"]:
                        h["used_keys"].add(key)
                        h["used"][p["ship"]] += 1
            for ship, n in sc.items():
                unk = n - known.get(ship, 0)
                if unk > 0:
                    h["used"][ship] += unk
            for c in (k.get("att_allycorps") or {}).get(aid, ()):
                h["corps"].add(c)
                h["corp_counts"][c] += 1
            for p in (k.get("att_pilots") or {}).get(aid, []):
                h["pilots_attacked"].append({"id": p["id"], "corp": p.get("corp"), "ship": p.get("ship"),
                                              "damage": p.get("damage"), "weapon": p.get("weapon")})
            # attribute destroyed ISK to the side once per kill, even when several
            # alliances of the same side appear in att_allyships
            if k["id"] not in h["isk_kills"]:
                h["isk_kills"].add(k["id"])
                h["isk_destroyed"] += k.get("isk", 0)

    pack = lambda c: [{"id": t, "name": names.get(t, str(t)), "n": n, "role": ship_role(t)}
                      for t, n in c.most_common()]
    out = []
    for root, g in groups.items():
        member_ids = sorted({a for a in g["ids"] if a})
        member_names = [names.get(a, str(a)) for a in member_ids]
        if not member_names:
            name = "Без альянса"
        elif len(member_names) <= 2:
            name = " + ".join(member_names)
        else:
            name = " + ".join(member_names[:2]) + f" + ещё {len(member_names) - 2}"
        corps = sorted(({"id": c, "name": names.get(c, str(c))} for c in g["corps"]),
                       key=lambda x: (x["name"].casefold(), x["id"]))
        pilots_lost = [{"id": p["id"], "name": pilot_names.get(p["id"], str(p["id"])),
                        "corp_id": p["corp"], "corp_name": names.get(p["corp"], str(p["corp"])) if p["corp"] else None,
                        "ship_id": p["ship"], "ship_name": names.get(p["ship"], str(p["ship"])) if p["ship"] else None,
                        "kill_id": p.get("kill_id"), "isk": p.get("isk", 0),
                        "damage": p.get("damage") or 0, "damage_taken": p.get("damage_taken"),
                        "role": ship_role(p["ship"]), "lost": True}
                       for p in g["pilots_lost"]]
        attacked_seen = {}
        attacked_ships = {}
        for p in g["pilots_attacked"]:
            pid = p.get("id")
            if p.get("ship"):
                ship_list = attacked_ships.setdefault(pid, [])
                if p["ship"] not in ship_list:
                    ship_list.append(p["ship"])
            row = {"id": pid, "name": pilot_names.get(pid, str(pid)),
                   "corp_id": p["corp"], "corp_name": names.get(p["corp"], str(p["corp"])) if p["corp"] else None,
                   "ship_id": p["ship"], "ship_name": names.get(p["ship"], str(p["ship"])) if p["ship"] else None,
                   "damage": p.get("damage"), "weapon": p.get("weapon"),
                   "weapon_name": type_names.get(p.get("weapon")) if p.get("weapon") else None,
                   "role": ship_role(p["ship"]), "lost": False}
            cur = attacked_seen.get(pid)
            if cur is None:
                attacked_seen[pid] = row
                continue
            if row["damage"] is not None:
                cur["damage"] = (cur["damage"] or 0) + row["damage"]
            if not cur.get("weapon") and row.get("weapon"):
                cur["weapon"] = row["weapon"]
                cur["weapon_name"] = row["weapon_name"]
        pilots_attacked = list(attacked_seen.values())
        # dedupe: if pilot lost and attacked, keep one row and merge dealt damage
        by_id = {}
        for p in pilots_lost:
            by_id[p["id"]] = p
        for p in pilots_attacked:
            cur = by_id.get(p["id"])
            if cur is None:
                by_id[p["id"]] = p
            else:
                if not cur.get("damage") and p.get("damage"):
                    cur["damage"] = p.get("damage")
                if not cur.get("weapon") and p.get("weapon"):
                    cur["weapon"] = p.get("weapon")
                    cur["weapon_name"] = p.get("weapon_name")
        ships_by_id = {}

        def add_pilot_ship(pid, ship_id, lost=False, isk=0, kill_id=None):
            if not pid or not ship_id:
                return
            lst = ships_by_id.setdefault(pid, [])
            for sh in lst:
                if sh["id"] == ship_id:
                    if lost:
                        sh["lost"] = True
                        if isk:
                            sh["isk"] = isk
                        if kill_id:
                            sh["kill_id"] = kill_id
                    return
            lst.append({"id": ship_id, "name": names.get(ship_id, str(ship_id)),
                        "lost": bool(lost), "isk": isk or 0, "kill_id": kill_id})

        for p in pilots_lost:
            add_pilot_ship(p["id"], p.get("ship_id"), True, p.get("isk"), p.get("kill_id"))
        for p in pilots_attacked:
            for ship_id in attacked_ships.get(p["id"], ()):
                add_pilot_ship(p["id"], ship_id)
        for p in by_id.values():
            p["ships"] = ships_by_id.get(p["id"], [])
        pilots = list(by_id.values())
        out.append({"key": root, "name": name,
                    "alliances": [{"id": a, "name": names.get(a, str(a))} for a in member_ids],
                    "corps": corps, "corp_counts": {str(c): g["corp_counts"].get(c, 0) for c in g["corps"]},
                    "pilots_lost": pilots_lost,
                    "pilots_attacked": pilots_attacked,
                    "pilots": pilots,
                    "estimated": True,
                    "kills_lost": g["kills"], "isk_lost": g["isk"], "isk_destroyed": g["isk_destroyed"],
                    "lost_total": sum(g["lost"].values()), "used_total": sum(g["used"].values()),
                    "ships_in_battle": sum(g["lost"].values()) + sum(g["used"].values()),
                    "ships_lost": pack(g["lost"]), "ships_used": pack(g["used"])})
    return sorted(out, key=lambda x: (-x["isk_lost"], -x["kills_lost"], _id_key(x["key"] or 0)))


def kill_series(kills, now, buckets=24):
    """Каденция киллов по всему бою: ровные интервалы от первого килла до конца боя."""
    ts = sorted(k["ts"] for k in kills if k.get("ts"))
    if not ts:
        return {"start": now, "end": now, "bucket": 60, "counts": [0] * buckets}
    start, end = ts[0], max(now, ts[-1])
    bucket = max(30.0, (end - start) / buckets)
    counts = [0] * buckets
    for t in ts:
        counts[min(buckets - 1, int((t - start) / bucket))] += 1
    return {"start": start, "end": end, "bucket": bucket, "counts": counts}


def _parse_report_time(value):
    text = str(value or "").strip()
    if not text:
        return None
    if text.endswith("Z") or text.endswith("z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).timestamp()


def _report_iso(ts):
    return datetime.fromtimestamp(float(ts), tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def collect_report_kills(sid, start_ts, end_ts):
    with lock:
        candidates = []
        bucket = recent.get(sid)
        if isinstance(bucket, dict):
            candidates.extend(v for v in bucket.values() if isinstance(v, dict))
        fight = active.get(sid)
        if isinstance(fight, dict) and isinstance(fight.get("kills"), dict):
            candidates.extend(v for v in fight["kills"].values() if isinstance(v, dict))
        for f in ended:
            if not isinstance(f, dict) or f.get("system") != sid:
                continue
            if isinstance(f.get("kills"), dict):
                candidates.extend(v for v in f["kills"].values() if isinstance(v, dict))
    seen = set()
    out = []
    for k in candidates:
        if not isinstance(k, dict):
            continue
        try:
            ts = float(k.get("ts") or 0)
        except (TypeError, ValueError):
            continue
        if ts < start_ts or ts > end_ts:
            continue
        kid = k.get("id")
        if kid in seen:
            continue
        seen.add(kid)
        out.append(k)
    return out


def build_manual_report(event, allow_empty=False, now=None):
    """Собирает киллы системы за интервал и возвращает обычный отчёт."""
    if not isinstance(event, dict):
        return None, "Неверные данные отчёта"
    try:
        sid = int(event.get("system_id") or 0)
    except (TypeError, ValueError):
        sid = 0
    if not valid_id(sid):
        return None, "Система не найдена"
    start_ts = _parse_report_time(event.get("start"))
    end_ts = _parse_report_time(event.get("end"))
    if start_ts is None or end_ts is None:
        return None, "Неверный формат времени"
    if end_ts <= start_ts:
        return None, "Конец должен быть позже начала"
    now = time.time() if now is None else now
    if start_ts < now - KEEP:
        return None, ("Интервал старше доступного диапазона "
                      f"({KEEP // 3600} ч). Доступно с {_report_iso(now - KEEP)} "
                      f"по {_report_iso(now)}")
    kills = collect_report_kills(sid, start_ts, end_ts)
    if not kills and not (allow_empty and end_ts > now):
        return None, "За этот интервал киллов нет"
    fight = {"system": sid, "kills": {k.get("id"): k for k in kills}, "ended": min(end_ts, now)}
    try:
        with lock:
            report = view(fight)
    except Exception:
        return None, "Не удалось собрать отчёт"
    report["title"] = str(event.get("title") or "Battle report").strip() or "Battle report"
    report["start"] = _report_iso(start_ts)
    report["end"] = _report_iso(end_ts)
    report["notes"] = str(event.get("notes") or "")
    return report, None


def view(f):
    now, kills = f.get("ended", time.time()), list(f["kills"].values())
    bars = [0] * 15
    for k in kills:
        age = int((now - k["ts"]) // 60)
        if 0 <= age < 15:
            bars[14 - age] += 1
    top = Counter(a for k in kills for a in k["alliances"]).most_common(4)
    s = systems.get(f["system"], {})
    sh = ships(kills)
    return {"system_id": f["system"], "name": s.get("name", str(f["system"])),
            "sec": s.get("sec"), "region": s.get("region", ""), "kills": len(kills),
            "pilots": len(set().union(*(k["pilots"] for k in kills))),
            "isk": sum(k["isk"] for k in kills), "bars": bars,
            "series": kill_series(kills, now),
            "kill_list": [{"ts": k.get("ts"), "pilot": pilot_names.get(k.get("victim"), str(k.get("victim"))) if k.get("victim") else "—",
                           "pilot_id": k.get("victim"),
                           "ship_id": k.get("vship"), "ship_name": names.get(k.get("vship"), str(k.get("vship"))) if k.get("vship") else "—",
                           "role": ship_role(k.get("vship")),
                           "isk": k.get("isk", 0), "id": k.get("id"),
                           "items": [{"type_id": it.get("type_id"),
                                      "name": type_names.get(it.get("type_id")) or names.get(it.get("type_id")),
                                      "flag": it.get("flag"), "destroyed": it.get("destroyed"),
                                      "dropped": it.get("dropped")}
                                     for it in (k.get("victim_items") or []) if isinstance(it, dict)],
                           "final_blow": pilot_names.get(k.get("final_blow"), str(k.get("final_blow"))) if k.get("final_blow") else "—",
                           "final_blow_id": k.get("final_blow"),
                           "damage_taken": k.get("victim_damage_taken"),
                           "n_attackers": len(k.get("attackers", ()))} for k in sorted(kills, key=lambda x: x.get("ts", 0))],
            "minutes": int((max((k.get("ts", now) for k in kills), default=now) - min(k.get("ts", now) for k in kills)) // 60) if kills else 0,
            "trend": sum(bars[10:]) - sum(bars[5:10]),
            "alliances": [{"id": a, "name": names.get(a, "…")} for a, _ in top],
            "dark": any(99004804 in k.get("alliances", ()) for k in kills),
            "corps": event_corps(kills),
            "forecast": battle_forecast(f["system"], kills, now),
            "ships": sh, "ended": f.get("ended")}


def gang_trail(kills):
    """Хронологический трейл ганга с подавлением одиночных коротких залётов."""
    points = []
    for k in sorted(kills, key=lambda k: (k.get("ts", 0), k.get("id", 0))):
        sid = k.get("system")
        if sid is None:
            continue
        ts = float(k.get("ts") or 0)
        if points and points[-1]["system_id"] == sid:
            points[-1]["kills"] += 1
            points[-1]["last_ts"] = ts
        else:
            points.append({"system_id": sid, "kills": 1, "first_ts": ts, "last_ts": ts})
    changed = True
    while changed:
        changed = False
        for i in range(1, len(points) - 1):
            prev, mid, nxt = points[i - 1], points[i], points[i + 1]
            if (prev["system_id"] == nxt["system_id"] and mid["kills"] == 1
                    and nxt["first_ts"] - prev["last_ts"] <= GANG_DETOUR_SEC):
                prev["kills"] += nxt["kills"]
                prev["last_ts"] = nxt["last_ts"]
                del points[i:i + 2]
                changed = True
                break
    trail = [p["system_id"] for p in points]
    meta = [{"system_id": p["system_id"], "kills": p["kills"]} for p in points]
    return trail, meta


def camp_kills(kills, now):
    return [k for k in kills
            if now - k.get("ts", 0) <= CAMP_WINDOW
            and 2 <= len(k.get("attackers") or ()) <= CAMP_MAX]


def camp_components(kills):
    n = len(kills)
    parent = list(range(n))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    first_pair = {}
    for idx, k in enumerate(kills):
        ids = sorted(k.get("attackers") or ())
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                other = first_pair.setdefault((a, b), idx)
                if other != idx:
                    union(idx, other)
    groups = {}
    for idx in range(n):
        groups.setdefault(find(idx), []).append(kills[idx])
    comps = []
    for ks in groups.values():
        comps.append({
            "kills": ks,
            "attackers": set().union(*(k.get("attackers") or () for k in ks)),
            "alliances": set().union(*(k.get("attacker_alliances") or () for k in ks)),
            "victims": {k.get("victim") for k in ks if k.get("victim")},
            "victim_alliances": {k.get("v_ally") for k in ks if k.get("v_ally")},
        })
    mutual = set()
    for i, a in enumerate(comps):
        if a["victims"] & a["attackers"] or a["victim_alliances"] & a["alliances"]:
            mutual.add(i)
        for j in range(i + 1, len(comps)):
            b = comps[j]
            ab = bool(a["victims"] & b["attackers"] or a["victim_alliances"] & b["alliances"])
            ba = bool(b["victims"] & a["attackers"] or b["victim_alliances"] & a["alliances"])
            if ab and ba:
                mutual.update((i, j))
    return [c["kills"] for i, c in enumerate(comps)
            if i not in mutual and len(c["kills"]) >= CAMP_MIN_KILLS
            and len(c["attackers"]) >= CAMP_MIN_COMMON]


def camp_view(sid, kills, now):
    attackers = Counter()
    allies = Counter()
    for k in kills:
        attackers.update(k.get("attackers") or ())
        allies.update(k.get("attacker_alliances") or ())

    def pilot_name(pid):
        return pilot_names.get(pid) or names.get(pid) or f"Пилот {pid}"

    pilots = [{"id": pid, "name": pilot_name(pid), "kills": cnt}
              for pid, cnt in sorted(attackers.items(), key=lambda kv: (-kv[1], kv[0]))]
    alliances = [{"id": a, "name": names.get(a, f"Альянс {a}")}
                 for a, _ in allies.most_common(4)]
    corp_counts = Counter(k.get("v_corp") for k in kills if k.get("v_corp"))
    victims = []
    for k in sorted(kills, key=lambda k: (k.get("ts", 0), k.get("id", 0)), reverse=True)[:10]:
        vid, vship, v_ally = k.get("victim"), k.get("vship"), k.get("v_ally")
        v_corp = k.get("v_corp")
        victims.append({
            "id": vid,
            "name": pilot_name(vid) if vid else "Неизвестно",
            "ship_id": vship,
            "ship": names.get(vship, str(vship)) if vship else "?",
            "alliance_id": v_ally,
            "alliance": names.get(v_ally, "Без альянса") if v_ally else "Без альянса",
            "corp_id": v_corp,
            "corp": names.get(v_corp, "Без корпорации") if v_corp else "Без корпорации",
            "repeat": bool(v_corp and corp_counts.get(v_corp, 0) >= 2),
            "isk": k.get("isk", 0),
            "kill_id": k.get("id"),
            "ago": int(max(0, now - k.get("ts", 0)) // 60),
        })
    last = max(k.get("ts", 0) for k in kills)
    first = min(k.get("ts", 0) for k in kills)
    repeat_corps = sum(1 for n in corp_counts.values() if n >= 2)
    danger = min(100, len(kills) * 12 + len(attackers) * 4 + repeat_corps * 8)
    hot = len(kills) >= CAMP_HOT_KILLS or len(attackers) >= CAMP_HOT_PILOTS
    return {"type": "camp", "system_id": sid, "kills": len(kills),
            "pilots": len(attackers), "isk": sum(k.get("isk", 0) for k in kills),
            "ago": int(max(0, now - last) // 60),
            "minutes": int(max(0, last - first) // 60),
            "danger": danger, "hot": hot,
            "alliances": alliances, "alliances_all": event_alliances(kills), "corps": event_corps(kills),
            "alliance_stats": [{"id": a, "name": names.get(a, f"\u0410\u043b\u044c\u044f\u043d\u0441 {a}"), "n": cnt}
                               for a, cnt in allies.most_common(6)],
            "ships": ships(kills),
            "attackers": pilots, "victims": victims,
            "dark": any(99004804 in (k.get("alliances") or ()) for k in kills)}


def camps(now=None):
    now = time.time() if now is None else now
    with lock:
        buckets = [(sid, list(w.values())) for sid, w in recent.items() if w]
    out = []
    for sid, kills in buckets:
        clean = camp_kills(kills, now)
        if len(clean) < CAMP_MIN_KILLS:
            continue
        clean.sort(key=lambda k: (k.get("ts", 0), k.get("id", 0)))
        comps = camp_components(clean)
        if not comps:
            continue
        ks = max(comps, key=lambda ks: (len(ks), sum(k.get("isk", 0) for k in ks),
                                        max(k.get("ts", 0) for k in ks)))
        cv = camp_view(sid, ks, now)
        camp_attackers = set().union(*(k.get("attackers") or () for k in ks))
        cv["victims_hour"] = sum(1 for k in kills
                                 if now - k.get("ts", 0) <= 3600
                                 and (set(k.get("attackers") or ()) & camp_attackers))
        out.append(cv)
    return sorted(out, key=lambda c: (-c["danger"], c["ago"], -c["kills"]))[:30]


def gangs(now=None):
    now = time.time() if now is None else now
    with lock:
        all_kills = [k for w in recent.values() for k in w.values() if now - k["ts"] <= HEAT_KEEP]
    groups, by_pilot, next_gid = {}, {}, 0
    for k in sorted(all_kills, key=lambda k: (k["ts"], k["id"])):
        if not 2 <= len(k["attackers"]) <= GANG_MAX:
            continue
        gid = next_gid
        next_gid += 1
        g = {"p": set(k["attackers"]), "k": [k]}
        groups[gid] = g
        for p in g["p"]:
            by_pilot.setdefault(p, set()).add(gid)
        while True:
            cand = Counter()
            for p in g["p"]:
                for other in by_pilot.get(p, ()):
                    if other != gid:
                        cand[other] += 1
            more = [other for other, c in cand.items() if c >= 2]
            if not more:
                break
            for other in more:
                h = groups.pop(other, None)
                if not h:
                    continue
                for p in h["p"]:
                    s = by_pilot.get(p)
                    if s:
                        s.discard(other)
                        if not s:
                            by_pilot.pop(p, None)
                g["p"] |= h["p"]
                g["k"] += h["k"]
                for p in h["p"]:
                    by_pilot.setdefault(p, set()).add(gid)
    out = []
    for g in groups.values():
        kills = sorted({k["id"]: k for k in g["k"]}.values(), key=lambda k: (k["ts"], k["id"]))
        if len(kills) < 2 or not GANG_MIN <= len(g["p"]) <= GANG_MAX:
            continue
        trail, trail_meta = gang_trail(kills)
        if not trail:
            continue
        top = Counter(a for k in kills for a in k["alliances"]).most_common(3)
        out.append({"system_id": trail[-1], "trail": trail, "trail_meta": trail_meta,
                    "kills": len(kills),
                    "pilots": len(g["p"]), "isk": sum(k["isk"] for k in kills),
                    "ago": int((now - kills[-1]["ts"]) // 60),
                    "ships": ships(kills),
                    "corps": event_corps(kills),
                    "dark": any(99004804 in k.get("alliances", ()) for k in kills),
                    "alliances": [{"id": a, "name": names.get(a, "…")} for a, _ in top]})
    return sorted(out, key=lambda g: (g["ago"], -g["kills"]))[:30]


def heat_by(now=None):
    now = time.time() if now is None else now
    periods = sorted(set(HEAT_PERIODS) | {max(1, HEAT_KEEP // 60)})
    out = {str(m): [] for m in periods}
    with lock:
        items = [(s, [(now - k["ts"], 99004804 in k.get("alliances", ())) for k in w.values()])
                 for s, w in recent.items() if w]
    for s, data in items:
        if not data:
            continue
        newest = min(a for a, _ in data)
        for m in periods:
            span = m * 60
            if newest > span:
                continue
            rows = [(a, dark) for a, dark in data if a <= span]
            n = len(rows)
            if n:
                dark_n = sum(1 for _, dark in rows if dark)
                out[str(m)].append([s, n, int(newest // 60), dark_n])
    return out


def build_fights(now=None):
    now = time.time() if now is None else now
    ok = now - status["last_ok"] < 120
    sc = status_cache.get("data") or {}
    with lock:
        heat_all = heat_by(now)
        hw = max(1, HEAT_KEEP // 60)
        relevant = set()
        for f in list(active.values()) + list(ended):
            for k in f["kills"].values():
                relevant.update(a for a in (k.get("alliances") or ()) if a)
        data = {"feed_ok": ok, "rule": [MIN_KILLS, MIN_PILOTS], "window": WINDOW // 60,
                "gang_rule": [GANG_MIN, GANG_MAX], "gang_window": hw,
                "exclude": sorted(EXCLUDE),
                "market": market_snapshot(now), "hour": hour_activity(now),
                "capitals": sorted(CAPITAL_TYPES),
                "eve": {"indicator": sc.get("indicator"), "description": sc.get("description")},
                "active": sorted(map(view, active.values()), key=lambda f: -f["kills"]),
                "ended": [view(f) for f in ended], "gangs": gangs(now), "camps": camps(now),
                "heat": heat_all.get(str(hw), []), "heat_by": heat_all,
                "heat_window": hw, "heat_periods": sorted(heat_all, key=int),
                "names": {s: systems[s] for s in set(recent) | set(active) if s in systems},
                "alliance_profiles": {str(a): alliance_profiles[a] for a in relevant
                                      if a in alliance_profiles}}
    raw = json.dumps(data).encode()
    return {"ts": now, "raw": raw, "gz": gzip.compress(raw, 5)}


def load_map():
    global map_gz, map_raw
    def raw(url):
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=90) as r:
            b = r.read()
        return gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b
    while map_gz is None:
        try:
            tables = json.loads(raw(SDE))["tables"]
            def table(n):
                return [json.loads(l) for l in raw(urljoin(SDE, tables[n]["jsonl"]["url"])).splitlines() if l]
            regions = {r["regionID"]: r["name"]["en"] for r in table("mapRegions")}
            rows, local = [], {}
            for y in table("mapSolarSystems"):
                sid = y["solarSystemID"]
                info = {"name": y["name"]["en"], "sec": y["securityStatus"],
                        "region": regions.get(y["regionID"], "")}
                local[sid] = info
                p = y.get("position2D") or {"x": y["position"]["x"], "y": y["position"]["z"]}
                rows.append([sid, p["x"], p["y"], round(info["sec"], 2), info["name"], info["region"], 1 if sid >= 31000000 else 0])
            gates = set()
            adj = {}
            for y in table("mapStargates"):
                a, b = y["solarSystemID"], y["destination"]["solarSystemID"]
                if a != b:
                    gates.add((min(a, b), max(a, b)))
                    adj.setdefault(a, set()).add(b)
                    adj.setdefault(b, set()).add(a)
            payload = json.dumps({"systems": rows, "gates": sorted(gates)}).encode()
            with lock:
                neighbors.clear()
                neighbors.update(adj)
                systems.update(local)
                map_gz = gzip.compress(payload)
                map_raw = payload
            status["map"] = True
            log_json("info", "sde.loaded", systems=len(rows), gates=len(gates))
        except Exception as e:
            log_json("warn", "sde.failed", error=type(e).__name__, detail=str(e)[:200])
            time.sleep(60)


def load_ship_roles():
    """Загрузка групп кораблей из SDE: typeID → группа → роль."""
    def raw(url):
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=90) as r:
            b = r.read()
        return gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b
    while True:
        try:
            tables = json.loads(raw(SDE))["tables"]
            groups = [json.loads(l) for l in raw(urljoin(SDE, tables["groups"]["jsonl"]["url"])).splitlines() if l]
            gnames = {g.get("groupID"): (g.get("name") or {}).get("en") for g in groups
                      if g.get("categoryID") == 6 and (g.get("name") or {}).get("en")}
            mapping, tnames = {}, {}
            for line in raw(urljoin(SDE, tables["types"]["jsonl"]["url"])).splitlines():
                if not line:
                    continue
                t = json.loads(line)
                tid, gid = t.get("typeID"), t.get("groupID")
                if not valid_id(tid):
                    continue
                en = (t.get("name") or {}).get("en")
                if isinstance(en, str) and en:
                    tnames[tid] = en
                if gid in gnames:
                    mapping[tid] = gnames[gid]
            if mapping:
                with lock:
                    ship_groups.clear()
                    ship_groups.update(mapping)
                    type_names.clear()
                    type_names.update(tnames)
                    status["roles"] = True
                log_json("info", "sde.roles_loaded", types=len(mapping), names=len(tnames))
                return
        except Exception as e:
            log_json("warn", "sde.roles_failed", error=type(e).__name__, detail=str(e)[:200])
        time.sleep(60)


def sso_endpoints():
    global sso_meta
    if sso_meta["urls"] and time.time() - sso_meta["ts"] < 3600:
        return sso_meta["urls"]
    try:
        meta = http("https://login.eveonline.com/.well-known/oauth-authorization-server")
        urls = (meta["authorization_endpoint"], meta["token_endpoint"])
        if not all(isinstance(u, str) and urlparse(u).scheme == "https" for u in urls):
            raise ValueError("SSO endpoints must use https")
        sso_meta = {"urls": urls, "ts": time.time()}
        return urls
    except Exception as e:
        log_json("warn", "sso.metadata_failed", error=type(e).__name__)
        return SSO_FALLBACK


def jwt_claims(token):
    try:
        p = token.split(".")[1]
        p += "=" * (-len(p) % 4)
        return json.loads(base64.urlsafe_b64decode(p))
    except Exception:
        return {}


def sso_token(data):
    _, token_url = sso_endpoints()
    basic = base64.b64encode(f"{EVE_CLIENT_ID}:{EVE_CLIENT_SECRET}".encode()).decode()
    req = urllib.request.Request(token_url, urlencode(data).encode(),
                                 {"Authorization": "Basic " + basic,
                                  "Content-Type": "application/x-www-form-urlencoded",
                                  "User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def new_session(tok):
    claims = jwt_claims(tok.get("access_token", ""))
    sub = str(claims.get("sub", ""))
    cid = int(sub.split(":")[-1]) if sub.startswith("CHARACTER:EVE:") and sub.split(":")[-1].isdigit() else None
    if not cid:
        return None
    name = claims.get("name") or str(cid)
    sid = secrets.token_urlsafe(32)
    with lock:
        while len(sessions) >= MAX_SESSIONS:
            sessions.pop(next(iter(sessions)))
        sessions[sid] = {"character_id": cid, "name": name, "lock": threading.Lock(),
                          "csrf": secrets.token_urlsafe(32),
                          "access_token": tok["access_token"],
                          "refresh_token": tok.get("refresh_token", ""),
                          "expires_at": time.time() + int(tok.get("expires_in", 1199)),
                          "loc": None, "loc_ts": 0, "ship": None, "ship_ts": 0,
                          "full": char_has_full_access(cid)}
    return sid


def refresh_session(sess):
    data = {"grant_type": "refresh_token", "refresh_token": sess["refresh_token"]}
    try:
        tok = sso_token(data)
    except Exception as e:
        log_json("warn", "sso.refresh_failed", error=type(e).__name__)
        return False
    sess["access_token"] = tok["access_token"]
    sess["refresh_token"] = tok.get("refresh_token") or sess["refresh_token"]
    sess["expires_at"] = time.time() + int(tok.get("expires_in", 1199))
    return True


def esi_authed(path, sess):
    if sess["expires_at"] < time.time() + 60:
        if not refresh_session(sess):
            return None
    req = urllib.request.Request(ESI + path, headers={
        "User-Agent": UA, "Authorization": "Bearer " + sess["access_token"],
        "X-Compatibility-Date": "2026-08-01"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def session_user(sess):
    now = time.time()
    if now - sess["loc_ts"] > 15:
        try:
            loc = esi_authed(f"/characters/{sess['character_id']}/location/", sess)
            sess["loc"] = loc if loc is not None else sess["loc"]
            sess["loc_ts"] = now
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                return None
            sess["loc_ts"] = now - 5
        except Exception as e:
            log_json("warn", "esi.location_failed", error=type(e).__name__)
            sess["loc_ts"] = now - 5
    if now - sess["ship_ts"] > 60:
        try:
            ship = esi_authed(f"/characters/{sess['character_id']}/ship/", sess)
            tid = ship.get("ship_type_id") if ship else None
            sname = None
            if tid:
                sname = types_cache.get(tid)
                if not sname:
                    try:
                        sname = http(f"{ESI}/universe/types/{tid}/").get("name")
                        types_cache[tid] = sname
                    except Exception:
                        sname = None
            sess["ship"] = {"type_id": tid, "name": sname}
            sess["ship_ts"] = now
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                return None
            sess["ship_ts"] = now - 30
        except Exception:
            sess["ship_ts"] = now - 30
    loc = sess.get("loc") or {}
    sysid = loc.get("solar_system_id")
    s = systems.get(sysid, {}) if sysid else {}
    return {"logged_in": True, "character_id": sess["character_id"], "name": sess["name"],
             "csrf": sess.get("csrf", ""),
             "full_access": bool(sess.get("full")),
             "system_id": sysid, "system_name": s.get("name"),
            "sec": s.get("sec"), "region": s.get("region"),
            "station_id": loc.get("station_id"), "structure_id": loc.get("structure_id"),
            "ship": sess.get("ship"), "updated_at": sess.get("loc_ts")}


def _feed_checkpoint_path():
    p = os.getenv("ZAMES_FEED_CHECKPOINT", "").strip()
    if p:
        return p
    d = os.path.dirname(STATE_FILE) or "."
    return os.path.join(d, "feed_seq")


def load_feed_checkpoint():
    try:
        with open(_feed_checkpoint_path()) as f:
            v = f.read().strip()
        if v.isdigit():
            return int(v)
    except FileNotFoundError:
        pass
    except Exception:
        pass
    return None


def save_feed_checkpoint(seq):
    path = _feed_checkpoint_path()
    try:
        d = os.path.dirname(path) or "."
        os.makedirs(d, exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w") as f:
            f.write(str(int(seq)))
            f.flush()
            try:
                os.fsync(f.fileno())
            except OSError:
                pass
        os.replace(tmp, path)
    except Exception:
        pass


def _feed_latest_sequence():
    data = http(f"{FEED}/sequence.json", timeout=30)
    return int(data["sequence"])


def follow():
    cp = load_feed_checkpoint()
    if cp is not None:
        seq = cp + 1
        log_json("info", "feed.checkpoint", seq=seq)
    else:
        while True:
            try:
                latest = _feed_latest_sequence()
                seq = latest - (0 if status["seq"] else BACKFILL)
                break
            except Exception as e:
                metrics_counts["feed_errors"] += 1
                log_json("warn", "feed.sequence_failed", error=type(e).__name__)
                if isinstance(e, (TimeoutError, socket.timeout)):
                    time.sleep(5)
                else:
                    time.sleep(30)
    backoff = 6
    not_found_wait = 0
    while True:
        url = None
        try:
            url = f"{FEED}/{seq}.json"
            msg = http(url, timeout=30)
            status.update(last_ok=time.time(), seq=seq)
            k = parse(msg)
            if k:
                add(k)
            msg = None
            save_feed_checkpoint(seq)
            seq = seq + 1
            backoff = 6
            not_found_wait = 0
            time.sleep(0.2)
        except urllib.error.HTTPError as e:
            metrics_counts["feed_errors"] += 1
            if e.code == 404:
                log_json("warn", "feed.http_404", url=url, seq=seq, backoff=backoff)
                time.sleep(backoff)
                not_found_wait += backoff
                backoff = min(backoff * 2, 60)
                if backoff < 6:
                    backoff = 6
                if not_found_wait >= FEED_404_RESYNC:
                    not_found_wait = 0
                    try:
                        latest = _feed_latest_sequence()
                    except Exception as e2:
                        metrics_counts["feed_errors"] += 1
                        log_json("warn", "feed.resync_failed", error=type(e2).__name__)
                    else:
                        if latest > seq:
                            log_json("info", "feed.resync", seq=seq, latest=latest)
                            seq = latest
                        backoff = 6
            else:
                ra = e.headers.get("Retry-After") if e.headers else None
                if e.code == 403:
                    wait = 600
                elif e.code == 429:
                    wait = max(10, min(3600, int(ra))) if ra and ra.isdigit() else 60
                else:
                    wait = 30
                log_json("warn", "feed.http_error", url=url, code=e.code, retry_after=wait)
                time.sleep(wait)
        except Exception as e:
            metrics_counts["feed_errors"] += 1
            log_json("warn", "feed.failed", url=url, error=type(e).__name__)
            if isinstance(e, (TimeoutError, socket.timeout)):
                time.sleep(5)
            else:
                time.sleep(30)


def analyze():
    global fights_cache
    last_save = 0.0
    last_stats_save = 0.0
    while True:
        try:
            evaluate()
            resolve()
            fights_cache = build_fights()
            now = time.time()
            if state_dirty.is_set() and now - last_save >= 30:
                if save_state():
                    last_save = now
            if stats_dirty.is_set() and now - last_stats_save >= STATS_SAVE_INTERVAL:
                if save_stats_history():
                    last_stats_save = now
        except Exception as e:
            log_json("error", "analyze.failed", error=type(e).__name__, detail=str(e)[:200])
        time.sleep(10)


def client_ip(peer, headers):
    ip = str(peer or "")
    if ip in ("127.0.0.1", "::1") and headers is not None:
        cand = (headers.get("X-Real-IP") or headers.get("X-Forwarded-For") or "").split(",")[0].strip()
        try:
            if cand:
                ipaddress.ip_address(cand)
                ip = cand
        except ValueError:
            pass
    return ip


def rate_allow(ip, now=None):
    now = time.time() if now is None else now
    cap = float(RATE_BURST)
    rate = RATE_LIMIT_PER_MIN / 60.0
    with rate_lock:
        if len(rate_buckets) > 20000:
            for k, (_, ts) in list(rate_buckets.items()):
                if now - ts > 600:
                    rate_buckets.pop(k, None)
        tokens, ts = rate_buckets.get(ip, (cap, now))
        tokens = min(cap, tokens + max(0.0, now - ts) * rate)
        if tokens >= 1.0:
            rate_buckets[ip] = (tokens - 1.0, now)
            _persist = True
        else:
            rate_buckets[ip] = (tokens, now)
            _persist = False
        global _rate_last_save
        if now - _rate_last_save > 60:
            _rate_last_save = now
            threading.Thread(target=_save_rate_limits, daemon=True).start()
        if _persist:
            return True, 0.0
        return False, (1.0 - tokens) / rate


def darkside_retry_after(key, now=None):
    """Сколько секунд ждать до следующей попытки пароля. 0 — можно пробовать."""
    now = time.time() if now is None else now
    with darkside_lock:
        fails = [t for t in darkside_fails.get(key, ()) if now - t < DARKSIDE_FAIL_WINDOW]
        if fails:
            darkside_fails[key] = fails
        else:
            darkside_fails.pop(key, None)
        if len(fails) >= DARKSIDE_MAX_FAILS:
            return max(1, int(DARKSIDE_FAIL_WINDOW - (now - fails[0])) + 1)
        return 0


def darkside_fail(key, now=None):
    now = time.time() if now is None else now
    with darkside_lock:
        if len(darkside_fails) > 5000:
            for k, ts in list(darkside_fails.items()):
                if not ts or now - ts[-1] > DARKSIDE_FAIL_WINDOW:
                    darkside_fails.pop(k, None)
        fails = [t for t in darkside_fails.get(key, ()) if now - t < DARKSIDE_FAIL_WINDOW]
        fails.append(now)
        darkside_fails[key] = fails


def darkside_reset(key):
    with darkside_lock:
        darkside_fails.pop(key, None)


class BoundedThreadingHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128

    def __init__(self, *args, **kwargs):
        self._slots = threading.BoundedSemaphore(MAX_CONNECTIONS)
        super().__init__(*args, **kwargs)

    def process_request(self, request, client_address):
        if not self._slots.acquire(blocking=False):
            try:
                request.sendall(b"HTTP/1.1 503 Service Unavailable\r\nRetry-After: 1\r\n"
                                b"Connection: close\r\nContent-Length: 0\r\n\r\n")
            except OSError:
                pass
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self._slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._slots.release()


class Web(BaseHTTPRequestHandler):
    server_version = "zames"
    timeout = 20
    max_headers = 100

    def version_string(self):
        return "zames"

    def security_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Permissions-Policy", "geolocation=(), microphone=(), camera=(), payment=(), usb=()")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        if self.secure_cookie():
            self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; script-src 'self'; style-src 'self'; "
                         "img-src 'self' data: https://images.evetech.net; font-src 'self'; "
                         "connect-src 'self'; worker-src 'self'; manifest-src 'self'; "
                         "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")

    def send(self, body, ctype, code=200, headers=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.security_headers()
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def send_static(self, full_path, ctype):
        try:
            with open(full_path, "rb") as fh:
                raw = fh.read()
        except OSError:
            self.send(b"not found", "text/plain", 404)
            return
        etag = '"' + hashlib.md5(raw).hexdigest()[:20] + '"'
        cache = "public, max-age=0, must-revalidate"
        if self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache)
            self.send_header("Vary", "Accept-Encoding")
            self.security_headers()
            self.end_headers()
            return
        body, enc = raw, None
        if len(raw) > 1024 and "gzip" in (self.headers.get("Accept-Encoding") or "").lower():
            body, enc = gzip.compress(raw, 5), "gzip"
        headers = {"ETag": etag, "Cache-Control": cache, "Vary": "Accept-Encoding"}
        if enc:
            headers["Content-Encoding"] = enc
        self.send(body, ctype, 200, headers)

    def redirect(self, loc, headers=None):
        self.send_response(302)
        self.send_header("Location", loc)
        self.send_header("Content-Length", "0")
        self.security_headers()
        for k, v in (headers or {}).items():
            values = v if isinstance(v, (list, tuple)) else [v]
            for item in values:
                self.send_header(k, item)
        self.end_headers()

    def cookie(self, name):
        raw = self.headers.get("Cookie")
        if not raw:
            return None
        try:
            c = SimpleCookie(raw)
            m = c.get(name)
            return m.value if m else None
        except Exception:
            return None

    def cookie_token(self):
        return self.cookie("zames_session")

    def current_session(self):
        tok = self.cookie_token()
        with lock:
            return sessions.get(tok) if tok else None

    def _from_proxy(self):
        peer = self.client_address[0] if self.client_address else ""
        return peer in ("127.0.0.1", "::1")

    def _direct_local(self):
        if not self._from_proxy():
            return False
        headers = {k.lower() for k in self.headers.keys()}
        return not (headers & {"x-real-ip", "x-forwarded-for", "x-forwarded-proto", "x-forwarded-host", "forwarded"})

    def secure_cookie(self):
        if PUBLIC_URL.startswith("https://"):
            return True
        if self._from_proxy():
            return self.headers.get("X-Forwarded-Proto", "").lower() == "https"
        return False

    def cookie_attrs(self, max_age, path="/"):
        attrs = f"HttpOnly; SameSite=Lax; Path={path}; Max-Age={max_age}"
        if self.secure_cookie():
            attrs += "; Secure"
        return attrs

    def callback_url(self):
        if EVE_REDIRECT_URI:
            return EVE_REDIRECT_URI
        if PUBLIC_URL:
            return PUBLIC_URL + "/auth/callback"
        if self._from_proxy():
            host = (self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or "").strip()
        else:
            host = (self.headers.get("Host") or "").strip()
        if len(host) > 255 or not re.fullmatch(r"[A-Za-z0-9.-]+(?::[0-9]{1,5})?", host):
            host = "localhost"
        proto = "https" if self.secure_cookie() else "http"
        return f"{proto}://{host}/auth/callback"

    def stream_events(self):
        if self.command == "HEAD":
            self.send(b"", "text/event-stream", 200, {"Cache-Control": "no-store"})
            return
        if not sse_slots.acquire(blocking=False):
            self.send(b"busy", "text/plain", 503, {"Retry-After": "5", "Cache-Control": "no-store"})
            return
        try:
            self.close_connection = True
            try:
                self.connection.settimeout(None)
            except OSError:
                pass
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Accel-Buffering", "no")
            self.security_headers()
            self.end_headers()
            started = last_ping = time.time()
            last_ts = None
            while time.time() - started < SSE_SECONDS:
                ts = fights_cache.get("ts", 0)
                if ts != last_ts:
                    last_ts = ts
                    self.wfile.write(f"data: {json.dumps({'ts': ts})}\n\n".encode())
                    self.wfile.flush()
                if time.time() - last_ping >= 15:
                    last_ping = time.time()
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
                time.sleep(1.0)
            self.wfile.write(b"event: end\ndata: {}\n\n")
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            sse_slots.release()

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        global fights_cache
        u = urlparse(self.path)
        path = u.path
        qs = parse_qs(u.query)
        now = time.time()
        metrics_counts["requests"] += 1
        allowed, retry = rate_allow(client_ip(self.client_address[0] if self.client_address else "", self.headers), now)
        if not allowed:
            metrics_counts["rate_limited"] += 1
            self.send(b"too many requests", "text/plain", 429,
                      {"Retry-After": str(max(1, int(retry) + 1)), "Cache-Control": "no-store"})
            return
        ok = now - status["last_ok"] < 120
        PROTECTED = {"/api/fights", "/api/status", "/api/news", "/api/system-kills",
                     "/api/stats", "/api/map", "/api/stream"}
        if path in PROTECTED:
            sess = self.current_session() or {}
            if not sess:
                self.send(b'{"error":"login required"}', "application/json", 401,
                          {"Cache-Control": "no-store"})
                return
            if not sess.get("full"):
                self.send(b'{"error":"full access required"}', "application/json", 403,
                          {"Cache-Control": "no-store"})
                return
        if path in ("/", "/wormhole", "/wormhole/") or re.fullmatch(r"/r/[A-Za-z0-9_-]{6,32}/?", path):
            with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "index.html"), "rb") as fh:
                self.send(fh.read(), "text/html", 200, {"Cache-Control": "no-cache"})
            return
        if path in ("/app.css", "/app.js", "/manifest.json", "/sw.js", "/icon.svg"):
            name = path[1:]
            ctype = "image/svg+xml" if name.endswith(".svg") else "application/json" if name.endswith(".json") else "application/javascript" if name.endswith(".js") else "text/css"
            self.send_static(os.path.join(os.path.dirname(os.path.abspath(__file__)), name), ctype)
            return
        if path == "/favicon.ico":
            self.send(b"", "image/x-icon", 204)
            return
        if path in ("/fonts/roboto-condensed-700-cyr.woff2", "/fonts/roboto-condensed-700-lat.woff2"):
            name = path.rsplit("/", 1)[-1]
            with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts", name), "rb") as fh:
                self.send(fh.read(), "font/woff2", 200, {"Cache-Control": "public, max-age=31536000, immutable"})
            return
        if path == "/api/stream":
            self.stream_events()
            return
        if path == "/api/fights":
            c = fights_cache
            if not c["raw"] or now - c["ts"] > 20:
                c = build_fights(now)
                fights_cache = c
            headers = {"Cache-Control": "no-store", "Vary": "Accept-Encoding"}
            body = c["raw"]
            if "gzip" in (self.headers.get("Accept-Encoding") or "").lower():
                body, headers["Content-Encoding"] = c["gz"], "gzip"
            self.send(body, "application/json", 200, headers)
            return
        if path == "/api/status":
            payload = eve_status()
            self.send(json.dumps(payload, ensure_ascii=False).encode(), "application/json", 200,
                      {"Cache-Control": "public, max-age=30"})
            return
        if path == "/api/news":
            cat = qs.get("category", [NEWS_DEFAULT])[0]
            if cat not in NEWS_FEEDS:
                cat = NEWS_DEFAULT
            payload = {"items": eve_news(cat), "category": cat, "categories": news_categories()}
            self.send(json.dumps(payload, ensure_ascii=False).encode(), "application/json", 200,
                      {"Cache-Control": "public, max-age=300"})
            return
        if path == "/api/system-kills":
            raw_sid = qs.get("system", [""])[0]
            sid = int(raw_sid) if raw_sid.isdigit() else 0
            if not valid_id(sid):
                self.send(b'{"items":[]}', "application/json", 400, {"Cache-Control": "no-store"})
                return
            payload = {"system": sid, "items": system_kills(sid)}
            self.send(json.dumps(payload, ensure_ascii=False).encode(), "application/json", 200,
                      {"Cache-Control": "public, max-age=15"})
            return
        if path == "/api/stats":
            region = qs.get("region", [""])[0][:80]
            ally = qs.get("ally", [""])[0][:60]
            raw_hours = qs.get("hours", [""])[0]
            try:
                hours = int(raw_hours) if raw_hours else STATS_HOURS
            except Exception:
                hours = STATS_HOURS
            if hours not in STATS_PERIODS:
                hours = STATS_HOURS
            payload = loss_stats(region=region, ally=ally, hours=hours)
            self.send(json.dumps(payload, ensure_ascii=False).encode(), "application/json", 200,
                      {"Cache-Control": "public, max-age=20"})
            return
        if path == "/api/map":
            raw, packed = map_raw, map_gz
            if raw is None or packed is None:
                self.send(b"loading", "text/plain", 503)
                return
            headers = {"Cache-Control": "public, max-age=3600", "Vary": "Accept-Encoding"}
            body = raw
            if "gzip" in (self.headers.get("Accept-Encoding") or "").lower():
                body, headers["Content-Encoding"] = packed, "gzip"
            self.send(body, "application/json", 200, headers)
            return
        if path == "/healthz":
            ready = bool(status.get("map"))
            payload = {**status, "ok": ready, "feed_ok": ok, "sso": SSO_ENABLED,
                       "systems": len(systems) if ready else 0}
            self.send(json.dumps(payload).encode(), "application/json", 200 if ready else 503, {"Cache-Control": "no-store"})
            return
        if path == "/api/meta":
            raw = json.dumps(meta_payload(), ensure_ascii=False).encode()
            etag = '"' + hashlib.md5(raw).hexdigest()[:20] + '"'
            headers = {"Cache-Control": "public, max-age=300", "ETag": etag}
            if self.headers.get("If-None-Match") == etag:
                self.send_response(304)
                for k, v in headers.items():
                    self.send_header(k, v)
                self.security_headers()
                self.end_headers()
                return
            self.send(raw, "application/json", 200, headers)
            return
        if path == "/api/help":
            self.send(json.dumps({"version": APP_VERSION, "endpoints": meta_payload()["endpoints"]}).encode(), "application/json", 200)
            return
        if path == "/api/reports":
            sess = self.current_session() or {}
            if not sess:
                self.send(b'{"error":"login required"}', "application/json", 401, {"Cache-Control": "no-store"})
                return
            if not sess.get("full"):
                self.send(b'{"error":"full access required"}', "application/json", 403, {"Cache-Control": "no-store"})
                return
            payload = {"reports": list_reports(), "max": REPORT_MAX, "ttl_days": REPORT_TTL // 86400}
            self.send(json.dumps(payload, ensure_ascii=False).encode(), "application/json", 200,
                      {"Cache-Control": "no-store"})
            return
        if re.fullmatch(r"/api/reports/[A-Za-z0-9_-]{6,32}", path):
            key = path.rsplit("/", 1)[-1]
            shared = get_shared_report(key)
            if shared is not None:
                pub = {"created": shared.get("created"), "system_id": shared.get("system_id"),
                       "kind": shared.get("kind"), "event": shared.get("event"), "shared": True,
                       "updated": shared.get("updated"), "live": bool(shared.get("live")),
                       "manual": shared.get("manual")}
                self.send(json.dumps({"report": pub}, ensure_ascii=False).encode(), "application/json", 200,
                          {"Cache-Control": "no-store"})
                return
            sess = self.current_session() or {}
            if not sess:
                self.send(b'{"error":"login required"}', "application/json", 401, {"Cache-Control": "no-store"})
                return
            if not sess.get("full"):
                self.send(b'{"error":"full access required"}', "application/json", 403, {"Cache-Control": "no-store"})
                return
            rec = get_report(key)
            if not rec:
                self.send(b'{"error":"report not found"}', "application/json", 404, {"Cache-Control": "no-store"})
                return
            self.send(json.dumps({"report": rec, "shared": bool(rec.get("share"))}, ensure_ascii=False).encode(),
                      "application/json", 200, {"Cache-Control": "no-store"})
            return
        if path == "/api/health":
            payload = health_detail()
            payload["sso"] = SSO_ENABLED
            self.send(json.dumps(payload).encode(), "application/json", 200 if ok else 503, {"Cache-Control": "no-store"})
            return
        if path == "/metrics":
            sess = self.current_session() or {}
            if not (self._direct_local() or sess.get("full")):
                self.send(b"forbidden", "text/plain", 403, {"Cache-Control": "no-store"})
                return
            self.send(prometheus_metrics().encode(), "text/plain; version=0.0.4", 200, {"Cache-Control": "no-store"})
            return
        if path == "/api/me":
            body = {"sso": SSO_ENABLED}
            tok = self.cookie_token()
            with lock:
                sess = sessions.get(tok) if tok else None
            if sess:
                sess_lock = sess.setdefault("lock", threading.Lock())
                with sess_lock:
                    info = session_user(sess)
                if info:
                    body.update(info)
                else:
                    with lock:
                        sessions.pop(tok, None)
                    body["logged_in"] = False
            else:
                body["logged_in"] = False
            self.send(json.dumps(body).encode(), "application/json", 200, {"Cache-Control": "no-store"})
            return
        if path == "/auth/login":
            if not SSO_ENABLED:
                self.send(b"SSO disabled", "text/plain", 404)
                return
            audit("auth.login_started", ip=client_ip(self.client_address[0] if self.client_address else "", self.headers))
            state = secrets.token_urlsafe(24)
            ret = safe_return(qs.get("return", ["/"])[0])
            redirect_uri = self.callback_url()
            with lock:
                for s, v in list(auth_states.items()):
                    if v[0] < now:
                        auth_states.pop(s, None)
                while len(auth_states) >= MAX_AUTH_STATES:
                    auth_states.pop(next(iter(auth_states)))
                auth_states[state] = (now + 600, redirect_uri, ret)
            auth_url, _ = sso_endpoints()
            query = urlencode({"response_type": "code", "client_id": EVE_CLIENT_ID,
                               "redirect_uri": redirect_uri, "scope": SSO_SCOPES,
                               "state": state})
            self.redirect(auth_url + "?" + query,
                          {"Set-Cookie": f"zames_oauth={state}; {self.cookie_attrs(600, '/auth')}"})
            return
        if path == "/auth/callback":
            if not SSO_ENABLED:
                self.send(b"SSO disabled", "text/plain", 404)
                return
            state = qs.get("state", [""])[0]
            code = qs.get("code", [""])[0]
            with lock:
                st = auth_states.pop(state, None)
            clear_state = f"zames_oauth=; {self.cookie_attrs(0, '/auth')}"
            saved_state = self.cookie("zames_oauth")
            if (not st or st[0] < now or not code or not saved_state or not state
                    or not secrets.compare_digest(saved_state, state)):
                audit("auth.login_failed", reason="state", ip=client_ip(self.client_address[0] if self.client_address else "", self.headers))
                self.redirect("/?login=error", {"Set-Cookie": clear_state})
                return
            try:
                tok = sso_token({"grant_type": "authorization_code", "code": code,
                                 "redirect_uri": st[1]})
                old_sid = self.cookie_token()
                if old_sid:
                    with lock:
                        sessions.pop(old_sid, None)
                sid = new_session(tok)
                if not sid:
                    raise ValueError("no character")
            except Exception as e:
                audit("auth.login_failed", reason=type(e).__name__, ip=client_ip(self.client_address[0] if self.client_address else "", self.headers))
                self.redirect("/?login=error", {"Set-Cookie": clear_state})
                return
            base, _, frag = st[2].partition("#")
            base += ("&" if "?" in base else "?") + "login=ok"
            audit("auth.login", character_id=sessions.get(sid, {}).get("character_id"),
                  ip=client_ip(self.client_address[0] if self.client_address else "", self.headers))
            self.redirect(base + ("#" + frag if frag else ""),
                          {"Set-Cookie": [f"zames_session={sid}; {self.cookie_attrs(2592000)}",
                                          clear_state]})
            return
        if path == "/auth/logout":
            self.send(b"method not allowed", "text/plain", 405, {"Allow": "POST"})
            return
        self.send(b"not found", "text/plain", 404)

    def do_POST(self):
        path = urlparse(self.path).path
        now = time.time()
        metrics_counts["requests"] += 1
        ip = client_ip(self.client_address[0] if self.client_address else "", self.headers)
        allowed, retry = rate_allow(ip, now)
        if not allowed:
            metrics_counts["rate_limited"] += 1
            self.send(b"too many requests", "text/plain", 429,
                      {"Retry-After": str(max(1, int(retry) + 1)), "Cache-Control": "no-store"})
            return
        try:
            body_len = int(self.headers.get("Content-Length", "0") or 0)
        except ValueError:
            body_len = 0
        max_body = MAX_REPORT_BODY if path == "/api/reports" else MAX_BODY
        if body_len < 0 or body_len > max_body:
            self.close_connection = True
            self.send(b'{"error":"payload too large"}', "application/json", 413,
                      {"Cache-Control": "no-store", "Connection": "close"})
            return
        if path == "/api/reports":
            tok = self.cookie_token()
            with lock:
                sess = sessions.get(tok) if tok else None
            if not sess:
                self.send(b'{"error":"login required"}', "application/json", 401, {"Cache-Control": "no-store"})
                return
            if not sess.get("full"):
                self.send(b'{"error":"full access required"}', "application/json", 403, {"Cache-Control": "no-store"})
                return
            supplied = self.headers.get("X-CSRF-Token") or ""
            expected = sess.get("csrf", "")
            if not supplied or not expected or not secrets.compare_digest(supplied, expected):
                audit("reports.csrf_failed", ip=ip)
                self.send(b'{"error":"csrf token mismatch"}', "application/json", 403, {"Cache-Control": "no-store"})
                return
            raw = self.rfile.read(body_len) if body_len > 0 else b""
            try:
                data = json.loads(raw.decode("utf-8") or "{}")
            except Exception:
                self.send(b'{"error":"invalid json"}', "application/json", 400, {"Cache-Control": "no-store"})
                return
            if not isinstance(data, dict):
                self.send(b'{"error":"invalid payload"}', "application/json", 400, {"Cache-Control": "no-store"})
                return
            event = data.get("event") if isinstance(data.get("event"), dict) else data
            kind = str(data.get("kind") or "f")[:1]
            manual = None
            if isinstance(event, dict) and isinstance(event.get("start"), str) and isinstance(event.get("end"), str):
                query = dict(event)
                event, err = build_manual_report(query, allow_empty=True)
                if err:
                    self.send(json.dumps({"error": err}, ensure_ascii=False).encode(), "application/json", 400,
                              {"Cache-Control": "no-store"})
                    return
                kind = "f"
                manual = {"system_id": event["system_id"], "start": event["start"], "end": event["end"],
                          "title": event.get("title") or "Battle report", "notes": event.get("notes") or ""}
            rid = save_report(event, kind, manual=manual)
            if not rid:
                self.send(b'{"error":"invalid report"}', "application/json", 400, {"Cache-Control": "no-store"})
                return
            base = PUBLIC_URL or ""
            self.send(json.dumps({"id": rid, "url": f"{base}/r/{rid}", "expires_in": REPORT_TTL}).encode(),
                      "application/json", 201, {"Cache-Control": "no-store"})
            return
        share_match = re.fullmatch(r"/api/reports/([A-Za-z0-9_-]{6,32})/share", path)
        if share_match:
            tok = self.cookie_token()
            with lock:
                sess = sessions.get(tok) if tok else None
            if not sess:
                self.send(b'{"error":"login required"}', "application/json", 401, {"Cache-Control": "no-store"})
                return
            if not sess.get("full"):
                self.send(b'{"error":"full access required"}', "application/json", 403, {"Cache-Control": "no-store"})
                return
            supplied = self.headers.get("X-CSRF-Token") or ""
            expected = sess.get("csrf", "")
            if not supplied or not expected or not secrets.compare_digest(supplied, expected):
                audit("reports.csrf_failed", ip=ip)
                self.send(b'{"error":"csrf token mismatch"}', "application/json", 403, {"Cache-Control": "no-store"})
                return
            raw = self.rfile.read(body_len) if body_len > 0 else b""
            try:
                data = json.loads(raw.decode("utf-8") or "{}")
            except Exception:
                data = {}
            shared = bool(data.get("shared", True)) if isinstance(data, dict) else True
            token = set_report_shared(share_match.group(1), shared)
            if token is None:
                self.send(b'{"error":"report not found"}', "application/json", 404, {"Cache-Control": "no-store"})
                return
            base = PUBLIC_URL or ""
            url = f"{base}/r/{token}" if token else ""
            self.send(json.dumps({"shared": bool(token), "url": url}).encode(), "application/json", 200,
                      {"Cache-Control": "no-store"})
            return
        update_match = re.fullmatch(r"/api/reports/([A-Za-z0-9_-]{6,32})/update", path)
        if update_match:
            tok = self.cookie_token()
            with lock:
                sess = sessions.get(tok) if tok else None
            if not sess:
                self.send(b'{"error":"login required"}', "application/json", 401, {"Cache-Control": "no-store"})
                return
            if not sess.get("full"):
                self.send(b'{"error":"full access required"}', "application/json", 403, {"Cache-Control": "no-store"})
                return
            supplied = self.headers.get("X-CSRF-Token") or ""
            expected = sess.get("csrf", "")
            if not supplied or not expected or not secrets.compare_digest(supplied, expected):
                audit("reports.csrf_failed", ip=ip)
                self.send(b'{"error":"csrf token mismatch"}', "application/json", 403, {"Cache-Control": "no-store"})
                return
            raw = self.rfile.read(body_len) if body_len > 0 else b""
            try:
                data = json.loads(raw.decode("utf-8") or "{}")
            except Exception:
                self.send(b'{"error":"invalid json"}', "application/json", 400, {"Cache-Control": "no-store"})
                return
            rec, err = update_report(update_match.group(1), data)
            if err:
                self.send(json.dumps({"error": err}, ensure_ascii=False).encode(), "application/json",
                          400 if err not in ("Отчёт не найден",) else 404, {"Cache-Control": "no-store"})
                return
            self.send(json.dumps({"ok": True, "report": rec, "shared": bool(rec.get("share"))},
                                 ensure_ascii=False).encode(), "application/json", 200,
                      {"Cache-Control": "no-store"})
            return
        if path == "/auth/darksides":
            tok = self.cookie_token()
            with lock:
                sess = sessions.get(tok) if tok else None
            if not sess:
                self.send(b'{"error":"login required"}', "application/json", 401,
                          {"Cache-Control": "no-store"})
                return
            dkey = f"{sess.get('character_id')}:{ip}"
            wait = darkside_retry_after(dkey, now)
            if wait:
                audit("auth.darksides_locked", character_id=sess.get("character_id"), ip=ip)
                self.send(json.dumps({"error": "слишком много попыток, повторите позже"}).encode(),
                          "application/json", 429,
                          {"Retry-After": str(wait), "Cache-Control": "no-store"})
                return
            sess_lock = sess.setdefault("lock", threading.Lock())
            with sess_lock:
                supplied_csrf = self.headers.get("X-CSRF-Token") or ""
                expected_csrf = sess.get("csrf", "")
                if not supplied_csrf or not expected_csrf or not secrets.compare_digest(supplied_csrf, expected_csrf):
                    audit("auth.csrf_failed", ip=ip)
                    self.send(b'{"error":"csrf token mismatch"}', "application/json", 403,
                              {"Cache-Control": "no-store"})
                    return
                length = int(self.headers.get("Content-Length", "0") or 0)
                if length < 0 or length > MAX_BODY:
                    self.send(b'{"error":"payload too large"}', "application/json", 413,
                              {"Cache-Control": "no-store"})
                    return
                raw = self.rfile.read(length) if length > 0 else b""
                password = ""
                try:
                    data = json.loads(raw.decode("utf-8") or "{}")
                    password = str(data.get("password", ""))
                except Exception:
                    try:
                        qs = parse_qs(raw.decode("utf-8"))
                        password = (qs.get("password", [""])[0] or "")
                    except Exception:
                        password = ""
                if not DARKSIDE_PASSWORD:
                    self.send(b'{"error":"darkside password not configured"}', "application/json", 503,
                              {"Cache-Control": "no-store"})
                    return
                if not secrets.compare_digest(password.encode("utf-8"), DARKSIDE_PASSWORD.encode("utf-8")):
                    darkside_fail(dkey, now)
                    audit("auth.darksides_failed", character_id=sess.get("character_id"), ip=ip)
                    self.send(b'{"error":"invalid password"}', "application/json", 401,
                              {"Cache-Control": "no-store"})
                    return
                darkside_reset(dkey)
                sess["full"] = True
                grant_full_access(sess.get("character_id"))
                audit("auth.darksides_ok", character_id=sess.get("character_id"), ip=ip)
                self.send(json.dumps({"ok": True, "full_access": True}).encode(), "application/json", 200,
                          {"Cache-Control": "no-store"})
                return
        if path != "/auth/logout":
            self.send(b"not found", "text/plain", 404)
            return
        tok = self.cookie_token()
        with lock:
            sess = sessions.get(tok) if tok else None
        if not sess:
            self.send(b"not logged in", "text/plain", 401)
            return
        supplied = self.headers.get("X-CSRF-Token") or ""
        expected = sess.get("csrf", "")
        if not supplied or not expected or not secrets.compare_digest(supplied, expected):
            audit("auth.csrf_failed", ip=ip)
            self.send(b"csrf token mismatch", "text/plain", 403)
            return
        with lock:
            sessions.pop(tok, None)
        audit("auth.logout", character_id=sess.get("character_id"), ip=ip)
        self.send(b"", "text/plain", 204, {"Set-Cookie": f"zames_session=; {self.cookie_attrs(0)}"})

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    if "--version" in sys.argv:
        print(APP_VERSION)
        sys.exit(0)
    if "--restore-state" in sys.argv:
        ok = load_state()
        print("state restored" if ok else "state restore failed")
        sys.exit(0 if ok else 1)
    load_stats_history()
    load_state()
    load_full_access()
    targets = [load_map, load_ship_roles, follow, analyze, market_loop]
    if DOTLAN_ENABLED:
        targets.append(enrich_loop)
    if ALERT_WEBHOOK_URL:
        targets.append(alert_loop)
    for target in targets:
        threading.Thread(target=target, daemon=True).start()
    srv = BoundedThreadingHTTPServer((HOST, PORT), Web)
    stop = threading.Event()

    def shutdown_handler(signum, frame):
        stop.set()

    signal.signal(signal.SIGTERM, shutdown_handler)
    signal.signal(signal.SIGINT, shutdown_handler)
    log_json("info", "server.start", host=HOST, port=PORT, sso=SSO_ENABLED,
             dotlan=DOTLAN_ENABLED, state_file=STATE_FILE,
             contact="set" if CONTACT != "no-contact" else "MISSING")
    if CONTACT == "no-contact":
        log_json("warn", "feed.contact_missing",
                 detail="CONTACT is not set; zKillboard R2Z2 may rate-limit or block this instance")
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        while not stop.wait(1):
            pass
    finally:
        srv.shutdown()
        save_state()
        save_stats_history()
        srv.server_close()
