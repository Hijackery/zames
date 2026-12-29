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
    fight = {
        "system_id": 30000142, "name": "Jita", "sec": 0.9, "region": "The Forge",
        "kills": 4, "pilots": 30, "isk": 2300000000,
        "bars": [0] * 10 + [1, 1, 2], "minutes": 12, "trend": 2,
        "alliances": [{"id": 1, "name": "Alpha"}, {"id": 2, "name": "Bravo"}, {"id": 3, "name": "Charlie"}],
        "dark": False, "ships": ships(sides),
    }
    darkfight = dict(fight, system_id=30004444, name="Perimeter", sec=0.5, region="The Forge",
                     dark=True, alliances=[{"id": 99004804, "name": "DarkSide."}],
                     bars=[0] * 14 + [1], trend=1)
    gang = {
        "system_id": 30000144, "trail": [30000142, 30000144], "kills": 3, "pilots": 5,
        "isk": 600000000, "ago": 1, "alliances": [{"id": 10, "name": "Alpha"}], "dark": False,
        "ships": ships([side("Alpha", [(1, "Alpha")], [{"id": 10, "name": "Rifter", "n": 5}],
                             [{"id": 12, "name": "Ishtar", "n": 2}], 600000000, [])]),
    }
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
        "exclude": [], "active": [fight, darkfight], "ended": [], "gangs": [gang],
        "heat": heat, "heat_by": heat_by, "heat_window": 30,
        "heat_periods": ["15", "30", "60", "180", "360"],
        "names": {"30000142": {"name": "Jita", "sec": 0.9, "region": "The Forge"},
                  "30004444": {"name": "Perimeter", "sec": 0.5, "region": "The Forge"},
                  "30000144": {"name": "Iidoken", "sec": 0.6, "region": "The Forge"}},
        "alliance_profiles": profiles,
    }
    map_data = {
        "systems": [
            [30000142, 0, 0, 0.9, "Jita", "The Forge"],
            [30004444, 100, 100, 0.5, "Perimeter", "The Forge"],
            [30000144, 200, 50, 0.6, "Iidoken", "The Forge"],
        ],
        "gates": [[30000142, 30004444], [30004444, 30000144]],
    }
    return fights, map_data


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
            exe = "/usr/bin/chromium" if Path("/usr/bin/chromium").exists() else None
            browser = p.chromium.launch(headless=True, **({"executable_path": exe} if exe else {}))
            errors = []

            def setup_routes(page):
                page.route("**/api/fights", lambda r: r.fulfill(
                    status=200, content_type="application/json", body=json.dumps(fights)))
                page.route("**/api/map", lambda r: r.fulfill(
                    status=200, content_type="application/json", body=json.dumps(map_data)))
                page.route("**/images.evetech.net/**", lambda r: r.fulfill(
                    status=200, content_type="image/png", body=PNG_1X1))
                page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e: errors.append(str(e)))

            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            setup_routes(page)
            page.goto(base, wait_until="networkidle")
            page.wait_for_selector("#list .card")
            assert page.locator("#list .card").count() == 2, page.locator("#list .card").count()
            assert "src=\"app.js\"" in page.content() and "href=\"app.css\"" in page.content()
            assert page.locator("#mapTableWrap table").count() == 1
            assert page.locator("#mapTableWrap tbody tr").count() >= 2

            card = page.locator("#list .card").first
            card.click()
            page.wait_for_timeout(350)
            assert card.locator(".br-tab").count() == 3
            assert card.locator(".br-bside").count() == 3
            assert "флот в киллмейлах" in card.inner_text().lower()
            card.locator('[data-br-tab="losses"]').click()
            assert "потеряно" in card.inner_text()
            card.locator('[data-br-tab="corps"]').click()
            text = card.inner_text()
            assert "Corp Alpha" in text and "предположительно" in text.lower()
            assert "Dotlan" in text and "войны Dotlan" in text and "war 777" in text
            assert card.locator(".br-corp-items a").count() >= 1
            card.locator('[data-br-tab="fleet"]').click()
            assert card.locator(".spark i").first.evaluate("el => el.style.height") != ""

            page.locator("#filterToggle").click()
            assert page.locator("#filterPanel").is_visible()
            assert page.locator("#fDark").is_checked()
            page.locator("#fDark").uncheck()
            page.wait_for_timeout(200)
            assert page.locator("#list .card").count() == 3
            assert "Perimeter" in page.locator("#list").inner_text()
            page.locator("#fDark").check()
            page.locator("#filterDone").click()

            page.locator("#map").focus()
            page.evaluate("openMapPop(30000142, 140, 140)")
            page.wait_for_selector("#mapPop:not([hidden])")
            assert page.evaluate("document.activeElement.id") == "mapPop"
            page.locator('#mapPop [data-br-tab="corps"]').click()
            assert "Dotlan" in page.locator("#mapPop").inner_text()
            page.keyboard.press("Escape")
            assert page.locator("#mapPop").is_hidden()
            assert page.evaluate("document.activeElement.id") == "map"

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
            widths = mpage.evaluate("[document.documentElement.scrollWidth, innerWidth]")
            assert widths[0] <= widths[1] + 1, widths
            mpage.locator("#filterToggle").click()
            assert mpage.locator("#filterPanel").is_visible()
            mpage.locator("#filterDone").click()
            mpage.locator("#list .card").first.click()
            mpage.wait_for_timeout(300)
            assert mpage.locator("#list .card").first.locator(".br-tab").count() == 3
            assert not merrors, merrors
            mobile.close()
            browser.close()
    finally:
        srv.shutdown()
        srv.server_close()
    print("UI e2e OK")


if __name__ == "__main__":
    main()
