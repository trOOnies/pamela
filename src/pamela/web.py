"""Command-line entry point: ``python -m pamela.web`` (or ``pamela``)."""

from __future__ import annotations

import argparse
import json
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from collections.abc import Callable
from http.client import HTTPException

import uvicorn

from .app import SUPERVISOR_PID_ENV, create_app
from .config import ALLOWED_HOSTS_ENV, HOST_ENV
from .security import WILDCARD_BINDS

WAIT_FOR_SERVER_S = 60  # how long --open waits for the server before giving up


def local_host(host: str) -> str:
    """The host to reach Pamela at from this computer: itself when bound to every address."""
    host = host.strip("[]")
    return {"0.0.0.0": "127.0.0.1", "": "127.0.0.1", "::": "::1"}.get(host, host)


def browser_url(host: str, port: int) -> str:
    """The address to open Pamela at in a browser."""
    host = local_host(host)
    return f"http://{f'[{host}]' if ':' in host else host}:{port}"


def answers(host: str, port: int) -> bool:
    """Whether a program answers at this host and port."""
    try:
        with socket.create_connection((local_host(host), port), timeout=1):
            return True
    except OSError:
        return False


def port_owner(host: str, port: int) -> str | None:
    """Who answers at this host and port: None if nobody (the port is free), "pamela" if
    a Pamela (its API is titled so), else "other"."""
    if not answers(host, port):
        return None
    try:
        with urllib.request.urlopen(f"{browser_url(host, port)}/openapi.json", timeout=5) as res:
            title = json.load(res).get("info", {}).get("title")
    except (OSError, ValueError, AttributeError, HTTPException):  # not a web server, or not ours
        return "other"
    return "pamela" if title == "Pamela" else "other"


def open_when_up(
    url: str, is_up: Callable[[], bool], timeout: float = WAIT_FOR_SERVER_S
) -> threading.Thread:
    """Open ``url`` in the default browser once the server is up, from a thread: the
    server runs meanwhile."""

    def wait_and_open() -> None:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if is_up():
                webbrowser.open(url)
                return
            time.sleep(0.2)

    thread = threading.Thread(target=wait_and_open, name="open-browser", daemon=True)
    thread.start()
    return thread


def serve(host: str, port: int) -> None:
    """Run Pamela until Exit or Ctrl+C. Exit asks the server itself to stop: on Windows a
    signal would end the process on the spot, without the day's backup."""
    app = create_app()
    server = uvicorn.Server(uvicorn.Config(app, host=host, port=port))

    def request_exit() -> None:
        server.should_exit = True

    app.state.request_exit = request_exit
    try:
        server.run()
    except KeyboardInterrupt:  # Ctrl+C, after uvicorn has closed everything
        return
    if not server.started:
        sys.exit(3)  # as uvicorn.run does, e.g. when the port is taken


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="pamela", description="Run the Pamela web app.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8001)
    parser.add_argument("--reload", action="store_true", help="auto-reload on code changes")
    parser.add_argument("--open", action="store_true", help="open Pamela in the browser")
    args = parser.parse_args(argv)

    url = browser_url(args.host, args.port)
    owner = port_owner(args.host, args.port)
    if owner == "pamela":
        print(f"Pamela is already running at {url}")
        if args.open:
            webbrowser.open(url)
        return
    if owner == "other":
        raise SystemExit(
            f"Pamela did not start: another program is using port {args.port}.\n"
            f"Start Pamela on another one, e.g. with --port {args.port + 100}."
        )

    # The app answers to this address too (inherited by the reloader's worker).
    os.environ[HOST_ENV] = args.host
    if args.host in WILDCARD_BINDS and not os.environ.get(ALLOWED_HOSTS_ENV):
        print(
            f"Note: listening on every network interface, but Pamela only answers to "
            f"localhost, 127.0.0.1 and ::1. To open it from another device, list the names "
            f"or addresses you'll use in {ALLOWED_HOSTS_ENV} (comma-separated)."
        )
    if args.open:
        open_when_up(url, lambda: answers(args.host, args.port))
    print(f"Pamela runs at {url} while this window is open.", flush=True)
    print("Exit, at the top right of the app, stops it.", flush=True)

    if args.reload:
        # Exit must stop the reloader, not just its worker (see app.request_exit)
        os.environ[SUPERVISOR_PID_ENV] = str(os.getpid())  # inherited by the worker
        uvicorn.run(
            "pamela.app:create_app",
            factory=True,
            host=args.host,
            port=args.port,
            reload=True,
            reload_dirs=["src"],
        )
        return
    os.environ.pop(SUPERVISOR_PID_ENV, None)
    serve(args.host, args.port)


if __name__ == "__main__":
    main()
