"""Замес: веб-страница о крупных боях в EVE Online. Только stdlib."""
import base64, gzip, json, math, os, re, secrets, threading, time, urllib.error, urllib.request
from collections import Counter
from datetime import datetime, timezone
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlencode, urljoin, urlparse, parse_qs

FEED = "https://r2z2.zkillboard.com/ephemeral"
ESI = "https://esi.evetech.net"
CONTACT = os.getenv("CONTACT", "no-contact").strip() or "no-contact"
UA = "zames/0.2 (" + CONTACT + ")"
SDE = "https://sde.evetech.net/tranquility/latest/"
WINDOW = int(os.getenv("FIGHT_WINDOW", 15 * 60))
KEEP = int(os.getenv("KEEP", 6 * 60 * 60))
BACKFILL = int(os.getenv("BACKFILL", 600))
MIN_KILLS = int(os.getenv("MIN_KILLS", 10))
MIN_PILOTS = int(os.getenv("MIN_PILOTS", 20))
GANG_MIN = int(os.getenv("GANG_MIN", 3))
GANG_MAX = int(os.getenv("GANG_MAX", 40))
HEAT_KEEP = int(os.getenv("HEAT_KEEP", 30 * 60))
HEAT_PERIODS = (15, 30, 60, 180, 360)
KEEP = max(KEEP, max(HEAT_PERIODS) * 60)
EXCLUDE = {int(x) for x in os.getenv("EXCLUDE_ALLIANCES", "99004804").split(",") if x.strip().isdigit()}
HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", 8080))
MAX_SESSIONS = int(os.getenv("MAX_SESSIONS", 500))
MAX_AUTH_STATES = 1000

EVE_CLIENT_ID = os.getenv("EVE_CLIENT_ID", "").strip()
EVE_CLIENT_SECRET = os.getenv("EVE_CLIENT_SECRET", "").strip()
EVE_REDIRECT_URI = os.getenv("EVE_REDIRECT_URI", "").strip()
PUBLIC_URL = os.getenv("PUBLIC_URL", "").strip().rstrip("/")
SSO_ENABLED = bool(EVE_CLIENT_ID and EVE_CLIENT_SECRET)
SSO_SCOPES = "esi-location.read_location.v1 esi-location.read_ship_type.v1"
SSO_FALLBACK = ("https://login.eveonline.com/v2/oauth/authorize",
                "https://login.eveonline.com/v2/oauth/token")
sso_meta = {"urls": None, "ts": 0}
sessions, auth_states = {}, {}
types_cache = {}
blob_salt = secrets.token_hex(8)

map_gz = None
map_raw = None
lock = threading.RLock()
recent = {}
active, ended = {}, []
systems, names = {}, {}
status = {"last_ok": 0, "seq": 0, "map": False}
fights_cache = {"ts": 0, "raw": b"", "gz": b""}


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
        people = [victim] + attackers
        k = {"id": kid, "system": sid, "ts": ts, "isk": isk,
             "victim": victim.get("character_id") if valid_id(victim.get("character_id")) else None,
             "vship": vship,
             "aships": dict(Counter(p.get("ship_type_id") for p in attackers if valid_id(p.get("ship_type_id")))),
             "pilots": {p["character_id"] for p in people if valid_id(p.get("character_id"))},
             "attackers": {p["character_id"] for p in attackers if valid_id(p.get("character_id"))},
             "alliances": {p["alliance_id"] for p in people if valid_id(p.get("alliance_id"))}}
        if excluded(k):
            return None
        return k
    except Exception:
        return None


def add(k):
    with lock:
        recent.setdefault(k["system"], {})[k["id"]] = k
        if k["system"] in active:
            active[k["system"]]["kills"][k["id"]] = k


def evaluate(now=None):
    now = time.time() if now is None else now
    with lock:
        for sid in set(recent) | set(active):
            keep = {i: k for i, k in recent.get(sid, {}).items() if now - k["ts"] <= KEEP}
            if keep:
                recent[sid] = keep
            else:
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


def resolve():
    aids, tids = set(), set()
    with lock:
        kills = [k for f in list(active.values()) + list(ended) for k in f["kills"].values()]
        kills += [k for w in recent.values() for k in w.values()]
        for k in kills:
            aids |= k["alliances"]
            if k.get("vship"):
                tids.add(k["vship"])
            tids.update((k.get("aships") or {}).keys())
        aids -= names.keys()
        tids -= names.keys()
    for ids in (aids, tids):
        if not ids:
            continue
        try:
            got = http(f"{ESI}/universe/names/", json.dumps(sorted(ids)[:1000]).encode())
            with lock:
                for n in got:
                    names[n["id"]] = n["name"]
        except Exception as e:
            print("ESI:", e, flush=True)


