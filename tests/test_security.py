"""Defenses against other web pages: host names, cross-site requests, headers, CSP."""

from __future__ import annotations

import base64
import hashlib
import io
import re

import pytest
from fastapi.testclient import TestClient

from pamela import barcode, security
from pamela.app import STATIC_DIR, create_app
from pamela.config import Settings

LOCAL = "http://127.0.0.1:8000"
# What a browser sends along with requests that other sites make it send.
FROM_ANOTHER_SITE = {
    "Sec-Fetch-Site": "cross-site",
    "Sec-Fetch-Mode": "no-cors",
    "Sec-Fetch-Dest": "image",
}


@pytest.fixture
def app(settings: Settings):
    app = create_app(settings)
    app.state.request_exit = lambda: app.state.exits.append("exit")
    app.state.exits = []
    return app


@pytest.mark.parametrize("host", ["localhost", "localhost:8000", "127.0.0.1:8000", "[::1]:8000"])
def test_this_machines_names_are_answered(app, host):
    with TestClient(app, base_url=LOCAL) as client:
        assert client.get("/api/config", headers={"Host": host}).status_code == 200


@pytest.mark.parametrize("host", ["evil.example", "evil.example:8000", "testserver", "", "[::1"])
def test_other_host_names_are_refused(app, host):
    """DNS rebinding: an attacker's domain pointed at 127.0.0.1 carries its own name."""
    with TestClient(app, base_url=LOCAL) as client:
        r = client.get("/api/config", headers={"Host": host})
        assert r.status_code == 400
        assert "PAMELA_ALLOWED_HOSTS" in r.text


