"""Playwright UI smoke with mocked API data (no external network needed)."""
import base64
import json
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from playwright.sync_api import sync_playwright  # noqa: E402
import app  # noqa: E402

PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)


def side(name, alliances, used, lost, isk, corps):
    return {
        "key": alliances[0][0],
        "name": name,
        "alliances": [{"id": i, "name": n} for i, n in alliances],
        "corps": [{"id": i, "name": n} for i, n in corps],
        "estimated": True,
        "kills_lost": sum(x["n"] for x in lost),
        "isk_lost": isk,
        "lost_total": sum(x["n"] for x in lost),
        "used_total": sum(x["n"] for x in used),
        "ships_lost": lost,
        "ships_used": used,
        "ships_in_battle": sum(x["n"] for x in used),
        "isk_destroyed": isk // 2,
        "pilots_lost": [],
        "pilots_attacked": [],
        "pilots": [],
    }


def ships(sides):
    lost, used = [], []
    for s in sides:
        for t in s["ships_lost"]:
            lost.append(t)
        for t in s["ships_used"]:
            used.append(t)
    total = lambda xs: sum(x["n"] for x in xs)
    return {"lost": lost, "used": used, "lost_total": total(lost), "used_total": total(used),
            "loss_sides": [], "battle_sides": sides}


