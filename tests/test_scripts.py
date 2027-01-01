import base64
import json
import os
import re
import shlex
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


def bash_cmd():
    if os.name == "nt":
        candidate = r"C:\Program Files\Git\bin\bash.exe"
        if Path(candidate).is_file():
            return [candidate]
    return ["bash"]


def run_shell(args, **kwargs):
    if args and args[0] == "bash":
        args = bash_cmd() + args[1:]
    kwargs.setdefault("stdout", subprocess.PIPE)
    kwargs.setdefault("stderr", subprocess.PIPE)
    kwargs.setdefault("text", True)
    return subprocess.run(args, **kwargs)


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
        return run_shell(args, **kwargs)

    def test_shell_syntax(self):
        for script in ("install.sh", "bootstrap.sh", "menu.sh", "deploy.sh"):
            with self.subTest(script=script):
                res = self.run_cmd(["bash", "-n", script])
                self.assertEqual(res.returncode, 0, res.stderr)

    def test_help_and_noninteractive_errors(self):
        res = self.run_cmd(["bash", "bootstrap.sh", "--help"])
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertIn("--dir", res.stdout)
        with tempfile.TemporaryDirectory() as etc:
            env = {**os.environ, "ZAMES_ETC_DIR": etc}
            res = self.run_cmd(["bash", "install.sh", "--help"], env=env)
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertIn("--wizard", res.stdout)
            res = self.run_cmd(["bash", "install.sh", "--no-wizard"],
                               stdin=subprocess.DEVNULL, env=env)
            self.assertNotEqual(res.returncode, 0)
            self.assertIn("не задан домен", res.stderr)
            res = self.run_cmd(["bash", "install.sh", "--wizard", "--dry-run"],
                               stdin=subprocess.DEVNULL, env=env)
            self.assertNotEqual(res.returncode, 0)
            self.assertIn("нужен интерактивный терминал", res.stderr)

    def test_dry_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            caddyfile = Path(tmp) / "Caddyfile"
            caddyfile.write_text("", encoding="utf-8")
            etc = Path(tmp) / "etc"
            env = {**os.environ, "ZAMES_ETC_DIR": str(etc)}
            res = self.run_cmd([
                "bash", "install.sh", "--dry-run", "--domain", "zames.example.com",
                "--contact", "dev@example.com", "--web-server", "caddy",
                "--web-service", "caddy", "--web-config", str(caddyfile),
            ], stdin=subprocess.DEVNULL, env=env)
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            self.assertIn("проверка без установки: OK", res.stdout)


