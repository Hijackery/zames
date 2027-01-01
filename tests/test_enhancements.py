import http.client
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import app  # noqa: E402


class EnhancementEndpointTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.old = (app.REPORTS_FILE, app.reports_cache, app.RATE_LIMIT_PER_MIN,
                    app.RATE_BURST, app.sessions)
        app.REPORTS_FILE = os.path.join(self.tmp.name, "reports.json")
        app.reports_cache = None
        app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 6000, 1000
        app.rate_buckets.clear()

    def tearDown(self):
        (app.REPORTS_FILE, app.reports_cache, app.RATE_LIMIT_PER_MIN,
         app.RATE_BURST, app.sessions) = self.old
        app.rate_buckets.clear()

    def _server(self):
        srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close()))
        return http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)

    def test_meta_is_public_and_versioned(self):
        c = self._server()
        c.request("GET", "/api/meta")
        r = c.getresponse()
        body = json.loads(r.read())
        self.assertEqual(r.status, 200)
        self.assertEqual(body["version"], app.APP_VERSION)
        self.assertIn("changelog", body)
        self.assertIn(168, body["stats_periods"])
        self.assertIn("reports", " ".join(body["endpoints"]))
        c.close()

    def test_report_roundtrip_auth_sanitize_and_shell(self):
        app.sessions.clear()
        app.sessions["tok"] = {"character_id": 1, "name": "P", "csrf": "c",
                               "lock": threading.Lock(), "full": True}
        c = self._server()
        event = {"system_id": 30000142, "name": "Jita", "kills": 4,
                 "note": "<script>alert(1)</script>", "ships": {"lost": []}}
        c.request("POST", "/api/reports", body=json.dumps({"event": event, "kind": "f"}),
                  headers={"Cookie": "zames_session=tok", "X-CSRF-Token": "c",
                           "Content-Type": "application/json"})
        r = c.getresponse()
        made = json.loads(r.read())
        self.assertEqual(r.status, 201)
        rid = made["id"]
        self.assertEqual(made["url"], "/r/" + rid)
        c.request("GET", "/api/reports/" + rid)
        r = c.getresponse()
        r.read()
        self.assertEqual(r.status, 401)
        c.request("GET", "/api/reports/" + rid, headers={"Cookie": "zames_session=tok"})
        r = c.getresponse()
        saved = json.loads(r.read())["report"]
        self.assertEqual(r.status, 200)
        self.assertNotIn("<script>", saved["event"]["note"])
        self.assertEqual(saved["event"]["system_id"], 30000142)
        c.request("GET", "/r/" + rid)
        r = c.getresponse()
        html = r.read().decode("utf-8")
        self.assertEqual(r.status, 200)
        self.assertIn('id="settingsModal"', html)
        c.close()

    def test_report_requires_csrf_and_full_access(self):
        app.sessions.clear()
        app.sessions["tok"] = {"character_id": 1, "name": "P", "csrf": "c",
                               "lock": threading.Lock(), "full": True}
        c = self._server()
        body = json.dumps({"event": {"system_id": 30000142}})
        c.request("POST", "/api/reports", body=body,
                  headers={"Cookie": "zames_session=tok", "Content-Type": "application/json"})
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 403)
        app.sessions["tok"]["full"] = False
        c.request("POST", "/api/reports", body=body,
                  headers={"Cookie": "zames_session=tok", "X-CSRF-Token": "c",
                           "Content-Type": "application/json"})
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 403)
        c.close()

    def test_report_rejects_oversized_body_before_save(self):
        app.sessions.clear()
        app.sessions["tok"] = {"character_id": 1, "name": "P", "csrf": "c",
                               "lock": threading.Lock(), "full": True}
        c = self._server()
        payload = json.dumps({"event": {"system_id": 30000142, "blob": "x" * 2048}})
        with mock.patch.object(app, "MAX_REPORT_BODY", 1024):
            c.request("POST", "/api/reports", body=payload,
                      headers={"Cookie": "zames_session=tok", "X-CSRF-Token": "c",
                               "Content-Type": "application/json"})
            r = c.getresponse()
            body = json.loads(r.read())
        self.assertEqual(r.status, 413)
        self.assertEqual(body["error"], "payload too large")
        self.assertFalse(app.reports_cache)
        self.assertFalse(os.path.exists(app.REPORTS_FILE))
        c.close()

    def test_custom_report_update_persists_title_and_notes(self):
        rid = app.save_report({"system_id": 30000142, "name": "Jita"}, kind="c")
        rec, err = app.update_report(rid, {"title": "Updated", "notes": "Details"})
        self.assertIsNone(err)
        self.assertEqual(rec["event"]["title"], "Updated")
        self.assertEqual(rec["event"]["notes"], "Details")
        with open(app.REPORTS_FILE, "r", encoding="utf-8") as f:
            saved = json.load(f)
        self.assertEqual(saved["reports"][rid]["event"]["title"], "Updated")

    def test_report_write_does_not_hold_global_or_reports_lock(self):
        entered = threading.Event()
        release = threading.Event()
        orig = app._write_atomic

        def blocking(path, data, mode=0o600):
            if path == app.REPORTS_FILE:
                entered.set()
                release.wait(2)
            return orig(path, data, mode)

        result = {}

        def worker():
            try:
                result["rid"] = app.save_report({"system_id": 30000142, "kills": 1})
            except Exception as e:
                result["err"] = e

        with mock.patch.object(app, "_write_atomic", side_effect=blocking):
            t = threading.Thread(target=worker, daemon=True)
            t.start()
            self.assertTrue(entered.wait(2))
            acquired = threading.Event()

            def probe():
                with app.lock:
                    with app.reports_lock:
                        acquired.set()

            p = threading.Thread(target=probe, daemon=True)
            p.start()
            self.assertTrue(acquired.wait(1))
            release.set()
            t.join(2)
            p.join(1)
        self.assertIsNone(result.get("err"))
        self.assertTrue(result.get("rid"))

    def test_report_share_link_public_but_revocable(self):
        app.sessions.clear()
        app.sessions["tok"] = {"character_id": 1, "name": "P", "csrf": "c",
                               "lock": threading.Lock(), "full": True}
        c = self._server()
        event = {"system_id": 30000142, "name": "Jita", "kills": 4}
        c.request("POST", "/api/reports", body=json.dumps({"event": event, "kind": "f"}),
                  headers={"Cookie": "zames_session=tok", "X-CSRF-Token": "c",
                           "Content-Type": "application/json"})
        r = c.getresponse()
        rid = json.loads(r.read())["id"]
        c.request("POST", "/api/reports/%s/share" % rid, body=json.dumps({"shared": True}),
                  headers={"Content-Type": "application/json"})
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 401)
        c.request("POST", "/api/reports/%s/share" % rid, body=json.dumps({"shared": True}),
                  headers={"Cookie": "zames_session=tok", "Content-Type": "application/json"})
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 403)
        c.request("POST", "/api/reports/%s/share" % rid, body=json.dumps({"shared": True}),
                  headers={"Cookie": "zames_session=tok", "X-CSRF-Token": "c",
                           "Content-Type": "application/json"})
        r = c.getresponse()
        made = json.loads(r.read())
        self.assertEqual(r.status, 200)
        self.assertTrue(made["shared"])
        token = made["url"].rsplit("/", 1)[-1]
        self.assertNotEqual(token, rid)
        self.assertGreaterEqual(len(token), 16)
        c.request("GET", "/api/reports/" + token)
        r = c.getresponse()
        body = json.loads(r.read())
        self.assertEqual(r.status, 200)
        self.assertEqual(r.getheader("Cache-Control"), "no-store")
        self.assertEqual(body["report"]["event"]["system_id"], 30000142)
        self.assertNotIn("id", body["report"])
        c.request("GET", "/api/reports/" + rid)
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 401)
        c.request("GET", "/api/fights")
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 401)
        c.request("GET", "/r/" + token)
        r = c.getresponse()
        html = r.read().decode("utf-8")
        self.assertEqual(r.status, 200)
        self.assertIn('id="brStage"', html)
        c.request("POST", "/api/reports/%s/share" % rid, body=json.dumps({"shared": False}),
                  headers={"Cookie": "zames_session=tok", "X-CSRF-Token": "c",
                           "Content-Type": "application/json"})
        r = c.getresponse()
        made = json.loads(r.read())
        self.assertEqual(r.status, 200)
        self.assertFalse(made["shared"])
        c.request("GET", "/api/reports/" + token)
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 401)
        c.close()