def fixture():
    sides = [
        side("Alpha", [(1, "Alpha")], [{"id": 10, "name": "Rifter", "n": 3}],
             [{"id": 10, "name": "Rifter", "n": 2}], 1200000000, [(500, "Corp Alpha")]),
        side("Bravo + Charlie", [(2, "Bravo"), (3, "Charlie")],
             [{"id": 11, "name": "Muninn", "n": 4}, {"id": 12, "name": "Ishtar", "n": 2}],
             [{"id": 11, "name": "Muninn", "n": 1}], 800000000, [(600, "Corp Bravo"), (601, "Corp Charlie")]),
        side("Delta", [(4, "Delta")], [{"id": 12, "name": "Ishtar", "n": 2}],
             [{"id": 12, "name": "Ishtar", "n": 1}], 300000000, [(700, "Corp Delta")]),
    ]
    pilot_lost = {"id": 101, "name": "Pilot Lost", "corp_id": 500, "corp_name": "Corp Alpha",
                  "ship_id": 10, "ship_name": "Rifter", "kill_id": 9001, "isk": 600000,
                  "damage": 0, "damage_taken": 900, "role": "Прочее", "lost": True}
    pilot_attacker = {"id": 201, "name": "Pilot Attacker", "corp_id": 600, "corp_name": "Corp Bravo",
                      "ship_id": 11, "ship_name": "Muninn", "damage": 1200,
                      "weapon": 100, "weapon_name": "Blaster", "role": "Прочее", "lost": False}
    sides[0]["pilots_lost"] = [pilot_lost]
    sides[0]["pilots"] = [pilot_lost]
    sides[1]["pilots_lost"] = []
    sides[1]["pilots_attacked"] = [pilot_attacker]
    sides[1]["pilots"] = [pilot_attacker]
    fight = {
        "system_id": 30000142, "name": "Jita", "sec": 0.9, "region": "The Forge",
        "kills": 4, "pilots": 30, "isk": 2300000000,
        "bars": [0] * 10 + [1, 1, 2], "minutes": 12, "trend": 2,
        "alliances": [{"id": 1, "name": "Alpha"}, {"id": 2, "name": "Bravo"}, {"id": 3, "name": "Charlie"}],
        "dark": False, "ships": ships(sides),
        "kill_list": [
            {"ts": 1800000000, "pilot": "Pilot Lost", "pilot_id": 101,
             "ship_id": 10, "ship_name": "Rifter", "role": "Прочее",
             "isk": 120000000, "id": 9001, "final_blow": "Pilot Attacker",
             "final_blow_id": 201, "damage_taken": 900, "n_attackers": 3,
             "items": [{"type_id": 519, "name": "Gyrostabilizer II",
                        "flag": 19, "destroyed": 1, "dropped": 0}]},
            {"ts": 1800000060, "pilot": "Pilot Two", "pilot_id": 102,
             "ship_id": 11, "ship_name": "Muninn", "role": "Прочее",
             "isk": 250000000, "id": 9002, "final_blow": "Pilot Attacker",
             "final_blow_id": 201, "damage_taken": 1200, "n_attackers": 4,
             "items": []},
        ],
    }
    darkfight = dict(fight, system_id=30004444, name="Perimeter", sec=0.5, region="The Forge",
                     dark=True, alliances=[{"id": 99004804, "name": "DarkSide."}],
                     bars=[0] * 14 + [1], trend=1)
    gang = {
        "system_id": 30000144, "trail": [30000142, 30000144],
        "trail_meta": [{"system_id": 30000142, "kills": 1}, {"system_id": 30000144, "kills": 2}],
        "kills": 3, "pilots": 5,
        "isk": 600000000, "ago": 1, "alliances": [{"id": 10, "name": "Alpha"}], "dark": False,
        "ships": ships([side("Alpha", [(1, "Alpha")], [{"id": 10, "name": "Rifter", "n": 5}],
                             [{"id": 12, "name": "Ishtar", "n": 2}], 600000000, [])]),
    }
    camp = {
        "type": "camp", "system_id": 30000145, "kills": 3, "pilots": 2,
        "isk": 900000000, "ago": 2, "minutes": 4,
        "alliances": [{"id": 10, "name": "Alpha"}], "dark": False,
        "ships": ships([side("Alpha", [(1, "Alpha")], [{"id": 10, "name": "Rifter", "n": 3}],
                              [{"id": 12, "name": "Ishtar", "n": 3}], 900000000, [])]),
        "attackers": [{"id": 7, "name": "Pilot Alpha", "kills": 3},
                      {"id": 8, "name": "Pilot Bravo", "kills": 2}],
        "victims": [{"id": 9, "name": "Victim One", "ship_id": 12, "ship": "Ishtar",
                     "alliance_id": 2, "alliance": "Bravo", "isk": 300000000,
                     "kill_id": 555, "ago": 2},
                    {"id": 10, "name": "Victim Two", "ship_id": 12, "ship": "Ishtar",
                     "alliance_id": 2, "alliance": "Bravo", "isk": 300000000,
                     "kill_id": 556, "ago": 3},
                    {"id": 11, "name": "Victim Three", "ship_id": 12, "ship": "Ishtar",
                     "alliance_id": 2, "alliance": "Bravo", "isk": 300000000,
                     "kill_id": 557, "ago": 4}],
    }
    wormfight = dict(fight, system_id=30000001, name="J100001", sec=-1.0, region="A821-A",
                     dark=False, alliances=[{"id": 5, "name": "Wormhole"}],
                     bars=[0] * 12 + [2, 1, 1], trend=1)
    ended = dict(fight, ended=time.time() - 600, bars=[0] * 12 + [1, 1, 1], trend=1)
    heat = [[30000142, 4, 1, 0], [30004444, 1, 1, 1], [30000144, 3, 1, 0]]
    heat_by = {str(m): heat for m in (15, 30, 60, 180, 360)}
    profiles = {"1": {
        "id": 1, "name": "Alpha", "ticker": "ALPH", "source": "ESI+Dotlan",
        "dotlan": {"members": 510, "founded": "2014-10-01"},
        "dotlan_url": "https://evemaps.dotlan.net/alliance/Alpha",
        "wars_url": "https://evemaps.dotlan.net/alliance/Alpha/wars",
        "corporations": [{"id": 500, "name": "Corp Alpha"}],
        "wars": [{"id": 777, "date": "2026-01-02",
                  "aggressor": {"kind": "alliance", "name": "Enemy"},
                  "defender": {"kind": "alliance", "name": "Alpha"}}],
    }}
    fights = {
        "feed_ok": True, "rule": [10, 20], "window": 15, "gang_rule": [3, 40], "gang_window": 30,
        "exclude": [], "active": [fight, darkfight, wormfight], "ended": [ended], "gangs": [gang],
        "camps": [camp],
        "heat": heat, "heat_by": heat_by, "heat_window": 30,
        "heat_periods": ["15", "30", "60", "180", "360"],
        "names": {"30000142": {"name": "Jita", "sec": 0.9, "region": "The Forge"},
                  "30004444": {"name": "Perimeter", "sec": 0.5, "region": "The Forge"},
                  "30000144": {"name": "Iidoken", "sec": 0.6, "region": "The Forge"},
                  "30000145": {"name": "Aunenen", "sec": 0.7, "region": "The Forge"},
                  "30000001": {"name": "J100001", "sec": -1.0, "region": "A821-A"}},
        "alliance_profiles": profiles,
    }
    map_data = {
        "systems": [
            [30000142, 0, 0, 0.9, "Jita", "The Forge"],
            [30004444, 100, 100, 0.5, "Perimeter", "The Forge"],
            [30000144, 200, 50, 0.6, "Iidoken", "The Forge"],
            [30000145, 250, 150, 0.7, "Aunenen", "The Forge"],
            [30000001, 300, 200, -1.0, "J100001", "A821-A", 1],
        ],
        "gates": [[30000142, 30004444], [30004444, 30000144]],
    }
    return fights, map_data


