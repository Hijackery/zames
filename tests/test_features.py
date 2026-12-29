import gzip, http.client, json, os, sys, tempfile, threading, time, unittest
from collections import Counter
from unittest import mock
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app


def full_kill(kid, victim_ally, victim_ship, attackers, isk=1000, system=1, ts=None,
              v_corp=None, att_corps=None):
    att_ships, used = {}, Counter()
    for aid, ships in attackers.items():
        c = Counter(ships)
        att_ships[aid] = dict(c)
        used.update(c)
    al = {a for a in attackers if a}
    if victim_ally:
        al.add(victim_ally)
    return {"id": kid, "system": system, "ts": ts or 1_800_000_000.0, "isk": isk,
            "victim": None, "vship": victim_ship, "v_ally": victim_ally,
            "v_corp": v_corp, "aships": dict(used), "att_allyships": att_ships,
            "att_allycorps": att_corps or {},
            "attacker_alliances": {a for a in attackers if a},
            "pilots": set(), "attackers": set(), "alliances": al}


class Base(unittest.TestCase):
    def setUp(self):
        self._save = (app.recent, app.active, app.ended, app.systems, app.names,
                      app.co_attack, app.hostility, app.STATE_FILE,
                      app.rate_buckets, app.RATE_LIMIT_PER_MIN, app.RATE_BURST)
        app.recent, app.active, app.ended = {}, {}, []
        app.systems = {1: {"name": "S1", "sec": 0.9, "region": "R"}}
        app.names = {1: "Alpha", 2: "Bravo", 3: "Charlie", 10: "ShipA", 11: "ShipB", 12: "ShipC"}
        app.co_attack.clear()
        app.hostility.clear()

    def tearDown(self):
        (app.recent, app.active, app.ended, app.systems, app.names,
         app.co_attack, app.hostility, app.STATE_FILE,
         app.rate_buckets, app.RATE_LIMIT_PER_MIN, app.RATE_BURST) = self._save


