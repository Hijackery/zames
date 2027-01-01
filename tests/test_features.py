import gzip, http.client, json, os, sys, tempfile, threading, time, unittest
import urllib.error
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
                      app.co_attack, app.hostility, app.STATE_FILE, app.pilot_names,
                      app.rate_buckets, app.RATE_LIMIT_PER_MIN, app.RATE_BURST)
        app.recent, app.active, app.ended = {}, {}, []
        app.systems = {1: {"name": "S1", "sec": 0.9, "region": "R"}}
        app.names = {1: "Alpha", 2: "Bravo", 3: "Charlie", 10: "ShipA", 11: "ShipB", 12: "ShipC"}
        app.pilot_names.clear()
        app.co_attack.clear()
        app.hostility.clear()

    def tearDown(self):
        (app.recent, app.active, app.ended, app.systems, app.names,
         app.co_attack, app.hostility, app.STATE_FILE, app.pilot_names,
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

    def test_battle_sides_includes_pilot_rows(self):
        k = full_kill(1, 1, 10, {2: [11]}, v_corp=500)
        k["victim"] = 9
        app.pilot_names[9] = "Pilot Nine"
        sides = app.battle_sides([k])
        alpha = next(s for s in sides if s["name"] == "Alpha")
        self.assertEqual(len(alpha["pilots_lost"]), 1)
        self.assertEqual(alpha["pilots_lost"][0]["id"], 9)
        self.assertEqual(alpha["pilots_lost"][0]["name"], "Pilot Nine")
        self.assertEqual(alpha["pilots_lost"][0]["corp_id"], 500)
        self.assertEqual(alpha["pilots_lost"][0]["ship_id"], 10)
        # fallback to id when no resolved name
        k2 = full_kill(2, 2, 11, {3: [12]}, v_corp=600)
        k2["victim"] = 7
        with mock.patch.object(app, "esi_names", side_effect=Exception("no network")):
            sides2 = app.battle_sides([k2])
        bravo = next(s for s in sides2 if s["name"] == "Bravo")
        self.assertEqual(bravo["pilots_lost"][0]["name"], "7")

    def test_w2_fixtures_unique_pairs_destroyed_participants(self):
        k1 = full_kill(1, 1, 10, {2: [11]}, v_corp=500, att_corps={2: {600}})
        k1["victim"] = 9
        k1["att_pilots"] = {2: [{"id": 7, "corp": 600, "ship": 11}]}
        k1["isk"] = 100
        k2 = full_kill(2, 1, 10, {2: [11]}, v_corp=500, att_corps={2: {600}})
        k2["victim"] = 9
        k2["att_pilots"] = {2: [{"id": 7, "corp": 600, "ship": 11}]}
        k2["isk"] = 50
        # capsule on victim
        k2["vship"] = 670
        app.pilot_names[9] = "Pilot Nine"
        sides = app.battle_sides([k1, k2])
        alpha = next(s for s in sides if s["name"] == "Alpha")
        bravo = next(s for s in sides if s["name"] == "Bravo")
        # unique attacker pair counted once
        self.assertEqual(bravo["used_total"], 1)
        self.assertEqual(bravo["ships_used"][0]["n"], 1)
        # destroyed ISK attributed to attacker side
        self.assertEqual(bravo["isk_destroyed"], 150)
        # participants include lost + used
        self.assertEqual(alpha["ships_in_battle"], 2 + 0)
        # pilots list contains lost pilot
        self.assertTrue(any(p["id"] == 9 and p["lost"] for p in alpha["pilots"]))

    def test_battle_sides_counts_isk_once_for_merged_attacker_alliances(self):
        k = full_kill(1, 1, 10, {2: [11], 3: [12], 4: [13]}, isk=3000)
        k["victim"] = 9
        app.pilot_names[9] = "Victim Nine"
        app.names[4] = "Delta"
        sides = app.battle_sides([k])
        self.assertEqual(sum(s["isk_destroyed"] for s in sides), 3000)
        self.assertTrue(any(s["isk_destroyed"] == 3000 and s["name"].startswith("Bravo") for s in sides))

    def test_battle_sides_mixed_corp_and_alliance_victims(self):
        k1 = full_kill(1, 0, 10, {2: [11]}, v_corp=500)
        k2 = full_kill(2, 1, 11, {2: [12]}, v_corp=600)
        sides = app.battle_sides([k1, k2])
        self.assertTrue(len(sides) >= 2)

    def test_battle_sides_groups_unaligned_victims_by_corporation(self):
        k1 = full_kill(1, 0, 10, {2: [11]}, v_corp=500)
        k2 = full_kill(2, 0, 11, {3: [12]}, v_corp=600)
        sides = app.battle_sides([k1, k2])
        unaligned = [s for s in sides if s["name"] == "Без альянса"]
        self.assertEqual(len(unaligned), 2)

    def test_battle_sides_keeps_damage_and_damage_taken(self):
        k = full_kill(1, 1, 10, {2: [11]}, v_corp=500, att_corps={2: {600}})
        k["victim"] = 9
        k["victim_damage_taken"] = 2400
        k["att_pilots"] = {2: [{"id": 7, "corp": 600, "ship": 11, "damage": 900, "weapon": 100}]}
        app.pilot_names.update({9: "Victim Nine", 7: "Pilot Seven"})
        app.names.update({2: "Bravo", 500: "Victim Corp", 600: "Att Corp"})
        old_tn = dict(app.type_names)
        app.type_names[100] = "Blaster"
        self.addCleanup(lambda: (app.type_names.clear(), app.type_names.update(old_tn)))
        sides = app.battle_sides([k])
        alpha = next(s for s in sides if s["name"] == "Alpha")
        bravo = next(s for s in sides if s["name"] == "Bravo")
        self.assertEqual(alpha["pilots_lost"][0]["damage"], 0)
        self.assertEqual(alpha["pilots_lost"][0]["damage_taken"], 2400)
        self.assertEqual(bravo["pilots_attacked"][0]["damage"], 900)
        self.assertEqual(bravo["pilots_attacked"][0]["weapon_name"], "Blaster")
        merged = next(p for p in alpha["pilots"] if p["id"] == 9)
        self.assertEqual(merged["damage_taken"], 2400)
        self.assertTrue(merged["lost"])

    def test_battle_sides_merges_lost_pilot_dealt_damage(self):
        k = full_kill(1, 1, 10, {1: [11]}, v_corp=500)
        k["victim"] = 9
        k["att_pilots"] = {1: [{"id": 9, "corp": 500, "ship": 10, "damage": 700}]}
        app.pilot_names[9] = "Pilot Nine"
        sides = app.battle_sides([k])
        alpha = next(s for s in sides if s["name"] == "Alpha")
        self.assertEqual(len([p for p in alpha["pilots"] if p["id"] == 9]), 1)
        row = next(p for p in alpha["pilots"] if p["id"] == 9)
        self.assertEqual(row["damage"], 700)
        self.assertTrue(row["lost"])

    def test_battle_sides_lists_all_pilot_ships_without_duplicates(self):
        k1 = full_kill(1, 1, 10, {1: [11]}, isk=1000, v_corp=500, att_corps={1: {500}})
        k1["victim"] = 9
        k1["att_pilots"] = {1: [
            {"id": 9, "corp": 500, "ship": 10, "damage": 700},
            {"id": 9, "corp": 500, "ship": 11, "damage": 200},
            {"id": 7, "corp": 500, "ship": 11, "damage": 300},
        ]}
        k2 = full_kill(2, 1, 11, {1: [12]}, isk=2000, v_corp=501, att_corps={1: {501}})
        k2["victim"] = 8
        k2["att_pilots"] = {1: [
            {"id": 9, "corp": 501, "ship": 12, "damage": 400},
            {"id": 9, "corp": 501, "ship": 11, "damage": 100},
            {"id": 7, "corp": 501, "ship": 12, "damage": 250},
        ]}
        app.pilot_names.update({7: "Pilot Seven", 8: "Pilot Eight", 9: "Pilot Nine"})
        app.names.update({500: "Corp A", 501: "Corp B"})
        sides = app.battle_sides([k1, k2])
        alpha = next(s for s in sides if s["name"] == "Alpha")
        row9 = next(p for p in alpha["pilots"] if p["id"] == 9)
        self.assertTrue(row9["lost"])
        self.assertEqual(row9["ship_id"], 10)
        self.assertEqual([s["id"] for s in row9["ships"]], [10, 11, 12])
        self.assertEqual([s["name"] for s in row9["ships"]], ["ShipA", "ShipB", "ShipC"])
        self.assertEqual([s["lost"] for s in row9["ships"]], [True, False, False])
        self.assertEqual(row9["ships"][0]["isk"], 1000)
        self.assertEqual(row9["ships"][0]["kill_id"], 1)
        self.assertEqual(row9["ships"][1]["isk"], 0)
        self.assertIsNone(row9["ships"][1]["kill_id"])
        row7 = next(p for p in alpha["pilots"] if p["id"] == 7)
        self.assertFalse(row7["lost"])
        self.assertEqual([s["id"] for s in row7["ships"]], [11, 12])
        self.assertTrue(all(not s["lost"] for s in row7["ships"]))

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


class FeedTests(Base):
    def test_follow_keeps_sequence_on_404_and_uses_backoff(self):
        calls = []

        def fake_http(url, *args, **kwargs):
            calls.append(url)
            if url.endswith("/sequence.json"):
                return {"sequence": 100}
            if url.endswith("/100.json"):
                return {}
            raise urllib.error.HTTPError(url, 404, "Not Found", None, None)

        def fake_sleep(sec):
            if sec >= 6:
                raise SystemExit

        with mock.patch.object(app, "load_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "save_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "http", side_effect=fake_http), \
                mock.patch.object(app.time, "sleep", side_effect=fake_sleep):
            app.status["seq"] = 100
            t = threading.Thread(target=app.follow, daemon=True)
            t.start()
            t.join(timeout=2)
        self.assertFalse(t.is_alive())
        self.assertEqual(app.status["seq"], 100)
        self.assertEqual(calls.count(f"{app.FEED}/101.json"), 1)
        self.assertEqual(calls.count(f"{app.FEED}/sequence.json"), 1)

    def test_follow_starts_from_next_sequence_after_checkpoint(self):
        calls = []

        def fake_http(url, *args, **kwargs):
            calls.append(url)
            raise SystemExit

        with mock.patch.object(app, "load_feed_checkpoint", return_value=100), \
                mock.patch.object(app, "save_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "http", side_effect=fake_http):
            with self.assertRaises(SystemExit):
                app.follow()
        self.assertEqual(calls[0], f"{app.FEED}/101.json")
        self.assertNotIn(f"{app.FEED}/100.json", calls)

    def test_follow_retries_startup_sequence_fetch(self):
        old_status = dict(app.status)
        self.addCleanup(lambda: (app.status.clear(), app.status.update(old_status)))
        app.status.update(seq=100)
        calls = []
        seq_calls = 0

        def fake_http(url, *args, **kwargs):
            nonlocal seq_calls
            calls.append(url)
            if url.endswith("/sequence.json"):
                seq_calls += 1
                if seq_calls == 1:
                    raise OSError("offline")
                return {"sequence": 100}
            if url.endswith("/100.json"):
                raise SystemExit
            raise AssertionError(url)

        with mock.patch.object(app, "load_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "save_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "http", side_effect=fake_http), \
                mock.patch.object(app.time, "sleep", return_value=None):
            with self.assertRaises(SystemExit):
                app.follow()
        self.assertEqual(seq_calls, 2)
        self.assertEqual(calls[-1], f"{app.FEED}/100.json")

    def test_follow_resyncs_forward_after_404_backoff(self):
        old_status = dict(app.status)
        self.addCleanup(lambda: (app.status.clear(), app.status.update(old_status)))
        app.status.update(seq=100)
        calls = []
        seq_calls = 0

        def fake_http(url, *args, **kwargs):
            nonlocal seq_calls
            calls.append(url)
            if url.endswith("/sequence.json"):
                seq_calls += 1
                return {"sequence": 100 if seq_calls == 1 else 150}
            if url.endswith("/100.json"):
                raise urllib.error.HTTPError(url, 404, "Not Found", None, None)
            if url.endswith("/150.json"):
                raise SystemExit
            raise AssertionError(url)

        with mock.patch.object(app, "FEED_404_RESYNC", 6), \
                mock.patch.object(app, "load_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "save_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "http", side_effect=fake_http), \
                mock.patch.object(app.time, "sleep", return_value=None):
            with self.assertRaises(SystemExit):
                app.follow()
        self.assertEqual(seq_calls, 2)
        self.assertIn(f"{app.FEED}/150.json", calls)

    def test_follow_resync_never_moves_sequence_backwards(self):
        old_status = dict(app.status)
        self.addCleanup(lambda: (app.status.clear(), app.status.update(old_status)))
        app.status.update(seq=100)
        calls = []
        seq_calls = 0
        miss_calls = 0

        def fake_http(url, *args, **kwargs):
            nonlocal seq_calls, miss_calls
            calls.append(url)
            if url.endswith("/sequence.json"):
                seq_calls += 1
                return {"sequence": 100 if seq_calls == 1 else 99}
            if url.endswith("/100.json"):
                miss_calls += 1
                if miss_calls == 1:
                    raise urllib.error.HTTPError(url, 404, "Not Found", None, None)
                raise SystemExit
            raise AssertionError(url)

        with mock.patch.object(app, "FEED_404_RESYNC", 6), \
                mock.patch.object(app, "load_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "save_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "http", side_effect=fake_http), \
                mock.patch.object(app.time, "sleep", return_value=None):
            with self.assertRaises(SystemExit):
                app.follow()
        self.assertEqual(seq_calls, 2)
        self.assertEqual(miss_calls, 2)
        self.assertNotIn(f"{app.FEED}/99.json", calls)

    def test_follow_resync_failure_does_not_stop_feed(self):
        old_status = dict(app.status)
        self.addCleanup(lambda: (app.status.clear(), app.status.update(old_status)))
        app.status.update(seq=100)
        seq_calls = 0
        miss_calls = 0

        def fake_http(url, *args, **kwargs):
            nonlocal seq_calls, miss_calls
            if url.endswith("/sequence.json"):
                seq_calls += 1
                if seq_calls == 1:
                    return {"sequence": 100}
                raise OSError("resync failed")
            if url.endswith("/100.json"):
                miss_calls += 1
                if miss_calls == 1:
                    raise urllib.error.HTTPError(url, 404, "Not Found", None, None)
                raise SystemExit
            raise AssertionError(url)

        with mock.patch.object(app, "FEED_404_RESYNC", 6), \
                mock.patch.object(app, "load_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "save_feed_checkpoint", return_value=None), \
                mock.patch.object(app, "http", side_effect=fake_http), \
                mock.patch.object(app.time, "sleep", return_value=None):
            with self.assertRaises(SystemExit):
                app.follow()
        self.assertEqual(seq_calls, 2)
        self.assertEqual(miss_calls, 2)


class StateDirtyTests(Base):
    def setUp(self):
        super().setUp()
        self._old_dirty = app.state_dirty.is_set()
        app.state_dirty.clear()

    def tearDown(self):
        if self._old_dirty:
            app.state_dirty.set()
        else:
            app.state_dirty.clear()
        super().tearDown()

    def test_evaluate_does_not_dirty_when_nothing_changes(self):
        now = time.time()
        k = full_kill(1, 1, 10, {2: [11]}, ts=now)
        app.recent = {1: {1: k}}
        app.active, app.ended = {}, []
        app.evaluate(now)
        self.assertFalse(app.state_dirty.is_set())

    def test_evaluate_dirty_when_recent_expires(self):
        now = time.time()
        k = full_kill(1, 1, 10, {2: [11]}, ts=now - app.KEEP - 1)
        app.recent = {1: {1: k}}
        app.active, app.ended = {}, []
        app.evaluate(now)
        self.assertNotIn(1, app.recent)
        self.assertTrue(app.state_dirty.is_set())

    def test_evaluate_dirty_when_active_fight_ends(self):
        now = time.time()
        k = full_kill(1, 1, 10, {2: [11]}, ts=now - app.WINDOW - 1)
        app.recent = {1: {1: k}}
        app.active = {1: {"system": 1, "kills": {1: k}}}
        app.ended = []
        app.evaluate(now)
        self.assertNotIn(1, app.active)
        self.assertEqual(app.ended[0]["system"], 1)
        self.assertTrue(app.state_dirty.is_set())

    def test_resolve_marks_state_dirty_when_names_added(self):
        k = full_kill(1, 1, 10, {2: [11]})
        app.recent = {1: {1: k}}
        app.names.clear()
        app.pilot_names.clear()

        def fake_http(url, data=None, headers=None, timeout=15, limit=2_000_000):
            ids = json.loads(data.decode()) if isinstance(data, bytes) else []
            return [{"id": i, "name": "Name" + str(i)} for i in ids]

        with mock.patch.object(app, "http", side_effect=fake_http):
            app.resolve()
        self.assertTrue(app.state_dirty.is_set())


class NameRetryCacheTests(Base):
    def test_resolve_negative_caches_unresolved_ids(self):
        now = time.time()
        k = full_kill(1, 1, 10, {999: [11]}, ts=now)
        k["attackers"] = {7}
        k["victim"] = 8
        app.recent = {1: {1: k}}
        app.active = {}
        app.names.clear()
        app.pilot_names.clear()
        old_retry = dict(app.name_retry)
        self.addCleanup(lambda: (app.name_retry.clear(), app.name_retry.update(old_retry)))
        app.name_retry.clear()
        seen = []

        def fake_http(url, data=None, headers=None, timeout=15, limit=2_000_000):
            ids = json.loads(data.decode()) if isinstance(data, bytes) else []
            seen.append(list(ids))
            return [{"id": i, "name": "Name" + str(i)} for i in ids if i not in (999, 7, 8)]

        with mock.patch.object(app, "http", side_effect=fake_http):
            app.resolve()
            requested = {i for batch in seen for i in batch}
            self.assertIn(999, requested)
            self.assertIn(7, requested)
            self.assertIn(8, requested)
            self.assertGreater(app.name_retry[999], now)
            self.assertGreater(app.name_retry[7], now)
            self.assertGreater(app.name_retry[8], now)
            first_calls = len(seen)
            app.resolve()
            self.assertEqual(len(seen), first_calls)
            seen.clear()
            app.name_retry[999] = 0
            app.resolve()
            self.assertTrue(any(999 in batch for batch in seen))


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
        if os.name != "nt":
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

    def test_state_roundtrip_preserves_battle_report_details(self):
        k = full_kill(1, 1, 10, {2: [11]}, v_corp=500, att_corps={2: {600}})
        k["victim"] = 9
        k["final_blow"] = 7
        k["victim_damage_taken"] = 2400
        k["victim_items"] = [{"type_id": 519, "flag": 19, "destroyed": 1, "dropped": 0}]
        k["att_pilots"] = {2: [{"id": 7, "corp": 600, "ship": 11, "damage": 900, "weapon": 100}]}
        app.names.update({2: "Bravo", 7: "Pilot Seven", 9: "Victim Nine",
                          500: "Victim Corp", 600: "Att Corp"})
        app.pilot_names.update({7: "Pilot Seven", 9: "Victim Nine"})
        app.recent = {1: {1: k}}
        payload = app.state_payload()
        app.recent, app.ended = {}, []
        app.names, app.pilot_names = {}, {}
        self.assertTrue(app._apply_state(payload))
        loaded = app.recent[1][1]
        self.assertEqual(loaded["final_blow"], 7)
        self.assertEqual(loaded["victim_damage_taken"], 2400)
        self.assertEqual(loaded["victim_items"][0]["type_id"], 519)
        self.assertEqual(loaded["att_pilots"][2][0]["damage"], 900)
        self.assertEqual(loaded["att_pilots"][2][0]["weapon"], 100)
        self.assertEqual(app.pilot_names[9], "Victim Nine")
        v = app.view({"system": 1, "kills": {1: loaded}, "ended": 1_800_000_100.0})
        row = v["kill_list"][0]
        self.assertEqual(row["final_blow"], "Pilot Seven")
        self.assertEqual(row["final_blow_id"], 7)
        self.assertEqual(row["damage_taken"], 2400)
        self.assertEqual(row["items"][0]["type_id"], 519)
        bravo = next(x for x in v["ships"]["battle_sides"] if x["name"] == "Bravo")
        self.assertEqual(bravo["pilots_attacked"][0]["damage"], 900)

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

    def test_metrics_requires_direct_local_or_full(self):
        app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 600, 100
        app.rate_buckets.clear()
        srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close()))
        port = srv.server_address[1]

        def get(headers=None):
            c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            c.request("GET", "/metrics", headers=headers or {})
            r = c.getresponse(); body = r.read(); c.close()
            return r.status, body

        self.assertEqual(get()[0], 200)
        self.assertEqual(get({"X-Real-IP": "203.0.113.9"})[0], 403)
        self.assertEqual(get({"X-Forwarded-For": "203.0.113.9"})[0], 403)
        app.sessions["tok"] = {"character_id": 1, "name": "P", "csrf": "c",
                               "lock": threading.Lock(), "full": True}
        self.addCleanup(app.sessions.pop, "tok", None)
        self.assertEqual(get({"Cookie": "zames_session=tok", "X-Real-IP": "203.0.113.9"})[0], 200)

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

    def test_wormhole_route_serves_index(self):
        srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close()))
        c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
        try:
            for path in ("/wormhole", "/wormhole/"):
                c.request("GET", path)
                r = c.getresponse()
                body = r.read()
                self.assertEqual(r.status, 200)
                self.assertIn("Wormholes", body.decode("utf-8"))
                c.close()
                c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
        finally:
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
        self.assertIn("zames_audit_events_total", m)
        before = app.metrics_counts["audit_events"]
        app.audit("metrics.audit_test", note="probe")
        self.assertIn(f"zames_audit_events_total {before + 1}", app.prometheus_metrics())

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