class InstallEnvMergeTests(unittest.TestCase):
    def test_preserves_unknown_and_secret_keys_when_updating(self):
        text = (ROOT / "install.sh").read_text(encoding="utf-8")
        start = text.index("upsert_env_line()")
        end = text.index("\n}\n", start) + 3
        func_file = Path(tempfile.gettempdir()) / "zames_upsert_env_line.sh"
        func_file.write_text(text[start:end], encoding="utf-8")
        self.addCleanup(func_file.unlink, missing_ok=True)
        with tempfile.TemporaryDirectory() as tmp:
            env = Path(tmp) / "zames.env"
            env.write_text(
                "CONTACT=old1@example.com\n"
                "CONTACT=old2@example.com\n"
                "DARKSIDE_PASSWORD=p@ss w'rd # not a comment\n"
                "ALERT_WEBHOOK_URL=https://example.invalid/hook?a=b&c=d\n"
                "ALERT_SYSTEMS=30000142,30000144\n"
                "SSE_MAX=7\n"
                "MAX_CONNECTIONS=9\n"
                "CUSTOM_KEY=keep me\n",
                encoding="utf-8",
            )
            script = (
                f"source {shlex.quote(str(func_file))}\n"
                f"upsert_env_line {shlex.quote(str(env))} CONTACT 'new contact'\n"
                f"upsert_env_line {shlex.quote(str(env))} MIN_KILLS 42\n"
            )
            res = run_shell(["bash", "-c", script], text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            self.assertEqual(res.returncode, 0, res.stderr)
            lines = env.read_text(encoding="utf-8").splitlines()
            self.assertEqual(lines.count("CONTACT=new contact"), 1)
            self.assertEqual(lines.count("MIN_KILLS=42"), 1)
            self.assertIn("DARKSIDE_PASSWORD=p@ss w'rd # not a comment", lines)
            self.assertIn("ALERT_WEBHOOK_URL=https://example.invalid/hook?a=b&c=d", lines)
            self.assertIn("ALERT_SYSTEMS=30000142,30000144", lines)
            self.assertIn("SSE_MAX=7", lines)
            self.assertIn("MAX_CONNECTIONS=9", lines)
            self.assertIn("CUSTOM_KEY=keep me", lines)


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
        return run_shell(["bash", "-c", script], cwd=str(self.root), env=run_env,
                             text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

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


class DeployMigrationTests(unittest.TestCase):
    def test_legacy_exclude_list_strips_only_99004804(self):
        text = (ROOT / "deploy.sh").read_text(encoding="utf-8")
        match = re.search(r"migrate_legacy_exclude\(\) \{.*?\n\}", text, re.S)
        self.assertIsNotNone(match)
        with tempfile.TemporaryDirectory() as tmp:
            env = Path(tmp) / "zames.env"
            env.write_text("CONTACT=a@b.c\nEXCLUDE_ALLIANCES=99004804\nPORT=18080\n", encoding="utf-8")
            script = f'ENV_FILE="{env}"\n{match.group(0)}\nmigrate_legacy_exclude\n'
            res = run_shell(["bash", "-c", script], text=True,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            self.assertEqual(res.returncode, 0, res.stderr)
            out = env.read_text(encoding="utf-8")
            self.assertIn("EXCLUDE_ALLIANCES=\n", out)
            self.assertIn("PORT=18080", out)
            self.assertEqual(oct(env.stat().st_mode & 0o777), "0o600")

            env.write_text("EXCLUDE_ALLIANCES=99004804,123\n", encoding="utf-8")
            res = run_shell(["bash", "-c", script], text=True,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertEqual(env.read_text(encoding="utf-8"), "EXCLUDE_ALLIANCES=123\n")

            env.write_text('EXCLUDE_ALLIANCES="123, 99004804, 456"\n', encoding="utf-8")
            res = run_shell(["bash", "-c", script], text=True,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertEqual(env.read_text(encoding="utf-8"), "EXCLUDE_ALLIANCES=123,456\n")

    def test_install_strips_legacy_exclude_from_list(self):
        text = (ROOT / "install.sh").read_text(encoding="utf-8")
        match = re.search(r"strip_legacy_exclude\(\) \{.*?\n\}", text, re.S)
        self.assertIsNotNone(match)
        for raw, expected in (("99004804", ""), ("99004804,123", "123"),
                              ("123,99004804,456", "123,456"), ("123,456", "123,456")):
            res = run_shell(["bash", "-c", f"{match.group(0)}\nstrip_legacy_exclude \'{raw}\'"],
                                 text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertEqual(res.stdout, expected)

    def test_install_manifest_and_dotlan_setting(self):
        text = (ROOT / "install.sh").read_text(encoding="utf-8")
        for name in ("app.py", "app.js", "app.css", "index.html"):
            self.assertIn(name, text)
        self.assertIn("--dotlan-enabled", text)
        self.assertIn('upsert_env_line "$TMP_ENV" DOTLAN_ENABLED "$DOTLAN_ENABLED"', text)
        env_example = (ROOT / "deploy/zames.env.example").read_text(encoding="utf-8")
        self.assertIn("DOTLAN_ENABLED=1", env_example)
        self.assertIn("DOTLAN_ENABLED", (ROOT / "menu.sh").read_text(encoding="utf-8"))

    def test_deploy_refreshes_all_systemd_units_when_template_changes(self):
        text = (ROOT / "deploy.sh").read_text(encoding="utf-8")
        self.assertIn("sync_systemd_units", text)
        self.assertIn('git diff --quiet "$old" "$new" -- systemd/', text)
        for unit in ("zames.service", "zames-web-guard.service", "zames-web-guard.timer"):
            self.assertIn(unit, text)
            self.assertTrue((ROOT / "systemd" / unit).is_file())
        self.assertIn("StateDirectory=zames", (ROOT / "systemd/zames.service").read_text(encoding="utf-8"))

    def test_sync_systemd_units_renders_all_units_and_backs_up_previous(self):
        text = (ROOT / "deploy.sh").read_text(encoding="utf-8")
        match = re.search(r"sync_systemd_units\(\) \{.*?\n\}", text, re.S)
        self.assertIsNotNone(match)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            units = root / "etc"
            units.mkdir()
            (units / "zames.service").write_text("old-main\n", encoding="utf-8")
            (units / "zames-web-guard.service").write_text("old-guard\n", encoding="utf-8")
            (units / "zames-web-guard.timer").write_text("old-timer\n", encoding="utf-8")
            script = (
                "set -euo pipefail\n"
                f'APP_DIR="{ROOT}"\n'
                f'UNIT_DIR="{units}"\n'
                f'PYTHON="/usr/bin/python3"\n'
                'UNIT_FILES=(zames.service zames-web-guard.service zames-web-guard.timer)\n'
                'UNIT_BACKUP_DIR=""\n'
                "systemctl() { :; }\n"
                + match.group(0) + "\n"
                "sync_systemd_units\n"
                f'printf "%s" "$UNIT_BACKUP_DIR" > "{root}/backup_path"\n'
            )
            res = run_shell(["bash", "-c", script], text=True,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            for unit in ("zames.service", "zames-web-guard.service", "zames-web-guard.timer"):
                rendered = (units / unit).read_text(encoding="utf-8")
                self.assertNotIn("@APP_DIR@", rendered)
                self.assertNotIn("@PYTHON@", rendered)
                if unit != "zames-web-guard.timer":
                    self.assertIn(str(ROOT), rendered)
            backup_dir = Path((root / "backup_path").read_text(encoding="utf-8"))
            self.assertIn("old-main", (backup_dir / "zames.service.unit").read_text(encoding="utf-8"))


class DeployApplyUpdateTests(unittest.TestCase):
    """apply_update() должен уметь переживать расхождение истории (например, после очистки upstream)."""

    @classmethod
    def setUpClass(cls):
        if shutil.which("git") is None:
            raise unittest.SkipTest("git not available")
        text = (ROOT / "deploy.sh").read_text(encoding="utf-8")
        match = re.search(r"apply_update\(\) \{.*?\n\}", text, re.S)
        if match is None:
            raise unittest.SkipTest("apply_update not found in deploy.sh")
        cls.func = match.group(0)

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.repo = self.dir / "work"
        self.env = dict(os.environ)
        # Изолируемся от глобального git config (подписи, хуки и т.п.).
        self.env["GIT_CONFIG_GLOBAL"] = str(self.dir / "no-global-config")
        self.env["GIT_CONFIG_SYSTEM"] = str(self.dir / "no-system-config")
        self.env.update({
            "GIT_AUTHOR_NAME": "Tester", "GIT_AUTHOR_EMAIL": "tester@example.com",
            "GIT_COMMITTER_NAME": "Tester", "GIT_COMMITTER_EMAIL": "tester@example.com",
        })

    def tearDown(self):
        self.tmp.cleanup()

    def git(self, *args, stdin=None, check=True):
        res = run_shell(["git", "-C", str(self.repo), *args], env=self.env, input=stdin)
        if check and res.returncode != 0:
            self.fail(f"git {' '.join(args)} failed: {res.stdout}{res.stderr}")
        return res.stdout.strip()

    def init_repo(self):
        self.repo.mkdir(parents=True, exist_ok=True)
        self.git("init", "-q")
        self.git("symbolic-ref", "HEAD", "refs/heads/main")
        (self.repo / "file.txt").write_text("base\n", encoding="utf-8")
        self.git("add", "file.txt")
        self.git("commit", "-q", "-m", "base")
        return self.git("rev-parse", "HEAD")

    def run_apply(self, target, allow_reset=None):
        env = dict(self.env)
        if allow_reset is not None:
            env["ZAMES_ALLOW_RESET"] = allow_reset
        script = (
            "set -Eeuo pipefail\n"
            f"cd {shlex.quote(str(self.repo))}\n"
            "APPLY_MODE=ff\n"
            f"{self.func}\n"
            "apply_rc=0\n"
            f"apply_update {shlex.quote(target)} || apply_rc=$?\n"
            "printf '\\nrc=%s mode=%s\\n' \"$apply_rc\" \"$APPLY_MODE\"\n"
        )
        return run_shell(["bash", "-c", script], env=env)

    def test_fast_forward_moves_head(self):
        base = self.init_repo()
        (self.repo / "file.txt").write_text("v2\n", encoding="utf-8")
        self.git("commit", "-q", "-am", "v2")
        target = self.git("rev-parse", "HEAD")
        self.git("reset", "-q", "--hard", base)
        res = self.run_apply(target)
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertIn("rc=0 mode=ff", res.stdout)
        self.assertEqual(self.git("rev-parse", "HEAD"), target)

    def test_divergence_without_flag_reports_and_keeps_head(self):
        base = self.init_repo()
        (self.repo / "file.txt").write_text("local\n", encoding="utf-8")
        self.git("commit", "-q", "-am", "local")
        local_head = self.git("rev-parse", "HEAD")
        tree = self.git("rev-parse", f"{base}^{{tree}}")
        remote = self.git("commit-tree", tree, "-p", base, "-m", "remote")
        res = self.run_apply(remote)
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertIn("rc=2", res.stdout)
        self.assertEqual(self.git("rev-parse", "HEAD"), local_head)

    def test_divergence_with_flag_resets_to_origin(self):
        base = self.init_repo()
        (self.repo / "file.txt").write_text("local\n", encoding="utf-8")
        self.git("commit", "-q", "-am", "local")
        tree = self.git("rev-parse", f"{base}^{{tree}}")
        remote = self.git("commit-tree", tree, "-p", base, "-m", "remote")
        res = self.run_apply(remote, allow_reset="1")
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertIn("rc=0 mode=reset", res.stdout)
        self.assertEqual(self.git("rev-parse", "HEAD"), remote)


if __name__ == "__main__":
    unittest.main()