STATUS = {
    "ok": True, "source": "status.eveonline.com", "url": "https://status.eveonline.com/",
    "indicator": "none", "description": "All Systems Operational",
    "tranquility": {"id": "tr", "name": "Tranquility", "status": "operational",
                    "group": "", "is_group": True},
    "components": [
        {"id": "tr", "name": "Tranquility", "status": "operational", "group": "",
         "is_group": True},
        {"id": "gs", "name": "Game Server", "status": "operational", "group": "Tranquility",
         "is_group": False},
        {"id": "esi", "name": "EVE Swagger Interface (ESI)", "status": "degraded_performance",
         "group": "", "is_group": False},
    ],
    "incidents": [], "scheduled_maintenances": [], "fetched_at": 1,
}


def main():
    fights, map_data = fixture()
    app.RATE_LIMIT_PER_MIN, app.RATE_BURST = 6000, 1000
    app.rate_buckets.clear()
    srv = app.BoundedThreadingHTTPServer(("127.0.0.1", 0), app.Web)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    port = srv.server_address[1]
    base = f"http://127.0.0.1:{port}/"
    try:
        with sync_playwright() as p:
            exe = next((c for c in ("/usr/bin/chromium", r"C:\Program Files\Google\Chrome\Application\chrome.exe") if Path(c).exists()), None)
            browser = p.chromium.launch(headless=True, **({"executable_path": exe} if exe else {}))
            errors = []

            def setup_routes(page):
                page.add_init_script("Object.defineProperty(navigator,'share',{configurable:true,value:undefined});")
                page.context.route("**/api/fights", lambda r: r.fulfill(
                    status=200, content_type="application/json", body=json.dumps(fights)))
                page.context.route("**/api/stream*", lambda r: r.fulfill(
                    status=200, content_type="text/event-stream", body=": ok\n\n"))
                page.context.route("**/api/stats*", lambda r: r.fulfill(
                    status=200, content_type="application/json", body=json.dumps({
                        "hours": 6, "starts": [1767225600 + i * 3600 for i in range(6)],
                        "counts": [1, 0, 3, 2, 0, 4], "total": 10,
                        "top": [{"system_id": 30000142, "name": "Jita", "region": "The Forge", "sec": 0.95, "kills": 4}],
                        "region": "", "ally": ""})))
                page.context.route("**/api/map", lambda r: r.fulfill(
                    status=200, content_type="application/json", body=json.dumps(map_data)))
                page.context.route("**/api/status", lambda r: r.fulfill(
                    status=200, content_type="application/json", body=json.dumps(STATUS)))
                def news_route(r):
                    url = r.request.url
                    title = "Test Patch Notes" if "patch-notes" in url else "Test EVE News"
                    r.fulfill(status=200, content_type="application/json",
                               body=json.dumps({"items": [{"title": title,
                                                           "link": "https://www.eveonline.com/news/view/test"}]}))
                page.context.route("**/api/news*", news_route)
                page.context.route("**/api/me", lambda r: r.fulfill(
    status=200, content_type="application/json", body=json.dumps({
        "sso": True, "logged_in": True, "full_access": True,
        "character_id": 123, "name": "Pilot", "csrf": "csrftoken",
        "system_id": 30000142, "system_name": "Jita", "sec": 0.9,
        "region": "The Forge", "ship": {"type_id": 10, "name": "Rifter"}})))
                page.context.route("**/api/system-kills*", lambda r: r.fulfill(
                    status=200, content_type="application/json",
                    body=json.dumps({"system": 30000142, "items": [{
                        "id": 123, "age": 120, "isk": 1200000000, "ship_id": 10, "ship": "Rifter",
                        "victim_alliance": "Alpha", "victim_corp": "Corp Alpha",
                        "attacker_count": 3, "url": "https://zkillboard.com/kill/123/"}]})))
                page.context.route("**/images.evetech.net/**", lambda r: r.fulfill(
                    status=200, content_type="image/png", body=PNG_1X1))
                page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e: errors.append(str(e)))

            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            setup_routes(page)
            page.goto(base, wait_until="load")
            page.wait_for_selector("#list .card")
            assert page.locator("#legend").evaluate("el => el.classList.contains('is-collapsed')")
            assert page.locator("#legendToggle").text_content() == "Показать"
            assert page.locator("#legendToggle").get_attribute("aria-expanded") == "false"
            assert page.locator("#legendBody").is_hidden()
            page.locator("#legendToggle").click()
            assert not page.locator("#legend").evaluate("el => el.classList.contains('is-collapsed')")
            assert page.locator("#legendToggle").text_content() == "Скрыть"
            assert page.locator("#legendToggle").get_attribute("aria-expanded") == "true"
            assert page.locator("#legendBody").is_visible()
            page.locator("#legendToggle").click()
            assert page.locator("#legendToggle").text_content() == "Показать"
            assert page.locator("#legendBody").is_hidden()
            assert page.locator('[data-mode-link="main"]').inner_text() == "New Eden"
            assert page.locator('[data-mode-link="wormhole"]').inner_text() == "Wormholes"
            page.locator("#helpBtn").click()
            assert page.locator("#helpBox .help-card").count() >= 6
            assert page.locator("#helpBox .help-changelog").get_attribute("open") is None
            assert page.locator("#helpBox .help-changelog summary").text_content() == "История версий"
            assert page.locator("#helpBox .help-version").text_content().startswith("Версия")
            page.locator("#tourStart").click()
            count = int(page.locator("#tourCount").inner_text().split()[-1])
            assert count >= 6
            for step in range(1, count):
                page.locator("#tourNext").click()
                actual = page.locator("#tourCount").inner_text()
                assert actual.casefold().startswith(f"шаг {step + 1} "), (step + 1, actual)
            page.locator("#tourNext").click()
            assert page.locator("#tourCard").count() == 0
            assert page.locator("#list .card").count() == 3, page.locator("#list .card").count()
            assert page.locator("#list .card.camp").count() == 1
            assert page.locator("#statCamps").text_content() == "1"
            assert "src=\"/app.js\"" in page.content() and "href=\"/app.css\"" in page.content()
            assert page.evaluate("document.documentElement.lang") == "ru"
            assert page.locator("#langToggle").inner_text() == "EN"
            page.locator("#langToggle").click()
            assert page.evaluate("document.documentElement.lang") == "en"
            assert page.locator("#langToggle").inner_text() == "RU"
            assert page.locator(".skip-link").inner_text() == "To battle feed"
            page.locator("#langToggle").click()
            assert page.evaluate("document.documentElement.lang") == "ru"
            assert page.locator("#langToggle").inner_text() == "EN"
            assert page.locator("#mapTableWrap table").count() == 1
            assert page.locator("#mapTableWrap tbody tr").count() >= 3
            assert "Кемп" in page.locator("#mapTableWrap").text_content()
            page.locator("#feedPill").hover()
            page.wait_for_selector("#statusPop:not([hidden])")
            page.wait_for_selector("#statusPop .status-section")
            status_text = page.locator("#statusPop").text_content()
            assert "Статус EVE Online" in status_text and "Все системы работают" in status_text
            assert "Tranquility" in status_text and "Game Server" in status_text
            assert "Замедление" in status_text
            assert page.locator("#feedPill").get_attribute("aria-expanded") == "true"
            page.keyboard.press("Escape")
            assert page.locator("#statusPop").is_hidden()
            assert page.evaluate("document.activeElement.id") == "feedPill"
            page.locator("#feedPill").focus()
            page.keyboard.press("Enter")
            page.wait_for_selector("#statusPop:not([hidden])")
            page.keyboard.press("Escape")
            assert page.locator("#statusPop").is_hidden()
            assert page.evaluate("document.activeElement.id") == "feedPill"
            assert page.locator("#ticker").is_visible()
            ticker_text = page.locator("#ticker").inner_text()
            assert "Test EVE News" in ticker_text
            assert "сводка" in ticker_text.lower()
            assert "Jita" in ticker_text and "сторон: 3" in ticker_text
            assert "система" in ticker_text.lower() and "ганг" in ticker_text.lower()
            assert "кемп" in ticker_text.lower()
            assert page.locator('#ticker a[href*="zkillboard.com/system/30000142"]').count() >= 1
            assert page.locator(".ticker-track").evaluate("el => el.style.animationDuration") != ""

            url_before_feed = page.url
            card = page.locator("#list .card").first
            assert card.locator(".card-sub .card-side").count() == 3
            card.click()
            page.wait_for_timeout(350)
            assert card.locator(".br-tab").count() == 4
            assert card.locator(".br-sides").count() == 0
            assert card.locator(".card-stats").count() == 0
            assert card.locator(".br-bside").count() == 3
            assert "Alpha" not in card.locator(".card-fc").inner_text()
            assert "АЛЬЯНСЫ" not in card.locator(".card-detail").inner_text().upper()
            assert "флот в киллмейлах" in card.inner_text().lower()
            parties = card.locator(".card-parties").inner_text().upper()
            assert "АЛЬЯНСЫ" in parties and "КОРПОРАЦИИ" in parties
            assert card.locator(".card-parties .party-chip").count() >= 1
            assert "СИСТЕМА" in card.locator(".card-detail").inner_text().upper()
            assert card.locator('.card-links a[href*="evemaps.dotlan.net/system/Jita"]').count() == 1
            card.locator(".card-more .kill-feed[data-kills] .kill-row").first.wait_for()
            assert card.locator('.card-more a.kill-row[href*="zkillboard.com/kill/123"]').count() >= 1
            with page.expect_popup() as popup_info:
                card.locator('[data-br-open]').click()
            popup = popup_info.value
            popup.wait_for_load_state('load')
            deadline = time.time() + 5
            while time.time() < deadline and not popup.title().startswith('Battle report'):
                page.wait_for_timeout(50)
            assert popup.title().startswith('Battle report')
            assert 'br=1' in popup.url
            popup.wait_for_selector('.br-team')
            report_url = popup.url
            popup.locator('[data-br-tab]').nth(2).click()
            popup.wait_for_timeout(120)
            assert popup.url == report_url
            popup.locator('[data-br-tab]').nth(0).click()
            assert popup.locator('.br-team-name a[href*="zkillboard.com/alliance/"]').count() >= 1
            assert popup.locator('.br-pilot-name[href*="zkillboard.com/character/"]').count() >= 1
            assert popup.locator('.br-pilot-ship-name[href*="zkillboard.com/ship/"]').count() >= 1
            assert popup.locator('.br-corp-row-name[href*="zkillboard.com/corporation/"]').count() >= 1
            assert popup.locator('.br-pilot-row .br-logo-wrap[href*="zkillboard.com/corporation/"]').count() >= 1
            popup.locator('[data-br-export-toggle]').click()
            assert popup.locator('[data-br-export-png]').is_visible()
            assert popup.locator('[data-br-export-jpeg]').is_visible()
            with popup.expect_download() as dl_info:
                popup.locator('[data-br-export-png]').click()
            dl = dl_info.value
            assert dl.suggested_filename.endswith('.png')
            assert Path(dl.path()).read_bytes()[:8] == b'\x89PNG\r\n\x1a\n'
            with popup.expect_download() as dl_info:
                popup.locator('[data-br-export-jpeg]').click()
            dl = dl_info.value
            assert dl.suggested_filename.endswith('.jpg')
            assert Path(dl.path()).read_bytes()[:3] == b'\xff\xd8\xff'
            popup.close()
            assert page.url == url_before_feed
            card.locator('[data-br-tab="losses"]').click()
            assert "потеряно" in card.inner_text()
            card.locator('[data-br-tab="corps"]').click()
            text = card.inner_text()
            assert "Corp Alpha" in text and "предположительно" in text.lower()
            assert "Dotlan" in text and "войны Dotlan" in text and "war 777" in text
            assert card.locator(".br-corp-items a").count() >= 1
            card.locator('[data-br-tab="fleet"]').click()
            assert card.locator(".spark i").first.evaluate("el => el.style.height") != ""
            assert card.locator(".card-share").count() == 1
            card.locator('[data-br-tab="analytics"]').click()
            assert "эффективность" in card.inner_text().lower()
            assert "общий ущерб" in card.inner_text().lower()
            assert card.locator(".br-ana-row").count() == 3

            url_before_filters = page.url
            page.locator("#filterToggle").click()
            assert page.locator("#filterPanel").is_visible()
            assert page.locator("#filterPanel").get_attribute("aria-modal") == "false"
            page.locator('#kindTabs [data-kind="fight"]').click()
            assert page.locator('#kindTabs [data-kind="fight"]').get_attribute("aria-pressed") == "true"
            assert page.locator('#kindTabs [data-kind="all"]').get_attribute("aria-pressed") == "false"
            page.locator('#secTabs [data-sec="null"]').click()
            assert page.locator('#secTabs [data-sec="null"]').get_attribute("aria-pressed") == "true"
            assert page.locator('#secTabs [data-sec="all"]').get_attribute("aria-pressed") == "false"
            page.locator('#secTabs [data-sec="null"]').click()
            page.locator('#kindTabs [data-kind="all"]').click()
            page.wait_for_timeout(150)
            assert page.locator('#secTabs [data-sec="all"]').get_attribute("aria-pressed") == "true"
            assert page.locator('#kindTabs [data-kind="all"]').get_attribute("aria-pressed") == "true"
            assert page.url == url_before_filters
            assert page.locator("#fDark").is_checked()
            page.locator("#fDark").uncheck()
            page.wait_for_timeout(200)
            assert page.locator("#list .card").count() == 4
            assert "Perimeter" in page.locator("#list").inner_text()
            assert page.url == url_before_filters
            page.locator("#fDark").check()
            page.locator("#fCamps").uncheck()
            page.wait_for_timeout(200)
            assert page.locator("#list .card.camp").count() == 0
            assert page.locator("#statCamps").text_content() == "0"
            assert page.url == url_before_filters
            page.locator("#fCamps").check()
            page.wait_for_timeout(200)
            assert page.locator("#list .card.camp").count() == 1
            assert page.locator("#list").inner_text().find("J100001") < 0
            assert page.url == url_before_filters
            page.locator("#fShip").select_option("Muninn")
            page.wait_for_timeout(200)
            assert page.locator("#mapTableWrap tbody tr").count() == 1
            assert "Активен 1 фильтр" in page.locator("#fShown").inner_text()
            ticker_filtered = page.locator("#ticker").inner_text()
            assert "корабль «Muninn»" in ticker_filtered
            assert "Iidoken" not in ticker_filtered
            assert page.url == url_before_filters
            page.locator("#presetName").fill("Тяжёлые")
            page.locator("#presetSave").click()
            assert page.locator("#presetList .preset-apply").count() == 1
            page.locator("#clearFilter").click()
            page.wait_for_timeout(100)
            assert "Фильтр" not in page.locator("#ticker").inner_text()
            assert page.url == url_before_filters
            page.locator("#presetList .preset-apply").first.click()
            page.wait_for_timeout(200)
            assert page.locator("#fShip").input_value() == "Muninn"
            assert page.url == url_before_filters
            page.locator("#presetList .preset-del").first.click()
            assert page.locator("#presetList .preset-apply").count() == 0
            page.locator("#clearFilter").click()
            page.wait_for_timeout(250)
            assert "Test EVE News" in page.locator("#ticker").inner_text()
            assert page.url == url_before_filters
            page.locator("#filterDone").click()
            page.locator('[data-feed-mode="history"]').click()
            page.wait_for_timeout(200)
            assert page.locator("#list .card").count() == 1
            assert "завершён" in page.locator("#list").inner_text().lower()
            assert page.locator("#historyCount").inner_text() == "1"
            assert page.url == url_before_filters
            page.locator('[data-feed-mode="active"]').click()
            page.wait_for_selector("#list .card")
            assert page.url == url_before_filters
            camp_card = page.locator("#list .card.camp").first
            camp_card.locator(".card-meta").click()
            page.wait_for_timeout(300)
            camp_text = camp_card.inner_text()
            assert "Pilot Alpha" in camp_text and "Victim One" in camp_text
            assert camp_card.locator(".camp-victim").count() == 3
            assert camp_card.locator('.camp-pill[href*="zkillboard.com/alliance"]').count() == 0
            assert "АЛЬЯНСЫ" not in camp_text.upper()
            assert camp_card.locator('a.camp-pill[href*="zkillboard.com/character/7"]').count() == 1
            assert camp_card.locator('a.camp-victim[href*="zkillboard.com/kill/555"]').count() == 1
            camp_card.locator(".card-meta").click()
            page.wait_for_timeout(150)
            assert page.url == url_before_filters

            page.evaluate("pickOrigin(30000142)")
            assert page.url == url_before_filters
            page.evaluate("openMapPop(30000142, 140, 140)")
            assert page.url == url_before_filters
            page.wait_for_selector("#mapPop:not([hidden])")
            page.wait_for_selector("#mapPop .kill-feed[data-kills] .kill-row")
            assert "последние киллы системы" in page.locator("#mapPop").inner_text().lower()
            assert "Rifter" in page.locator("#mapPop").inner_text()
            assert page.evaluate("document.activeElement.id") == "mapPop"
            page.locator("#mapPop [data-share-system]").click()
            page.wait_for_selector("#toast:not([hidden])")
            assert page.url == url_before_filters
            page.keyboard.press("Escape")
            assert page.locator("#mapPop").is_hidden()
            assert page.url == url_before_filters
            assert page.evaluate("gangPath([30000142,30000144])") == [30000142, 30004444, 30000144]
            assert "2</b> прыжка по вратам" in page.evaluate("detailHtml(st.gangs[0],'g')")
            page.evaluate("openMapPop(30000144, 140, 140)")
            page.wait_for_selector("#mapPop:not([hidden])")
            assert "Маршрут" in page.locator("#mapPop").inner_text()
            assert "2 прыжка по вратам" in page.locator("#mapPop").inner_text()
            assert page.locator("#mapPop a[href*='evemaps.dotlan.net/route/']").count() >= 1
            page.keyboard.press("Escape")
            page.locator("#map").focus()
            page.evaluate("openMapPop(30000142, 140, 140)")
            page.wait_for_selector("#mapPop:not([hidden])")
            page.locator('#mapPop [data-br-tab="corps"]').click()
            assert "Dotlan" in page.locator("#mapPop").inner_text()
            assert page.locator("#mapPop a[href*='evemaps.dotlan.net/system/Jita']").count() >= 1
            assert page.evaluate("document.activeElement.dataset.brTab") == "corps"
            assert page.url == url_before_filters
            page.keyboard.press("Escape")
            assert page.locator("#mapPop").is_hidden()
            assert page.evaluate("document.activeElement.id") == "map"

            page.locator('[data-feed-mode="history"]').click()
            page.wait_for_timeout(150)
            assert page.locator("#list .card").count() == 1
            assert page.url == url_before_filters
            pos = page.evaluate("""() => {
                const s = sys.get(30000142), r = cv.getBoundingClientRect();
                return {x: r.left + view.x + s.x * view.k, y: r.top + view.y + s.y * view.k};
            }""")
            page.mouse.click(pos["x"], pos["y"])
            page.wait_for_selector('#list .card.is-open.is-selected[data-id="30000142"]')
            assert page.locator('[data-feed-mode="active"]').get_attribute("aria-selected") == "true"
            assert page.locator("#mapPop").is_visible()
            assert page.locator('#list .card.is-open[data-id="30000142"]').evaluate(
                "el => el.classList.contains('is-selected')")
            assert page.url == url_before_filters
            page.keyboard.press("Escape")
            assert page.url == url_before_filters

            page.goto(base + "?k=fight", wait_until="networkidle")
            page.wait_for_selector("#filterPanel")
            assert page.locator("#filterPanel").is_visible()
            assert page.evaluate("document.activeElement.id") != "filterClose"
            assert "k=fight" in page.url

            page.goto(base + "?s=30000142&share=1", wait_until="networkidle")
            page.wait_for_selector("#list .card.is-open")
            assert "s=30000142" in page.url and "share=1" in page.url
            assert "30000142" in page.evaluate("shareUrl(30000142)") and "share=1" in page.evaluate("shareUrl(30000142)")

            whpage = ctx.new_page()
            setup_routes(whpage)
            whpage.goto(base + "wormhole", wait_until="networkidle")
            whpage.wait_for_selector("#whSearchPanel:not([hidden])")
            whpage.locator("#whSearch").fill("J100001")
            assert whpage.locator("#whSuggest .sug-item").count() >= 1
            whpage.locator("#whSearch").press("Enter")
            whpage.wait_for_timeout(120)
            assert whpage.evaluate("selected") == 30000001
            assert whpage.evaluate("flashId") == 30000001
            assert whpage.locator("#whTimeline").is_visible()
            whpage.close()

            bctx = browser.new_context(viewport={"width": 1280, "height": 800})
            bpage = bctx.new_page()
            setup_routes(bpage)
            bpage.context.route("**/api/me", lambda r: r.fulfill(
                status=200, content_type="application/json", body=json.dumps({
                    "sso": True, "logged_in": True, "full_access": False,
                    "character_id": 123, "name": "Pilot", "csrf": "csrftoken",
                    "system_id": 30000142, "system_name": "Jita", "sec": 0.9,
                    "region": "The Forge", "ship": {"type_id": 10, "name": "Rifter"}})))
            bpage.goto(base, wait_until="load")
            bpage.wait_for_selector("#authBanner:not([hidden])")
            assert bpage.evaluate("document.activeElement.id") == "authPassword"
            bpage.locator("#authLogout2").focus()
            bpage.keyboard.press("Tab")
            assert bpage.evaluate("document.activeElement.id") == "authPassword"
            bpage.keyboard.press("Shift+Tab")
            assert bpage.evaluate("document.activeElement.id") == "authLogout2"
            bctx.close()

            assert not errors, errors
            ctx.close()

            mobile = browser.new_context(viewport={"width": 390, "height": 844},
                                         is_mobile=True, has_touch=True)
            mpage = mobile.new_page()
            merrors = []
            setup_routes(mpage)
            mpage.on("console", lambda m: merrors.append(m.text) if m.type == "error" else None)
            mpage.on("pageerror", lambda e: merrors.append(str(e)))
            mpage.goto(base, wait_until="networkidle")
            mpage.wait_for_selector("#list .card")
            widths = mpage.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
            overflow = mpage.evaluate("""() => [...document.querySelectorAll('*')].map(e => ({tag:e.tagName,id:e.id,cls:String(e.className),left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right})).filter(e => e.right > innerWidth + 5).slice(0,20)""")
            layout = mpage.evaluate("""() => ['html','body','.app','.topbar','.topbar-main','.ticker'].map(s => {const e=document.querySelector(s),c=getComputedStyle(e),r=e.getBoundingClientRect();return [s,r.width,c.width,c.display,c.flexDirection,c.flexWrap,c.minWidth,c.position]})""")
            assert widths[0] <= widths[1] + 1, (widths, layout, overflow[:2])
            assert mpage.locator("#ticker").is_visible()
            mpage.locator("#helpBtn").click()
            mpage.locator("#tourStart").click()
            tour_count = int(mpage.locator("#tourCount").inner_text().split()[-1])
            for step in range(1, tour_count):
                mpage.locator("#tourNext").click()
                assert mpage.locator("#tourCount").text_content().casefold().startswith(f"шаг {step + 1} ")
            mpage.locator("#tourNext").click()
            assert mpage.locator("#tourCard").count() == 0
            mpage.locator("#filterToggle").click()
            assert mpage.locator("#filterPanel").is_visible()
            assert mpage.locator("#filterPanel").get_attribute("aria-modal") == "true"
            assert mpage.locator("#filterScrim").is_visible()
            assert mpage.evaluate("document.body.classList.contains('filter-open')")
            assert mpage.evaluate("document.activeElement.id") == "filterClose"
            mpage.keyboard.press("Escape")
            mpage.wait_for_timeout(400)
            assert mpage.locator("#filterPanel").is_hidden()
            assert mpage.evaluate("document.activeElement.id") == "filterToggle"
            mpage.locator("#filterToggle").click()
            mpage.locator("#filterDone").click()
            mpage.locator("#feedPill").click()
            mpage.wait_for_selector("#statusPop:not([hidden])")
            mpage.wait_for_selector("#statusPop .status-section")
            widths = mpage.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
            assert widths[0] <= widths[1] + 1, widths
            mpage.keyboard.press("Escape")
            assert mpage.locator("#statusPop").is_hidden()
            mpage.locator("#list .card").first.click()
            mpage.wait_for_timeout(300)
            assert mpage.locator("#list .card").first.locator(".br-tab").count() == 4
            assert mpage.locator("#list .card.camp").count() == 1
            mpage.goto(base + "wormhole", wait_until="networkidle")
            mpage.wait_for_selector("#whSearchPanel:not([hidden])")
            panel = mpage.locator("#whSearchPanel")
            assert panel.evaluate("el => !!el.closest('.map-corner')")
            assert not panel.evaluate("el => el.classList.contains('is-collapsed')")
            assert mpage.locator("#whSearchBody").is_visible()
            widths = mpage.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
            assert widths[0] <= widths[1] + 1, widths
            assert not merrors, merrors
            mobile.close()
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
    print("UI e2e OK")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback
        text = traceback.format_exc()
        frames = [f for f in traceback.extract_tb(sys.exc_info()[2])
                  if f.filename.endswith("e2e_ui.py")]
        line = frames[-1].lineno if frames else 0
        msg = " | ".join(x.strip() for x in text.strip().splitlines()[-6:])[:1800]
        print(f"::error file=tests/e2e_ui.py,line={line}::{msg}")
        raise
