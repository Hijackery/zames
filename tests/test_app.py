import os, sys, time, unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app


def mk_kill(system, kid, ts, attackers, victim=None, alliances=(), isk=1000):
    attackers = set(attackers)
    if victim is None:
        victim = (max(attackers) if attackers else 0) + 10000
    pilots = attackers | {victim}
    return {"id": kid, "system": system, "ts": ts, "isk": isk,
            "victim": victim, "pilots": pilots, "attackers": attackers,
            "alliances": set(alliances)}


def mk_msg(kid, ts, system, attackers, victim=None, alliances=(), npc=False):
    attackers = list(attackers)
    victim_id = victim if victim is not None else (max(attackers) + 10000 if attackers else 1)
    att = [{"character_id": a} for a in attackers]
    for i, p in enumerate(att):
        if i < len(alliances):
            p["alliance_id"] = alliances[i]
    tm = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ts))
    return {"killmail_id": kid,
            "zkb": {"npc": npc, "totalValue": 5000},
            "esi": {"killmail_time": tm, "solar_system_id": system,
                    "victim": {"character_id": victim_id},
                    "attackers": att}}


class Base(unittest.TestCase):
    def setUp(self):
        self.now = 1_800_000_000.0
        self._save = (app.recent, app.active, app.ended, app.systems, app.names,
                      app.MIN_KILLS, app.MIN_PILOTS, app.GANG_MIN, app.GANG_MAX,
                      app.WINDOW, app.KEEP, app.HEAT_KEEP, app.EXCLUDE)
        app.recent = {}
        app.active = {}
        app.ended = []
        app.systems = {1: {"name": "S1", "sec": 0.9, "region": "R"},
                       2: {"name": "S2", "sec": -0.2, "region": "R"},
                       3: {"name": "S3", "sec": 0.3, "region": "R"}}
        app.names = {}
        app.MIN_KILLS, app.MIN_PILOTS = 10, 20
        app.GANG_MIN, app.GANG_MAX = 3, 40
        app.WINDOW, app.KEEP, app.HEAT_KEEP = 900, 1800, 1800
        app.EXCLUDE = {99004804}

    def tearDown(self):
        (app.recent, app.active, app.ended, app.systems, app.names,
         app.MIN_KILLS, app.MIN_PILOTS, app.GANG_MIN, app.GANG_MAX,
         app.WINDOW, app.KEEP, app.HEAT_KEEP, app.EXCLUDE) = self._save


class ParseTests(Base):
    def test_valid_kill(self):
        k = app.parse(mk_msg(10, self.now - 60, 30000142, [7, 8], victim=9), now=self.now)
        self.assertEqual(k["id"], 10)
        self.assertEqual(k["system"], 30000142)
        self.assertEqual(k["attackers"], {7, 8})
        self.assertEqual(k["pilots"], {7, 8, 9})
        self.assertEqual(k["isk"], 5000)

    def test_npc_and_empty_skipped(self):
        self.assertIsNone(app.parse(mk_msg(10, self.now, 1, [7], npc=True), now=self.now))
        self.assertIsNone(app.parse({"killmail_id": 1}, now=self.now))

    def test_old_kill_skipped(self):
        old = self.now - app.KEEP - 1
        self.assertIsNone(app.parse(mk_msg(10, old, 1, [7]), now=self.now))
        fresh = self.now - app.KEEP + 1
        self.assertIsNotNone(app.parse(mk_msg(11, fresh, 1, [7]), now=self.now))

    def test_invalid_field_types_rejected(self):
        msg = mk_msg(10, self.now - 60, 30000142, [7, 8])
        msg["esi"]["solar_system_id"] = '30000142"><img src=x onerror=alert(1)>'
        self.assertIsNone(app.parse(msg, now=self.now))
        msg = mk_msg(10, self.now - 60, 30000142, [7, 8])
        msg["killmail_id"] = {"bad": 1}
        self.assertIsNone(app.parse(msg, now=self.now))
        msg = mk_msg(10, self.now - 60, 30000142, [7, 8])
        msg["esi"] = "not a dict"
        self.assertIsNone(app.parse(msg, now=self.now))

    def test_bad_isk_and_ids_ignored(self):
        msg = mk_msg(10, self.now - 60, 30000142, [7, 8])
        msg["zkb"]["totalValue"] = "lots"
        msg["esi"]["attackers"][0]["character_id"] = {"bad": 1}
        msg["esi"]["victim"]["ship_type_id"] = "bad"
        k = app.parse(msg, now=self.now)
        self.assertIsNotNone(k)
        self.assertEqual(k["isk"], 0)
        self.assertEqual(k["attackers"], {8})
        self.assertIsNone(k["vship"])

    def test_naive_kill_time_treated_as_utc(self):
        msg = mk_msg(10, self.now - 60, 30000142, [7])
        msg["esi"]["killmail_time"] = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(self.now - 60))
        k = app.parse(msg, now=self.now)
        self.assertIsNotNone(k)
        self.assertAlmostEqual(k["ts"], self.now - 60, places=0)

    def test_excluded_alliance(self):
        msg = mk_msg(10, self.now, 1, [7, 8], alliances=[99004804, 123])
        self.assertIsNone(app.parse(msg, now=self.now))
        msg = mk_msg(11, self.now, 1, [7], victim=9, alliances=[99004804])
        self.assertIsNone(app.parse(msg, now=self.now))
        app.EXCLUDE = set()
        self.assertIsNotNone(app.parse(msg, now=self.now))


