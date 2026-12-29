"""FastAPI application factory."""

from __future__ import annotations

import datetime as dt
import html
import logging
import mimetypes
import os
import random
import signal
import sqlite3
from contextlib import asynccontextmanager
from importlib import resources
from urllib.parse import quote

from fastapi import BackgroundTasks, FastAPI, Request, status
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from . import __version__, db, security
from .api import router
from .config import ConfigError, ConfigStore, Settings, ensure_config_file

STATIC_DIR = resources.files("pamela") / "static"
logger = logging.getLogger("pamela")

# Windows takes these from its registry, where other programs may have changed them.
# Browsers refuse to run app.js when it's served as plain text.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")

# Set by ``pamela.web`` when it runs under the auto-reloader: the reloader only
# restarts its worker on file changes, so stopping must signal the reloader itself.
SUPERVISOR_PID_ENV = "PAMELA_SUPERVISOR_PID"


def request_exit() -> None:
    """Ask uvicorn to stop, the same way Ctrl+C does: open requests finish first,
    then the lifespan shutdown runs. Only under the reloader, or when something else than
    ``pamela.web`` runs the app: its ``serve`` puts a signal-free one in the app's state,
    since on Windows a signal ends the process on the spot."""
    pid = int(os.environ.get(SUPERVISOR_PID_ENV) or os.getpid())
    os.kill(pid, signal.SIGINT)


# Pamela's goodbyes: one by time of day (from the hour it starts), and a line at random.
GREETINGS = (
    (0, "🌙 Good night, sleep well!"),
    (5, "☀️ Have a lovely day!"),
    (12, "🌤️ Enjoy the rest of your day!"),
    (19, "🌇 Have a nice evening!"),
    (22, "🌙 Good night, sleep well!"),
)
FAREWELL_LINES = (
    "Pamela is putting her sun hat away until next time.",
    "Your log is tucked in and the garden is watered.",
    "Every bite and every step is safely written down.",
    "Drink some water, stretch a little, and come back soon.",
    "The fridge is tidy, the notes are saved: see you soon!",
)


def _greeting(hour: int) -> str:
    return [text for start, text in GREETINGS if hour >= start][-1]


def _today_tally(settings: Settings) -> str:
    """A few pills about today, or nothing when today is still empty."""
    today = dt.date.today().isoformat()
    with db.session(settings.db_path) as conn:
        food = conn.execute(
            "SELECT COUNT(*) AS n, COALESCE(SUM(kcal), 0) AS kcal FROM food_entries WHERE day = ?",
            (today,),
        ).fetchone()
        act = conn.execute(
            "SELECT COUNT(*) AS n, COALESCE(SUM(duration_min), 0) AS min FROM activities "
            "WHERE day = ?",
            (today,),
        ).fetchone()
        steps = conn.execute("SELECT steps FROM day_metrics WHERE day = ?", (today,)).fetchone()
    pills = []
    if food["n"]:
        foods = f"{food['n']} food{'s' if food['n'] != 1 else ''}"
        pills.append(f"🍽️ <b>{foods}</b> · {round(food['kcal']):,} kcal")
    if act["n"]:
        pills.append(f"💪 <b>{round(act['min'])} min</b> of exercise")
    if steps and steps["steps"]:
        pills.append(f"👟 <b>{steps['steps']:,}</b> steps")
    if not pills:
        return ""
    items = "".join(f"<li>{p}</li>" for p in pills)
    return f'<ul class="tally" aria-label="Today">{items}</ul>'


def farewell_page(settings: Settings) -> tuple[str, str]:
    """The goodbye page, and its Content-Security-Policy (from the template as shipped)."""
    page = (STATIC_DIR / "exit.html").read_text(encoding="utf-8")
    csp = security.content_security_policy(page)
    logo = (STATIC_DIR / "pamela.svg").read_text(encoding="utf-8")
    try:
        tally = _today_tally(settings)
    except Exception:  # a goodbye never fails over a summary
        tally = ""
    values = {
        "logo_url": html.escape(quote(logo)),
        "greeting": html.escape(_greeting(dt.datetime.now().hour)),
        "line": html.escape(random.choice(FAREWELL_LINES)),
        "tally": tally,
    }
    for key, value in values.items():
        page = page.replace("{{" + key + "}}", value)
    return page, csp