class NewsFeedTests(unittest.TestCase):
    def test_parse_eve_news_filters_links_and_unescapes(self):
        raw = """<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
        <item><title>Test &amp; News</title><link>https://www.eveonline.com/news/view/test</link><pubDate>Sat, 26 Dec 2026 11:00:00 GMT</pubDate><category>patch-notes</category></item>
        <item><title>No title link</title><link>javascript:alert(1)</link></item>
        <item><title>Second</title><link>https://www.eveonline.com/news/view/two</link></item>
        </channel></rss>"""
        items = app.parse_eve_news(raw, 5)
        self.assertEqual([i["title"] for i in items], ["Test & News", "Second"])
        self.assertEqual(items[0]["link"], "https://www.eveonline.com/news/view/test")
        self.assertEqual(items[0]["category"], "patch-notes")
        self.assertEqual(app.parse_eve_news("not xml"), [])
        self.assertIn("patch-notes", [c["id"] for c in app.news_categories()])


class SystemKillsTests(Base):
    def test_system_kills_returns_newest_first_with_names(self):
        now = time.time()
        old = full_kill(1, 1, 10, {2: [11]}, isk=500, ts=now - 500)
        new = full_kill(2, 1, 11, {2: [10]}, isk=1500, ts=now - 100)
        new["attackers"] = {7, 8, 9}
        app.recent = {1: {1: old, 2: new}}
        rows = app.system_kills(1)
        self.assertEqual([r["id"] for r in rows], [2, 1])
        self.assertEqual(rows[0]["ship"], "ShipB")
        self.assertEqual(rows[0]["victim_alliance"], "Alpha")
        self.assertEqual(rows[0]["attacker_count"], 3)
        self.assertEqual(rows[0]["url"], "https://zkillboard.com/kill/2/")
        self.assertGreaterEqual(rows[0]["age"], 100)

    def test_system_kills_endpoint_validates_system(self):
        app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 600, 100
        app.rate_buckets.clear()
        app.recent = {1: {5: full_kill(5, 1, 10, {2: [11]}, ts=time.time() - 60)}}
        app.sessions.clear()
        app.sessions["tok"] = {"character_id": 1, "name": "P", "csrf": "c", "lock": threading.Lock(), "full": True}
        self.addCleanup(app.sessions.clear)
        srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close()))
        c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
        c.request("GET", "/api/system-kills?system=1", headers={"Cookie": "zames_session=tok"})
        r = c.getresponse(); body = json.loads(r.read())
        self.assertEqual(r.status, 200)
        self.assertEqual(body["items"][0]["id"], 5)
        c.request("GET", "/api/system-kills?system=bad", headers={"Cookie": "zames_session=tok"})
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 400)
        c.close()