class BattleSidesTests(Base):
    def test_parse_tracks_attacker_ally_corporation_ships(self):
        msg = {"killmail_id": 55, "zkb": {"totalValue": 12345, "npc": False},
               "esi": {"killmail_time": "2026-12-26T00:00:00Z", "solar_system_id": 30000142,
                       "victim": {"character_id": 9, "ship_type_id": 670, "alliance_id": 10,
                                  "corporation_id": 500},
                       "attackers": [
                           {"character_id": 7, "ship_type_id": 111, "alliance_id": 20, "corporation_id": 600},
                           {"character_id": 8, "ship_type_id": 111, "alliance_id": 20, "corporation_id": 601},
                           {"character_id": 6, "ship_type_id": 222, "alliance_id": 30, "corporation_id": 602}]}}
        msg["esi"]["killmail_time"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        k = app.parse(msg, now=time.time())
        self.assertEqual(k["v_ally"], 10)
        self.assertEqual(k["v_corp"], 500)
        self.assertEqual(k["attacker_alliances"], {20, 30})
        self.assertEqual(k["att_allyships"][20], {111: 2})
        self.assertEqual(k["att_allyships"][30], {222: 1})
        self.assertEqual(k["att_allycorps"][20], {600, 601})
        self.assertEqual(k["att_allycorps"][30], {602})

    def test_resolve_requests_corporation_names_too(self):
        k = full_kill(1, 1, 10, {2: [11]}, v_corp=500, att_corps={2: {600}})
        app.active = {1: {"system": 1, "kills": {1: k}}}
        app.names.clear()
        seen = []

        def fake_http(url, data=None, headers=None, timeout=15, limit=2_000_000):
            ids = json.loads(data.decode()) if isinstance(data, bytes) else []
            seen.extend(ids)
            return [{"id": i, "name": "Name" + str(i)} for i in ids]

        with mock.patch.object(app, "http", side_effect=fake_http):
            app.resolve()
        self.assertIn(500, seen)
        self.assertIn(600, seen)
        self.assertEqual(app.names[500], "Name500")
        self.assertEqual(app.names[600], "Name600")

    def test_two_sided_report_has_fleet_and_losses_per_side(self):
        kills = [
            full_kill(1, 1, 10, {2: [11, 11]}),
            full_kill(2, 1, 10, {2: [11], 3: [12]}),
            full_kill(3, 2, 11, {1: [10]}),
        ]
        for k in kills:
            app.note_affinity(k)
        sides = app.battle_sides(kills)
        self.assertEqual(len(sides), 2)
        by_name = {s["name"]: s for s in sides}
        alpha = by_name["Alpha"]
        bravo = by_name["Bravo + Charlie"]
        self.assertEqual(alpha["kills_lost"], 2)
        self.assertEqual(alpha["lost_total"], 2)
        self.assertEqual(alpha["used_total"], 1)
        self.assertEqual(bravo["kills_lost"], 1)
        self.assertEqual(bravo["used_total"], 4)
        self.assertEqual(bravo["ships_used"][0]["id"], 11)

    def test_three_independent_sides(self):
        kills = [
            full_kill(1, 1, 10, {2: [11]}),
            full_kill(2, 2, 11, {3: [12]}),
            full_kill(3, 3, 12, {1: [10]}),
        ]
        sides = app.battle_sides(kills)
        self.assertEqual(len(sides), 3)
        self.assertEqual({s["kills_lost"] for s in sides}, {1})
        self.assertEqual({s["name"] for s in sides}, {"Alpha", "Bravo", "Charlie"})

    def test_battle_sides_uses_current_fight_evidence_not_global_affinity(self):
        kills = [full_kill(1, 1, 10, {2: [11]}, v_corp=500, att_corps={2: {600}})]
        app.co_attack[(1, 2)] = 999
        app.hostility[(1, 2)] = 0
        sides = app.battle_sides(kills)
        self.assertEqual({s["name"] for s in sides}, {"Alpha", "Bravo"})
        self.assertTrue(all(s["estimated"] for s in sides))
        alpha = next(s for s in sides if s["name"] == "Alpha")
        self.assertEqual(alpha["corps"], [{"id": 500, "name": "500"}])
        bravo = next(s for s in sides if s["name"] == "Bravo")
        self.assertEqual(bravo["corps"], [{"id": 600, "name": "600"}])

    def test_battle_sides_groups_victims_with_common_attacker_and_keeps_corps(self):
        kills = [
            full_kill(1, 1, 10, {2: [11]}, v_corp=500, att_corps={2: {600}}),
            full_kill(2, 3, 12, {2: [11]}, v_corp=501, att_corps={2: {601}}),
        ]
        sides = app.battle_sides(kills)
        self.assertEqual(len(sides), 2)
        by_name = {s["name"]: s for s in sides}
        self.assertIn("Alpha + Charlie", by_name)
        self.assertEqual(by_name["Alpha + Charlie"]["kills_lost"], 2)
        self.assertEqual({c["id"] for c in by_name["Alpha + Charlie"]["corps"]}, {500, 501})
        self.assertEqual({c["id"] for c in by_name["Bravo"]["corps"]}, {600, 601})
        self.assertTrue(all(s["estimated"] for s in sides))

    def test_dark_flag_and_heat_dark_count(self):
        kills = [full_kill(1, 1, 10, {2: [11]}), full_kill(2, 2, 11, {99004804: [12]})]
        view = app.view({"system": 1, "ended": 1_800_000_100.0,
                         "kills": {k["id"]: k for k in kills}})
        self.assertTrue(view["dark"])
        self.assertIn("battle_sides", view["ships"])
        app.recent = {1: {k["id"]: k for k in kills}}
        heat = app.heat_by(1_800_000_100.0)["30"]
        self.assertEqual(heat[0][1], 2)
        self.assertEqual(heat[0][3], 1)


class PersistenceTests(Base):
    def test_roundtrip_state_and_affinity(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        with app.lock:
            old_file = app.STATE_FILE
            app.STATE_FILE = os.path.join(tmp.name, "state.json.gz")
        self.addCleanup(lambda: setattr(app, "STATE_FILE", old_file))
        k = full_kill(1, 1, 10, {2: [11], 3: [12]})
        app.recent = {1: {1: k}}
        app.ended = [{"system": 1, "kills": {1: k}, "ended": 1_800_000_100.0}]
        app.names = {1: "Alpha", 2: "Bravo"}
        app.status["seq"] = 4242
        self.assertTrue(app.save_state())
        self.assertEqual(oct(os.stat(app.STATE_FILE).st_mode & 0o777), "0o600")
        app.recent, app.ended, app.names = {}, [], {}
        app.co_attack.clear()
        app.status["seq"] = 0
        self.assertTrue(app.load_state())
        self.assertIn(1, app.recent)
        k2 = app.recent[1][1]
        self.assertEqual(k2["attacker_alliances"], {2, 3})
        self.assertEqual(k2["att_allyships"][2], {11: 1})
        self.assertEqual(app.names[1], "Alpha")
        self.assertEqual(app.status["seq"], 4242)
        self.assertEqual(app.co_attack[(2, 3)], 1)

    def test_corrupt_state_is_ignored(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        app.STATE_FILE = os.path.join(tmp.name, "state.json.gz")
        with open(app.STATE_FILE, "wb") as f:
            f.write(b"not gzip")
        self.assertFalse(app.load_state())
        self.assertEqual(app.recent, {})

    def test_incremental_journal_and_reload(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        app.STATE_FILE = os.path.join(tmp.name, "state.json.gz")
        k1 = full_kill(1, 1, 10, {2: [11]})
        k2 = full_kill(2, 1, 10, {2: [11]})
        app.recent = {1: {1: k1}}
        app.names = {1: "Alpha"}
        app.status["seq"] = 10
        self.assertTrue(app.save_state())
        snapshot = Path(app.STATE_FILE).read_bytes()
        self.assertFalse(os.path.exists(app.STATE_FILE + ".journal"))
        app.recent[1][2] = k2
        app.names[1] = "Alpha2"
        app.status["seq"] = 20
        self.assertTrue(app.save_state())
        self.assertTrue(os.path.exists(app.STATE_FILE + ".journal"))
        self.assertEqual(Path(app.STATE_FILE).read_bytes(), snapshot)
        app.recent, app.names = {}, {}
        app.status["seq"] = 0
        self.assertTrue(app.load_state())
        self.assertEqual(set(app.recent[1]), {1, 2})
        self.assertEqual(app.names[1], "Alpha2")
        self.assertEqual(app.status["seq"], 20)

    def test_checksum_and_backup_fallback(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        old_every = app.STATE_COMPACT_EVERY
        app.STATE_COMPACT_EVERY = 2
        self.addCleanup(lambda: setattr(app, "STATE_COMPACT_EVERY", old_every))
        app.STATE_FILE = os.path.join(tmp.name, "state.json.gz")
        k = full_kill(1, 1, 10, {2: [11]})
        app.recent = {1: {1: k}}
        app.names = {1: "Alpha"}
        app.status["seq"] = 10
        self.assertTrue(app.save_state())
        self.assertTrue(os.path.exists(app.STATE_FILE + ".sha256"))
        app.names = {1: "Alpha2"}
        app.status["seq"] = 20
        self.assertTrue(app.save_state())
        self.assertTrue(os.path.exists(app.STATE_FILE + ".journal"))
        app.names = {1: "Alpha3"}
        app.status["seq"] = 30
        self.assertTrue(app.save_state())
        self.assertTrue(os.path.exists(app.STATE_FILE + ".bak"))
        self.assertFalse(os.path.exists(app.STATE_FILE + ".journal"))
        app.recent, app.names = {}, {}
        app.status["seq"] = 0
        with open(app.STATE_FILE, "wb") as f:
            f.write(b"corrupted")
        self.assertTrue(app.load_state())
        self.assertEqual(app.names[1], "Alpha")
        self.assertEqual(app.status["seq"], 10)

    def test_state_payload_bounds_recent_systems_and_kills(self):
        old_systems, old_kills, old_per = app.MAX_STATE_SYSTEMS, app.MAX_STATE_KILLS, app.MAX_KILLS_PER_SYSTEM
        app.MAX_STATE_SYSTEMS, app.MAX_STATE_KILLS, app.MAX_KILLS_PER_SYSTEM = 1, 2, 2
        self.addCleanup(lambda: (setattr(app, "MAX_STATE_SYSTEMS", old_systems),
                                 setattr(app, "MAX_STATE_KILLS", old_kills),
                                 setattr(app, "MAX_KILLS_PER_SYSTEM", old_per)))
        older = full_kill(1, 1, 10, {2: [11]}, system=1, ts=1000)
        newer = full_kill(2, 1, 10, {2: [11]}, system=2, ts=2000)
        app.recent = {1: {1: older}, 2: {2: newer}}
        payload = app.state_payload()
        self.assertIn("2", payload["recent"])
        self.assertNotIn("1", payload["recent"])
        self.assertEqual(len(payload["recent"]["2"]), 1)
        self.assertEqual(payload["limits"]["systems"], 1)


class SecurityTests(Base):
    def test_rate_limit_and_proxy_ip(self):
        app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 60, 2
        app.rate_buckets.clear()
        self.assertTrue(app.rate_allow("1.2.3.4", 100)[0])
        self.assertTrue(app.rate_allow("1.2.3.4", 100)[0])
        ok, retry = app.rate_allow("1.2.3.4", 100)
        self.assertFalse(ok)
        self.assertGreater(retry, 0)
        self.assertTrue(app.rate_allow("1.2.3.4", 102)[0])
        self.assertEqual(app.client_ip("127.0.0.1", {"X-Real-IP": "8.8.8.8"}), "8.8.8.8")
        self.assertEqual(app.client_ip("9.9.9.9", {"X-Real-IP": "8.8.8.8"}), "9.9.9.9")
        self.assertEqual(app.client_ip("127.0.0.1", {"X-Real-IP": "bad"}), "127.0.0.1")

    def test_web_headers_and_rate_limit_response(self):
        app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 60, 1
        app.rate_buckets.clear()
        srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close()))
        port = srv.server_address[1]
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        c.request("GET", "/")
        r = c.getresponse(); body = r.read()
        self.assertEqual(r.status, 200)
        self.assertIn("Content-Security-Policy", dict(r.getheaders()))
        self.assertEqual(r.getheader("X-Frame-Options"), "DENY")
        c.request("GET", "/api/me")
        r2 = c.getresponse(); r2.read()
        self.assertEqual(r2.status, 429)
        self.assertTrue(r2.getheader("Retry-After"))
        c.close()


class AllianceProfileTests(Base):
    def test_dotlan_parsers(self):
        ov = app.parse_dotlan_overview(
            '<a href="/alliance/DarkSide.">DarkSide.</a>'
            '<table><tr><td><b>Name</b></td><td>DarkSide.</td></tr>'
            '<tr><td><b>Ticker</b></td><td>.-D-.</td></tr>'
            '<tr><td><b>Founded</b></td><td>2014-10-01</td></tr>'
            '<tr><td><b>Members</b></td><td>510</td></tr>'
            '<tr><td><b>Corporations</b></td><td>21</td></tr></table>')
        self.assertEqual(ov["name"], "DarkSide.")
        self.assertEqual(ov["members"], 510)
        self.assertEqual(ov["corporation_count"], 21)
        self.assertEqual(ov["path"], "/alliance/DarkSide.")
        wars_html = (
            '<table class="tablelist hoverlist"><tr><th>War</th></tr>'
            '<tr class="tlr0"><td><span class="small">2026-08-27</span></td>'
            '<td><a href="/corp/123">Agg Corp</a></td><td><a href="/alliance/456">Def Ally</a></td>'
            '<td><a href="/war/762467">War</a></td></tr>'
            '<tr class="tlr1"><td><span class="small">2026-08-11</span></td>'
            '<td><a href="/alliance/456">Def Ally</a></td><td><a href="/alliance/789">Other</a></td>'
            '<td><a href="/war/762142">War</a></td></tr></table>')
        wars = app.parse_dotlan_wars(wars_html, 1)
        self.assertEqual(len(wars), 1)
        self.assertEqual(wars[0]["id"], 762467)
        self.assertEqual(wars[0]["date"], "2026-08-27")
        self.assertEqual(wars[0]["aggressor"], {"kind": "corp", "name": "Agg Corp"})
        self.assertEqual(wars[0]["defender"], {"kind": "alliance", "name": "Def Ally"})

    def test_alliance_profile_uses_esi_and_dotlan(self):
        def fake_http(url, data=None, headers=None, timeout=15, limit=2_000_000):
            if url.endswith("/alliances/123/"):
                return {"name": "Alliance", "ticker": "ALL", "date_founded": "2020-01-02T00:00:00Z"}
            if url.endswith("/alliances/123/corporations/"):
                return [500]
            if url.endswith("/universe/names/"):
                return [{"id": 500, "name": "Corp One"}]
            raise AssertionError(url)

        ov = ('<a href="/alliance/Alliance">A</a><table><tr><td><b>Members</b></td><td>10</td></tr></table>')
        wars = ('<table class="tablelist hoverlist"><tr class="tlr0"><td>'
                '<span class="small">2026-01-02</span></td><td><a href="/corp/1">C</a></td>'
                '<td><a href="/alliance/123">A</a></td><td><a href="/war/9">W</a></td></tr></table>')
        with mock.patch.object(app, "http", side_effect=fake_http), \
                mock.patch.object(app, "DOTLAN_ENABLED", True), \
                mock.patch.object(app, "fetch_text", side_effect=[(ov, "u1"), (wars, "u2")]):
            p = app.alliance_profile(123)
        self.assertEqual(p["name"], "Alliance")
        self.assertEqual(p["corporations"], [{"id": 500, "name": "Corp One"}])
        self.assertEqual(p["dotlan"]["members"], 10)
        self.assertEqual(p["wars"][0]["id"], 9)
        self.assertEqual(p["source"], "ESI+Dotlan")
        self.assertIn("/alliance/Alliance/wars", p["wars_url"])


class ObservabilityTests(Base):
    def test_health_detail_and_metrics(self):
        k = full_kill(1, 1, 10, {2: [11]})
        app.recent = {1: {1: k}}
        app.active = {1: {"system": 1, "kills": {1: k}}}
        app.status["last_ok"] = time.time()
        app.names = {1: "S1"}
        d = app.health_detail()
        self.assertTrue(d["ok"])
        self.assertEqual(d["recent_kills"], 1)
        self.assertEqual(d["active_fights"], 1)
        self.assertIn("uptime_seconds", d)
        m = app.prometheus_metrics()
        self.assertIn("zames_recent_kills 1", m)
        self.assertIn("zames_feed_ok 1", m)
        self.assertIn("zames_requests_total", m)

    def test_metrics_and_health_endpoints(self):
        app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 600, 100
        app.rate_buckets.clear()
        app.status["last_ok"] = time.time()
        srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close()))
        c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
        c.request("GET", "/metrics")
        r = c.getresponse(); body = r.read().decode()
        self.assertEqual(r.status, 200)
        self.assertIn("zames_feed_ok 1", body)
        c.request("GET", "/api/health")
        r2 = c.getresponse(); payload = json.loads(r2.read())
        self.assertEqual(r2.status, 200)
        self.assertTrue(payload["ok"])
        self.assertIn("recent_systems", payload)
        c.close()


class CsrfAuditTests(Base):
    def test_logout_requires_post_and_csrf_token(self):
        app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 600, 100
        app.rate_buckets.clear()
        app.sessions.clear()
        app.sessions["tok123"] = {"character_id": 7, "name": "Pilot", "csrf": "csrf-secret",
                                  "lock": threading.Lock()}
        self.addCleanup(app.sessions.clear)
        srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close()))
        c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
        c.request("GET", "/auth/logout")
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 405)
        c.request("POST", "/auth/logout", headers={"Cookie": "zames_session=tok123"})
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 403)
        c.request("POST", "/auth/logout",
                  headers={"Cookie": "zames_session=tok123", "X-CSRF-Token": "wrong"})
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 403)
        c.request("POST", "/auth/logout",
                  headers={"Cookie": "zames_session=tok123", "X-CSRF-Token": "csrf-secret"})
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 204)
        self.assertIn("zames_session=;", r.getheader("Set-Cookie"))
        self.assertNotIn("tok123", app.sessions)
        c.close()
        self.assertGreaterEqual(app.metrics_counts["audit_events"], 2)


