"""Live smoke for R2Z2, ESI and the Dotlan parser. Network required."""
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import app  # noqa: E402


def with_retries(label, fn, attempts=3, delay=3):
    last = None
    for i in range(attempts):
        try:
            value = fn()
            print(f"live {label}: OK")
            return value
        except Exception as exc:  # noqa: BLE001
            last = exc
            print(f"live {label}: attempt {i + 1} failed: {exc}", file=sys.stderr)
            if i + 1 < attempts:
                time.sleep(delay)
    raise SystemExit(f"live {label}: FAILED: {last}")


def main():
    app.UA = "zames-smoke/0.3 (ci@example.com)"

    def r2z2():
        seq = app.http(f"{app.FEED}/sequence.json")
        sequence = int(seq["sequence"])
        assert sequence > 0
        kill = app.http(f"{app.FEED}/{sequence}.json")
        assert isinstance(kill, dict) and "killmail_id" in kill
        assert isinstance(kill.get("esi"), dict) and kill["esi"].get("killmail_id") == kill["killmail_id"]
        return sequence

    with_retries("R2Z2 sequence+killmail", r2z2)

    def esi():
        names = app.esi_names([30000142, 99004804])
        assert names.get(30000142) == "Jita", names
        assert names.get(99004804) == "DarkSide.", names
        return names

    with_retries("ESI universe/names", esi)

    def dotlan():
        raw, final = app.fetch_text(f"{app.DOTLAN}/alliance/99004804")
        overview = app.parse_dotlan_overview(raw)
        assert overview["name"] == "DarkSide.", overview
        assert (overview.get("path") or "").startswith("/alliance/"), overview
        assert overview.get("members") and overview["members"] > 0, overview
        assert final.startswith(app.DOTLAN), final
        wars_raw, _ = app.fetch_text(f"{app.DOTLAN}{overview['path']}/wars")
        wars = app.parse_dotlan_wars(wars_raw)
        assert isinstance(wars, list)
        return overview

    with_retries("Dotlan overview+wars", dotlan)
    print("live smoke OK")


if __name__ == "__main__":
    main()
