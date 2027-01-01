#!/usr/bin/env python3
"""Keep the managed zames site block present in the existing web server config."""
import argparse
import fcntl
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

BEGIN_LINE = "# BEGIN zames managed block (do not edit; restored by zames-web-guard.timer)"
END_LINE = "# END zames managed block"
BEGIN_RE = re.compile(r"^[ \t]*# BEGIN zames managed block\b.*$", re.M)
END_RE = re.compile(r"^[ \t]*# END zames managed block\b.*$", re.M)
KEY_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
DOMAIN_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$")
SERVICE_RE = re.compile(r"^[A-Za-z0-9_.@-]+$")


class ConfigError(Exception):
    pass


def parse_kv_file(path):
    path = Path(path)
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise ConfigError(f"cannot read {path}: {exc}") from exc
    values = {}
    for number, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if "=" not in line:
            raise ConfigError(f"{path}:{number}: expected KEY=VALUE")
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip()
        if not KEY_RE.fullmatch(key):
            raise ConfigError(f"{path}:{number}: invalid variable name")
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        values[key] = value
    return values


def env_value(path, key):
    values = parse_kv_file(path)
    value = values.get(key)
    if value is None or value == "":
        raise ConfigError(f"{path}: {key} is required")
    return value


def load_config(deploy_conf, env_file):
    conf = parse_kv_file(deploy_conf)
    env = parse_kv_file(env_file)
    domain = conf.get("ZAMES_DOMAIN", "")
    server = conf.get("ZAMES_WEB_SERVER", "")
    config = conf.get("ZAMES_WEB_CONFIG", "")
    service = conf.get("ZAMES_WEB_SERVICE", "")
    mode = conf.get("ZAMES_NGINX_MODE", "dropin")
    port_text = env.get("PORT", "")
    cert = conf.get("ZAMES_TLS_CERT", "")
    key = conf.get("ZAMES_TLS_KEY", "")

    if not domain or "CHANGE_ME" in domain:
        raise ConfigError(f"{deploy_conf}: set ZAMES_DOMAIN")
    if not DOMAIN_RE.fullmatch(domain) or ".." in domain:
        raise ConfigError(f"{deploy_conf}: invalid ZAMES_DOMAIN: {domain!r}")
    if server not in ("caddy", "nginx"):
        raise ConfigError(f"{deploy_conf}: ZAMES_WEB_SERVER must be caddy or nginx")
    if not service or "CHANGE_ME" in service or not SERVICE_RE.fullmatch(service):
        raise ConfigError(f"{deploy_conf}: set ZAMES_WEB_SERVICE")
    if not config or "CHANGE_ME" in config or not config.startswith("/"):
        raise ConfigError(f"{deploy_conf}: ZAMES_WEB_CONFIG must be an absolute path")
    if not re.fullmatch(r"[0-9]+", port_text):
        raise ConfigError(f"{env_file}: PORT must be an integer")
    port = int(port_text)
    if not 1024 <= port <= 65535:
        raise ConfigError(f"{env_file}: PORT must be in 1024..65535")
    if server == "nginx":
        if mode not in ("dropin", "inline"):
            raise ConfigError(f"{deploy_conf}: ZAMES_NGINX_MODE must be dropin or inline")
        if not cert or "CHANGE_ME" in cert or not cert.startswith("/"):
            raise ConfigError(f"{deploy_conf}: set ZAMES_TLS_CERT for nginx")
        if not key or "CHANGE_ME" in key or not key.startswith("/"):
            raise ConfigError(f"{deploy_conf}: set ZAMES_TLS_KEY for nginx")
        if not Path(cert).is_file():
            raise ConfigError(f"TLS certificate not found: {cert}")
        if not Path(key).is_file():
            raise ConfigError(f"TLS key not found: {key}")
    return {
        "domain": domain,
        "server": server,
        "config": Path(config),
        "service": service,
        "nginx_mode": mode,
        "port": port,
        "cert": cert,
        "key": key,
    }


def find_binary(name, fallback=None):
    found = shutil.which(name)
    if found:
        return found
    if fallback and Path(fallback).is_file() and os.access(fallback, os.X_OK):
        return fallback
    raise ConfigError(f"required command not found: {name}")