class HealthReadinessTests(unittest.TestCase):
    def setUp(self):
        self.old = (app.RATE_LIMIT_PER_MIN, app.RATE_BURST, app.status.copy())
        app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 6000, 1000
        app.rate_buckets.clear()
        self.srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self._stop)

    def _stop(self):
        self.srv.shutdown(); self.srv.server_close()
        (app.RATE_LIMIT_PER_MIN, app.RATE_BURST, st) = self.old
        app.status.clear(); app.status.update(st)
        app.rate_buckets.clear()

    def _get(self, path):
        c = http.client.HTTPConnection("127.0.0.1", self.srv.server_address[1], timeout=5)
        c.request("GET", path)
        r = c.getresponse(); body = r.read(); c.close()
        return r.status, body

    def test_healthz_is_alive_when_map_ready_even_if_feed_rate_limited(self):
        app.status.update(last_ok=0, seq=0, map=True)
        code, body = self._get("/healthz")
        payload = json.loads(body)
        self.assertEqual(code, 200)
        self.assertTrue(payload["ok"])
        self.assertTrue(payload["map"])
        self.assertFalse(payload["feed_ok"])
        app.status["map"] = False
        code, body = self._get("/healthz")
        self.assertEqual(code, 503)
        self.assertFalse(json.loads(body)["ok"])