class GangTrailTests(Base):
    def test_trail_is_chronological_and_collapses_runs(self):
        kills = [
            {"id": 2, "system": 11, "ts": 200},
            {"id": 1, "system": 10, "ts": 100},
            {"id": 3, "system": 10, "ts": 110},
        ]
        trail, meta = app.gang_trail(kills)
        self.assertEqual(trail, [10, 11])
        self.assertEqual(meta, [{"system_id": 10, "kills": 2}, {"system_id": 11, "kills": 1}])

    def test_trail_drops_short_single_kill_detour(self):
        kills = [
            {"id": 1, "system": 10, "ts": 100},
            {"id": 2, "system": 11, "ts": 110},
            {"id": 3, "system": 10, "ts": 120},
            {"id": 4, "system": 10, "ts": 130},
            {"id": 5, "system": 12, "ts": 200},
        ]
        trail, meta = app.gang_trail(kills)
        self.assertEqual(trail, [10, 12])
        self.assertEqual(meta, [{"system_id": 10, "kills": 3}, {"system_id": 12, "kills": 1}])

    def test_trail_keeps_real_excursion(self):
        two_kills = [
            {"id": 1, "system": 10, "ts": 100},
            {"id": 2, "system": 11, "ts": 110},
            {"id": 3, "system": 11, "ts": 120},
            {"id": 4, "system": 10, "ts": 130},
        ]
        self.assertEqual(app.gang_trail(two_kills)[0], [10, 11, 10])
        long_detour = [
            {"id": 1, "system": 10, "ts": 100},
            {"id": 2, "system": 11, "ts": 110},
            {"id": 3, "system": 10, "ts": 400},
        ]
        self.assertEqual(app.gang_trail(long_detour)[0], [10, 11, 10])

    def test_gangs_sets_endpoint_and_trail_meta(self):
        now = 1_800_000_400.0
        specs = [(1, 10, now - 300, 100), (2, 11, now - 250, 200),
                 (3, 10, now - 200, 300), (4, 12, now - 100, 400)]
        app.recent = {}
        for kid, sid, ts, isk in specs:
            k = full_kill(kid, 1, 10, {2: [11], 3: [11]}, isk=isk, system=sid, ts=ts)
            k["attackers"] = {2, 3, 4}
            app.recent.setdefault(sid, {})[kid] = k
        out = app.gangs(now=now)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["system_id"], 12)
        self.assertEqual(out[0]["trail"], [10, 12])
        self.assertEqual(out[0]["trail_meta"], [{"system_id": 10, "kills": 2}, {"system_id": 12, "kills": 1}])