def resolve_commands(cfg):
    target = cfg["config"].resolve()
    if cfg["server"] == "caddy":
        if not target.is_file():
            raise ConfigError(f"Caddyfile not found: {target}")
        caddy = find_binary("caddy")
        validate = [caddy, "validate", "--config", str(target), "--adapter", "caddyfile"]
        dump = None
    else:
        nginx = find_binary("nginx", "/usr/sbin/nginx")
        if cfg["nginx_mode"] == "inline":
            if not target.is_file():
                raise ConfigError(f"nginx main config not found: {target}")
            validate = [nginx, "-t", "-c", str(target)]
            dump = [nginx, "-T", "-c", str(target)]
        else:
            if not target.parent.is_dir():
                raise ConfigError(f"nginx site directory not found: {target.parent}")
            if target.exists() and not target.is_file():
                raise ConfigError(f"nginx site path is not a file: {target}")
            validate = [nginx, "-t"]
            dump = [nginx, "-T"]
    systemctl = find_binary("systemctl", "/usr/bin/systemctl")
    reload = [systemctl, "reload", cfg["service"]]
    return target, validate, dump, reload


def nginx_quote(value):
    if any(ch in value for ch in "\r\n"):
        raise ConfigError("nginx path contains a newline")
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def render_caddy(domain, port):
    csp = ("default-src 'self'; img-src 'self' https://images.evetech.net data:; "
           "style-src 'self'; script-src 'self'; "
           "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
    return f"""{BEGIN_LINE}
{domain} {{
\tencode zstd gzip
\t@zames_metrics path /metrics
\trespond @zames_metrics 403
\treverse_proxy 127.0.0.1:{port} {{
\t\theader_up X-Real-IP {{remote_host}}
\t}}
\theader {{
\t\tX-Content-Type-Options nosniff
\t\tX-Frame-Options DENY
\t\tReferrer-Policy no-referrer
\t\tPermissions-Policy "geolocation=(), microphone=(), camera=()"
\t\tStrict-Transport-Security "max-age=31536000; includeSubDomains"
\t\tContent-Security-Policy "{csp}"
\t\t-Server
\t}}
}}
{END_LINE}"""


def render_nginx(domain, port, cert, key):
    csp = ("default-src 'self'; img-src 'self' https://images.evetech.net data:; "
           "style-src 'self'; script-src 'self'; "
           "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
    cert_q, key_q = nginx_quote(cert), nginx_quote(key)
    return f"""{BEGIN_LINE}
server {{
    listen 80;
    server_name {domain};
    return 301 https://$host$request_uri;
}}

server {{
    listen 443 ssl http2;
    server_name {domain};

    ssl_certificate {cert_q};
    ssl_certificate_key {key_q};

    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header Content-Security-Policy "{csp}" always;

    location = /metrics {{
        return 403;
    }}

    location / {{
        proxy_pass http://127.0.0.1:{port};
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-Host $host;
    }}
}}
{END_LINE}"""


def render_block(cfg):
    if cfg["server"] == "caddy":
        return render_caddy(cfg["domain"], cfg["port"])
    return render_nginx(cfg["domain"], cfg["port"], cfg["cert"], cfg["key"])


def find_nginx_http_close(text):
    i, n = 0, len(text)
    depth = 0
    quote = None
    comment = False
    word = []
    pending_http = False
    target_open = False

    def flush_word():
        nonlocal word, pending_http
        if word:
            token = "".join(word)
            word = []
            if depth == 0 and target_open is False:
                if token == "http":
                    pending_http = True
                else:
                    pending_http = False

    while i < n:
        ch = text[i]
        if comment:
            if ch == "\n":
                comment = False
            i += 1
            continue
        if quote:
            if ch == "\\":
                i += 2
                continue
            if ch == quote:
                quote = None
            i += 1
            continue
        if ch == "#":
            flush_word()
            comment = True
            i += 1
            continue
        if ch in "'\"":
            flush_word()
            quote = ch
            i += 1
            continue
        if ch.isalnum() or ch in "_-":
            if depth == 0:
                word.append(ch)
            i += 1
            continue
        if ch.isspace():
            flush_word()
            i += 1
            continue
        if ch == "{":
            flush_word()
            if depth == 0 and pending_http:
                target_open = True
                depth = 1
                pending_http = False
            else:
                depth += 1
            i += 1
            continue
        if ch == "}":
            flush_word()
            if depth == 0:
                raise ConfigError("nginx config has an unexpected closing brace")
            depth -= 1
            if target_open and depth == 0:
                return i
            i += 1
            continue
        flush_word()
        if depth == 0:
            pending_http = False
        i += 1
    raise ConfigError("nginx config has no top-level http { ... } block")


def managed_bounds(text):
    begins = list(BEGIN_RE.finditer(text))
    ends = list(END_RE.finditer(text))
    if not begins and not ends:
        return None
    if len(begins) != 1 or len(ends) != 1 or ends[0].start() < begins[0].end():
        raise ConfigError("managed zames markers are damaged; fix the config manually")
    start = begins[0].start()
    end = ends[0].end()
    if end < len(text) and text[end] == "\n":
        end += 1
    return start, end


def insert_managed_block(text, block, mode):
    if not text:
        low = ""
    else:
        low = text
    bounds = managed_bounds(low)
    block = block.strip("\n")
    if bounds is not None:
        start, end = bounds
        return low[:start] + block + "\n" + low[end:]

    if mode in ("caddy", "nginx-dropin"):
        if not low:
            prefix = ""
        elif low.endswith("\n\n"):
            prefix = low
        elif low.endswith("\n"):
            prefix = low + "\n"
        else:
            prefix = low + "\n\n"
        return prefix + block + "\n"

    if mode == "nginx-inline":
        close = find_nginx_http_close(low)
        before = low[:close]
        if before and not before.endswith("\n"):
            before += "\n"
        if before and not before.endswith("\n\n"):
            before += "\n"
        return before + block + "\n" + low[close:]

    raise ConfigError(f"unknown block mode: {mode}")


def block_mode(cfg):
    if cfg["server"] == "caddy":
        return "caddy"
    return "nginx-inline" if cfg["nginx_mode"] == "inline" else "nginx-dropin"


def run_command(cmd, timeout=90):
    try:
        return subprocess.run(cmd, text=True, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return subprocess.CompletedProcess(cmd, 125, f"{exc}\n")


def backup_config(path):
    backup_dir = Path(os.environ.get("ZAMES_BACKUP_DIR", "/etc/zames/backups"))
    backup_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(backup_dir, 0o700)
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    nanos = time.time_ns() % 1_000_000_000
    dest = backup_dir / f"{path.name}.{stamp}.{nanos:09d}.{os.getpid()}.bak"
    shutil.copy2(path, dest)
    os.chmod(dest, 0o600)
    return dest


def prune_backups(path, keep=10):
    backup_dir = Path(os.environ.get("ZAMES_BACKUP_DIR", "/etc/zames/backups"))
    if not backup_dir.is_dir():
        return
    files = sorted(backup_dir.glob(f"{path.name}.*.bak"))
    for old in files[:-keep]:
        try:
            old.unlink()
        except OSError:
            pass


def atomic_write(path, content, mode=None, uid=None, gid=None):
    path = Path(path)
    if mode is None:
        mode = 0o644
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    tmp = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as fh:
            fh.write(content)
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp, mode)
        if os.geteuid() == 0:
            if uid is None:
                uid = 0
            if gid is None:
                gid = 0
            try:
                os.chown(tmp, uid, gid)
            except OSError:
                pass
        os.replace(tmp, path)
    except BaseException:
        try:
            tmp.unlink()
        except OSError:
            pass
        raise


def restore_config(path, original_text, original_stat):
    if original_text is None:
        try:
            Path(path).unlink()
        except FileNotFoundError:
            pass
        return
    mode = stat.S_IMODE(original_stat.st_mode) if original_stat else 0o644
    uid = original_stat.st_uid if original_stat else 0
    gid = original_stat.st_gid if original_stat else 0
    atomic_write(path, original_text, mode=mode, uid=uid, gid=gid)


class FileLock:
    def __init__(self):
        path = Path("/run/lock/zames-webguard.lock")
        if not path.parent.is_dir():
            path = Path("/run/zames-webguard.lock")
        self.path = path
        self.handle = None

    def __enter__(self):
        self.handle = open(self.path, "a+", encoding="utf-8")
        fcntl.flock(self.handle.fileno(), fcntl.LOCK_EX)
        return self

    def __exit__(self, *exc):
        if self.handle is not None:
            try:
                fcntl.flock(self.handle.fileno(), fcntl.LOCK_UN)
            finally:
                self.handle.close()


def ensure_site(cfg):
    target, validate_cmd, dump_cmd, reload_cmd = resolve_commands(cfg)
    block = render_block(cfg)
    mode = block_mode(cfg)

    with FileLock():
        original_text = None
        original_stat = None
        existed = target.exists()
        if existed:
            if not target.is_file():
                raise ConfigError(f"web config is not a regular file: {target}")
            original_stat = target.stat()
            original_text = target.read_text(encoding="utf-8")

        new_text = insert_managed_block(original_text or "", block, mode)
        if existed and new_text == original_text:
            return 0

        backup = backup_config(target) if existed else None
        if backup is not None:
            prune_backups(target)
        atomic_write(target, new_text,
                     mode=stat.S_IMODE(original_stat.st_mode) if original_stat else 0o644,
                     uid=original_stat.st_uid if original_stat else 0,
                     gid=original_stat.st_gid if original_stat else 0)

        def fail_and_restore(message, result=None):
            print(f"zames-webguard: {message}", file=sys.stderr)
            if result is not None and getattr(result, "stdout", ""):
                print(result.stdout.rstrip(), file=sys.stderr)
            try:
                restore_config(target, original_text, original_stat)
                print("zames-webguard: previous config restored; web server was not reloaded",
                      file=sys.stderr)
            except Exception as exc:
                print(f"zames-webguard: CRITICAL: cannot restore config: {exc}", file=sys.stderr)
            return 1

        result = run_command(validate_cmd)
        if result.returncode != 0:
            return fail_and_restore("web server config validation failed", result)

        if dump_cmd is not None:
            dump = run_command(dump_cmd)
            if dump.returncode != 0:
                return fail_and_restore("cannot dump nginx config", dump)
            if "# BEGIN zames managed block" not in dump.stdout:
                return fail_and_restore(
                    "site block was written but is not included by nginx; "
                    "check ZAMES_WEB_CONFIG/include", dump)

        result = run_command(reload_cmd)
        if result.returncode != 0:
            print("zames-webguard: web server reload failed", file=sys.stderr)
            if result.stdout:
                print(result.stdout.rstrip(), file=sys.stderr)
            try:
                restore_config(target, original_text, original_stat)
                print("zames-webguard: previous config restored", file=sys.stderr)
                retry = run_command(reload_cmd)
                if retry.returncode == 0:
                    print("zames-webguard: old web config reloaded", file=sys.stderr)
                else:
                    print("zames-webguard: reload of old config also failed", file=sys.stderr)
            except Exception as exc:
                print(f"zames-webguard: CRITICAL: cannot restore config: {exc}", file=sys.stderr)
            return 1

    print(f"zames-webguard: site block ensured in {target} ({cfg['server']})")
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description="Ensure the zames web server site block")
    parser.add_argument("--check", action="store_true", help="validate config and tools without changing files")
    parser.add_argument("--conf", default=os.environ.get("ZAMES_DEPLOY_CONF", "/etc/zames/deploy.conf"))
    parser.add_argument("--env", default=os.environ.get("ZAMES_ENV_FILE", "/etc/zames/zames.env"))
    args = parser.parse_args(argv)
    try:
        cfg = load_config(args.conf, args.env)
        target, validate_cmd, dump_cmd, reload_cmd = resolve_commands(cfg)
        if args.check:
            print(f"zames-webguard: config OK: {cfg['server']} {target} -> 127.0.0.1:{cfg['port']}")
            return 0
        if os.geteuid() != 0:
            raise ConfigError("must be run as root")
        return ensure_site(cfg)
    except (ConfigError, OSError) as exc:
        print(f"zames-webguard: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
