"""Starting Pamela (pamela.web): Exit, the browser, the port, and what Windows needs."""

from __future__ import annotations

import json
import os
import socket
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from pamela import app as app_module
from pamela import web
from pamela.security import HOST_ENV


@pytest.fixture
def new_folder(tmp_path, monkeypatch):
    """An empty folder to start Pamela in, with nothing on its port."""
    monkeypatch.chdir(tmp_path)
    for name in ("PAMELA_LOCAL_DIR", "PAMELA_INFO_DIR"):
        monkeypatch.delenv(name, raising=False)
    # set first, so what main() changes in the environment is undone after the test
    monkeypatch.setenv(HOST_ENV, "")
    monkeypatch.setenv(app_module.SUPERVISOR_PID_ENV, "")
    monkeypatch.setattr(web, "port_owner", lambda host, port: None)
    return tmp_path


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


# --- Exit -----------------------------------------------------------------------------


class FakeServer:
    """uvicorn.Server, but run() only records it ran (and may fail like the real one)."""

    def __init__(self, config, fail: BaseException | None = None, starts: bool = True):
        self.config, self.fail, self.starts = config, fail, starts
        self.should_exit = self.started = False

    def run(self):
        if self.fail:
            raise self.fail
        self.started = self.starts


def run_serve(monkeypatch, **kwargs) -> FakeServer:
    servers = []

    def make(config):
        servers.append(FakeServer(config, **kwargs))
        return servers[0]

    monkeypatch.setattr(web.uvicorn, "Server", make)
    web.serve("127.0.0.1", 8123)
    return servers[0]


def test_exit_asks_the_server_to_stop(new_folder, monkeypatch):
    fake = run_serve(monkeypatch)
    assert (fake.config.host, fake.config.port) == ("127.0.0.1", 8123)
    assert not fake.should_exit
    fake.config.app.state.request_exit()
    assert fake.should_exit


def test_ctrl_c_and_a_failed_start(new_folder, monkeypatch):
    run_serve(monkeypatch, fail=KeyboardInterrupt())  # returns: uvicorn closed everything
    with pytest.raises(SystemExit) as e:
        run_serve(monkeypatch, starts=False)  # e.g. the port was taken meanwhile
    assert e.value.code == 3


def test_exit_stops_a_real_server_without_a_signal(new_folder, monkeypatch):
    """The whole way, as on Windows: no signal, and the day's backup is written."""
    monkeypatch.setattr(app_module.os, "kill", lambda *a: pytest.fail("signalled"))
    port = free_port()
    statuses = []

    def press_exit():
        for _ in range(100):
            if web.answers("127.0.0.1", port):
                break
            threading.Event().wait(0.1)
        req = web.urllib.request.Request(f"http://127.0.0.1:{port}/exit", method="POST")
        with web.urllib.request.urlopen(req, timeout=10) as res:
            statuses.append(res.status)

    presser = threading.Thread(target=press_exit, daemon=True)
    presser.start()
    web.serve("127.0.0.1", port)  # returns once Exit has stopped it
    presser.join(timeout=10)
    assert statuses == [200]
    assert len(list((new_folder / "local" / "backups").glob("pamela-*.sqlite3"))) == 1


def test_reload_runs_under_the_reloader(new_folder, monkeypatch):
    runs = []
    monkeypatch.setattr(web.uvicorn, "run", lambda target, **k: runs.append((target, k["reload"])))
    monkeypatch.setattr(web, "serve", lambda host, port: pytest.fail("without the reloader"))
    web.main(["--reload"])
    assert runs == [("pamela.app:create_app", True)]
    assert os.environ[app_module.SUPERVISOR_PID_ENV] == str(os.getpid())


def test_under_the_reloader_exit_signals_it(monkeypatch):
    killed = []
    monkeypatch.setattr(app_module.os, "kill", lambda pid, sig: killed.append(pid))
    monkeypatch.setenv(app_module.SUPERVISOR_PID_ENV, "4321")
    app_module.request_exit()
    monkeypatch.delenv(app_module.SUPERVISOR_PID_ENV)
    app_module.request_exit()
    assert killed == [4321, os.getpid()]


# --- the port and the browser ---------------------------------------------------------