class CampTests(Base):
    def camp_kill(self, kid, sid, ts, attackers, victim, v_ally=5, att_allies=(1,), isk=1000, ship=10):
        k = full_kill(kid, v_ally, ship, {1: [ship]}, isk=isk, system=sid, ts=ts)
        k["attackers"] = set(attackers)
        k["victim"] = victim
        k["v_ally"] = v_ally
        k["attacker_alliances"] = set(att_allies)
        return k

    def test_detects_camp_with_composition_and_links(self):
        now = 1_800_000_600.0
        app.names.update({7: "PilotA", 8: "PilotB", 9: "PilotC", 20: "VictimA", 21: "VictimB"})
        app.pilot_names.update({7: "PilotA", 8: "PilotB", 9: "PilotC", 20: "VictimA", 21: "VictimB"})
        k1 = self.camp_kill(1, 1, now - 300, {7, 8, 9}, 20, v_ally=5, att_allies=(1, 2), isk=1000, ship=11)
        k2 = self.camp_kill(2, 1, now - 120, {7, 8}, 21, v_ally=5, att_allies=(1,), isk=2000, ship=10)
        app.recent = {1: {1: k1, 2: k2}}
        out = app.camps(now=now)
        self.assertEqual(len(out), 1)
        c = out[0]
        self.assertEqual((c["type"], c["system_id"], c["kills"], c["pilots"], c["isk"]), ("camp", 1, 2, 3, 3000))
        self.assertEqual(c["ago"], 2)
        self.assertEqual(c["minutes"], 3)
        self.assertEqual(c["attackers"][0], {"id": 7, "name": "PilotA", "kills": 2})
        self.assertEqual({p["id"] for p in c["attackers"]}, {7, 8, 9})
        self.assertEqual(len(c["victims"]), 2)
        self.assertEqual(c["victims"][0]["id"], 21)
        self.assertEqual(c["victims"][0]["name"], "VictimB")
        self.assertEqual(c["victims"][0]["ship"], "ShipA")
        self.assertEqual(c["victims"][0]["kill_id"], 2)
        self.assertEqual(c["alliances"][0], {"id": 1, "name": "Alpha"})
        self.assertIn("used", c["ships"])
        self.assertEqual(c["dark"], False)

    def test_mutual_fight_is_not_a_camp(self):
        now = 1_800_000_600.0
        k1 = self.camp_kill(1, 1, now - 200, {7, 8}, 9, v_ally=5, att_allies=(1,))
        k2 = self.camp_kill(2, 1, now - 190, {7, 8}, 10, v_ally=5, att_allies=(1,))
        k3 = self.camp_kill(3, 1, now - 180, {9, 10}, 7, v_ally=1, att_allies=(5,))
        k4 = self.camp_kill(4, 1, now - 170, {9, 10}, 8, v_ally=1, att_allies=(5,))
        app.recent = {1: {1: k1, 2: k2, 3: k3, 4: k4}}
        self.assertEqual(app.camps(now=now), [])
        # One side only got one kill, but this is still a mutual fight.
        k5 = self.camp_kill(5, 1, now - 160, {9, 10}, 7, v_ally=1, att_allies=(5,))
        app.recent = {1: {1: k1, 2: k2, 5: k5}}
        self.assertEqual(app.camps(now=now), [])

    def test_same_alliance_victim_is_not_a_camp(self):
        now = 1_800_000_600.0
        kills = [self.camp_kill(1, 1, now - 90, {7, 8}, 30, v_ally=1, att_allies=(1,)),
                 self.camp_kill(2, 1, now - 40, {7, 8}, 31, v_ally=1, att_allies=(1,))]
        app.recent = {1: {1: kills[0], 2: kills[1]}}
        self.assertEqual(app.camps(now=now), [])

    def test_unrelated_fight_does_not_hide_camp(self):
        now = 1_800_000_600.0
        camp = [self.camp_kill(1, 1, now - 200, {7, 8}, 20, v_ally=5, att_allies=(1,), isk=9000),
                self.camp_kill(2, 1, now - 100, {7, 8}, 21, v_ally=5, att_allies=(1,), isk=9000)]
        other = [self.camp_kill(3, 1, now - 90, {30, 31}, 40, v_ally=8, att_allies=(5,)),
                 self.camp_kill(4, 1, now - 80, {30, 31}, 41, v_ally=8, att_allies=(5,))]
        app.recent = {1: {1: camp[0], 2: camp[1], 3: other[0], 4: other[1]}}
        out = app.camps(now=now)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["kills"], 2)
        self.assertEqual({p["id"] for p in out[0]["attackers"]}, {7, 8})

    def test_camp_components_join_transitive_attackers(self):
        now = 1_800_000_600.0
        kills = [self.camp_kill(1, 1, now - 300, {7, 8, 9}, 20),
                 self.camp_kill(2, 1, now - 200, {8, 9, 10}, 21),
                 self.camp_kill(3, 1, now - 100, {10, 11, 8}, 22)]
        comps = app.camp_components(kills)
        self.assertEqual(len(comps), 1)
        self.assertEqual({k["id"] for k in comps[0]}, {1, 2, 3})

    def test_camp_window_boundary_and_group_size(self):
        now = 1_800_000_600.0
        edge = [self.camp_kill(1, 1, now - app.CAMP_WINDOW, {7, 8}, 20),
                self.camp_kill(2, 1, now - 10, {7, 8}, 21)]
        app.recent = {1: {k["id"]: k for k in edge}}
        self.assertEqual(len(app.camps(now=now)), 1)
        edge[0]["ts"] = now - app.CAMP_WINDOW - 1
        self.assertEqual(app.camps(now=now), [])
        max_ids = set(range(100, 100 + app.CAMP_MAX))
        over_ids = set(range(100, 101 + app.CAMP_MAX))
        app.recent = {1: {1: self.camp_kill(1, 1, now - 90, max_ids, 20),
                          2: self.camp_kill(2, 1, now - 40, max_ids, 21)}}
        self.assertEqual(len(app.camps(now=now)), 1)
        app.recent = {1: {1: self.camp_kill(1, 1, now - 90, over_ids, 20),
                          2: self.camp_kill(2, 1, now - 40, over_ids, 21)}}
        self.assertEqual(app.camps(now=now), [])

    def test_camp_handles_missing_fields_and_unknown_victim(self):
        now = 1_800_000_600.0
        app.recent = {1: {"bad1": {}, "bad2": {"attackers": None, "ts": now},
                          "bad3": {"attackers": {7}, "victim": None, "ts": now - 5}}}
        self.assertEqual(app.camps(now=now), [])
        kills = [self.camp_kill(1, 1, now - 90, {7, 8}, None),
                 self.camp_kill(2, 1, now - 40, {7, 8}, None)]
        for k in kills:
            k["v_ally"] = None
        app.recent = {1: {k["id"]: k for k in kills}}
        out = app.camps(now=now)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["victims"][0]["name"], "Неизвестно")
        self.assertEqual(out[0]["victims"][0]["alliance"], "Без альянса")
        self.assertEqual(out[0]["victims"][0]["ship"], "ShipA")

    def test_camps_pick_one_strongest_per_system(self):
        now = 1_800_000_600.0
        weak = [self.camp_kill(1, 1, now - 100, {7, 8}, 20, isk=100),
                self.camp_kill(2, 1, now - 90, {7, 8}, 21, isk=100)]
        strong = [self.camp_kill(3, 1, now - 80, {30, 31}, 40, isk=900),
                  self.camp_kill(4, 1, now - 70, {30, 31}, 41, isk=900),
                  self.camp_kill(5, 1, now - 60, {30, 31}, 42, isk=900)]
        other_system = [self.camp_kill(6, 2, now - 50, {50, 51}, 60, isk=100),
                        self.camp_kill(7, 2, now - 40, {50, 51}, 61, isk=100)]
        app.recent = {1: {k["id"]: k for k in weak + strong},
                      2: {k["id"]: k for k in other_system}}
        out = app.camps(now=now)
        got = sorted((c["system_id"], c["kills"]) for c in out)
        self.assertEqual(got, [(1, 3), (2, 2)])
        first = next(c for c in out if c["system_id"] == 1)
        self.assertEqual({p["id"] for p in first["attackers"]}, {30, 31})

    def test_camp_needs_two_kills_in_window_and_allowed_group_size(self):
        now = 1_800_000_600.0
        app.recent = {1: {1: self.camp_kill(1, 1, now - 100, {7, 8}, 20)}}
        self.assertEqual(app.camps(now=now), [])
        old = self.camp_kill(1, 1, now - app.CAMP_WINDOW - 1, {7, 8}, 20)
        fresh = self.camp_kill(2, 1, now - 10, {7, 8}, 21)
        app.recent = {1: {1: old, 2: fresh}}
        self.assertEqual(app.camps(now=now), [])
        big1 = self.camp_kill(3, 1, now - 90, set(range(100, 100 + app.CAMP_MAX + 1)), 20)
        big2 = self.camp_kill(4, 1, now - 40, set(range(100, 100 + app.CAMP_MAX + 1)), 21)
        app.recent = {1: {3: big1, 4: big2}}
        self.assertEqual(app.camps(now=now), [])

    def test_camp_components_use_common_attackers(self):
        now = 1_800_000_600.0
        a = self.camp_kill(1, 1, now - 300, {7, 8}, 20)
        b = self.camp_kill(2, 1, now - 200, {7, 8}, 21)
        other = self.camp_kill(3, 1, now - 100, {30, 31}, 22)
        comps = app.camp_components([a, b, other])
        self.assertEqual(len(comps), 1)
        self.assertEqual({k["id"] for k in comps[0]}, {1, 2})

    def test_resolve_caches_pilot_names_separately(self):
        now = time.time()
        app.recent = {1: {1: self.camp_kill(1, 1, now - 30, {7, 8}, 20)}}
        app.names.clear()
        seen = []

        def fake_http(url, data=None, headers=None, timeout=15, limit=2_000_000):
            ids = json.loads(data.decode()) if isinstance(data, bytes) else []
            seen.extend(ids)
            return [{"id": i, "name": "Name" + str(i)} for i in ids]

        with mock.patch.object(app, "http", side_effect=fake_http):
            app.resolve()
        self.assertEqual(app.pilot_names[7], "Name7")
        self.assertEqual(app.pilot_names[20], "Name20")
        self.assertNotIn(7, app.names)