class FightTests(Base):
    def add_fight(self, n_kills, n_pilots, system=1, start=None, step=10):
        start = self.now - n_kills * step if start is None else start
        for i in range(n_kills):
            attackers = [100 + j for j in range(max(1, n_pilots - 1))]
            victim = 100 + n_pilots - 1
            k = mk_kill(system, 1000 + i, start + i * step, attackers, victim=victim)
            app.add(k)

    def test_below_kill_threshold(self):
        self.add_fight(9, 25)
        app.evaluate(self.now)
        self.assertEqual(app.active, {})

    def test_below_pilot_threshold(self):
        self.add_fight(10, 19)
        app.evaluate(self.now)
        self.assertEqual(app.active, {})

    def test_at_thresholds(self):
        self.add_fight(10, 20)
        app.evaluate(self.now)
        self.assertIn(1, app.active)
        v = app.view(app.active[1])
        self.assertEqual(v["kills"], 10)
        self.assertEqual(v["pilots"], 20)
        self.assertEqual(v["name"], "S1")

    def test_old_kills_inside_window_only(self):
        self.add_fight(10, 20, start=self.now - 901)
        app.evaluate(self.now)
        self.assertEqual(app.active, {})
        self.add_fight(10, 20, system=2, start=self.now - 899)
        app.evaluate(self.now)
        self.assertIn(2, app.active)

    def test_duplicates_do_not_count(self):
        for _ in range(20):
            k = mk_kill(1, 555, self.now - 10, list(range(100, 119)), victim=999)
            app.add(k)
        app.evaluate(self.now)
        self.assertEqual(app.active, {})

    def test_fight_ends_and_keeps_snapshot(self):
        self.add_fight(10, 20)
        app.evaluate(self.now)
        self.assertIn(1, app.active)
        later = self.now + app.WINDOW + 1
        app.evaluate(later)
        self.assertNotIn(1, app.active)
        self.assertEqual(len(app.ended), 1)
        self.assertEqual(app.ended[0]["ended"], later)
        v = app.view(app.ended[0])
        self.assertEqual(v["kills"], 10)
        self.assertEqual(v["ended"], later)

    def test_recent_pruned_after_keep(self):
        k = mk_kill(1, 5, self.now - 100, [100, 101])
        app.add(k)
        app.evaluate(self.now + app.KEEP + 200)
        self.assertNotIn(1, app.recent)

    def test_active_window_shrinks(self):
        self.add_fight(10, 20)
        app.evaluate(self.now)
        self.assertIn(1, app.active)
        app.evaluate(self.now + app.WINDOW + 50)
        self.assertNotIn(1, app.active)