class StaticUiContractTests(unittest.TestCase):
    def test_ui_has_dark_side_toggle_battle_sides_and_map_popup(self):
        root = Path(__file__).resolve().parent.parent
        html = (root / "index.html").read_text(encoding="utf-8")
        js = (root / "app.js").read_text(encoding="utf-8")
        css = (root / "app.css").read_text(encoding="utf-8")
        for needle in ('id="fDark"', "99004804", 'href="app.css"', 'src="app.js"',
                       "DarkSide", "mapTableWrap", 'tabindex="-1"'):
            self.assertIn(needle, html)
        for needle in ("function battleReport", "function mapPopContent",
                       "q.set('nd','1')", "battle_sides", "history.replaceState",
                       "data-br-tab", "Корпорации", "renderMapTable",
                       "alliance_profiles", "br-est", "logoutBtn",
                       "X-CSRF-Token", "setReportTab"):
            self.assertIn(needle, js)
        self.assertIn(".sr-only", css)
        self.assertIn(".br-tabs", css)
        self.assertEqual(js.count("function battleReport"), 1)
        self.assertEqual(js.count("function load()"), 1)
        index_all = html + "\n" + js + "\n" + css
        self.assertNotIn('style="', index_all)
        self.assertNotIn("'unsafe-inline'", (root / "app.py").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