class EveStatusTests(unittest.TestCase):
    SAMPLE = {
        "page": {"updated_at": "2026-12-30T10:00:00Z"},
        "status": {"indicator": "minor", "description": "Minor incidents"},
        "components": [
            {"id": "tr", "name": "Tranquility", "status": "operational", "group": True,
             "group_id": None, "updated_at": ""},
            {"id": "gs", "name": "Game Server", "status": "degraded_performance",
             "group": "Tranquility", "group_id": "tr", "updated_at": ""},
            {"id": "esi", "name": "EVE Swagger Interface (ESI)", "status": "operational",
             "group": False, "group_id": None, "updated_at": ""},
        ],
        "incidents": [{"name": "Issue", "status": "monitoring", "impact": "minor",
                       "shortlink": "https://status.eveonline.com/incidents/1", "updated_at": ""}],
        "scheduled_maintenances": [{"name": "Maint", "status": "scheduled", "impact": "maintenance",
                                    "shortlink": "https://status.eveonline.com/maintenance/1",
                                    "scheduled_for": "", "scheduled_until": ""}],
    }

    def test_parse_eve_status_normalizes_summary(self):
        out = app.parse_eve_status(self.SAMPLE, now=100)
        self.assertTrue(out["ok"])
        self.assertEqual(out["indicator"], "minor")
        self.assertEqual(out["tranquility"]["name"], "Tranquility")
        self.assertEqual(out["tranquility"]["status"], "operational")
        gs = next(c for c in out["components"] if c["name"] == "Game Server")
        self.assertEqual(gs["group"], "Tranquility")
        self.assertEqual(gs["status"], "degraded_performance")
        self.assertEqual(out["incidents"][0]["shortlink"], "https://status.eveonline.com/incidents/1")
        self.assertEqual(out["scheduled_maintenances"][0]["name"], "Maint")
        self.assertEqual(out["fetched_at"], 100)
        self.assertEqual(out["url"], app.EVE_STATUS_PAGE)

    def test_parse_eve_status_survives_garbage(self):
        for data in ({}, None, {"components": "x", "incidents": [1, None], "status": []}):
            out = app.parse_eve_status(data, now=1)
            self.assertTrue(out["ok"])
            self.assertEqual(out["indicator"], "unknown")
            self.assertEqual(out["components"], [])

    def test_eve_status_caches_and_returns_stale_on_failure(self):
        saved = dict(app.status_cache)
        self.addCleanup(lambda: (app.status_cache.clear(), app.status_cache.update(saved)))
        app.status_cache.update(ts=0, tried=0, data=None)
        with mock.patch.object(app, "fetch_text", return_value=(json.dumps(self.SAMPLE), app.EVE_STATUS_SUMMARY)):
            out = app.eve_status()
        self.assertTrue(out["ok"])
        self.assertEqual(out["indicator"], "minor")
        calls = []

        def boom(*a, **k):
            calls.append(1)
            raise OSError("down")

        app.status_cache["ts"] = 0
        app.status_cache["tried"] = 0
        with mock.patch.object(app, "fetch_text", side_effect=boom):
            stale = app.eve_status()
        self.assertEqual(len(calls), 1)
        self.assertFalse(stale["ok"])
        self.assertTrue(stale["stale"])
        self.assertEqual(stale["indicator"], "minor")

    def test_status_endpoint_returns_json(self):
        app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 600, 100
        app.rate_buckets.clear()
        payload = app.parse_eve_status(self.SAMPLE, now=1)
        srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close()))
        app.sessions["tok"] = {"character_id": 1, "name": "P", "csrf": "c", "lock": threading.Lock(), "full": True}
        c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
        with mock.patch.object(app, "eve_status", return_value=payload):
            c.request("GET", "/api/status", headers={"Cookie": "zames_session=tok"})
            r = c.getresponse()
            body = json.loads(r.read())
        self.assertEqual(r.status, 200)
        self.assertEqual(body["source"], "status.eveonline.com")
        self.assertEqual(body["tranquility"]["name"], "Tranquility")
        c.close()


class NewLayerTests(Base):
    def _kill(self, kid, ts, attackers, v_ally=5, v_corp=None, att_allies=(1,), isk=1000, system=1, ship=10):
        k = full_kill(kid, v_ally, ship, {1: [ship]}, isk=isk, system=system, ts=ts, v_corp=v_corp)
        k["attackers"] = set(attackers)
        k["vship"] = ship
        k["attacker_alliances"] = set(att_allies)
        return k

    def test_loss_stats_buckets_top_and_filters(self):
        now = 1_800_000_600.0
        hour = 3600
        end = int(now // hour + 1) * hour
        app.systems = {1: {"name": "S1", "sec": 0.9, "region": "R1"},
                       2: {"name": "S2", "sec": 0.3, "region": "R2"}}
        app.names.update({1: "Alpha", 2: "Bravo"})
        kills = [
            self._kill(1, end - 60, {7, 8}, system=1, att_allies=(1,)),
            self._kill(2, end - 3700, {7, 8}, system=1, att_allies=(1,)),
            self._kill(3, end - 3700, {7, 8}, system=2, att_allies=(2,), v_ally=2),
            self._kill(4, end - 2 * hour - 10, {7, 8}, system=2, att_allies=(2,), v_ally=2),
        ]
        app.recent = {1: {1: kills[0], 2: kills[1]}, 2: {3: kills[2], 4: kills[3]}}
        st = app.loss_stats(now=now)
        self.assertEqual(st["hours"], 6)
        self.assertEqual(len(st["counts"]), 6)
        self.assertEqual(st["counts"][-1], 1)
        self.assertEqual(st["counts"][-2], 2)
        self.assertEqual(st["counts"][-3], 1)
        self.assertEqual(st["total"], 4)
        self.assertEqual(st["top"][0]["system_id"], 1)
        self.assertEqual(st["top"][0]["kills"], 2)
        r1 = app.loss_stats(region="R1", now=now)
        self.assertEqual(r1["total"], 2)
        self.assertEqual([t["system_id"] for t in r1["top"]], [1])
        a2 = app.loss_stats(ally="bravo", now=now)
        self.assertEqual(a2["total"], 2)
        self.assertEqual(a2["top"][0]["system_id"], 2)
        self.assertEqual(app.loss_stats(region="R3", now=now)["total"], 0)

    def test_camp_danger_hot_repeat_corps_and_hour(self):
        now = 1_800_000_600.0
        app.names.update({20: "VictimA", 21: "VictimB", 22: "VictimC", 23: "VictimD",
                          7: "PilotA", 8: "PilotB", 9: "PilotC", 5: "Bravo",
                          30: "CorpOne", 31: "CorpTwo"})
        app.pilot_names.update({7: "PilotA", 8: "PilotB", 9: "PilotC",
                                20: "VictimA", 21: "VictimB", 22: "VictimC", 23: "VictimD"})
        ks = [
            self._kill(1, now - 500, {7, 8, 9}, v_corp=30),
            self._kill(2, now - 400, {7, 8, 9}, v_corp=30),
            self._kill(3, now - 300, {7, 8, 9}, v_corp=31),
            self._kill(4, now - 200, {7, 8}, v_corp=31),
        ]
        for i, k in enumerate(ks):
            k["victim"] = 20 + i
        app.recent = {1: {k["id"]: k for k in ks}}
        out = app.camps(now=now)
        self.assertEqual(len(out), 1)
        c = out[0]
        self.assertTrue(c["hot"])
        self.assertGreaterEqual(c["danger"], 60)
        self.assertEqual(c["victims_hour"], 4)
        reps = [v for v in c["victims"] if v["repeat"]]
        self.assertEqual({v["corp_id"] for v in reps}, {30, 31})
        self.assertTrue(all(v["corp"] in ("CorpOne", "CorpTwo") for v in c["victims"]))
        self.assertEqual(c["corps"], [{"id": 30, "name": "CorpOne"}, {"id": 31, "name": "CorpTwo"}])
        self.assertEqual([a["id"] for a in c["alliances_all"]], [1, 5])
        self.assertEqual(c["alliance_stats"][0]["name"], "Alpha")
        self.assertEqual(c["alliance_stats"][0]["n"], 4)
        app.recent = {1: {k["id"]: k for k in ks[:2]}}
        c2 = app.camps(now=now)[0]
        self.assertFalse(c2["hot"])
        self.assertLess(c2["danger"], 60)

    def test_event_corps_and_alliances_helpers(self):
        kills = [self._kill(1, 1.0, {7, 8}, v_corp=31, att_allies=(1,)),
                 self._kill(2, 2.0, {7, 8}, v_corp=30, att_allies=(2,))]
        kills[0]["alliances"] = {1, 5}
        kills[1]["alliances"] = {2, 5}
        kills[1]["att_allycorps"] = {2: {40}}
        app.names.update({30: "CorpOne", 31: "CorpTwo", 40: "CorpAtt"})
        self.assertEqual(app.event_corps(kills), [{"id": 30, "name": "CorpOne"},
                                                  {"id": 31, "name": "CorpTwo"},
                                                  {"id": 40, "name": "CorpAtt"}])
        self.assertEqual(app.event_alliances(kills), [{"id": 1, "name": "Alpha"},
                                                      {"id": 2, "name": "Bravo"},
                                                      {"id": 5, "name": "5"}])

    def test_market_price_parse_snapshot_and_hour_activity(self):
        old_market = dict(app.market_cache)
        self.addCleanup(lambda: app.market_cache.update(old_market))
        self.assertIsNone(app.parse_market_prices(None))
        self.assertIsNone(app.parse_market_prices([{"type_id": 1, "average_price": 5}]))
        rows = [{"type_id": 1, "average_price": 10},
                {"type_id": 44992, "average_price": 5061596.37, "adjusted_price": 0}]
        self.assertEqual(app.parse_market_prices(rows), 5061596.37)
        self.assertEqual(app.parse_market_prices(
            [{"type_id": 44992, "average_price": 0, "adjusted_price": 12.5}]), 12.5)
        now = 1_800_000_000.0
        app.market_cache.update(ts=now, tried=now, prev=None,
                                data={"plex": 5000000.0, "change": None})
        snap = app.market_snapshot(now + 10)
        self.assertEqual(snap["plex"], 5000000.0)
        self.assertEqual(snap["source"], "ESI")
        self.assertEqual(snap["items"][0]["price"], 5000000.0)
        self.assertFalse(snap["stale"])
        self.assertTrue(app.market_snapshot(now + app.MARKET_TTL * 4)["stale"])
        self.assertEqual([label for _, label in app.MARKET_ITEMS][0], "PLEX")
        self.assertIn(44992, [tid for tid, _ in app.MARKET_ITEMS])
        app.market_cache.update(data={"plex": 5000000.0, "change": 1.0, "items": [
            {"id": 44992, "name": "PLEX", "price": 5000000.0, "change": 1.0},
            {"id": 40520, "name": "Large Skill Injector", "price": 700000000.0, "change": -0.5}]})
        snap2 = app.market_snapshot(now + 10)
        self.assertEqual(len(snap2["items"]), 2)
        self.assertEqual(snap2["items"][1]["name"], "Large Skill Injector")
        app.systems = {1: {"name": "S1", "sec": 0.9, "region": "R"},
                       2: {"name": "S2", "sec": 0.2, "region": "R"}}
        app.names.update({10: "Rifter", 11: "Muninn"})
        app.recent = {1: {1: self._kill(1, now - 7200, {7, 8}, system=1),
                          2: self._kill(2, now - 60, {7, 8}, system=1, ship=10, isk=1000)},
                      2: {3: self._kill(3, now - 120, {7, 8}, system=2, ship=10, isk=2000),
                          4: self._kill(4, now - 300, {7, 8}, system=2, ship=11, isk=3000)}}
        hr = app.hour_activity(now=now)
        self.assertEqual(hr["kills"], 3)
        self.assertEqual(hr["isk"], 6000)
        self.assertEqual(hr["top_ships"][0]["name"], "Rifter")
        self.assertEqual(hr["top_ships"][0]["n"], 2)
        self.assertEqual(hr["top_systems"][0]["system_id"], 2)
        self.assertEqual(hr["top_systems"][0]["kills"], 2)
        self.assertEqual(hr["prev_kills"], 1)
        self.assertEqual(hr["kills_change"], 200)
        self.assertEqual(hr["biggest"]["isk"], 3000)
        self.assertEqual(hr["biggest"]["ship"], "Muninn")
        self.assertEqual(hr["biggest"]["system"], "S2")
        self.assertTrue(hr["top_allies"])
        self.assertEqual(hr["top_allies"][0]["n"], 3)

    def test_build_fights_includes_market_hour_and_eve(self):
        now = time.time()
        old_market = dict(app.market_cache)
        self.addCleanup(lambda: app.market_cache.update(old_market))
        app.market_cache.update(ts=now, tried=now, prev=None,
                                data={"plex": 5100000.0, "change": 1.5})
        app.recent = {1: {5: self._kill(5, now - 60, {7, 8})}}
        app.status["last_ok"] = now
        data = json.loads(app.build_fights(now)["raw"])
        self.assertEqual(data["market"]["plex"], 5100000.0)
        self.assertEqual(data["market"]["plex_change"], 1.5)
        self.assertEqual(data["hour"]["kills"], 1)
        self.assertIn("indicator", data["eve"])

    def test_capital_types_exposed_in_fights_payload(self):
        self.assertIsInstance(app.CAPITAL_TYPES, frozenset)
        for tid in (671, 19720, 28352):
            self.assertIn(tid, app.CAPITAL_TYPES)
        self.assertGreaterEqual(len(app.CAPITAL_TYPES), 40)
        now = time.time()
        app.recent = {1: {5: self._kill(5, now - 60, {7, 8})}}
        app.status["last_ok"] = now
        data = json.loads(app.build_fights(now)["raw"])
        self.assertEqual(data["capitals"], sorted(app.CAPITAL_TYPES))
        for tid in (671, 19720, 28352):
            self.assertIn(tid, data["capitals"])

    def test_stats_endpoint_and_sse_stream(self):
        now = time.time()
        app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 600, 100
        app.rate_buckets.clear()
        app.recent = {1: {5: self._kill(5, now - 60, {7, 8})}}
        old_cache, old_sse = app.fights_cache, app.SSE_SECONDS
        app.fights_cache = {"ts": 123.0, "raw": b"{}", "gz": gzip.compress(b"{}")}
        app.SSE_SECONDS = 2
        self.addCleanup(lambda: (setattr(app, "fights_cache", old_cache),
                                 setattr(app, "SSE_SECONDS", old_sse)))
        srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close()))
        app.sessions["tok"] = {"character_id": 1, "name": "P", "csrf": "c", "lock": threading.Lock(), "full": True}
        c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
        c.request("GET", "/api/stats", headers={"Cookie": "zames_session=tok"})
        r = c.getresponse(); body = json.loads(r.read())
        self.assertEqual(r.status, 200)
        self.assertEqual(body["hours"], 6)
        self.assertEqual(body["total"], 1)
        c.request("HEAD", "/api/stream", headers={"Cookie": "zames_session=tok"})
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 200)
        self.assertIn("text/event-stream", r.getheader("Content-Type") or "")
        c.close()
        c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
        c.request("GET", "/api/stream", headers={"Cookie": "zames_session=tok"})
        r = c.getresponse()
        self.assertEqual(r.status, 200)
        self.assertIn("text/event-stream", r.getheader("Content-Type") or "")
        line = r.fp.readline()
        while line and not line.startswith(b"data:"):
            line = r.fp.readline()
        self.assertTrue(line.startswith(b"data:"), line)
        self.assertEqual(json.loads(line[5:].strip())["ts"], 123.0)
        c.close()