def prepare(settings: Settings, config_store: ConfigStore) -> None:
    """Create the config file, migrate the database and run the one-time imports."""
    ensure_config_file(settings.config_path)
    db.migrate(settings.db_path)
    try:
        legacy = config_store.get()
    except ConfigError:
        return  # retried on the next start; the banner shows the problem meanwhile
    with db.session(settings.db_path) as conn:
        db.import_config_activity_types(conn, legacy.activity_types)
        db.import_config_targets(conn, legacy.targets.model_dump())
        # the latest weight logged, else the one in info/config.toml
        last = conn.execute(
            "SELECT weight_kg FROM day_metrics WHERE weight_kg IS NOT NULL "
            "ORDER BY day DESC LIMIT 1"
        ).fetchone()
        db.set_micro_targets(conn, last["weight_kg"] if last else legacy.profile.weight_kg)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()

    config_store = ConfigStore(settings.config_path)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        prepare(settings, config_store)
        yield
        # Every change is already committed; this only folds the WAL back into the
        # database file, so local/ holds one self-contained file after closing.
        db.checkpoint(settings.db_path)
        # Then today's copy in local/backups/, the last few days kept.
        try:
            db.daily_backup(settings.db_path, settings.backups_dir, dt.date.today())
        except (OSError, sqlite3.Error):
            logger.exception("Pamela couldn't write today's backup")

    app = FastAPI(title="Pamela", version=__version__, lifespan=lifespan)
    app.state.settings = settings
    app.state.config_store = config_store
    app.state.request_exit = request_exit

    @app.exception_handler(ConfigError)
    async def _config_error(request: Request, exc: ConfigError) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=500)

    @app.middleware("http")
    async def _revalidate_static(request: Request, call_next):
        # Without an explicit policy Firefox caches heuristically and can serve a
        # stale app.js after an update; "no-cache" still allows cheap 304s.
        response = await call_next(request)
        if request.url.path.startswith("/static/"):
            response.headers["Cache-Control"] = "no-cache"
        return response

    # Added last, so it runs first: a refused request goes no further.
    @app.middleware("http")
    async def _guard(request: Request, call_next):
        """Only this machine's names as the host, nothing another site starts, and
        headers that keep the app from being framed, sniffed or embedded."""
        if not security.host_allowed(request.headers.get("host", ""), settings.allowed_hosts):
            response = PlainTextResponse(
                "Pamela only answers to this computer's own names (like localhost). "
                "To reach it by another name, add it to PAMELA_ALLOWED_HOSTS.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        elif security.cross_site_refused(request.method, request.headers):
            response = PlainTextResponse(
                "Pamela doesn't take requests started by other websites.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        else:
            response = await call_next(request)
        response.headers.update(security.HEADERS)
        response.headers.setdefault("Content-Security-Policy", security.NO_FRAMES)
        response.headers.add_vary_header("Sec-Fetch-Site")
        return response

    app.include_router(router)

    @app.post("/api/shutdown", status_code=status.HTTP_202_ACCEPTED, tags=["app"])
    def shutdown(background: BackgroundTasks) -> dict:
        """Save & close: stop the server once this response has been sent."""
        background.add_task(app.state.request_exit)
        return {"detail": "Pamela is closing"}

    @app.post("/exit", include_in_schema=False)
    def exit_page(background: BackgroundTasks) -> HTMLResponse:
        """Say goodbye, then stop the server once the page has been sent. The page
        carries everything it needs, since nothing answers after it. A POST (the Exit
        button's form), so no link, image or prefetch can stop Pamela."""
        background.add_task(app.state.request_exit)
        page, csp = farewell_page(settings)
        return HTMLResponse(
            page, headers={"Cache-Control": "no-store", "Content-Security-Policy": csp}
        )

    static_dir = str(STATIC_DIR)
    app.mount("/static", StaticFiles(directory=static_dir), name="static")

    @app.get("/", include_in_schema=False)
    def index() -> FileResponse:
        # no-cache: always revalidate, so a new frontend shows up on reload.
        page = STATIC_DIR / "index.html"
        csp = security.content_security_policy(page.read_text(encoding="utf-8"))
        return FileResponse(
            str(page), headers={"Cache-Control": "no-cache", "Content-Security-Policy": csp}
        )

    return app