def test_allowed_hosts_from_the_environment(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("PAMELA_HOST", "192.168.1.20")
    monkeypatch.setenv("PAMELA_ALLOWED_HOSTS", " pamela.lan , Kitchen-PC")
    hosts = Settings.from_env().allowed_hosts
    assert hosts == ("localhost", "127.0.0.1", "::1", "192.168.1.20", "pamela.lan", "Kitchen-PC")
    assert security.host_allowed("kitchen-pc:8000", hosts)  # names ignore case
    # binding to every interface names no host
    monkeypatch.setenv("PAMELA_HOST", "0.0.0.0")
    monkeypatch.delenv("PAMELA_ALLOWED_HOSTS")
    assert Settings.from_env().allowed_hosts == security.LOCAL_HOSTS
    assert security.host_allowed("anything:8000", ["*"])


def test_requests_other_sites_start_are_refused(app):
    with TestClient(app, base_url=LOCAL) as client:
        # an <img> or a form on another site: nothing happens
        assert client.get("/api/foods", headers=FROM_ANOTHER_SITE).status_code == 403
        navigate_post = {
            "Sec-Fetch-Site": "cross-site",
            "Sec-Fetch-Mode": "navigate",
            "Sec-Fetch-Dest": "document",
        }
        assert client.post("/api/shutdown", headers=navigate_post).status_code == 403
        assert client.post("/exit", headers=navigate_post).status_code == 403
        r = client.post("/api/foods/1/unlink", headers=FROM_ANOTHER_SITE)
        assert r.status_code == 403
        # another port of localhost is the same site, but not Pamela
        same_site = {**FROM_ANOTHER_SITE, "Sec-Fetch-Site": "same-site"}
        assert client.get("/api/foods", headers=same_site).status_code == 403
        assert app.state.exits == []
        # a plain link from elsewhere still opens Pamela
        link = {
            "Sec-Fetch-Site": "cross-site",
            "Sec-Fetch-Mode": "navigate",
            "Sec-Fetch-Dest": "document",
        }
        assert client.get("/", headers=link).status_code == 200
        # Pamela's own pages, what you open yourself, and tools without the headers
        own = {"Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty"}
        assert client.get("/api/foods", headers=own).status_code == 200
        assert client.get("/", headers={"Sec-Fetch-Site": "none"}).status_code == 200
        assert client.get("/api/foods").status_code == 200


@pytest.mark.parametrize(
    "origin", ["https://evil.example", "http://127.0.0.1:9000", "null", "http://[::1"]
)
def test_changes_without_sec_fetch_need_pamelas_origin(app, origin):
    """Browsers leave Sec-Fetch-* out at an address that isn't this computer's (--host)."""
    with TestClient(app, base_url=LOCAL) as client:
        assert client.post("/exit", headers={"Origin": origin}).status_code == 403
        assert client.post("/api/shutdown", headers={"Origin": origin}).status_code == 403
        assert app.state.exits == []
        assert client.get("/", headers={"Origin": origin}).status_code == 200
        assert client.post("/exit", headers={"Origin": LOCAL}).status_code == 200
        assert client.post("/api/shutdown").status_code == 202  # like curl
        assert app.state.exits == ["exit", "exit"]


def test_exit_takes_a_post_only(app):
    """A link, an image or a prefetch of /exit must never stop the server."""
    with TestClient(app, base_url=LOCAL) as client:
        assert client.get("/exit").status_code == 405
        assert app.state.exits == []
        own_form = {
            "Sec-Fetch-Site": "same-origin",
            "Sec-Fetch-Mode": "navigate",
            "Sec-Fetch-Dest": "document",
        }
        r = client.post("/exit", headers=own_form)
        assert r.status_code == 200
        assert app.state.exits == ["exit"]


def _sha256(text: str) -> str:
    return "'sha256-" + base64.b64encode(hashlib.sha256(text.encode()).digest()).decode() + "'"


def test_security_headers_on_every_response(app):
    with TestClient(app, base_url=LOCAL) as client:
        for r in (
            client.get("/"),
            client.get("/static/app.js"),
            client.get("/api/config"),
            client.get("/docs"),
            client.get("/api/foods", headers=FROM_ANOTHER_SITE),
            client.get("/", headers={"Host": "evil.example"}),
        ):
            for name, value in security.HEADERS.items():
                assert r.headers[name] == value, (r.url, name)
            assert "frame-ancestors 'none'" in r.headers["content-security-policy"], r.url
            assert "Sec-Fetch-Site" in r.headers["vary"]


def test_pages_only_run_their_own_scripts(app):
    with TestClient(app, base_url=LOCAL) as client:
        index = client.get("/")
        exit_page = client.post("/exit")
    for r, template in ((index, "index.html"), (exit_page, "exit.html")):
        csp = r.headers["content-security-policy"]
        for directive in (
            "default-src 'self'",
            "object-src 'none'",
            "base-uri 'none'",
            "frame-ancestors 'none'",
            "form-action 'self'",
            "connect-src 'self'",
        ):
            assert directive in csp, (template, directive)
        script_src = re.search(r"script-src ([^;]*)", csp).group(1).split()
        assert "'unsafe-inline'" not in script_src
        # every inline script of the page is allowed by its hash, and nothing more
        inline = re.findall(r"<script>(.*?)</script>", r.text, re.S)
        assert inline, template
        assert sorted(script_src) == sorted(["'self'", *map(_sha256, inline)])
        # hashed from the template as shipped
        assert security.script_hashes((STATIC_DIR / template).read_text("utf-8")) == [
            _sha256(s) for s in inline
        ]
    # the API docs load Swagger from a CDN: only framing is refused there
    with TestClient(app, base_url=LOCAL) as client:
        assert client.get("/docs").headers["content-security-policy"] == security.NO_FRAMES


def test_barcode_answer_size_is_capped(monkeypatch):
    big = b'{"status": 1, "product": {"product_name": "' + b"x" * barcode.MAX_ANSWER_BYTES + b'"}}'
    monkeypatch.setattr(barcode.urllib.request, "urlopen", lambda req, timeout: io.BytesIO(big))
    with pytest.raises(barcode.LookupUnavailable, match="more than one product"):
        barcode.fetch_product("1")