class EnhancementLogicTests(unittest.TestCase):
    def test_loss_stats_extended_periods_and_filters(self):
        now = (int(time.time() // 3600) * 3600) + 1800
        hour = int(now // 3600)
        old = (dict(app.stats_hourly), dict(app.systems), dict(app.names))
        try:
            app.stats_hourly.clear()
            app.stats_hourly.update({
                str(hour - 1): {"10": {"n": 3, "a": {"7": 2, "8": 1}}},
                str(hour - 30): {"11": {"n": 5, "a": {"8": 5}}},
            })
            app.systems.update({10: {"name": "Jita", "region": "R1", "sec": 0.9},
                                11: {"name": "Amarr", "region": "R2", "sec": 1.0}})
            app.names.update({7: "Alpha", 8: "Bravo"})
            day = app.loss_stats(now=now, hours=24)
            self.assertEqual(day["hours"], 24)
            self.assertEqual(len(day["counts"]), 24)
            self.assertEqual(day["total"], 3)
            week = app.loss_stats(now=now, hours=168)
            self.assertEqual(week["total"], 8)
            self.assertEqual(week["top"][0]["system_id"], 11)
            filtered = app.loss_stats(now=now, hours=168, ally="alpha")
            self.assertEqual(filtered["total"], 2)
            regional = app.loss_stats(now=now, hours=168, region="R2")
            self.assertEqual(regional["total"], 5)
        finally:
            app.stats_hourly.clear(); app.stats_hourly.update(old[0])
            app.systems.clear(); app.systems.update(old[1])
            app.names.clear(); app.names.update(old[2])

    def test_merge_recent_hourly_refreshes_stale_bucket(self):
        now = time.time()
        hour = str(int(now // 3600))
        old_stats = json.loads(json.dumps(app.stats_hourly))
        old_recent = app.recent
        old_dirty = app.stats_dirty.is_set()
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        old_file = app.STATS_FILE
        try:
            app.stats_hourly.clear()
            app.stats_hourly.update({hour: {"10": {"n": 1, "a": {"7": 1}}}})
            app.recent = {
                10: {
                    1: {"ts": now, "system": 10, "alliances": {7}},
                    2: {"ts": now, "system": 10, "alliances": {7}},
                }
            }
            app.stats_dirty.clear()
            app._merge_recent_hourly()
            self.assertEqual(app.stats_hourly[hour]["10"]["n"], 2)
            self.assertEqual(app.stats_hourly[hour]["10"]["a"]["7"], 2)
            self.assertTrue(app.stats_dirty.is_set())
            app.STATS_FILE = os.path.join(tmp.name, "stats_history.json")
            self.assertTrue(app.save_stats_history())
            self.assertFalse(app.stats_dirty.is_set())
            with open(app.STATS_FILE, "r", encoding="utf-8") as f:
                payload = json.load(f)
            self.assertEqual(payload["hours"][hour]["10"]["n"], 2)
        finally:
            app.stats_hourly.clear(); app.stats_hourly.update(old_stats)
            app.recent = old_recent
            app.STATS_FILE = old_file
            if old_dirty:
                app.stats_dirty.set()
            else:
                app.stats_dirty.clear()

    def test_analyze_saves_dirty_stats_history(self):
        old_dirty = app.stats_dirty.is_set()
        old_state_dirty = app.state_dirty.is_set()
        old_cache = app.fights_cache
        saved = []
        try:
            app.stats_dirty.set()
            app.state_dirty.clear()
            with mock.patch.object(app, "evaluate"), \
                    mock.patch.object(app, "resolve"), \
                    mock.patch.object(app, "build_fights", return_value={"ts": 0, "raw": b"", "gz": b""}), \
                    mock.patch.object(app, "save_stats_history", side_effect=lambda: saved.append(1) or True), \
                    mock.patch.object(app.time, "sleep", side_effect=SystemExit):
                with self.assertRaises(SystemExit):
                    app.analyze()
            self.assertEqual(saved, [1])
        finally:
            app.fights_cache = old_cache
            if old_dirty:
                app.stats_dirty.set()
            else:
                app.stats_dirty.clear()
            if old_state_dirty:
                app.state_dirty.set()
            else:
                app.state_dirty.clear()

    def test_alert_webhook_deduplicates_new_fights(self):
        now = time.time()
        old = (app.active, app.systems, dict(app._alert_sent), app.ALERT_WEBHOOK_URL,
               app.ALERT_SYSTEMS)
        try:
            app.active.clear()
            app.systems.clear()
            app._alert_sent.clear()
            app.ALERT_WEBHOOK_URL = "https://example.invalid/hook"
            app.ALERT_SYSTEMS = set()
            app.systems[10] = {"name": "Jita", "region": "The Forge"}
            app.active[10] = {"kills": {1: {"pilots": {1, 2}, "isk": 123.0, "ts": now}}}
            sent = []
            with mock.patch.object(app, "_webhook_send", side_effect=lambda u, p: sent.append(p)):
                self.assertEqual(app.alert_new_fights(now), 1)
                self.assertEqual(app.alert_new_fights(now), 0)
            self.assertEqual(len(sent), 1)
            self.assertIn("Jita", sent[0]["text"])
            self.assertEqual(sent[0]["event"]["kills"], 1)
        finally:
            app.active.clear(); app.active.update(old[0])
            app.systems.clear(); app.systems.update(old[1])
            app._alert_sent.clear(); app._alert_sent.update(old[2])
            app.ALERT_WEBHOOK_URL = old[3]
            app.ALERT_SYSTEMS = old[4]

    def test_follow_retries_same_sequence_on_404(self):
        old_status = dict(app.status)
        self.addCleanup(lambda: (app.status.clear(), app.status.update(old_status)))
        app.status.update(last_ok=0, seq=1, map=True)
        calls = []
        def fake_http(url, *a, **kw):
            calls.append(url)
            if url.endswith("/sequence.json"):
                return {"sequence": 100}
            if url.endswith("/100.json"):
                if calls.count(url) == 1:
                    raise urllib.error.HTTPError(url, 404, "Not Found", {}, None)
                raise SystemExit(0)
            raise AssertionError(url)
        with mock.patch.object(app, "load_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "save_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "http", side_effect=fake_http), \
                mock.patch.object(app.time, "sleep", return_value=None):
            with self.assertRaises(SystemExit):
                app.follow()
        self.assertTrue(calls[-1].endswith("/100.json"))
        self.assertEqual(sum(1 for u in calls if u.endswith("/100.json")), 2)
        self.assertTrue(any(u.endswith("/sequence.json") for u in calls))

    def test_cli_version(self):
        r = subprocess.run([sys.executable, str(ROOT / "app.py"), "--version"],
                           capture_output=True, text=True, timeout=10)
        self.assertEqual(r.returncode, 0)
        self.assertEqual(r.stdout.strip(), app.APP_VERSION)

    def test_static_ui_contract_for_new_features(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "app.js").read_text(encoding="utf-8")
        css = (ROOT / "app.css").read_text(encoding="utf-8")
        for needle in ('id="settingsModal"', 'id="helpSearch"', 'id="statsPeriod"',
                       'id="minimap"', 'id="heatToggle"', 'id="labelsToggle"',
                       'id="newEvents"', 'id="feedMore"', 'class="skip-link"'):
            self.assertIn(needle, html)
        for needle in ("function loadMeta", "api/meta", "function saveReportLink",
                       "api/reports", "function loadSavedReport", "savedReportId",
                       "function drawMinimap", "function setSettings", "helpQuery",
                       "statsHours", "sseFails"):
            self.assertIn(needle, js)
        for needle in (".settings-row", ".help-search-row", ".stats-period",
                       ".skeleton-card", ".new-events", ".skip-link", "#minimap"):
            self.assertIn(needle, css)


if __name__ == "__main__":
    unittest.main()