def ships(kills):
    lost, used = Counter(), Counter()
    for k in kills:
        if k.get("vship"):
            lost[k["vship"]] += 1
        used.update(k.get("aships") or {})
    pack = lambda c, n: [{"id": t, "name": names.get(t, str(t)), "n": c} for t, c in c.most_common(n)]
    return {"lost": pack(lost, 8), "used": pack(used, 10)}


def view(f):
    now, kills = f.get("ended", time.time()), list(f["kills"].values())
    bars = [0] * 15
    for k in kills:
        age = int((now - k["ts"]) // 60)
        if 0 <= age < 15:
            bars[14 - age] += 1
    top = Counter(a for k in kills for a in k["alliances"]).most_common(4)
    s = systems.get(f["system"], {})
    return {"system_id": f["system"], "name": s.get("name", str(f["system"])),
            "sec": s.get("sec"), "region": s.get("region", ""), "kills": len(kills),
            "pilots": len(set().union(*(k["pilots"] for k in kills))),
            "isk": sum(k["isk"] for k in kills), "bars": bars,
            "minutes": int((now - min(k["ts"] for k in kills)) // 60),
            "trend": sum(bars[10:]) - sum(bars[5:10]),
            "alliances": [{"id": a, "name": names.get(a, "…")} for a, _ in top],
            "ships": ships(kills), "ended": f.get("ended")}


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
        trail = []
        for k in kills:
            if not trail or trail[-1] != k["system"]:
                trail.append(k["system"])
        top = Counter(a for k in kills for a in k["alliances"]).most_common(3)
        out.append({"system_id": trail[-1], "trail": trail, "kills": len(kills),
                    "pilots": len(g["p"]), "isk": sum(k["isk"] for k in kills),
                    "ago": int((now - kills[-1]["ts"]) // 60),
                    "ships": ships(kills),
                    "alliances": [{"id": a, "name": names.get(a, "…")} for a, _ in top]})
    return sorted(out, key=lambda g: (g["ago"], -g["kills"]))[:30]


def heat_by(now=None):
    now = time.time() if now is None else now
    periods = sorted(set(HEAT_PERIODS) | {max(1, HEAT_KEEP // 60)})
    out = {str(m): [] for m in periods}
    with lock:
        items = [(s, [now - k["ts"] for k in w.values()]) for s, w in recent.items() if w]
    for s, ages in items:
        if not ages:
            continue
        newest = min(ages)
        for m in periods:
            span = m * 60
            if newest > span:
                continue
            n = sum(1 for a in ages if a <= span)
            if n:
                out[str(m)].append([s, n, int(newest // 60)])
    return out


def build_fights(now=None):
    now = time.time() if now is None else now
    ok = now - status["last_ok"] < 120
    with lock:
        heat_all = heat_by(now)
        hw = max(1, HEAT_KEEP // 60)
        data = {"feed_ok": ok, "rule": [MIN_KILLS, MIN_PILOTS], "window": WINDOW // 60,
                "gang_rule": [GANG_MIN, GANG_MAX], "gang_window": hw,
                "exclude": sorted(EXCLUDE),
                "active": sorted(map(view, active.values()), key=lambda f: -f["kills"]),
                "ended": [view(f) for f in ended], "gangs": gangs(now),
                "heat": heat_all.get(str(hw), []), "heat_by": heat_all,
                "heat_window": hw, "heat_periods": sorted(heat_all, key=int),
                "names": {s: systems[s] for s in set(recent) | set(active) if s in systems}}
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
                if sid < 31000000:
                    p = y.get("position2D") or {"x": y["position"]["x"], "y": y["position"]["z"]}
                    rows.append([sid, p["x"], p["y"], round(info["sec"], 2), info["name"], info["region"]])
            gates = set()
            for y in table("mapStargates"):
                a, b = y["solarSystemID"], y["destination"]["solarSystemID"]
                if a != b:
                    gates.add((min(a, b), max(a, b)))
            payload = json.dumps({"systems": rows, "gates": sorted(gates)}).encode()
            with lock:
                systems.update(local)
                map_gz = gzip.compress(payload)
                map_raw = payload
            status["map"] = True
            print("SDE loaded:", len(rows), "systems,", len(gates), "gates", flush=True)
        except Exception as e:
            print("SDE:", e, flush=True)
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
        print("SSO metadata:", e, flush=True)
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
    basic = base64.urlsafe_b64encode(f"{EVE_CLIENT_ID}:{EVE_CLIENT_SECRET}".encode()).decode()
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
                         "access_token": tok["access_token"],
                         "refresh_token": tok.get("refresh_token", ""),
                         "expires_at": time.time() + int(tok.get("expires_in", 1199)),
                         "loc": None, "loc_ts": 0, "ship": None, "ship_ts": 0}
    return sid


def refresh_session(sess):
    data = {"grant_type": "refresh_token", "refresh_token": sess["refresh_token"]}
    try:
        tok = sso_token(data)
    except Exception as e:
        print("SSO refresh:", type(e).__name__, flush=True)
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
    with urllib.request.urlopen(req, timeout=15) as r:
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
            print("ESI location:", type(e).__name__, flush=True)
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
            "system_id": sysid, "system_name": s.get("name"),
            "sec": s.get("sec"), "region": s.get("region"),
            "station_id": loc.get("station_id"), "structure_id": loc.get("structure_id"),
            "ship": sess.get("ship"), "updated_at": sess.get("loc_ts")}


def follow():
    seq, idle = None, time.time()
    while True:
        try:
            if seq is None:
                seq = http(f"{FEED}/sequence.json")["sequence"] - (0 if status["seq"] else BACKFILL)
            msg = http(f"{FEED}/{seq}.json")
            status.update(last_ok=time.time(), seq=seq)
            seq, idle = seq + 1, time.time()
            k = parse(msg)
            if k:
                add(k)
            time.sleep(0.15)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                status["last_ok"] = time.time()
                if time.time() - idle > 900:
                    seq, idle = None, time.time()
                time.sleep(6)
            else:
                print("feed HTTP", e.code, flush=True)
                wait = 600 if e.code in (403, 429) else 30
                ra = e.headers.get("Retry-After") if e.headers else None
                if e.code in (403, 429) and ra and ra.isdigit():
                    wait = max(wait, int(ra))
                time.sleep(wait)
        except Exception as e:
            print("feed:", e, flush=True)
            time.sleep(30)


def analyze():
    global fights_cache
    while True:
        try:
            evaluate()
            resolve()
            fights_cache = build_fights()
        except Exception as e:
            print("analyze:", e, flush=True)
        time.sleep(10)


class Web(BaseHTTPRequestHandler):
    server_version = "zames"
    timeout = 30

    def version_string(self):
        return "zames"

    def send(self, body, ctype, code=200, headers=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def redirect(self, loc, headers=None):
        self.send_response(302)
        self.send_header("Location", loc)
        self.send_header("Content-Length", "0")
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

    def secure_cookie(self):
        return (self.headers.get("X-Forwarded-Proto", "").lower() == "https"
                or PUBLIC_URL.startswith("https://"))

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
        host = (self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or "").strip()
        if len(host) > 255 or not re.fullmatch(r"[A-Za-z0-9.-]+(?::[0-9]{1,5})?", host):
            host = "localhost"
        proto = "https" if self.secure_cookie() else "http"
        return f"{proto}://{host}/auth/callback"

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        global fights_cache
        u = urlparse(self.path)
        path = u.path
        qs = parse_qs(u.query)
        now = time.time()
        ok = now - status["last_ok"] < 120
        if path == "/":
            with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "index.html"), "rb") as fh:
                self.send(fh.read(), "text/html", 200, {"Cache-Control": "no-cache"})
            return
        if path == "/favicon.ico":
            self.send(b"", "image/x-icon", 204)
            return
        if path in ("/fonts/roboto-condensed-700-cyr.woff2", "/fonts/roboto-condensed-700-lat.woff2"):
            name = path.rsplit("/", 1)[-1]
            with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts", name), "rb") as fh:
                self.send(fh.read(), "font/woff2", 200, {"Cache-Control": "public, max-age=31536000, immutable"})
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
            payload = {**status, "feed_ok": ok, "sso": SSO_ENABLED,
                       "systems": len(systems) if status["map"] else 0}
            self.send(json.dumps(payload).encode(), "application/json", 200 if ok else 503)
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
            if (not st or st[0] < now or not code or not saved_state
                    or not secrets.compare_digest(saved_state, state)):
                self.redirect("/?login=error", {"Set-Cookie": clear_state})
                return
            try:
                tok = sso_token({"grant_type": "authorization_code", "code": code,
                                 "redirect_uri": st[1]})
                sid = new_session(tok)
                if not sid:
                    raise ValueError("no character")
            except Exception as e:
                print("SSO callback:", type(e).__name__, flush=True)
                self.redirect("/?login=error", {"Set-Cookie": clear_state})
                return
            base, _, frag = st[2].partition("#")
            base += ("&" if "?" in base else "?") + "login=ok"
            self.redirect(base + ("#" + frag if frag else ""),
                          {"Set-Cookie": [f"zames_session={sid}; {self.cookie_attrs(2592000)}",
                                          clear_state]})
            return
        if path == "/auth/logout":
            tok = self.cookie_token()
            if tok:
                with lock:
                    sessions.pop(tok, None)
            self.redirect("/", {"Set-Cookie": f"zames_session=; {self.cookie_attrs(0)}"})
            return
        self.send(b"not found", "text/plain", 404)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    for target in (load_map, follow, analyze):
        threading.Thread(target=target, daemon=True).start()
    srv = ThreadingHTTPServer((HOST, PORT), Web)
    print(f"listening on {HOST}:{PORT}, sso={'on' if SSO_ENABLED else 'off'}", flush=True)
    srv.serve_forever()