class AccessGateTests(unittest.TestCase):
    def setUp(self):
        self._save = (app.DARKSIDE_PASSWORD, app.DARKSIDE_MAX_FAILS, app.MAX_BODY,
                      app.RATE_LIMIT_PER_MIN, app.RATE_BURST,
                      app.FULL_ACCESS_FILE, app.full_access_chars)
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        app.FULL_ACCESS_FILE = os.path.join(self._tmp.name, "full_access.json")
        app.full_access_chars = {}
        app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 600, 100
        app.rate_buckets.clear()
        app.darkside_fails.clear()
        app.sessions.clear()

    def tearDown(self):
        (app.DARKSIDE_PASSWORD, app.DARKSIDE_MAX_FAILS, app.MAX_BODY,
         app.RATE_LIMIT_PER_MIN, app.RATE_BURST,
         app.FULL_ACCESS_FILE, app.full_access_chars) = self._save
        app.darkside_fails.clear()
        app.sessions.clear()

    def _conn(self):
        srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close()))
        return http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)

    def _session(self, full=False):
        app.sessions["tok"] = {"character_id": 1, "name": "P", "csrf": "c",
                               "lock": threading.Lock(), "full": full}

    def test_stats_requires_full_access(self):
        self._session(full=False)
        c = self._conn()
        c.request("GET", "/api/stats", headers={"Cookie": "zames_session=tok"})
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 403)
        app.sessions["tok"]["full"] = True
        c.request("GET", "/api/stats", headers={"Cookie": "zames_session=tok"})
        r = c.getresponse(); body = json.loads(r.read())
        self.assertEqual(r.status, 200)
        self.assertEqual(body["hours"], 6)
        c.close()

    def test_darkside_password_lockout(self):
        app.DARKSIDE_PASSWORD = "s3cret"
        app.DARKSIDE_MAX_FAILS = 3
        self._session()
        c = self._conn()
        headers = {"Cookie": "zames_session=tok", "X-CSRF-Token": "c",
                   "Content-Type": "application/json"}
        for i in range(3):
            c.request("POST", "/auth/darksides", body=json.dumps({"password": "nope"}), headers=headers)
            r = c.getresponse(); r.read()
            self.assertEqual(r.status, 401, i)
        c.request("POST", "/auth/darksides", body=json.dumps({"password": "s3cret"}), headers=headers)
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 429)
        self.assertTrue(r.getheader("Retry-After"))
        self.assertFalse(app.sessions["tok"].get("full"))
        c.close()

    def test_darkside_password_success_unlocks(self):
        app.DARKSIDE_PASSWORD = "s3cret"
        app.DARKSIDE_MAX_FAILS = 3
        self._session()
        c = self._conn()
        headers = {"Cookie": "zames_session=tok", "X-CSRF-Token": "c",
                   "Content-Type": "application/json"}
        c.request("POST", "/auth/darksides", body=json.dumps({"password": "s3cret"}), headers=headers)
        r = c.getresponse(); body = json.loads(r.read())
        self.assertEqual(r.status, 200)
        self.assertTrue(body["full_access"])
        self.assertTrue(app.sessions["tok"]["full"])
        c.close()

    def test_full_access_persists_per_character(self):
        app.DARKSIDE_PASSWORD = "s3cret"
        self._session()
        c = self._conn()
        headers = {"Cookie": "zames_session=tok", "X-CSRF-Token": "c",
                   "Content-Type": "application/json"}
        c.request("POST", "/auth/darksides", body=json.dumps({"password": "s3cret"}), headers=headers)
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 200)
        c.close()
        # новая сессия того же персонажа получает доступ без повторного пароля
        app.sessions.clear()
        app.load_full_access()
        with mock.patch.object(app, "jwt_claims", return_value={"sub": "CHARACTER:EVE:1", "name": "P"}):
            sid = app.new_session({"access_token": "t", "expires_in": 1199})
        self.assertTrue(app.sessions[sid]["full"])
        # другой персонаж доступа не получает
        with mock.patch.object(app, "jwt_claims", return_value={"sub": "CHARACTER:EVE:2", "name": "Q"}):
            sid2 = app.new_session({"access_token": "t", "expires_in": 1199})
        self.assertFalse(app.sessions[sid2]["full"])
        # смена пароля отзывает сохранённый доступ
        app.DARKSIDE_PASSWORD = "another"
        app.load_full_access()
        self.assertEqual(app.full_access_chars, {})

    def test_post_body_limit(self):
        app.MAX_BODY = 1024
        app.DARKSIDE_PASSWORD = "s3cret"
        self._session()
        c = self._conn()
        big = b"x" * 4096
        c.request("POST", "/auth/darksides", body=big,
                  headers={"Cookie": "zames_session=tok", "X-CSRF-Token": "c",
                           "Content-Type": "application/json"})
        r = c.getresponse(); r.read()
        self.assertEqual(r.status, 413)
        c.close()

    def test_static_assets_etag_and_gzip(self):
        c = self._conn()
        c.request("GET", "/app.js", headers={"Accept-Encoding": "gzip"})
        r = c.getresponse(); body = r.read()
        etag = r.getheader("ETag")
        self.assertEqual(r.status, 200)
        self.assertEqual(r.getheader("Content-Encoding"), "gzip")
        self.assertTrue(etag)
        self.assertGreater(len(gzip.decompress(body)), len(body))
        c.request("GET", "/app.js", headers={"Accept-Encoding": "gzip", "If-None-Match": etag})
        r2 = c.getresponse(); r2.read()
        self.assertEqual(r2.status, 304)
        c.close()