@pytest.fixture
def running():
    """Start a web server whose API has this title (or a page if None): its port."""
    servers = []

    def start(title: str | None) -> int:
        is_api = title is not None
        body = json.dumps({"info": {"title": title}}).encode() if is_api else b"<p>Not an API"

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        httpd = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        servers.append(httpd)
        return httpd.server_address[1]

    yield start
    for httpd in servers:
        httpd.shutdown()
        httpd.server_close()


def test_who_has_the_port(running):
    assert web.port_owner("127.0.0.1", free_port()) is None
    assert web.port_owner("127.0.0.1", running("Pamela")) == "pamela"
    assert web.port_owner("0.0.0.0", running("Pamela")) == "pamela"  # this computer
    assert web.port_owner("127.0.0.1", running("another app")) == "other"
    assert web.port_owner("127.0.0.1", running(None)) == "other"


def test_a_program_that_is_not_a_web_server_has_the_port():
    with socket.create_server(("127.0.0.1", 0)) as listener:

        def greet() -> None:
            for _ in range(2):  # the first connection only checks that somebody answers
                connection, _address = listener.accept()
                with connection:
                    connection.sendall(b"220 mail.example ready\r\n")

        greeter = threading.Thread(target=greet, daemon=True)
        greeter.start()
        assert web.port_owner("127.0.0.1", listener.getsockname()[1]) == "other"
        greeter.join(timeout=5)


def test_the_api_title_is_the_one_looked_for(client):
    assert client.get("/openapi.json").json()["info"]["title"] == "Pamela"


@pytest.mark.parametrize("flags", [[], ["--open"]])
def test_already_running(new_folder, monkeypatch, capsys, flags):
    opened = []
    monkeypatch.setattr(web, "port_owner", lambda host, port: "pamela")
    monkeypatch.setattr(web, "serve", lambda host, port: pytest.fail("started twice"))
    monkeypatch.setattr(web.webbrowser, "open", opened.append)
    web.main(["--port", "8002", *flags])
    assert "already running at http://127.0.0.1:8002" in capsys.readouterr().out
    assert opened == (["http://127.0.0.1:8002"] if flags else [])
    assert list(new_folder.iterdir()) == []  # a second start creates nothing


def test_another_program_on_the_port(new_folder, monkeypatch):
    monkeypatch.setattr(web, "port_owner", lambda host, port: "other")
    monkeypatch.setattr(web, "serve", lambda host, port: pytest.fail("started"))
    with pytest.raises(SystemExit, match="--port 8001"):
        web.main([])


def test_open_waits_for_the_server(new_folder, monkeypatch):
    order = []
    monkeypatch.setattr(web, "open_when_up", lambda url, is_up: order.append(("open", url)))
    monkeypatch.setattr(web, "serve", lambda host, port: order.append(("serve", port)))
    web.main(["--open", "--port", "8002"])
    assert order == [("open", "http://127.0.0.1:8002"), ("serve", 8002)]
    order.clear()
    web.main([])
    assert order == [("serve", 8000)]


def test_opens_the_browser_once_up(monkeypatch):
    opened, up = [], iter([False, False, True])
    monkeypatch.setattr(web.webbrowser, "open", opened.append)
    web.open_when_up("http://127.0.0.1:8000", lambda: next(up)).join(timeout=5)
    assert opened == ["http://127.0.0.1:8000"]
    web.open_when_up("http://127.0.0.1:8000", lambda: False, timeout=0.3).join(timeout=5)
    assert len(opened) == 1  # gave up


@pytest.mark.parametrize(
    ("host", "url"),
    [
        ("127.0.0.1", "http://127.0.0.1:80"),
        ("0.0.0.0", "http://127.0.0.1:80"),
        ("::", "http://127.0.0.1:80"),
        ("[::1]", "http://[::1]:80"),
        ("localhost", "http://localhost:80"),
    ],
)
def test_browser_url(host, url):
    assert web.browser_url(host, 80) == url


# --- content types --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("name", "content_type"),
    [("app.js", "text/javascript"), ("app.css", "text/css"), ("pamela.svg", "image/svg+xml")],
)
def test_static_files_have_their_content_type(client, name, content_type):
    """Whatever the Windows registry says: with nosniff, browsers refuse a plain text app.js."""
    assert client.get(f"/static/{name}").headers["content-type"].startswith(content_type)
