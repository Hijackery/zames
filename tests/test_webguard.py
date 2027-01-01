import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import webguard


class BlockTests(unittest.TestCase):
    def test_append_preserves_foreign_blocks_and_is_idempotent(self):
        original = "foreign.example {\n}\n"
        block = webguard.render_caddy("zames.example.com", 18080)
        once = webguard.insert_managed_block(original, block, "caddy")
        self.assertTrue(once.startswith(original))
        self.assertEqual(once.count(webguard.BEGIN_LINE), 1)
        self.assertIn("reverse_proxy 127.0.0.1:18080", once)
        twice = webguard.insert_managed_block(once, block, "caddy")
        self.assertEqual(once, twice)

    def test_replaces_only_the_managed_block(self):
        first = webguard.render_caddy("old.example.com", 18080)
        second = webguard.render_caddy("new.example.com", 19090)
        text = "before {}\n\n" + first + "\n\nafter {}\n"
        result = webguard.insert_managed_block(text, second, "caddy")
        self.assertTrue(result.startswith("before {}\n\n"))
        self.assertTrue(result.endswith("\n\nafter {}\n"))
        self.assertNotIn("old.example.com", result)
        self.assertIn("new.example.com", result)
        self.assertEqual(result.count(webguard.BEGIN_LINE), 1)

    def test_nginx_inline_inserts_inside_http(self):
        original = (
            "events {}\n"
            "http {\n"
            "    server { listen 80; server_name other.example; }\n"
            "}\n"
            "stream {}\n"
        )
        block = webguard.render_nginx("zames.example.com", 18080, "/c/full.pem", "/c/key.pem")
        result = webguard.insert_managed_block(original, block, "nginx-inline")
        http_start = result.index("http {")
        stream_start = result.index("stream {}")
        begin = result.index(webguard.BEGIN_LINE)
        end = result.index(webguard.END_LINE)
        self.assertLess(http_start, begin)
        self.assertLess(end, stream_start)
        self.assertIn("server_name other.example", result)
        self.assertEqual(result.count(webguard.BEGIN_LINE), 1)

    def test_damaged_markers_raise(self):
        with self.assertRaises(webguard.ConfigError):
            webguard.insert_managed_block(webguard.BEGIN_LINE + "\n", "x", "caddy")
        with self.assertRaises(webguard.ConfigError):
            webguard.insert_managed_block(webguard.BEGIN_LINE + "\n" + webguard.END_LINE + "\n"
                                           + webguard.BEGIN_LINE + "\n" + webguard.END_LINE + "\n",
                                           "x", "caddy")

    def test_nginx_inline_requires_http_block(self):
        with self.assertRaises(webguard.ConfigError):
            webguard.insert_managed_block("events {}\n", "block", "nginx-inline")

    def test_render_contains_proxy_and_tls(self):
        caddy = webguard.render_caddy("zames.example.com", 18080)
        self.assertIn("reverse_proxy 127.0.0.1:18080", caddy)
        self.assertIn("header_up X-Real-IP {remote_host}", caddy)
        self.assertIn("@zames_metrics path /metrics", caddy)
        self.assertIn("respond @zames_metrics 403", caddy)
        self.assertNotIn("unsafe-inline", caddy)
        nginx = webguard.render_nginx("zames.example.com", 18080,
                                      "/etc/letsencrypt/live/zames/fullchain.pem",
                                      "/etc/letsencrypt/live/zames/privkey.pem")
        self.assertIn("proxy_pass http://127.0.0.1:18080;", nginx)
        self.assertIn('ssl_certificate "/etc/letsencrypt/live/zames/fullchain.pem";', nginx)
        self.assertIn("X-Forwarded-Proto https", nginx)
        self.assertIn("location = /metrics", nginx)
        self.assertNotIn("unsafe-inline", nginx)
        self.assertIn(webguard.BEGIN_LINE, nginx)


class ConfigTests(unittest.TestCase):
    def test_load_config_reads_port_domain_and_caddy(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            conf = root / "deploy.conf"
            env = root / "zames.env"
            conf.write_text(
                "ZAMES_DOMAIN=zames.example.com\n"
                "ZAMES_WEB_SERVER=caddy\n"
                "ZAMES_WEB_CONFIG=/etc/caddy/Caddyfile\n"
                "ZAMES_WEB_SERVICE=caddy\n",
                encoding="utf-8",
            )
            env.write_text("PORT=18080\nCONTACT=test@example.com\n", encoding="utf-8")
            cfg = webguard.load_config(conf, env)
            self.assertEqual(cfg["domain"], "zames.example.com")
            self.assertEqual(cfg["port"], 18080)
            self.assertEqual(cfg["server"], "caddy")

    def test_placeholder_domain_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            conf = root / "deploy.conf"
            env = root / "zames.env"
            conf.write_text(
                "ZAMES_DOMAIN=CHANGE_ME\n"
                "ZAMES_WEB_SERVER=caddy\n"
                "ZAMES_WEB_CONFIG=/etc/caddy/Caddyfile\n"
                "ZAMES_WEB_SERVICE=caddy\n",
                encoding="utf-8",
            )
            env.write_text("PORT=18080\n", encoding="utf-8")
            with self.assertRaises(webguard.ConfigError):
                webguard.load_config(conf, env)


if __name__ == "__main__":
    unittest.main()