class StaticUiContractTests(unittest.TestCase):
    def test_feed_interactions_keep_url_unchanged(self):
        root = Path(__file__).resolve().parent.parent
        js = (root / "app.js").read_text(encoding="utf-8")

        def call(marker):
            start = js.index(marker)
            k = js.index("(", start + len(marker))
            depth, quote = 0, None
            while k < len(js):
                ch = js[k]
                if quote:
                    if ch == "\\":
                        k += 2
                        continue
                    if ch == quote:
                        quote = None
                elif ch in "\"'`":
                    quote = ch
                elif ch == "(":
                    depth += 1
                elif ch == ")":
                    depth -= 1
                    if depth == 0:
                        return js[start:k + 1]
                k += 1
            raise AssertionError("unbalanced call: " + marker)

        markers = (
            "$('fShip').addEventListener", "$('fCamps').addEventListener",
            "$('fDark').addEventListener", "$('fPilots').addEventListener",
            "$('fKills').addEventListener", "$('fIsk').addEventListener",
            "$('fPeriod').addEventListener", "$('fRegion').addEventListener",
            "$('fAlly').addEventListener", "$('clearFilter').addEventListener",
            "$('presetList').addEventListener", "radiusEl.addEventListener",
            "if(fCapitalEl) fCapitalEl.addEventListener",
            "if(fCorpEl) fCorpEl.addEventListener",
            "if($('useMe')) $('useMe').addEventListener",
            "document.querySelectorAll('[data-feed-mode]').forEach",
            "if(statsPeriodEl) statsPeriodEl.addEventListener",
        )
        for marker in markers:
            body = call(marker)
            for token in ("history.replaceState", "history.pushState", "location.hash", "location.pathname"):
                self.assertNotIn(token, body, marker)

        # Адрес страницы не переписывается нигде на клиенте.
        for token in ("history.replaceState", "history.pushState", "location.hash="):
            self.assertNotIn(token, js)
        # Параметры в ссылке по-прежнему читаются при открытии (deep links).
        self.assertIn("function applyUrlState(){", js)
        self.assertIn("initialParams", js)
        # Свой адрес получают только отчёты, открываемые в новой вкладке.
        self.assertIn("function battleReportUrl", js)
        self.assertIn("window.open(battleReportUrl(id,kind),'_blank')", js)
        self.assertIn("u.searchParams.delete('login')", js)

    def test_ui_has_dark_side_toggle_battle_sides_and_map_popup(self):
        root = Path(__file__).resolve().parent.parent
        html = (root / "index.html").read_text(encoding="utf-8")
        js = (root / "app.js").read_text(encoding="utf-8")
        css = (root / "app.css").read_text(encoding="utf-8")
        for needle in ('id="fDark"', "99004804", 'href="/app.css"', 'src="/app.js"',
                       "DarkSide", "mapTableWrap", 'tabindex="-1"',
                       'id="filterPanel"', 'id="filterScrim"',
'id="ticker"', 'id="tickerGroupClone" aria-hidden="true" inert',
                       'id="fShip"', 'id="presetList"', 'data-feed-mode="history"',
                       'id="toast"', 'role="tablist"',
                       'id="fCamps"', 'id="statCamps"', 'id="statusPop"', 'aria-controls="statusPop"',
                       'id="fCorp"', 'id="statsChart"', 'id="statsLocked"', 'id="statsUnlock"',
                       'id="toMap"', 'id="useMe"',
                       'id="mapFull"', 'title="Карта на весь экран"', 'id="mapFilter"',
                       'id="brandHome" href="/"',
                       'id="fCapital"', 'id="capNote"', 'class="filter-fold" open',
                       'id="helpModal"', 'id="helpBackdrop"', 'id="helpClose"',
                       'id="whSearch"', 'id="whTimeline"', 'id="whBanner"',
                       'id="hotspotPanel"', 'id="langToggle"', 'data-i18n="title"', 'data-i18n-title="zoomIn"',
                       'id="legendToggle"', 'id="legendBody"',
                       'class="mode-switch"', 'class="wh-search"', 'class="wh-banner"',
                       'class="ship-filter-row"', 'class="filter-block-title"',
                       "Скрыть события альянса DarkSide"):
            self.assertIn(needle, html)
        for needle in ("function battleReport", "function mapPopContent",
                       "function applyUrlState", "battle_sides", "initialParams",
                       "data-br-tab", "Корпорации", "renderMapTable",
                       "alliance_profiles", "br-est", "logoutBtn", "access-badge", "statsUnlock",
                       "X-CSRF-Token", "setReportTab", "api/news", "renderTicker",
                       "loadNews", "syncTopbarHeight", "full_access) loadNews()",
                       "syncFilterA11y", "aria-modal", "function applyPreset",
                       "function renderShipOptions", "function shortestPath",
                       "function shareSystem", "function loadKillsBlock", "function killsBlockHtml", "function hydrateKills",
                       "function participantsHtml", "function systemDetailHtml", "evemaps.dotlan.net/system",
                       "function cardEnded", "isWormholeSystem", "function inFeed",
                       "NEWS_CATS", "api/news?category=", "api/system-kills",
                       "data-share-system", "br-ana-row", "analytics",
                        "data-br-open", "function openBattleReportTab", "battleReportUrl",
"function focusFeedSystem", "function filterSummaryText",
                        "function cardSideChips", "wormholeMode", "syncModeUi",
                        "whTimelineItemHtml", "TOUR_STEPS", "tourCard",
                        "animationDuration", "function gangPath", "trail_meta",
                       "по вратам", "performance.now()/34", "function campCompositionHtml",
                       "function loadStatus", "api/status", "function renderStatus",
                       "showCamps", "fCamps", "eventKind", "Статус EVE Online",
                       "function loadStats", "api/stats", "api/stream", "EventSource",
                       "function startStream", "function exportEvent", "data-export",
                       "function toggleMapRoute", "data-map-route", "function clusterList",
                       "function pickSuggestion", "function shareBars", "dangerLabel",
                       "victims_hour", "adv.corp", "syncLayerToggles", "syncCalm", "syncToMap",
                       "function fcRow", "function jumpPill", "function jumpsText",
                       "refreshRouteDist", "class=\"card-fc\"", "st.market", "st.hour",
                       "st.eve", "PLEX", "Ущерб", "function toggleMapFull", "function syncMapFull",
                       "fullscreenchange", "requestFullscreen", "mountFilterForFullscreen",
                       "function toggleMapFull", "TICKER_CATS", "tickerCatOf", "syncTickerCats",
                       "watchedSystems", "exportReportCsv", "renderHotspots", "applyLang", "uiLang", "zames-lang",
                       "pilots_lost",
                       "zames-ticker-cats-v1", "Рекорд", "Альянсы", "cat:'news'",
                       "function syncCapitals", "function capitalInfo", "function eventCapCount",
                       "adv.capital", "data-cap-filter", "data-filter-ally",
                       "data-filter-ship", "data-focus-map", "function cardKindTag",
                       "function cardHeadHtml", "function eventCardHtml",
                       "function applyQuickFilter", "function showEventOnMap",
                       "function scrollCardIntoView", "function renderHelp", "helpReturnFocus",
                       "function focusAuthBanner", "authBannerShown"):
            self.assertIn(needle, js)
        self.assertIn(".sr-only", css)
        self.assertIn(".br-tabs", css)
        self.assertIn(".filter-drawer", css)
        self.assertIn(".ticker-track", css)
        for needle in (".feed-tabs", ".preset-list", ".kill-row", ".br-analytics", ".toast",
                       ".card-sides", ".br-side-card", ".br-sides-grid", ".status-pop",
                       ".camp-compose", ".card.camp", ".lg-camp", "--camp:", ".stat-camps",
                       ".stats-bars", ".map-toggles", ".bar-stack", ".to-map", "html.calm",
                       ".card-fc", ".fc-pill", ".fc-jumps", ".fc-eff", ".fc-route", ".fc-danger",
                       ".map-stage:fullscreen", ".is-fullscreen", ".map-tools .map-filter",
                       "a.brand-mark:hover",
                       ".help-modal", ".help-backdrop", ".help-body", ".cap-toggle", ".cap-note",
                       ".ship-filter-row", ".card-tag", ".tag-fight", ".tag-gang", ".tag-done",
                       ".fc-caps", ".filter-block", ".filter-fold", ".fold-note",
                        ".mode-switch", ".wh-banner", ".wh-search", ".wh-item",
                        ".wh-timeline", ".tour-card", ".tour-overlay", ".legend-head",
                        ".hotspot-panel"):
            self.assertIn(needle, css)
        app_py = (root / "app.py").read_text(encoding="utf-8")
        self.assertIn("def parse_eve_news", app_py)
        self.assertIn('path == "/api/news"', app_py)
        self.assertIn("NEWS_FEEDS", app_py)
        self.assertIn("def gang_trail", app_py)
        self.assertIn("def camps", app_py)
        self.assertIn("def loss_stats", app_py)
        self.assertIn("def event_corps", app_py)
        self.assertIn("pilots_lost", app_py)
        self.assertIn("def parse_market_prices", app_py)
        self.assertIn("def market_loop", app_py)
        self.assertIn("def hour_activity", app_py)
        self.assertIn("ESI_MARKET_PRICES", app_py)
        self.assertIn("MARKET_ITEMS", app_py)
        self.assertIn("top_allies", app_py)
        self.assertIn("kills_change", app_py)
        self.assertIn('"market": market_snapshot', app_py)
        self.assertIn('path == "/api/stats"', app_py)
        self.assertIn('path == "/api/stream"', app_py)
        self.assertIn("def parse_eve_status", app_py)
        self.assertIn('path == "/api/status"', app_py)
        self.assertIn("CAMP_WINDOW", app_py)
        self.assertIn("CAPITAL_TYPES", app_py)
        self.assertIn('"capitals":', app_py)
        self.assertIn("def system_kills", app_py)
        self.assertIn('path == "/api/system-kills"', app_py)
        self.assertIn('"/wormhole"', app_py)
        self.assertEqual(js.count("function battleReport("), 1)
        self.assertEqual(js.count("function load()"), 1)
        index_all = html + "\n" + js + "\n" + css
        self.assertNotIn('style="', index_all)
        self.assertNotIn("'unsafe-inline'", (root / "app.py").read_text(encoding="utf-8"))