class GangTests(Base):
    def test_basic_gang(self):
        app.add(mk_kill(1, 1, self.now - 120, [1, 2, 3]))
        app.add(mk_kill(2, 2, self.now - 60, [1, 2, 4]))
        gs = app.gangs(self.now)
        self.assertEqual(len(gs), 1)
        self.assertEqual(gs[0]["kills"], 2)
        self.assertEqual(gs[0]["pilots"], 4)
        self.assertEqual(gs[0]["trail"], [1, 2])
        self.assertEqual(gs[0]["system_id"], 2)
        self.assertEqual(gs[0]["ago"], 1)

    def test_two_pilots_not_gang(self):
        app.add(mk_kill(1, 1, self.now - 120, [1, 2]))
        app.add(mk_kill(1, 2, self.now - 60, [1, 2]))
        self.assertEqual(app.gangs(self.now), [])

    def test_single_kill_not_gang(self):
        app.add(mk_kill(1, 1, self.now - 120, [1, 2, 3]))
        self.assertEqual(app.gangs(self.now), [])

    def test_two_different_groups_stay_separate(self):
        app.add(mk_kill(1, 1, self.now - 200, [1, 2, 3]))
        app.add(mk_kill(1, 2, self.now - 190, [1, 2, 3]))
        app.add(mk_kill(2, 3, self.now - 100, [11, 12, 13]))
        app.add(mk_kill(2, 4, self.now - 90, [11, 12, 13]))
        gs = app.gangs(self.now)
        self.assertEqual(len(gs), 2)
        self.assertEqual(sorted(g["kills"] for g in gs), [2, 2])
        self.assertEqual(sorted(g["pilots"] for g in gs), [3, 3])

    def test_one_shared_attacker_does_not_merge(self):
        app.add(mk_kill(1, 1, self.now - 200, [1, 2, 3]))
        app.add(mk_kill(1, 2, self.now - 190, [1, 2, 3]))
        app.add(mk_kill(2, 3, self.now - 100, [1, 4, 5]))
        app.add(mk_kill(2, 4, self.now - 90, [1, 4, 5]))
        self.assertEqual(len(app.gangs(self.now)), 2)

    def test_transitive_merge_of_two_groups(self):
        app.add(mk_kill(1, 1, self.now - 300, [1, 2, 3]))
        app.add(mk_kill(1, 2, self.now - 290, [1, 2, 3]))
        app.add(mk_kill(2, 3, self.now - 200, [11, 12, 13]))
        app.add(mk_kill(2, 4, self.now - 190, [11, 12, 13]))
        app.add(mk_kill(3, 5, self.now - 100, [1, 2, 11, 12]))
        gs = app.gangs(self.now)
        self.assertEqual(len(gs), 1)
        self.assertEqual(gs[0]["kills"], 5)
        self.assertEqual(gs[0]["pilots"], 6)

    def test_duplicate_kill_ids_not_counted(self):
        k = mk_kill(1, 1, self.now - 120, [1, 2, 3])
        app.add(k)
        app.recent[1][1] = k
        self.assertEqual(app.gangs(self.now), [])

    def test_old_kills_ignored(self):
        app.add(mk_kill(1, 1, self.now - app.HEAT_KEEP - 10, [1, 2, 3]))
        app.add(mk_kill(1, 2, self.now - app.HEAT_KEEP - 5, [1, 2, 3]))
        self.assertEqual(app.gangs(self.now), [])

    def test_over_max_pilots_excluded(self):
        a = [1, 2] + list(range(100, 138))
        b = [1, 2] + list(range(200, 212))
        self.assertEqual(len(a), 40)
        app.add(mk_kill(1, 1, self.now - 120, a))
        app.add(mk_kill(1, 2, self.now - 60, b))
        self.assertEqual(app.gangs(self.now), [])

    def test_kill_with_too_many_attackers_skipped(self):
        app.add(mk_kill(1, 1, self.now - 120, list(range(1, 42))))
        app.add(mk_kill(1, 2, self.now - 60, list(range(1, 42))))
        self.assertEqual(app.gangs(self.now), [])

    def test_trail_deduplicates_consecutive_systems(self):
        app.add(mk_kill(1, 1, self.now - 300, [1, 2, 3]))
        app.add(mk_kill(1, 2, self.now - 200, [1, 2, 3]))
        app.add(mk_kill(2, 3, self.now - 100, [1, 2, 3]))
        gs = app.gangs(self.now)
        self.assertEqual(gs[0]["trail"], [1, 2])


class AuthHelperTests(Base):
    def test_safe_return(self):
        bad = (None, 5, "https://evil.example/", "//evil.example/", "/\\evil",
               "/x\r\nSet-Cookie: a=b", "/x\x00")
        for value in bad:
            self.assertEqual(app.safe_return(value), "/")
        self.assertEqual(app.safe_return("/?a=1#frag"), "/?a=1#frag")

    def test_valid_id(self):
        for value in (1, 30000142):
            self.assertTrue(app.valid_id(value))
        for value in (None, True, 0, -1, "1", 1.5):
            self.assertFalse(app.valid_id(value))


if __name__ == "__main__":
    unittest.main()
