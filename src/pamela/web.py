"""Command-line entry point: ``python -m pamela.web`` (or ``pamela``)."""

from __future__ import annotations

import argparse
import os

import uvicorn

from .app import SUPERVISOR_PID_ENV
from .config import ALLOWED_HOSTS_ENV, HOST_ENV
from .security import WILDCARD_BINDS


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="pamela", description="Run the Pamela web app.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--reload", action="store_true", help="auto-reload on code changes")
    args = parser.parse_args(argv)
    if args.reload:
        os.environ[SUPERVISOR_PID_ENV] = str(os.getpid())  # inherited by the worker
    else:
        os.environ.pop(SUPERVISOR_PID_ENV, None)
    # The app answers to this address too (inherited by the reloader's worker).
    os.environ[HOST_ENV] = args.host
    if args.host in WILDCARD_BINDS and not os.environ.get(ALLOWED_HOSTS_ENV):
        print(
            f"Note: listening on every network interface, but Pamela only answers to "
            f"localhost, 127.0.0.1 and ::1. To open it from another device, list the names "
            f"or addresses you'll use in {ALLOWED_HOSTS_ENV} (comma-separated)."
        )

    uvicorn.run(
        "pamela.app:create_app",
        factory=True,
        host=args.host,
        port=args.port,
        reload=args.reload,
        reload_dirs=["src"] if args.reload else None,
    )


if __name__ == "__main__":
    main()