class UC3HYFixtureTests(Base):
    def test_uc3hy_duration_and_unique_ships(self):
        app.systems[1] = {"name": "UC3H-Y", "sec": -0.3, "region": "Pure Blind"}
        app.names.update({1: "Alpha", 2: "Bravo", 10: "Rifter", 11: "Capsule"})
        base = 1_800_000_000.0
        k1 = full_kill(1, 1, 10, {2: [10]}, isk=1000, system=1, ts=base)
        k2 = full_kill(2, 1, 11, {2: [10]}, isk=500, system=1, ts=base + 15 * 60)
        k1["v_ally"] = 1
        k2["v_ally"] = 1
        k1["victim"] = 9
        k2["victim"] = 9
        k1["att_pilots"] = {2: [{"id": 7, "corp": 600, "ship": 10}]}
        k2["att_pilots"] = {2: [{"id": 7, "corp": 600, "ship": 10}]}
        f = {"system": 1, "kills": {1: k1, 2: k2}, "ended": base + 15 * 60}
        v = app.view(f)
        self.assertEqual(v["minutes"], 15)
        sides = v["ships"]["battle_sides"]
        self.assertGreaterEqual(len(sides), 2)
        pilots = [p for s in sides for p in s.get("pilots", [])]
        self.assertTrue(pilots)


class BattleReportRolesForecastTests(Base):
    def setUp(self):
        super().setUp()
        self._roles = dict(app.ship_groups)
        self._tnames = dict(app.type_names)
        self._nb = {k: set(v) for k, v in app.neighbors.items()}

        def restore():
            app.ship_groups.clear()
            app.ship_groups.update(self._roles)
            app.type_names.clear()
            app.type_names.update(self._tnames)
            app.neighbors.clear()
            app.neighbors.update(self._nb)
        self.addCleanup(restore)

    def test_role_for_group_uses_sde_groups(self):
        self.assertEqual(app.role_for_group("Logistics"), "Логистика")
        self.assertEqual(app.role_for_group("Titan"), "Капиталы")
        self.assertEqual(app.role_for_group("Force Auxiliary"), "Капиталы")
        self.assertEqual(app.role_for_group("Interdictor"), "Интердикторы")
        self.assertEqual(app.role_for_group("Heavy Interdiction Cruiser"), "Интердикторы")
        self.assertEqual(app.role_for_group("Electronic Attack Ship"), "EWAR")
        self.assertEqual(app.role_for_group("Command Destroyer"), "Бустеры")
        self.assertEqual(app.role_for_group("Interceptor"), "Такл")
        self.assertEqual(app.role_for_group("Frigate"), "Прочее")
        self.assertEqual(app.role_for_group(None), "Прочее")

    def test_ship_roles_in_sides_and_kill_list(self):
        app.ship_groups.update({10: "Logistics", 11: "Titan"})
        app.type_names.update({100: "Heavy Missile Launcher II", 519: "Gyrostabilizer II"})
        app.pilot_names[9] = "Victim Nine"
        app.pilot_names[7] = "Blower Seven"
        k = full_kill(1, 1, 10, {2: [11]}, ts=1_800_000_000.0)
        k["victim"] = 9
        k["final_blow"] = 7
        k["victim_items"] = [{"type_id": 519, "flag": 19, "destroyed": 1, "dropped": 0}]
        k["att_pilots"] = {2: [{"id": 7, "corp": 600, "ship": 11, "damage": 500, "weapon": 100}]}
        v = app.view({"system": 1, "kills": {1: k}, "ended": 1_800_000_060.0})
        row = v["kill_list"][0]
        self.assertEqual(row["role"], "Логистика")
        self.assertEqual(row["items"][0]["name"], "Gyrostabilizer II")
        self.assertEqual(row["pilot_id"], 9)
        self.assertEqual(row["pilot"], "Victim Nine")
        self.assertEqual(row["final_blow"], "Blower Seven")
        self.assertEqual(row["final_blow_id"], 7)
        sides = v["ships"]["battle_sides"]
        bravo = next(s for s in sides if s["name"] == "Bravo")
        self.assertEqual(bravo["ships_used"][0]["role"], "Капиталы")
        attacked = bravo["pilots_attacked"][0]
        self.assertEqual(attacked["role"], "Капиталы")
        self.assertEqual(attacked["weapon_name"], "Heavy Missile Launcher II")
        alpha = next(s for s in sides if s["name"] == "Alpha")
        self.assertEqual(alpha["ships_lost"][0]["role"], "Логистика")
        self.assertEqual(alpha["pilots_lost"][0]["role"], "Логистика")

    def test_old_kill_without_new_fields(self):
        k = full_kill(5, 1, 10, {2: [11]}, ts=1_800_000_000.0)
        v = app.view({"system": 1, "kills": {5: k}, "ended": 1_800_000_100.0})
        row = v["kill_list"][0]
        self.assertEqual(row["final_blow"], "—")
        self.assertIsNone(row["role"])
        self.assertIsNone(row["pilot_id"])
        self.assertIn("level", v["forecast"])

    def test_forecast_levels_and_factors(self):
        now = 1_800_000_000.0
        app.active = {1: {"system": 1, "kills": {}}}
        fc = app.battle_forecast(1, [], now)
        self.assertEqual(fc["level"], "high")
        self.assertEqual(fc["label"], "высокий")
        keys = {f["key"]: f for f in fc["factors"]}
        self.assertEqual(keys["active"]["value"], "да")
        self.assertTrue(keys["active"]["on"])
        self.assertEqual(app.battle_forecast(2, [], now)["level"], "low")
        self.assertEqual({f["key"]: f for f in app.battle_forecast(2, [], now)["factors"]}["neighbors"]["value"],
                         "нет данных SDE")
        app.active = {}
        app.recent = {1: {i: full_kill(i, 1, 10, {2: [11]}, ts=now - 60 * i) for i in range(1, 4)}}
        fc2 = app.battle_forecast(1, [], now)
        self.assertEqual(fc2["level"], "medium")
        self.assertEqual({f["key"]: f for f in fc2["factors"]}["kills30"]["value"], "3")

    def test_forecast_neighbors_and_capitals(self):
        now = 1_800_000_000.0
        app.recent = {}
        app.neighbors = {1: {2}}
        app.recent = {2: {i: full_kill(i, 2, 11, {3: [12]}, ts=now - 60 * i) for i in range(1, 5)}}
        fc = app.battle_forecast(1, [], now)
        self.assertEqual(fc["neighbors"], 1)
        nf = {f["key"]: f for f in fc["factors"]}["neighbors"]
        self.assertEqual(nf["value"], "4")
        self.assertTrue(nf["on"])
        capk = full_kill(9, 2, 11, {3: [671]}, ts=now - 60)
        cf = {f["key"]: f for f in app.battle_forecast(1, [capk], now)["factors"]}["capitals"]
        self.assertEqual(cf["value"], "1")
        self.assertTrue(cf["on"])

    def test_view_exposes_forecast(self):
        now = 1_800_000_000.0
        app.recent = {}
        app.active = {1: {"system": 1, "kills": {1: full_kill(1, 1, 10, {2: [11]}, ts=now - 60)}}}
        v = app.view({"system": 1, "kills": app.active[1]["kills"], "ended": now})
        self.assertEqual(v["forecast"]["level"], "high")
        self.assertTrue(v["forecast"]["factors"])
        self.assertEqual(v["forecast"]["at"], int(now))


class BattleReportStaticContractTests(unittest.TestCase):
    def test_replay_links_roles_forecast_contract(self):
        root = Path(__file__).resolve().parent.parent
        js = (root / "app.js").read_text(encoding="utf-8")
        css = (root / "app.css").read_text(encoding="utf-8")
        app_py = (root / "app.py").read_text(encoding="utf-8")
        for needle in ("Запустить повтор", "data-br-replay", "brKillRow", "brCharLink",
                       "final_blow_id", "pilot_id", "brForecastCheck", "brForecastSave",
                       "buildForecastHtml", "Проверка точности", "roleOf(sh.name,sh.role)",
                       "roleOf(k.ship_name,k.role)", 'role="tab"', "aria-selected"):
            self.assertIn(needle, js)
        for needle in (".br-replay-bar", ".br-factors", ".br-forecast-hist", ".br-final-blow",
                       ".br-card", ".br-pilot-row", ".br-chip", ".br-trow", ".br-empty",
                       '.br-tab[aria-selected="true"]'):
            self.assertIn(needle, css)
        for needle in ("ROLE_GROUPS", "def role_for_group", "def ship_role",
                       "def battle_forecast", "def load_ship_roles", "sde.roles_loaded"):
            self.assertIn(needle, app_py)
        self.assertNotIn('style="', js)


if __name__ == "__main__":
    unittest.main()
