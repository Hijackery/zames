import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import app


class FakeSSOResponse:
    def __init__(self, payload):
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return json.dumps(self.payload).encode()


class SSOTests(unittest.TestCase):
    def test_sso_token_uses_standard_base64_basic_auth(self):
        seen = {}

        def fake_urlopen(req, timeout=0):
            seen["req"] = req
            seen["timeout"] = timeout
            return FakeSSOResponse({"access_token": "tok"})

        data = {"grant_type": "authorization_code", "code": "abc"}
        with mock.patch.object(app, "EVE_CLIENT_ID", "id"), \
                mock.patch.object(app, "EVE_CLIENT_SECRET", "???"), \
                mock.patch.object(app, "sso_endpoints", return_value=("", "https://token.example")), \
                mock.patch.object(app.urllib.request, "urlopen", side_effect=fake_urlopen):
            result = app.sso_token(data)

        self.assertEqual(result, {"access_token": "tok"})
        req = seen["req"]
        self.assertEqual(req.full_url, "https://token.example")
        self.assertEqual(req.data, b"grant_type=authorization_code&code=abc")
        expected = "Basic " + base64.b64encode(b"id:???").decode()
        self.assertEqual(req.get_header("Authorization"), expected)
        self.assertIn("/", expected)
        self.assertNotIn("_", expected)
        self.assertNotIn("-", expected)
        self.assertEqual(seen["timeout"], 20)


class ScriptSmokeTests(unittest.TestCase):
    def run_cmd(self, args, **kwargs):
        return subprocess.run(args, cwd=str(ROOT), text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, **kwargs)

    def test_shell_syntax(self):
        for script in ("install.sh", "bootstrap.sh", "menu.sh", "deploy.sh"):
            with self.subTest(script=script):
                res = self.run_cmd(["bash", "-n", script])
                self.assertEqual(res.returncode, 0, res.stderr)

    def test_help_and_noninteractive_errors(self):
        res = self.run_cmd(["bash", "bootstrap.sh", "--help"])
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertIn("--dir", res.stdout)
        res = self.run_cmd(["bash", "install.sh", "--help"])
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertIn("--wizard", res.stdout)
        res = self.run_cmd(["bash", "install.sh", "--no-wizard"], stdin=subprocess.DEVNULL)
        self.assertNotEqual(res.returncode, 0)
        self.assertIn("не задан домен", res.stderr)
        res = self.run_cmd(["bash", "install.sh", "--wizard", "--dry-run"], stdin=subprocess.DEVNULL)
        self.assertNotEqual(res.returncode, 0)
        self.assertIn("нужен интерактивный терминал", res.stderr)

    def test_dry_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            caddyfile = Path(tmp) / "Caddyfile"
            caddyfile.write_text("", encoding="utf-8")
            res = self.run_cmd([
                "bash", "install.sh", "--dry-run", "--domain", "zames.example.com",
                "--contact", "dev@example.com", "--web-server", "caddy",
                "--web-service", "caddy", "--web-config", str(caddyfile),
            ], stdin=subprocess.DEVNULL)
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            self.assertIn("проверка без установки: OK", res.stdout)


class MenuSettingsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.app_dir = self.root / "app"
        self.etc = self.root / "etc"
        self.app_dir.mkdir()
        self.etc.mkdir()
        self.env_file = self.etc / "zames.env"
        self.conf_file = self.etc / "deploy.conf"
        self.actions = self.root / "actions.log"
        self.wg_log = self.root / "webguard.log"
        self.fail_restart = self.root / "fail_restart"
        self.env_file.write_text(
            "CONTACT=old@example.com\n"
            "PORT=18080\n"
            "MIN_KILLS=10\n"
            "MIN_PILOTS=20\n"
            "GANG_MIN=3\n"
            "GANG_MAX=40\n"
            "FIGHT_WINDOW=900\n"
            "KEEP=21600\n"
            "BACKFILL=600\n"
            "MAX_SESSIONS=500\n"
            "EXCLUDE_ALLIANCES=99004804\n"
            "EVE_CLIENT_ID=\n"
            "EVE_CLIENT_SECRET=secret123\n"
            "EVE_REDIRECT_URI=\n"
            "PUBLIC_URL=\n",
            encoding="utf-8",
        )
        self.conf_file.write_text(
            "ZAMES_DOMAIN=old.example.com\n"
            "ZAMES_WEB_SERVER=caddy\n"
            "ZAMES_WEB_SERVICE=caddy\n"
            "ZAMES_WEB_CONFIG=/tmp/Caddyfile\n"
            "ZAMES_NGINX_MODE=inline\n"
            "ZAMES_TLS_CERT=\n"
            "ZAMES_TLS_KEY=\n",
            encoding="utf-8",
        )
        marker = "# --- Конец функций; ниже запуск скрипта ---"
        menu_text = (ROOT / "menu.sh").read_text(encoding="utf-8")
        self.assertIn(marker, menu_text)
        (self.root / "menu-functions.sh").write_text(menu_text.split(marker, 1)[0], encoding="utf-8")
        (self.app_dir / "webguard.py").write_text(
            "import os, sys\n"
            "with open(os.environ['WG_LOG'], 'a') as f:\n"
            "    f.write(' '.join(sys.argv[1:]) + '\\n')\n"
            "mode = os.environ.get('FAKE_FAIL_MODE', '')\n"
            "if mode == 'webguard':\n"
            "    sys.exit(1)\n"
            "if mode == 'apply' and '--check' not in sys.argv:\n"
            "    sys.exit(1)\n"
            "sys.exit(0)\n",
            encoding="utf-8",
        )
        self.harness = self.root / "harness.sh"
        self.harness.write_text(
            "set -euo pipefail\n"
            f"source {self.root}/menu-functions.sh\n"
            f"APP_DIR={self.app_dir}\n"
            f"ENV_FILE={self.env_file}\n"
            f"CONF_FILE={self.conf_file}\n"
            "SERVICE=zames.service\n"
            f"WG_LOG={self.wg_log}\n"
            "export WG_LOG\n"
            f"ACTIONS={self.actions}\n"
            "install() {\n"
            "  local a=(\"$@\") n=${#@} src dst\n"
            "  src=\"${a[$((n-2))]}\"; dst=\"${a[$((n-1))]}\"\n"
            "  cp -p \"$src\" \"$dst\"\n"
            "  chmod 0600 \"$dst\"\n"
            "}\n"
            "restart_app() {\n"
            "  echo RESTART >> \"$ACTIONS\"\n"
            f"  [ ! -f {self.fail_restart} ]\n"
            "}\n",
            encoding="utf-8",
        )

    def tearDown(self):
        self.tmp.cleanup()

    def run_harness(self, body, env=None):
        script = self.harness.read_text(encoding="utf-8") + "\n" + body + "\n"
        run_env = os.environ.copy()
        run_env["WG_LOG"] = str(self.wg_log)
        if env:
            run_env.update(env)
        return subprocess.run(["bash", str(self.harness), "-c", script] if False else ["bash", "-c", script],
                              cwd=str(self.root), env=run_env, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    def env_value(self, key):
        for line in self.env_file.read_text(encoding="utf-8").splitlines():
            if line.startswith(key + "="):
                return line.split("=", 1)[1]
        return None

    def conf_value(self, key):
        for line in self.conf_file.read_text(encoding="utf-8").splitlines():
            if line.startswith(key + "="):
                return line.split("=", 1)[1]
        return None

    def test_env_edit_validation_factor_and_secret_clear(self):
        res = self.run_harness(
            "edit_env_setting MIN_KILLS 'Минимум потерь' int 1 100000 <<< '5'\n"
            "edit_env_setting FIGHT_WINDOW 'Окно боя' factor 1 10080 60 <<< '20'\n"
            "edit_env_setting GANG_MIN 'Минимум ганга' int 1 10000 <<< $'50\\n30\\n' >out1 2>&1\n"
            "grep -q 'не может быть больше GANG_MAX' out1\n"
            "edit_env_setting EVE_CLIENT_SECRET 'Секрет' secret <<< '-' >out2 2>&1\n"
            "edit_env_setting MIN_PILOTS 'Минимум пилотов' int 1 100000 <<< 'abc' >out3 2>&1 || true\n"
            "grep -q 'нужно целое число' out3\n"
            "show_settings_menu > menu.txt\n"
            "grep -q '7) Окно боя, минут:          20' menu.txt\n"
            "grep -q \"13) EVE Client Secret (SSO):  <не задан>\" menu.txt\n"
        )
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertEqual(self.env_value("MIN_KILLS"), "5")
        self.assertEqual(self.env_value("FIGHT_WINDOW"), "1200")
        self.assertEqual(self.env_value("GANG_MIN"), "30")
        self.assertEqual(self.env_value("MIN_PILOTS"), "20")
        self.assertEqual(self.env_value("EVE_CLIENT_SECRET"), "")
        calls = self.wg_log.read_text(encoding="utf-8")
        self.assertIn("--check", calls)

    def test_port_apply_and_rollbacks(self):
        res = self.run_harness(
            "edit_env_setting PORT 'Порт' int 1024 65535 <<< '19090'\n"
            "grep -q -- '--conf " + str(self.conf_file) + " --env " + str(self.env_file) + "' " + str(self.wg_log) + "\n"
            "if FAKE_FAIL_MODE=apply edit_env_setting PORT 'Порт' int 1024 65535 <<< '19091' >out_apply 2>&1; then exit 11; fi\n"
            "grep -q 'возвращаю прежние' out_apply\n"
            f"touch {self.fail_restart}\n"
            "if edit_env_setting MIN_KILLS 'Минимум потерь' int 1 100000 <<< '7' >out_restart 2>&1; then exit 12; fi\n"
            "grep -q 'приложение не запустилось' out_restart\n"
        )
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertEqual(self.env_value("PORT"), "19090")
        self.assertEqual(self.env_value("MIN_KILLS"), "10")
        self.assertIn("RESTART", self.actions.read_text(encoding="utf-8"))

    def test_deploy_edit_validation_and_rollback(self):
        res = self.run_harness(
            "edit_deploy_setting ZAMES_DOMAIN 'Домен' domain <<< $'bad domain\\nnew.example.com\\n' >/dev/null 2>&1\n"
            "if FAKE_FAIL_MODE=apply edit_deploy_setting ZAMES_DOMAIN 'Домен' domain <<< 'other.example.com' >out_deploy 2>&1; then exit 13; fi\n"
            "grep -q 'веб-сервер не принял изменения' out_deploy\n"
        )
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertEqual(self.conf_value("ZAMES_DOMAIN"), "new.example.com")


if __name__ == "__main__":
    unittest.main()
