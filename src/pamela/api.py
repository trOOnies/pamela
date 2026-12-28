"""JSON API mounted under ``/api``."""

from __future__ import annotations

import calendar
import csv
import datetime as dt
import io
import json
import os
import sqlite3
import tempfile
from collections.abc import Iterator
from pathlib import Path
from typing import Annotated, Literal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
    status,
)
from fastapi.responses import FileResponse

from . import barcode, db
from .config import AppConfig
from .schemas import (
    AILMENT_GROUPS,
    AUTO_TAGS,
    BMI_DEFAULTS,
    BODY_BRACKETS,
    BODY_TYPES,
    DIET_FIELDS,
    DIET_IMPLIES,
    DIET_TAGS,
    FEELING_GROUPS,
    FOOD_GROUPS,
    GENDERS,
    GLASSES,
    LIMIT_TARGETS,
    MACRO_FIELDS,
    MICRO_FIELDS,
    MOODS,
    TARGETS,
    UNITS,
    WEEKDAYS,
    WIPE_TARGETS,
    Activity,
    ActivityIn,
    ActivityOrderIn,
    ActivityType,
    ActivityTypeIn,
    BarcodeLookup,
    BodyBaseline,
    BodyReferences,
    BodyReferencesIn,
    Cart,
    CartIn,
    CopiedMeal,
    CopyMealIn,
    Day,
    DayExcluded,
    DayExcludedIn,
    DayMetrics,
    DayMetricsIn,
    DayNote,
    DayNoteIn,
    Deleted,
    Entry,
    EntryBatchIn,
    EntryIn,
    ExpiredIn,
    FavoriteIn,
    Food,
    FoodIdsIn,
    FoodIn,
    FoodOrderIn,
    FoodUses,
    Fridge,
    FridgeMoveIn,
    FridgeOrderIn,
    FridgeSector,
    FridgeSectorIn,
    FridgeTakeOutIn,
    Groceries,
    HistoryDay,
    IgnoreExpiryIn,
    Lot,
    Macros,
    PortionIn,
    Profile,
    ProfileIn,
    Reminder,
    ReminderIn,
    SavedMeal,
    SavedMealIn,
    ShoppingItem,
    ShoppingItemIn,
    ShoppingNoteIn,
    StockedMeal,
    StockedMealIn,
    StockedMealUpdateIn,
    Target,
    TargetIn,
    ThrowOutIn,
    Vocabulary,
    WipeIn,
    gender_group,
)
from .tracking import (
    age_on,
    estimate_kcal,
    expected_expiry,
    is_expiring,
    scale_macros,
    scale_micros,
    steps_burn,
    target_on,
)

router = APIRouter(prefix="/api")

MAX_HISTORY_DAYS = 366
METRIC_FIELDS = ("steps", "sleep_min", "mood", "weight_kg", "body_fat_pct")
UNPROCESSABLE = 422
BAD_GATEWAY = 502


def get_conn(request: Request) -> Iterator[sqlite3.Connection]:
    with db.session(request.app.state.settings.db_path) as conn:
        yield conn


def get_config(request: Request) -> AppConfig:
    return request.app.state.config_store.get()


# scope="function": commit *before* the response is sent. With the default
# "request" scope the commit happens after the client already has the reply,
# so an immediate follow-up GET could read the pre-commit state.
Conn = Annotated[sqlite3.Connection, Depends(get_conn, scope="function")]
Config = Annotated[AppConfig, Depends(get_config)]


def _not_found(what: str) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, f"{what} not found")


def _not_future(day: dt.date) -> None:
    if day > dt.date.today():
        raise HTTPException(UNPROCESSABLE, "days in the future can't be logged yet")


def _like(word: str) -> str:
    return "%" + word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


# --- config ------------------------------------------------------------------


@router.get("/config", response_model=AppConfig)
def read_config(config: Config) -> AppConfig:
    return config


@router.get("/vocab", response_model=Vocabulary)
def read_vocab() -> dict:
    def choices(d: dict) -> list[dict]:
        return [{"key": str(k), "label": v} for k, v in d.items()]

    feelings = [
        {"key": k, "label": label, "group": group}
        for group, members in FEELING_GROUPS.items()
        for k, label in members.items()
    ]
    ailments = [
        {"key": k, "label": label, "group": group}
        for group, members in AILMENT_GROUPS.items()
        for k, label in members.items()
    ]
    return {
        "diet_tags": choices(DIET_TAGS),
        "diet_implies": DIET_IMPLIES,
        "auto_tags": choices(AUTO_TAGS),
        "food_groups": [
            {"key": k, "label": label, "emoji": emoji} for k, (label, emoji) in FOOD_GROUPS.items()
        ],
        "units": list(UNITS),
        "glasses": [{"label": label, "emoji": emoji, "ml": ml} for label, emoji, ml in GLASSES],
        "wipe_targets": [
            {"key": k, "label": label, "hint": hint} for k, (label, hint) in WIPE_TARGETS.items()
        ],
        "moods": choices(MOODS),
        "feelings": feelings,
        "ailments": ailments,
        "genders": choices(GENDERS),
        "weekdays": list(WEEKDAYS),
    }


# --- profile -----------------------------------------------------------------


def _last_weight(conn: sqlite3.Connection, iso: str, before: bool = False) -> dict | None:
    """The latest weight logged on or before ``iso`` (strictly before, with ``before``)."""
    op = "<" if before else "<="
    return conn.execute(
        f"SELECT day, weight_kg FROM day_metrics WHERE weight_kg IS NOT NULL AND day {op} ? "
        "ORDER BY day DESC LIMIT 1",
        (iso,),
    ).fetchone()


def _estimate_weight(last: dict | None, config: AppConfig) -> float:
    return last["weight_kg"] if last else config.profile.weight_kg


def _profile(conn: sqlite3.Connection, config: AppConfig) -> dict:
    row = conn.execute("SELECT gender, height_cm, birth_date FROM profile WHERE id = 1").fetchone()
    today = dt.date.today()
    last = _last_weight(conn, today.isoformat())
    born = row["birth_date"]
    age = age_on(dt.date.fromisoformat(born), today) if born else None
    return {
        **row,
        "age": age,
        "last_weight": last,
        "estimate_weight_kg": _estimate_weight(last, config),
    }


def _body_references(conn: sqlite3.Connection) -> dict:
    row = conn.execute("SELECT gender, bmi_cutoffs FROM profile WHERE id = 1").fetchone()
    group = gender_group(row["gender"])
    custom = row["bmi_cutoffs"] is not None
    cutoffs = json.loads(row["bmi_cutoffs"]) if custom else list(BMI_DEFAULTS[group])
    bounds = [None, *cutoffs, None]
    return {
        "gender_group": group,
        "cutoffs": cutoffs,
        "custom": custom,
        "defaults": {k: list(v) for k, v in BMI_DEFAULTS.items()},
        "brackets": [
            {
                "key": k,
                "label": label,
                "body_type": BODY_TYPES[group][i],
                "min_bmi": bounds[i],
                "max_bmi": bounds[i + 1],
            }
            for i, (k, label) in enumerate(BODY_BRACKETS.items())
        ],
    }


@router.get("/body-references", response_model=BodyReferences)
def read_body_references(conn: Conn) -> dict:
    """Weight brackets by BMI, with a stereotypical body type for each."""
    return _body_references(conn)


@router.put("/body-references", response_model=BodyReferences)
def update_body_references(refs: BodyReferencesIn, conn: Conn) -> dict:
    """Set your own cutoffs, or ``null`` to go back to the defaults for your gender."""
    value = json.dumps(refs.cutoffs) if refs.cutoffs is not None else None
    conn.execute("UPDATE profile SET bmi_cutoffs = ? WHERE id = 1", (value,))
    return _body_references(conn)


@router.get("/profile", response_model=Profile)
def read_profile(conn: Conn, config: Config) -> dict:
    return _profile(conn, config)


@router.put("/profile", response_model=Profile)
def update_profile(profile: ProfileIn, conn: Conn, config: Config) -> dict:
    conn.execute(
        "UPDATE profile SET gender = ?, height_cm = ?, birth_date = ? WHERE id = 1",
        (
            profile.gender,
            profile.height_cm,
            profile.birth_date.isoformat() if profile.birth_date else None,
        ),
    )
    return _profile(conn, config)


# --- targets -----------------------------------------------------------------


def _target_periods(conn: sqlite3.Connection) -> dict[str, list[tuple[str | None, int]]]:
    """Periods per target key, oldest first (the open-ended first period leads)."""
    out: dict[str, list[tuple[str | None, int]]] = {k: [] for k in TARGETS}
    rows = conn.execute(
        "SELECT key, start_day, value FROM target_periods "
        "ORDER BY key, start_day IS NOT NULL, start_day"
    )
    for r in rows:
        if r["key"] in out:
            out[r["key"]].append((r["start_day"], r["value"]))
    return out


def _targets_on(periods: dict[str, list[tuple[str | None, int]]], iso: str) -> dict:
    return {k: target_on(p, iso) for k, p in periods.items()}


def _target(key: str, periods: list[tuple[str | None, int]]) -> dict:
    label, unit, top = TARGETS[key]
    return {
        "key": key,
        "label": label,
        "unit": unit,
        "max": top,
        "limit": key in LIMIT_TARGETS,
        "periods": [{"start": s, "value": v} for s, v in periods],
    }


@router.get("/targets", response_model=list[Target])
def list_targets(conn: Conn) -> list[dict]:
    return [_target(k, p) for k, p in _target_periods(conn).items()]


@router.put("/targets/{key}", response_model=Target)
def update_target(key: str, target: TargetIn, conn: Conn) -> dict:
    """Replace every period of one target. A single period is a single value for all
    history, which is also how a target is reset after using custom periods."""
    if key not in TARGETS:
        raise _not_found("target")
    top = TARGETS[key][2]
    if top is not None and any(p.value > top for p in target.periods):
        raise HTTPException(UNPROCESSABLE, f"{TARGETS[key][0]} can't be more than {top}")
    conn.execute("DELETE FROM target_periods WHERE key = ?", (key,))
    conn.executemany(
        "INSERT INTO target_periods (key, start_day, value) VALUES (?, ?, ?)",
        [(key, p.start.isoformat() if p.start else None, p.value) for p in target.periods],
    )
    return _target(key, _target_periods(conn)[key])


# --- foods -------------------------------------------------------------------

# What's left of each lot: its quantity minus everything eaten (by the user or by
# others) or thrown out. What went into a stocked meal counts as eaten.
_LOT_LEFT = """
    SELECT l.*, c.bought_on, c.store, c.gift,
           COALESCE(SUM(CASE WHEN u.kind IN ('eaten', 'cooked') THEN u.quantity END), 0) AS eaten,
           COALESCE(SUM(CASE WHEN u.kind = 'expired' THEN u.quantity END), 0) AS expired,
           COALESCE(SUM(CASE WHEN u.kind = 'others' THEN u.quantity END), 0) AS others,
           l.quantity - COALESCE(SUM(u.quantity), 0) AS remaining
    FROM stock_lots l JOIN carts c ON c.id = l.cart_id
    LEFT JOIN stock_uses u ON u.lot_id = l.id
"""
_FOOD_SELECT = f"""
    SELECT f.*, COALESCE(u.uses, 0) AS uses, s.in_stock, m.name AS meta_name,
           (SELECT COUNT(*) FROM foods v WHERE v.meta_id = f.id) AS variants
    FROM foods f
    LEFT JOIN foods m ON m.id = f.meta_id
    LEFT JOIN (
        SELECT food_id, COUNT(*) AS uses FROM food_entries
        WHERE food_id IS NOT NULL AND day >= date('now', 'localtime', '-90 days')
        GROUP BY food_id
    ) u ON u.food_id = f.id
    LEFT JOIN (
        SELECT food_id, SUM(MAX(remaining, 0)) AS in_stock
        FROM ({_LOT_LEFT} GROUP BY l.id) GROUP BY food_id
    ) s ON s.food_id = f.id
"""


def _stock_left(conn: sqlite3.Connection) -> dict[int, float]:
    """What's left in Groceries of every food that has anything left."""
    return {
        r["food_id"]: r["left"]
        for r in conn.execute(
            f"""SELECT food_id, SUM(MAX(remaining, 0)) AS left
                FROM ({_LOT_LEFT} GROUP BY l.id) GROUP BY food_id"""
        )
        if r["left"] > EPS
    }


def _food_row(conn: sqlite3.Connection, food_id: int) -> dict:
    row = conn.execute(_FOOD_SELECT + " WHERE f.id = ?", (food_id,)).fetchone()
    if row is None:
        raise _not_found("food")
    return row


@router.get("/foods", response_model=list[Food])
def list_foods(
    conn: Conn,
    q: Annotated[str, Query(max_length=200)] = "",
    limit: Annotated[int, Query(ge=1, le=1000)] = 200,
    kind: Literal["all", "foods", "meta"] = "all",
    meta: int | None = None,
    order: Literal["uses", "have"] = "uses",
) -> list[dict]:
    """Foods ordered favorites first, then by how often they were logged recently,
    then by name; with ``order=have`` (the Day tab), favorites first, then those
    left in stock, then by name.

    ``q`` matches every whitespace-separated word against name, brand or barcode,
    ignoring case and accents.
    ``kind`` keeps only the foods you can log or buy (``foods``) or the meta foods;
    ``meta`` only the foods that are one of that meta food."""
    where, params = [], []
    if meta is not None:
        where.append("f.meta_id = ?")
        params.append(meta)
    if kind != "all":
        where.append(f"f.is_meta = {int(kind == 'meta')}")
    for word in q.split():
        like = _like(db.fold(word))
        where.append(
            "(fold(f.name) LIKE ? ESCAPE '\\' OR fold(f.brand) LIKE ? ESCAPE '\\'"
            " OR f.ean LIKE ? ESCAPE '\\')"
        )
        params += [like, like, like]
    sql = _FOOD_SELECT
    if where:
        sql += " WHERE " + " AND ".join(where)
    then = f"COALESCE(s.in_stock, 0) > {EPS} DESC" if order == "have" else "uses DESC"
    sql += f" ORDER BY f.favorite DESC, {then}, f.name COLLATE NOCASE LIMIT ?"
    return conn.execute(sql, (*params, limit)).fetchall()


def _ean_conflict(conn: sqlite3.Connection, food: FoodIn, food_id: int | None = None) -> None:
    if food.ean is None:
        return
    other = conn.execute(
        "SELECT id, name FROM foods WHERE ean = ? AND id IS NOT ?", (food.ean, food_id)
    ).fetchone()
    if other:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"barcode {food.ean} already belongs to \u201c{other['name']}\u201d",
        )


@router.get("/brands", response_model=list[str])
def list_brands(conn: Conn) -> list[str]:
    """Brands already used in the catalog, most used first. Spellings that differ
    only in case count as one, shown as the most common spelling."""
    rows = conn.execute(
        """SELECT brand, COUNT(*) AS n FROM foods WHERE brand != ''
           GROUP BY brand ORDER BY n DESC, brand COLLATE NOCASE"""
    ).fetchall()
    seen: dict[str, str] = {}
    for r in rows:
        seen.setdefault(r["brand"].casefold(), r["brand"])
    return list(seen.values())


def _meta_check(conn: sqlite3.Connection, food: FoodIn, food_id: int | None = None) -> None:
    """A food's meta food must be a meta food in the same unit, so a meal's amount of
    it means the same whichever food is picked. A food stops being or becomes a meta
    food only when nothing depends on what it was."""
    if food.meta_id is not None:
        meta = conn.execute("SELECT * FROM foods WHERE id = ?", (food.meta_id,)).fetchone()
        if meta is None or not meta["is_meta"]:
            raise HTTPException(UNPROCESSABLE, "meta food not found")
        if meta["id"] == food_id:
            raise HTTPException(UNPROCESSABLE, "a food can't be one of itself")
        if meta["unit"] != food.unit:
            raise HTTPException(
                UNPROCESSABLE,
                f"\u201c{meta['name']}\u201d is measured in {meta['unit']}: "
                f"this food has to be in {meta['unit']} too",
            )
    if food_id is None:
        return
    old = conn.execute("SELECT is_meta, unit FROM foods WHERE id = ?", (food_id,)).fetchone()
    n = conn.execute("SELECT COUNT(*) AS n FROM foods WHERE meta_id = ?", (food_id,)).fetchone()[
        "n"
    ]
    if old["is_meta"] and n and (not food.is_meta or food.unit != old["unit"]):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"{n} food{'s are' if n != 1 else ' is'} one of it: unlink "
            f"{'them' if n != 1 else 'it'} first, or keep it a meta food in {old['unit']}",
        )
    if food.is_meta and not old["is_meta"]:
        busy = conn.execute(
            """SELECT EXISTS (SELECT 1 FROM stock_lots WHERE food_id = ?)
                   OR EXISTS (SELECT 1 FROM fridge_places WHERE food_id = ?)
                   OR EXISTS (SELECT 1 FROM stocked_meal_items WHERE food_id = ?) AS busy""",
            (food_id, food_id, food_id),
        ).fetchone()["busy"]
        if busy:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "it's in Groceries or the Fridge: a meta food can't be bought or stored",
            )


def _with_meta_group(conn: sqlite3.Connection, data: dict) -> dict:
    """A food that is one of a meta food is in the meta food's group: it changes only
    with the meta food's."""
    if data.get("meta_id") is not None:
        meta = conn.execute(
            "SELECT food_group FROM foods WHERE id = ?", (data["meta_id"],)
        ).fetchone()
        data["food_group"] = meta["food_group"]
    return data


@router.post("/foods", response_model=Food, status_code=status.HTTP_201_CREATED)
def create_food(food: FoodIn, conn: Conn) -> dict:
    _ean_conflict(conn, food)
    _meta_check(conn, food)
    data = _with_meta_group(conn, food.model_dump())
    cols = ", ".join(data)
    marks = ", ".join("?" * len(data))
    cur = conn.execute(f"INSERT INTO foods ({cols}) VALUES ({marks})", tuple(data.values()))
    return _food_row(conn, cur.lastrowid)


@router.get("/barcode/{code}", response_model=BarcodeLookup)
def lookup_barcode(code: str, request: Request, online: bool = True) -> dict:
    """Find a product by barcode: first in the catalog, then on Open Food Facts.

    An Open Food Facts hit comes back as a ``draft`` to review; nothing is saved."""
    try:
        ean = barcode.normalize_ean(code)
    except ValueError as e:
        raise HTTPException(UNPROCESSABLE, str(e)) from e
    # A session of its own, closed before going online: a session holds the write lock,
    # and Open Food Facts can take seconds to answer.
    with db.session(request.app.state.settings.db_path) as conn:
        row = conn.execute(_FOOD_SELECT + " WHERE f.ean = ?", (ean,)).fetchone()
    if row:
        return {"ean": ean, "source": "catalog", "food": row}
    if not online:
        return {"ean": ean, "source": None}
    try:
        product = barcode.fetch_product(ean)
    except barcode.LookupUnavailable as e:
        raise HTTPException(BAD_GATEWAY, str(e)) from e
    if product is None:
        return {"ean": ean, "source": None}
    return {"ean": ean, "source": "openfoodfacts", "draft": barcode.product_to_draft(ean, product)}


def _food_uses(conn: sqlite3.Connection, ids: list[int]) -> list[dict]:
    """Where each of ``ids`` is used, for the foods that exist, in the order given."""
    ids = list(dict.fromkeys(ids))
    marks = ", ".join("?" * len(ids))
    found = {r["id"] for r in conn.execute(f"SELECT id FROM foods WHERE id IN ({marks})", ids)}
    out = {i: {"food_id": i, "saved_meals": [], "stocked_meals": []} for i in ids if i in found}

    counted = (
        ("entries", "food_entries", "food_id"),
        ("lots", "stock_lots", "food_id"),
        ("fridge", "fridge_places", "food_id"),
        ("shopping", "shopping_items", "food_id"),
        ("reminders", "reminders", "food_id"),
        ("variants", "foods", "meta_id"),
    )
    for key, table, col in counted:
        for r in conn.execute(
            f"SELECT {col} AS food_id, COUNT(*) AS n FROM {table} "
            f"WHERE {col} IN ({marks}) GROUP BY {col}",
            ids,
        ):
            out[r["food_id"]][key] = r["n"]
    for r in conn.execute(
        f"""SELECT DISTINCT i.food_id, m.name FROM saved_meal_items i
            JOIN saved_meals m ON m.id = i.saved_meal_id
            WHERE i.food_id IN ({marks}) ORDER BY m.name COLLATE NOCASE""",
        ids,
    ):
        out[r["food_id"]]["saved_meals"].append(r["name"])
    for r in conn.execute(
        f"""SELECT DISTINCT i.food_id, m.name FROM stocked_meal_items i
            JOIN stocked_meals m ON m.id = i.stocked_meal_id
            WHERE i.food_id IN ({marks}) ORDER BY m.name COLLATE NOCASE""",
        ids,
    ):
        out[r["food_id"]]["stocked_meals"].append(r["name"])
    for u in out.values():
        u["fridge"], u["shopping"] = bool(u.get("fridge")), bool(u.get("shopping"))
    return list(out.values())


@router.get("/foods/uses", response_model=list[FoodUses])
def food_uses(
    conn: Conn, ids: Annotated[list[int], Query(min_length=1, max_length=1000)]
) -> list[dict]:
    """Where each food is used, to say what deleting it changes. Unknown ids are left out."""
    return _food_uses(conn, ids)


@router.post("/foods/delete", status_code=status.HTTP_204_NO_CONTENT)
def delete_foods(body: FoodIdsIn, conn: Conn) -> Response:
    """Several foods deleted at once, as one food is: all of them, or none if any is
    not found."""
    ids = list(dict.fromkeys(body.ids))
    marks = ", ".join("?" * len(ids))
    if conn.execute(f"DELETE FROM foods WHERE id IN ({marks})", ids).rowcount != len(ids):
        conn.rollback()
        raise _not_found("food")
    _drop_empty_carts(conn)
    _drop_empty_stocked_meals(conn)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/foods/{food_id}", response_model=Food)
def read_food(food_id: int, conn: Conn) -> dict:
    return _food_row(conn, food_id)


@router.put("/foods/{food_id}", response_model=Food)
def update_food(food_id: int, food: FoodIn, conn: Conn) -> dict:
    _food_row(conn, food_id)
    _ean_conflict(conn, food, food_id)
    _meta_check(conn, food, food_id)
    data = _with_meta_group(conn, food.model_dump())
    sets = ", ".join(f"{k} = ?" for k in data)
    conn.execute(
        f"UPDATE foods SET {sets}, updated_at = datetime('now') WHERE id = ?",
        (*data.values(), food_id),
    )
    if food.is_meta:
        # its foods are always in its group
        conn.execute(
            "UPDATE foods SET food_group = ?, updated_at = datetime('now') "
            "WHERE meta_id = ? AND food_group != ?",
            (food.food_group, food_id, food.food_group),
        )
    _refresh_entries(conn, food_id)
    return _food_row(conn, food_id)


@router.post("/foods/{food_id}/unlink", response_model=Food)
def unlink_meta_food(food_id: int, conn: Conn) -> dict:
    """Unlink every food that is one of a meta food: each stays in the catalog, with
    its values and group, as a food of its own. Meals listing the meta food keep it."""
    if not _food_row(conn, food_id)["is_meta"]:
        raise HTTPException(UNPROCESSABLE, "only a meta food has foods to unlink")
    conn.execute(
        "UPDATE foods SET meta_id = NULL, updated_at = datetime('now') WHERE meta_id = ?",
        (food_id,),
    )
    return _food_row(conn, food_id)


@router.put("/foods/{food_id}/favorite", response_model=Food)
def favorite_food(food_id: int, body: FavoriteIn, conn: Conn) -> dict:
    """Favorites are listed first, in the Foods tab and in every food search."""
    if (
        conn.execute(
            "UPDATE foods SET favorite = ? WHERE id = ?", (int(body.favorite), food_id)
        ).rowcount
        == 0
    ):
        raise _not_found("food")
    return _food_row(conn, food_id)


def _refresh_entries(conn: sqlite3.Connection, food_id: int) -> None:
    """Recompute every logged entry of a food from its current values, on any day."""
    food = conn.execute("SELECT * FROM foods WHERE id = ?", (food_id,)).fetchone()
    sets = ", ".join(f"{k} = ?" for k in ("unit", *MACRO_FIELDS, *MICRO_FIELDS))
    rows = conn.execute(
        "SELECT id, quantity FROM food_entries WHERE food_id = ? AND quantity IS NOT NULL",
        (food_id,),
    ).fetchall()
    conn.executemany(
        f"UPDATE food_entries SET {sets} WHERE id = ?",
        [
            (
                food["unit"],
                *scale_macros(food, r["quantity"]).values(),
                *scale_micros(food, r["quantity"]).values(),
                r["id"],
            )
            for r in rows
        ],
    )


@router.delete("/foods/{food_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_food(food_id: int, conn: Conn) -> Response:
    """Logged entries keep their macro snapshot; they just lose the link.
    The food is also removed from any meal, stocked meal and cart that contains it; a
    cart or stocked meal left empty goes too."""
    if conn.execute("DELETE FROM foods WHERE id = ?", (food_id,)).rowcount == 0:
        raise _not_found("food")
    _drop_empty_carts(conn)
    _drop_empty_stocked_meals(conn)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- meals -------------------------------------------------------------

_ITEM_COLS = ", ".join(
    f"f.{c}"
    for c in (
        "name",
        "brand",
        "unit",
        "basis_qty",
        "serving_qty",
        "package_qty",
        "food_group",
        "is_meta",
        *MACRO_FIELDS,
        *DIET_FIELDS,
    )
)


def _saved_meals(conn: sqlite3.Connection, saved_meal_id: int | None = None) -> list[dict]:
    where, params = ("WHERE id = ?", (saved_meal_id,)) if saved_meal_id is not None else ("", ())
    meals = conn.execute(
        f"SELECT * FROM saved_meals {where} ORDER BY favorite DESC, name COLLATE NOCASE, id",
        params,
    ).fetchall()
    item_where = "WHERE i.saved_meal_id = ?" if saved_meal_id is not None else ""
    items = conn.execute(
        f"""SELECT i.saved_meal_id, i.quantity, f.id AS food_id, {_ITEM_COLS}
            FROM saved_meal_items i JOIN foods f ON f.id = i.food_id
            {item_where} ORDER BY i.position, i.id""",
        params,
    ).fetchall()
    by_meal: dict[int, list[dict]] = {m["id"]: [] for m in meals}
    for it in items:
        by_meal[it["saved_meal_id"]].append(it)
    stock = _stock_left(conn)
    # A meta food's options: the foods that are one of it, most used first. What's
    # left of a meta food is what's left of all of them together.
    options: dict[int, list[dict]] = {}
    meta_ids = {it["food_id"] for it in items if it["is_meta"]}
    if meta_ids:
        marks = ", ".join("?" * len(meta_ids))
        for f in conn.execute(
            _FOOD_SELECT + f" WHERE f.meta_id IN ({marks})"
            " ORDER BY f.favorite DESC, uses DESC, f.name COLLATE NOCASE",
            (*meta_ids,),
        ):
            options.setdefault(f["meta_id"], []).append(f)
    for meta_id, opts in options.items():
        stock[meta_id] = sum(stock.get(f["id"], 0) for f in opts)
    # foods ever bought: only for those is what's left in Groceries known
    bought = {r["food_id"] for r in conn.execute("SELECT DISTINCT food_id FROM stock_lots")}
    for meta_id, opts in options.items():
        if any(f["id"] in bought for f in opts):
            bought.add(meta_id)
    out = []
    for m in meals:
        rows = by_meal[m["id"]]
        # A food listed twice in a meal shares what's left between its rows.
        left = {it["food_id"]: stock.get(it["food_id"], 0) for it in rows}
        scaled = []
        for it in rows:
            have = left[it["food_id"]]
            used = min(have, it["quantity"])
            left[it["food_id"]] = have - used
            missing = it["quantity"] - used
            scaled.append(
                it
                | scale_macros(it, it["quantity"])
                | {
                    "kcal_missing": it["kcal"] is None,
                    "in_stock": stock.get(it["food_id"], 0),
                    "stocked": it["food_id"] in bought,
                    "missing": missing if missing > EPS else 0,
                    "options": options.get(it["food_id"], []) if it["is_meta"] else [],
                }
            )
        tags = [t for t in DIET_FIELDS if rows and all(it[t] for it in rows)]
        if rows and all(it["kcal"] == 0 for it in rows):
            tags.append("calorie_free")
        out.append(
            m
            | {
                "default_meals": json.loads(m["default_meals"]),
                "items": scaled,
                "totals": {k: sum(it[k] for it in scaled) for k in MACRO_FIELDS},
                "tags": tags,
                "can_make": all(it["missing"] == 0 for it in scaled),
            }
        )
    return out


def _saved_meal(conn: sqlite3.Connection, saved_meal_id: int) -> dict:
    found = _saved_meals(conn, saved_meal_id)
    if not found:
        raise _not_found("meal")
    return found[0]


def _store_items(conn: sqlite3.Connection, saved_meal_id: int, meal: SavedMealIn) -> None:
    ids = {it.food_id for it in meal.items}
    marks = ", ".join("?" * len(ids))
    known = {r["id"] for r in conn.execute(f"SELECT id FROM foods WHERE id IN ({marks})", (*ids,))}
    if missing := ids - known:
        raise HTTPException(UNPROCESSABLE, f"food not found: {', '.join(map(str, missing))}")
    conn.execute("DELETE FROM saved_meal_items WHERE saved_meal_id = ?", (saved_meal_id,))
    conn.executemany(
        "INSERT INTO saved_meal_items (saved_meal_id, food_id, quantity, position) "
        "VALUES (?, ?, ?, ?)",
        [(saved_meal_id, it.food_id, it.quantity, i) for i, it in enumerate(meal.items)],
    )


@router.get("/saved-meals", response_model=list[SavedMeal])
def list_saved_meals(conn: Conn) -> list[dict]:
    return _saved_meals(conn)


@router.post("/saved-meals", response_model=SavedMeal, status_code=status.HTTP_201_CREATED)
def create_saved_meal(meal: SavedMealIn, conn: Conn) -> dict:
    cur = conn.execute(
        "INSERT INTO saved_meals (name, default_meals, recipe, place) VALUES (?, ?, ?, ?)",
        (meal.name, json.dumps(meal.default_meals), meal.recipe, meal.place),
    )
    _store_items(conn, cur.lastrowid, meal)
    return _saved_meal(conn, cur.lastrowid)


@router.get("/saved-meals/{saved_meal_id}", response_model=SavedMeal)
def read_saved_meal(saved_meal_id: int, conn: Conn) -> dict:
    return _saved_meal(conn, saved_meal_id)


@router.put("/saved-meals/{saved_meal_id}", response_model=SavedMeal)
def update_saved_meal(saved_meal_id: int, meal: SavedMealIn, conn: Conn) -> dict:
    cur = conn.execute(
        "UPDATE saved_meals SET name = ?, default_meals = ?, recipe = ?, place = ?, "
        "updated_at = datetime('now') WHERE id = ?",
        (meal.name, json.dumps(meal.default_meals), meal.recipe, meal.place, saved_meal_id),
    )
    if cur.rowcount == 0:
        raise _not_found("meal")
    _store_items(conn, saved_meal_id, meal)
    return _saved_meal(conn, saved_meal_id)


@router.put("/saved-meals/{saved_meal_id}/favorite", response_model=SavedMeal)
def favorite_saved_meal(saved_meal_id: int, body: FavoriteIn, conn: Conn) -> dict:
    """Favorites are listed first, in the Meals tab and in the Day tab's meal picker."""
    if (
        conn.execute(
            "UPDATE saved_meals SET favorite = ? WHERE id = ?", (int(body.favorite), saved_meal_id)
        ).rowcount
        == 0
    ):
        raise _not_found("meal")
    return _saved_meal(conn, saved_meal_id)


@router.delete("/saved-meals/{saved_meal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_saved_meal(saved_meal_id: int, conn: Conn) -> Response:
    """Entries already logged from it are untouched."""
    if conn.execute("DELETE FROM saved_meals WHERE id = ?", (saved_meal_id,)).rowcount == 0:
        raise _not_found("meal")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- reminders ---------------------------------------------------------------

_REMINDER_SELECT = """
    SELECT r.*, COALESCE(f.name, m.name) AS name, COALESCE(f.brand, '') AS brand,
           COALESCE(f.is_meta, 0) AS is_meta
    FROM reminders r
    LEFT JOIN foods f ON f.id = r.food_id
    LEFT JOIN saved_meals m ON m.id = r.saved_meal_id
"""
_REMINDER_ORDER = " ORDER BY name COLLATE NOCASE, r.id"


def _is_due(r: dict, day: dt.date) -> bool:
    start = dt.date.fromisoformat(r["start_day"])
    if day < start:
        return False
    if r["repeat"] == "weekly":
        # counted in weeks from its first such weekday on or after the start
        first = start + dt.timedelta(days=(r["weekday"] - start.weekday()) % 7)
        return day >= first and (day - first).days % (7 * r["every"]) == 0
    if r["repeat"] == "monthly":
        last = calendar.monthrange(day.year, day.month)[1]
        return day.day == min(r["month_day"], last)
    return True


def _reminders_done(conn: sqlite3.Connection, day: str) -> tuple[set[int], set[int]]:
    """The foods (and the meta foods they're one of) and the meals logged on a day."""
    foods, meals = set(), set()
    for e in conn.execute(
        "SELECT e.food_id, f.meta_id, e.saved_meal_id FROM food_entries e "
        "LEFT JOIN foods f ON f.id = e.food_id WHERE e.day = ?",
        (day,),
    ):
        foods.update(x for x in (e["food_id"], e["meta_id"]) if x is not None)
        if e["saved_meal_id"] is not None:
            meals.add(e["saved_meal_id"])
    return foods, meals


def _is_done(r: dict, done: tuple[set[int], set[int]]) -> bool:
    foods, meals = done
    return r["food_id"] in foods if r["food_id"] is not None else r["saved_meal_id"] in meals


def _next_day(r: dict, today: dt.date, done_today: bool) -> dt.date | None:
    """The first day it's due from today on, skipping today if it was eaten already."""
    day = today + dt.timedelta(days=int(done_today))
    for _ in range(2 * 366):  # every 52 weeks at most, so one is always found
        if _is_due(r, day):
            return day
        day += dt.timedelta(days=1)
    return None


def _with_next(conn: sqlite3.Connection, rows: list[dict]) -> list[dict]:
    today = dt.date.today()
    done = _reminders_done(conn, today.isoformat())
    for r in rows:
        r["next_day"] = _next_day(r, today, _is_due(r, today) and _is_done(r, done))
    return rows


def _reminder_row(conn: sqlite3.Connection, reminder_id: int) -> dict:
    row = conn.execute(_REMINDER_SELECT + " WHERE r.id = ?", (reminder_id,)).fetchone()
    if row is None:
        raise _not_found("reminder")
    return _with_next(conn, [row])[0]


def _check_target(conn: sqlite3.Connection, r: ReminderIn) -> None:
    if r.food_id is not None:
        _food_row(conn, r.food_id)
    elif not conn.execute("SELECT 1 FROM saved_meals WHERE id = ?", (r.saved_meal_id,)).fetchone():
        raise _not_found("meal")


_REMINDER_FIELDS = (
    "food_id",
    "saved_meal_id",
    "repeat",
    "every",
    "weekday",
    "month_day",
    "start_day",
    "note",
)


def _reminder_values(r: ReminderIn) -> tuple:
    v = r.model_dump()
    v["start_day"] = r.start_day.isoformat()
    return tuple(v[k] for k in _REMINDER_FIELDS)


@router.get("/reminders", response_model=list[Reminder])
def list_reminders(conn: Conn) -> list[dict]:
    return _with_next(conn, conn.execute(_REMINDER_SELECT + _REMINDER_ORDER).fetchall())


@router.post("/reminders", response_model=Reminder, status_code=status.HTTP_201_CREATED)
def create_reminder(r: ReminderIn, conn: Conn) -> dict:
    _check_target(conn, r)
    cur = conn.execute(
        f"INSERT INTO reminders ({', '.join(_REMINDER_FIELDS)}) "
        f"VALUES ({', '.join('?' * len(_REMINDER_FIELDS))})",
        _reminder_values(r),
    )
    return _reminder_row(conn, cur.lastrowid)


@router.put("/reminders/{reminder_id}", response_model=Reminder)
def update_reminder(reminder_id: int, r: ReminderIn, conn: Conn) -> dict:
    _reminder_row(conn, reminder_id)
    _check_target(conn, r)
    conn.execute(
        f"UPDATE reminders SET {', '.join(f'{k} = ?' for k in _REMINDER_FIELDS)} WHERE id = ?",
        (*_reminder_values(r), reminder_id),
    )
    return _reminder_row(conn, reminder_id)


@router.delete("/reminders/{reminder_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_reminder(reminder_id: int, conn: Conn) -> Response:
    if conn.execute("DELETE FROM reminders WHERE id = ?", (reminder_id,)).rowcount == 0:
        raise _not_found("reminder")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _day_reminders(conn: sqlite3.Connection, day: dt.date) -> list[dict]:
    """The reminders due on a day, each with whether it was eaten that day. Today only:
    a past day's are over, met or not, and a later day's aren't due yet."""
    if day != dt.date.today():
        return []
    rows = [r for r in conn.execute(_REMINDER_SELECT + _REMINDER_ORDER) if _is_due(r, day)]
    done = _reminders_done(conn, day.isoformat())
    for r in rows:
        r["done"] = _is_done(r, done)
    return _with_next(conn, rows)


# --- food entries ------------------------------------------------------------


def _entry_values(entry: EntryIn, conn: sqlite3.Connection, config: AppConfig) -> dict:
    if entry.meal not in config.meals.names:
        raise HTTPException(
            UNPROCESSABLE,
            f"unknown meal {entry.meal!r}; configured meals: {', '.join(config.meals.names)}",
        )
    _not_future(entry.day)
    values: dict = {
        "day": entry.day.isoformat(),
        "meal": entry.meal,
        "eaten_out": int(entry.eaten_out),
    }
    if entry.food_id is not None:
        food = conn.execute("SELECT * FROM foods WHERE id = ?", (entry.food_id,)).fetchone()
        if food is None:
            raise HTTPException(UNPROCESSABLE, "food not found")
        if food["is_meta"]:
            raise HTTPException(
                UNPROCESSABLE,
                f"\u201c{food['name']}\u201d is a meta food: pick which one of it you ate",
            )
        assert entry.quantity is not None  # guaranteed by EntryIn validation
        values |= {
            "food_id": food["id"],
            "name": entry.name or food["name"],
            "quantity": entry.quantity,
            "unit": food["unit"],
            **scale_macros(food, entry.quantity),
            **scale_micros(food, entry.quantity),
        }
    else:
        values |= {
            "food_id": None,
            "name": entry.name,
            "quantity": entry.quantity,
            "unit": "",
            **{k: getattr(entry, k) or 0 for k in MACRO_FIELDS},
            **dict.fromkeys(MICRO_FIELDS),  # a quick add has macros only
        }
    return values


_ENTRY_SELECT = """
    SELECT e.*, COALESCE((SELECT SUM(quantity) FROM stock_uses WHERE entry_id = e.id), 0)
           AS from_stock, sm.name AS saved_meal_name, ml.name AS meal_log_name,
           ml.stocked_meal_id, ml.servings AS log_servings,
           COALESCE(f.food_group, '') AS food_group
    FROM food_entries e LEFT JOIN saved_meals sm ON sm.id = e.saved_meal_id
    LEFT JOIN foods f ON f.id = e.food_id
    LEFT JOIN meal_logs ml ON ml.id = e.meal_log_id
"""


def _drop_empty_meal_logs(conn: sqlite3.Connection) -> None:
    """A meal log whose entries were all deleted (or moved out of it) goes too."""
    conn.execute(
        "DELETE FROM meal_logs WHERE id NOT IN "
        "(SELECT meal_log_id FROM food_entries WHERE meal_log_id IS NOT NULL)"
    )


def _entry_row(conn: sqlite3.Connection, entry_id: int) -> dict:
    row = conn.execute(_ENTRY_SELECT + " WHERE e.id = ?", (entry_id,)).fetchone()
    if row is None:
        raise _not_found("entry")
    return row


def _next_food_position(conn: sqlite3.Connection, day: str, meal: str) -> int:
    """After everything in that meal of that day: foods on their own and meal logs."""
    row = conn.execute(
        """SELECT MAX(p) AS p FROM (
             SELECT position AS p FROM food_entries
              WHERE day = ? AND meal = ? AND meal_log_id IS NULL
             UNION ALL SELECT position FROM meal_logs WHERE day = ? AND meal = ?)""",
        (day, meal, day, meal),
    ).fetchone()
    return (row["p"] or 0) + 1


def _insert_entry(
    conn: sqlite3.Connection, entry: EntryIn, config: AppConfig, from_stocked_meal: bool = False
) -> int:
    """Logs an entry and takes what it eats from Groceries; eaten from a stocked meal,
    it takes nothing (the meal took its foods when it was made)."""
    values = _entry_values(entry, conn, config)
    values["position"] = _next_food_position(conn, values["day"], values["meal"])
    values["from_stocked_meal"] = int(from_stocked_meal)
    cols = ", ".join(values)
    marks = ", ".join("?" * len(values))
    cur = conn.execute(
        f"INSERT INTO food_entries ({cols}) VALUES ({marks})", tuple(values.values())
    )
    _take_stock(conn, cur.lastrowid, values)
    return cur.lastrowid


@router.post("/entries", response_model=Entry, status_code=status.HTTP_201_CREATED)
def create_entry(entry: EntryIn, conn: Conn, config: Config) -> dict:
    return _entry_row(conn, _insert_entry(conn, entry, config))


@router.post("/entries/batch", response_model=list[Entry], status_code=status.HTTP_201_CREATED)
def create_entries(batch: EntryBatchIn, conn: Conn, config: Config) -> list[dict]:
    """Log several foods into one meal, all or nothing. Logged from a meal, they
    are grouped under a new meal log, which the Day tab shows (and deletes) as one. A
    homemade meal can't be logged as eaten out, nor one eaten out as homemade."""
    sm = _batch_saved_meal(conn, batch)
    log_position = _next_food_position(conn, batch.day.isoformat(), batch.meal)
    ids = _insert_batch(conn, batch, config)
    if sm is not None:
        log_id = conn.execute(
            "INSERT INTO meal_logs (day, meal, saved_meal_id, name, position) "
            "VALUES (?, ?, ?, ?, ?)",
            (batch.day.isoformat(), batch.meal, batch.saved_meal_id, sm["name"], log_position),
        ).lastrowid
        _link_to_log(conn, ids, batch.saved_meal_id, log_id)
    return [_entry_row(conn, i) for i in ids]


def _batch_saved_meal(conn: sqlite3.Connection, batch: EntryBatchIn) -> dict | None:
    """The meal a batch is logged from, checked against where it's eaten."""
    if batch.saved_meal_id is None:
        return None
    sm = conn.execute(
        "SELECT name, place FROM saved_meals WHERE id = ?", (batch.saved_meal_id,)
    ).fetchone()
    if sm is None:
        raise HTTPException(UNPROCESSABLE, "meal not found")
    if sm["place"] == "home" and batch.eaten_out:
        raise HTTPException(UNPROCESSABLE, f"“{sm['name']}” is homemade: it can't be eaten out")
    if sm["place"] == "out" and not batch.eaten_out:
        raise HTTPException(UNPROCESSABLE, f"“{sm['name']}” is always eaten out")
    return sm


def _link_to_log(conn: sqlite3.Connection, ids: list[int], sm_id: int | None, log_id: int) -> None:
    conn.executemany(
        "UPDATE food_entries SET saved_meal_id = ?, meal_log_id = ? WHERE id = ?",
        [(sm_id, log_id, i) for i in ids],
    )


def _insert_batch(conn: sqlite3.Connection, batch: EntryBatchIn, config: AppConfig) -> list[int]:
    return [
        _insert_entry(
            conn,
            EntryIn(
                day=batch.day,
                meal=batch.meal,
                food_id=it.food_id,
                quantity=it.quantity,
                eaten_out=batch.eaten_out,
            ),
            config,
        )
        for it in batch.items
    ]


def _copy_of(e: dict, day: dt.date) -> EntryIn:
    """A logged entry as it's logged again on ``day``: a catalog food by its current
    values, a quick add (or a food deleted since) with the macros it had."""
    if e["food_id"] is not None:
        return EntryIn(
            day=day,
            meal=e["meal"],
            food_id=e["food_id"],
            quantity=e["quantity"],
            name=e["name"],
            eaten_out=bool(e["eaten_out"]),
        )
    return EntryIn(
        day=day,
        meal=e["meal"],
        name=e["name"],
        quantity=e["quantity"],
        eaten_out=bool(e["eaten_out"]),
        **{k: e[k] for k in MACRO_FIELDS},
    )


@router.post("/entries/copy", response_model=CopiedMeal, status_code=status.HTTP_201_CREATED)
def copy_meal(body: CopyMealIn, conn: Conn, config: Config) -> dict:
    """Log a meal of one day again on another (today by default): its foods at the same
    amounts, eaten out or not as they were, and a meal logged from Meals as one group
    again. What was eaten from a meal in stock is left out, since that batch was eaten;
    the rest is taken from Groceries, as when logging it by hand."""
    rows = conn.execute(
        _ENTRY_SELECT + " WHERE e.day = ? AND e.meal = ? " + _DAY_ORDER,
        (body.from_day.isoformat(), body.meal),
    ).fetchall()
    to_day = body.to_day.isoformat()
    ids: list[int] = []
    left_out: dict[str, None] = {}
    logs: dict[int, tuple[int, int | None]] = {}  # old meal log -> (new one, its meal)
    for e in rows:
        if e["stocked_meal_id"] is not None or e["from_stocked_meal"]:
            left_out[e["meal_log_name"] or e["name"]] = None
            continue
        old_log = e["meal_log_id"]
        if old_log is not None and old_log not in logs:
            ml = conn.execute(
                "SELECT name, saved_meal_id FROM meal_logs WHERE id = ?", (old_log,)
            ).fetchone()
            new_log = conn.execute(
                "INSERT INTO meal_logs (day, meal, saved_meal_id, name, position) "
                "VALUES (?, ?, ?, ?, ?)",
                (
                    to_day,
                    body.meal,
                    ml["saved_meal_id"],
                    ml["name"],
                    _next_food_position(conn, to_day, body.meal),
                ),
            ).lastrowid
            logs[old_log] = (new_log, ml["saved_meal_id"])
        entry_id = _insert_entry(conn, _copy_of(e, body.to_day), config)
        if old_log is not None:
            _link_to_log(conn, [entry_id], logs[old_log][1], logs[old_log][0])
        ids.append(entry_id)
    if not ids:
        raise HTTPException(
            UNPROCESSABLE,
            "nothing to log again: that meal is empty"
            + (", or was only eaten from meals in stock" if left_out else ""),
        )
    return {"entries": [_entry_row(conn, i) for i in ids], "left_out": list(left_out)}


@router.put("/entries/{entry_id}", response_model=Entry)
def update_entry(entry_id: int, entry: EntryIn, conn: Conn, config: Config) -> dict:
    """Moved to another day or meal, an entry leaves the meal log it was part of."""
    old = _entry_row(conn, entry_id)
    values = _entry_values(entry, conn, config)
    if (values["day"], values["meal"]) != (old["day"], old["meal"]):
        values["meal_log_id"] = None
        values["position"] = _next_food_position(conn, values["day"], values["meal"])
    sets = ", ".join(f"{k} = ?" for k in values)
    conn.execute(f"UPDATE food_entries SET {sets} WHERE id = ?", (*values.values(), entry_id))
    _take_stock(conn, entry_id, values | {"from_stocked_meal": old["from_stocked_meal"]})
    _drop_empty_meal_logs(conn)
    return _entry_row(conn, entry_id)


@router.delete("/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(entry_id: int, conn: Conn) -> Response:
    """What the entry took from Groceries goes back there, and to the Fridge's sectors
    it came from."""
    _give_back_entries(conn, "id = ?", (entry_id,))
    if conn.execute("DELETE FROM food_entries WHERE id = ?", (entry_id,)).rowcount == 0:
        raise _not_found("entry")
    _drop_empty_meal_logs(conn)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/meal-logs/{meal_log_id}", response_model=list[Entry])
def update_meal_log(
    meal_log_id: int, batch: EntryBatchIn, conn: Conn, config: Config
) -> list[dict]:
    """Logs a meal again in place of how it was logged, all or nothing: its foods
    are replaced by ``items`` (what they took from Groceries goes back first, and the
    new ones take from there). Moved to another day or meal, it goes after what's there;
    else it keeps its place. A meal deleted since (``saved_meal_id`` null) keeps
    the name it was logged with."""
    log = conn.execute("SELECT * FROM meal_logs WHERE id = ?", (meal_log_id,)).fetchone()
    if log is None:
        raise _not_found("meal log")
    if log["servings"] is not None:
        raise HTTPException(
            UNPROCESSABLE,
            "it was eaten from a stocked meal: change how many servings of it (PUT "
            f"/api/meal-logs/{meal_log_id}/portion)",
        )
    sm = _batch_saved_meal(conn, batch)
    day, meal = batch.day.isoformat(), batch.meal
    _give_back_entries(conn, "meal_log_id = ?", (meal_log_id,))
    conn.execute("DELETE FROM food_entries WHERE meal_log_id = ?", (meal_log_id,))
    moved = (day, meal) != (log["day"], log["meal"])
    position = _next_food_position(conn, day, meal) if moved else log["position"]
    ids = _insert_batch(conn, batch, config)
    conn.execute(
        "UPDATE meal_logs SET day = ?, meal = ?, saved_meal_id = ?, name = ?, position = ? "
        "WHERE id = ?",
        (day, meal, batch.saved_meal_id, sm["name"] if sm else log["name"], position, meal_log_id),
    )
    _link_to_log(conn, ids, batch.saved_meal_id, meal_log_id)
    return [_entry_row(conn, i) for i in ids]


@router.delete("/meal-logs/{meal_log_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_meal_log(meal_log_id: int, conn: Conn) -> Response:
    """A meal as it was logged on a day, with all of its entries. What they took from
    Groceries goes back there, and to the Fridge's sectors they came from; eaten from a
    stocked meal, its servings are back in it."""
    _give_back_entries(conn, "meal_log_id = ?", (meal_log_id,))
    if conn.execute("DELETE FROM meal_logs WHERE id = ?", (meal_log_id,)).rowcount == 0:
        raise _not_found("meal log")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# A day's entries in the Day tab's order: within a meal, each food logged on its own and
# each meal log (with its foods together, as they were logged) by its position.
_DAY_ORDER = """ORDER BY CASE WHEN e.meal_log_id IS NULL THEN e.position ELSE ml.position END,
    COALESCE(ml.created_at, e.created_at), e.meal_log_id IS NOT NULL,
    COALESCE(e.meal_log_id, e.id), e.created_at, e.id"""


@router.put("/days/{day}/food-order", status_code=status.HTTP_204_NO_CONTENT)
def reorder_food(day: dt.date, order: FoodOrderIn, conn: Conn) -> Response:
    """Sets the order of foods logged on their own and of meal logs, each in the meal
    given (moving it there; a meal log takes its foods along). Positions count within
    each meal, in the order listed; what isn't listed keeps its place."""
    iso = day.isoformat()
    count: dict[str, int] = {}
    for it in order.items:
        pos = count[it.meal] = count.get(it.meal, 0) + 1
        if it.entry_id is not None:
            n = conn.execute(
                "UPDATE food_entries SET meal = ?, position = ? "
                "WHERE id = ? AND day = ? AND meal_log_id IS NULL",
                (it.meal, pos, it.entry_id, iso),
            ).rowcount
        else:
            n = conn.execute(
                "UPDATE meal_logs SET meal = ?, position = ? WHERE id = ? AND day = ?",
                (it.meal, pos, it.meal_log_id, iso),
            ).rowcount
            conn.execute(
                "UPDATE food_entries SET meal = ? WHERE meal_log_id = ?", (it.meal, it.meal_log_id)
            )
        if n == 0:
            raise HTTPException(UNPROCESSABLE, "not logged on that day (or part of a meal)")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/days/{day}/activity-order", status_code=status.HTTP_204_NO_CONTENT)
def reorder_activities(day: dt.date, order: ActivityOrderIn, conn: Conn) -> Response:
    """Sets the order of the day's activities: the ones listed first, in that order."""
    iso = day.isoformat()
    for pos, aid in enumerate(order.ids, start=1):
        n = conn.execute(
            "UPDATE activities SET position = ? WHERE id = ? AND day = ?", (pos, aid, iso)
        ).rowcount
        if n == 0:
            raise HTTPException(UNPROCESSABLE, "activity not logged on that day")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- groceries ---------------------------------------------------------------

# Amounts below this count as nothing left (sums of floats rarely land on 0 exactly).
EPS = 1e-6


def _open_lots(conn: sqlite3.Connection, food_id: int, day: str) -> list[dict]:
    """Lots of a food bought by ``day`` with something left, in the order they're
    used: the one that expires first, then the oldest; lots without a date last."""
    return conn.execute(
        _LOT_LEFT
        + """ WHERE l.food_id = ? AND c.bought_on <= ? GROUP BY l.id HAVING remaining > ?
             ORDER BY l.expires_on IS NULL, l.expires_on, c.bought_on, l.id""",
        (food_id, day, EPS),
    ).fetchall()


def _expiry_warnings(conn: sqlite3.Connection, day: dt.date) -> dict[str, list[dict]]:
    """Foods in stock close to their expiry date or past it, soonest first: those whose
    date was entered ("known"), and those without one, by how long the food usually lasts
    ("expected"). Each food once per kind. Like the reminders, today only; what was
    ignored today is left out until tomorrow."""
    out: dict[str, list[dict]] = {"known": [], "expected": []}
    if day != dt.date.today():
        return out
    ignored = {
        (r["lot_id"], r["kind"])
        for r in conn.execute(
            "SELECT lot_id, kind FROM ignored_expiries WHERE day = ?", (day.isoformat(),)
        )
    }
    lots = conn.execute(
        f"""SELECT l.id, l.food_id, l.bought_on, l.expires_on, f.name, f.brand,
                   f.shelf_life_qty, f.shelf_life_unit
            FROM ({_LOT_LEFT} GROUP BY l.id) l JOIN foods f ON f.id = l.food_id
            WHERE l.remaining > ?
              AND (l.expires_on IS NOT NULL OR f.shelf_life_qty IS NOT NULL)
            ORDER BY l.id""",
        (EPS,),
    ).fetchall()
    foods: dict[tuple[str, int], dict] = {}
    for lot in lots:
        bought = dt.date.fromisoformat(lot["bought_on"])
        if lot["expires_on"]:
            kind, expires = "known", dt.date.fromisoformat(lot["expires_on"])
        else:
            kind = "expected"
            expires = expected_expiry(bought, lot["shelf_life_qty"], lot["shelf_life_unit"])
        if (lot["id"], kind) in ignored or not is_expiring(bought, expires, day):
            continue
        food = foods.get((kind, lot["food_id"]))
        if food is None:
            food = {k: lot[k] for k in ("food_id", "name", "brand")}
            food |= {"expires_on": expires, "lot_ids": []}
            foods[kind, lot["food_id"]] = food
            out[kind].append(food)
        food["expires_on"] = min(food["expires_on"], expires)
        food["lot_ids"].append(lot["id"])
    for found in out.values():
        found.sort(key=lambda f: (f["expires_on"], f["name"].casefold(), f["brand"].casefold()))
    return out


@router.post("/expiry-warnings/ignore", status_code=status.HTTP_204_NO_CONTENT)
def ignore_expiry_warning(body: IgnoreExpiryIn, conn: Conn) -> Response:
    """Ignore an expiry warning for the rest of today. It's about the items it named:
    another one that gets close to its date today still shows up."""
    # an item deleted meanwhile has nothing left to ignore
    conn.executemany(
        "INSERT OR REPLACE INTO ignored_expiries (lot_id, kind, day) "
        "SELECT id, ?, ? FROM stock_lots WHERE id = ?",
        [(body.kind, dt.date.today().isoformat(), lot_id) for lot_id in set(body.lot_ids)],
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# What takes food from Groceries: a logged entry (it's eaten) or an item of a stocked
# meal (it's cooked), as the column naming it in stock_uses and entry_places, and its id.
Owner = tuple[Literal["entry_id", "stocked_item_id"], int]
_USE_KIND = {"entry_id": "eaten", "stocked_item_id": "cooked"}


def _take_stock(conn: sqlite3.Connection, entry_id: int, values: dict) -> None:
    """(Re)takes what a logged entry ate from Groceries, as far as there is any. An
    entry eating more than is left simply takes what's there; food eaten out, or eaten
    from a stocked meal, takes nothing (and gives back what it took, when an entry is
    changed to eaten out)."""
    skip = values["eaten_out"] or values.get("from_stocked_meal")
    need = 0 if skip else values["quantity"] or 0
    _retake(conn, ("entry_id", entry_id), values["food_id"], values["day"], need)


def _retake(
    conn: sqlite3.Connection, owner: Owner, food_id: int | None, day: str, need: float
) -> None:
    """Makes what ``owner`` takes from Groceries ``need`` of ``food_id`` (as far as there
    is any, bought by ``day``), in place of what it took before.

    What it takes on top of before leaves the Fridge by sector priority; what it gives
    back (taking less now) goes back to the sectors it came from."""
    col, oid = owner
    _settle_places(conn)
    # changed to another food: what it took of the old one goes back where it was
    _give_back(conn, f"{col} = ? AND food_id IS NOT ?", (oid, food_id))
    places = _places(conn).get(food_id, []) if food_id is not None else []
    had = _took(conn, owner, food_id)  # its share before the change
    conn.execute(f"DELETE FROM stock_uses WHERE {col} = ?", (oid,))
    if food_id is not None and need > EPS:
        _take_from_lots(conn, owner, food_id, day, need)
    change = _took(conn, owner, food_id) - had
    if change > EPS:
        _eat_from_places(conn, owner, places, change)
    elif change < -EPS:
        _give_back_part(conn, owner, had, -change)
    _settle_places(conn)


def _took(conn: sqlite3.Connection, owner: Owner, food_id: int | None) -> float:
    """How much of a food an entry (or a stocked meal's item) takes from Groceries."""
    col, oid = owner
    row = conn.execute(
        "SELECT COALESCE(SUM(u.quantity), 0) AS q FROM stock_uses u "
        f"JOIN stock_lots l ON l.id = u.lot_id WHERE u.{col} = ? AND l.food_id = ?",
        (oid, food_id),
    ).fetchone()
    return row["q"]


def _eat_from_places(
    conn: sqlite3.Connection, owner: Owner, places: list[dict], qty: float
) -> None:
    """Takes ``qty`` eaten (or cooked) of a food out of its places (as they were before),
    the first sector in the Fridge first and what's in no sector last, and has the entry
    (or the stocked meal's item) remember how much it took from each sector."""
    if qty <= EPS or not places:
        return
    pos = {r["id"]: r["position"] for r in conn.execute("SELECT id, position FROM fridge_sectors")}
    order = sorted(
        (pl for pl in places if pl["id"] is not None),
        key=lambda pl: (pos.get(pl["sector_id"], 0), pl["sector_id"]),
    )
    for pl in order:
        take = min(pl["amount"], qty)
        if take <= EPS:
            continue
        _take_from_place(conn, pl, take)
        conn.execute(
            f"INSERT INTO entry_places ({owner[0]}, food_id, sector_id, quantity) "
            "VALUES (?, ?, ?, ?)",
            (owner[1], pl["food_id"], pl["sector_id"], take),
        )
        qty -= take
        if qty <= EPS:
            break


def _add_to_place(conn: sqlite3.Connection, food_id: int, sector_id: int, qty: float) -> None:
    conn.execute(
        """INSERT INTO fridge_places (food_id, sector_id, quantity) VALUES (?, ?, ?)
           ON CONFLICT (food_id, sector_id) DO UPDATE SET quantity = quantity + ?""",
        (food_id, sector_id, qty, qty),
    )


def _give_back(conn: sqlite3.Connection, where: str, params: tuple) -> None:
    """Puts back in their sectors all that the entry_places matching ``where`` took (the
    entries or stocked meals are being deleted, or no longer take that food)."""
    rows = conn.execute(
        f"SELECT food_id, sector_id, SUM(quantity) AS q FROM entry_places WHERE {where} "
        "GROUP BY food_id, sector_id",
        params,
    ).fetchall()
    for r in rows:
        _add_to_place(conn, r["food_id"], r["sector_id"], r["q"])
    conn.execute(f"DELETE FROM entry_places WHERE {where}", params)


def _give_back_entries(conn: sqlite3.Connection, where: str, params: tuple = ()) -> None:
    """Before deleting the entries matching ``where``: what they took from the Fridge's
    sectors goes back there (the rest of what they ate goes back to no sector)."""
    _give_back(conn, f"entry_id IN (SELECT id FROM food_entries WHERE {where})", params)


def _give_back_part(conn: sqlite3.Connection, owner: Owner, had: float, qty: float) -> None:
    """An entry (or a stocked meal's item) that took ``had`` now takes ``qty`` less: the
    reverse of eating it. What it took from no sector goes back first (it was eaten
    last), then the sectors, the last one it ate from first."""
    rows = conn.execute(
        f"SELECT * FROM entry_places WHERE {owner[0]} = ? ORDER BY id DESC", (owner[1],)
    ).fetchall()
    qty -= max(0.0, had - sum(r["quantity"] for r in rows))
    for r in rows:
        if qty <= EPS:
            break
        back = min(r["quantity"], qty)
        _add_to_place(conn, r["food_id"], r["sector_id"], back)
        if back >= r["quantity"] - EPS:
            conn.execute("DELETE FROM entry_places WHERE id = ?", (r["id"],))
        else:
            conn.execute(
                "UPDATE entry_places SET quantity = ? WHERE id = ?", (r["quantity"] - back, r["id"])
            )
        qty -= back


def _take_from_lots(
    conn: sqlite3.Connection, owner: Owner, food_id: int, day: str, need: float
) -> None:
    col, oid = owner
    for lot in _open_lots(conn, food_id, day):
        take = min(lot["remaining"], need)
        conn.execute(
            f"INSERT INTO stock_uses (lot_id, kind, {col}, day, quantity) VALUES (?, ?, ?, ?, ?)",
            (lot["id"], _USE_KIND[col], oid, day, take),
        )
        need -= take
        if need <= EPS:
            break


def _lot_row(conn: sqlite3.Connection, lot_id: int) -> dict:
    row = conn.execute(_LOT_LEFT + " WHERE l.id = ? GROUP BY l.id", (lot_id,)).fetchone()
    if row is None:
        raise _not_found("cart item")
    return row


def _food_exists(conn: sqlite3.Connection, ids: set[int]) -> None:
    """Every food can be bought: it exists and isn't a meta food."""
    marks = ", ".join("?" * len(ids))
    rows = conn.execute(
        f"SELECT id, name, is_meta FROM foods WHERE id IN ({marks})", (*ids,)
    ).fetchall()
    if missing := ids - {r["id"] for r in rows}:
        raise HTTPException(UNPROCESSABLE, f"food not found: {', '.join(map(str, missing))}")
    if meta := [r["name"] for r in rows if r["is_meta"]]:
        raise HTTPException(
            UNPROCESSABLE, f"meta foods can't be bought, only their foods: {', '.join(meta)}"
        )


def _foods_info(conn: sqlite3.Connection) -> dict[int, dict]:
    return {
        f["id"]: f
        for f in conn.execute(
            "SELECT id, name, brand, unit, serving_qty, package_qty, food_group FROM foods"
        )
    }


def _carts(conn: sqlite3.Connection, cart_id: int | None = None) -> list[dict]:
    """Carts, newest first, each with its items in the order they were entered."""
    where, params = ("WHERE id = ?", (cart_id,)) if cart_id is not None else ("", ())
    carts = conn.execute(
        f"SELECT * FROM carts {where} ORDER BY bought_on DESC, created_at DESC, id DESC", params
    ).fetchall()
    lot_where = "WHERE l.cart_id = ?" if cart_id is not None else ""
    lots = conn.execute(
        _LOT_LEFT + f" {lot_where} GROUP BY l.id ORDER BY l.position, l.id", params
    ).fetchall()
    foods = _foods_info(conn)
    by_cart: dict[int, list[dict]] = {c["id"]: [] for c in carts}
    for lot in lots:
        f = foods[lot["food_id"]]
        by_cart[lot["cart_id"]].append(
            lot | {k: f[k] for k in ("name", "brand", "unit", "package_qty", "food_group")}
        )
    extras: dict[int, list[dict]] = {c["id"]: [] for c in carts}
    extra_where = "WHERE cart_id = ?" if cart_id is not None else ""
    for x in conn.execute(f"SELECT * FROM cart_extras {extra_where} ORDER BY position, id", params):
        extras[x["cart_id"]].append(x)
    out = []
    for c in carts:
        items, others = by_cart[c["id"]], extras[c["id"]]
        prices = [it["price"] for it in [*items, *others] if it["price"] is not None]
        subtotal = sum(prices) if prices else None
        off = _discount_amount(subtotal or 0, c["discount"], c["discount_pct"])
        fee = c["delivery_fee"]
        total = None
        if c["gift"]:
            total = 0.0
        elif subtotal is not None or fee is not None:
            total = (subtotal or 0) - off + (fee or 0)
        out.append(
            c
            | {
                "items": items,
                "extras": others,
                "subtotal": subtotal,
                "discount_amount": off,
                "total_price": total,
            }
        )
    return out


def _discount_amount(subtotal: float, discount: float | None, pct: float | None) -> float:
    if discount is not None:
        return discount
    if pct is not None:
        return round(subtotal * pct / 100, 2)
    return 0


def _cart(conn: sqlite3.Connection, cart_id: int) -> dict:
    found = _carts(conn, cart_id)
    if not found:
        raise _not_found("cart")
    return found[0]


@router.get("/groceries", response_model=Groceries)
def read_groceries(conn: Conn, days: Annotated[int, Query(ge=1, le=MAX_HISTORY_DAYS)] = 30) -> dict:
    """Every food ever bought with what's left of it (foods that ran out have no
    lots), every cart, and what expired or others ate in the last ``days`` days."""
    lots = conn.execute(
        _LOT_LEFT
        + """ GROUP BY l.id
             ORDER BY l.expires_on IS NULL, l.expires_on, c.bought_on, l.id"""
    ).fetchall()
    by_food: dict[int, list[dict]] = {}
    for lot in lots:
        by_food.setdefault(lot["food_id"], []).append(lot)
    foods = _foods_info(conn)
    _settle_places(conn)
    sectors = {r["id"]: r for r in conn.execute("SELECT * FROM fridge_sectors")}
    where = {
        food_id: [
            {
                "sector_id": pl["sector_id"],
                "name": sectors[pl["sector_id"]]["name"],
                "emoji": sectors[pl["sector_id"]]["emoji"],
                "quantity": pl["amount"],
            }
            for pl in places
            if pl["sector_id"] is not None and pl["amount"] > EPS
        ]
        for food_id, places in _places(conn).items()
    }
    items = []
    for food_id, food_lots in by_food.items():
        f = foods[food_id]
        open_lots = [lot for lot in food_lots if lot["remaining"] > EPS]
        expiries = [lot["expires_on"] for lot in open_lots if lot["expires_on"]]
        last = max(food_lots, key=lambda lot: (lot["bought_on"], lot["id"]))
        items.append(
            {
                "food_id": food_id,
                **{k: f[k] for k in ("name", "brand", "unit", "serving_qty", "package_qty")},
                "food_group": f["food_group"],
                "in_stock": sum(lot["remaining"] for lot in open_lots),
                "next_expiry": min(expiries, default=None),
                "last_bought": last["bought_on"],
                "last_quantity": last["quantity"],
                "places": sorted(
                    where.get(food_id, []),
                    key=lambda pl: (sectors[pl["sector_id"]]["position"], pl["sector_id"]),
                ),
                "lots": open_lots,
            }
        )
    items.sort(key=lambda it: (it["name"].casefold(), it["brand"].casefold()))

    since = (dt.date.today() - dt.timedelta(days=days - 1)).isoformat()
    expired = conn.execute(
        """SELECT u.id, u.lot_id, l.cart_id, u.day, l.food_id, u.quantity, u.kind
           FROM stock_uses u JOIN stock_lots l ON l.id = u.lot_id
           WHERE u.kind IN ('expired', 'others') AND u.day >= ?
           ORDER BY u.day DESC, u.created_at DESC, u.id DESC LIMIT 500""",
        (since,),
    ).fetchall()
    for ev in expired:
        f = foods[ev["food_id"]]
        ev.update(name=f["name"], brand=f["brand"], unit=f["unit"], food_group=f["food_group"])
    stocked = _stocked_meals(conn, every=True)
    return {
        "items": items,
        "stocked_meals": [m for m in stocked if m["left"] > EPS],
        "thrown_meals": [m for m in stocked if m["thrown_out"] > EPS and m["thrown_on"] >= since],
        "nutrition": _stock_nutrition(conn, items),
        "carts": _carts(conn),
        "expired": expired,
    }


_STOCK_NUTRIENTS = ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")


def _stock_nutrition(conn: sqlite3.Connection, items: list[dict]) -> dict:
    """Totals of what's left in stock, from each food's values per basis amount."""
    left = {it["food_id"]: it["in_stock"] for it in items if it["in_stock"] > EPS}
    out: dict = dict.fromkeys(_STOCK_NUTRIENTS, 0.0) | {"kcal_missing": 0}
    if not left:
        return out
    marks = ",".join("?" * len(left))
    rows = conn.execute(
        f"SELECT id, basis_qty, {', '.join(_STOCK_NUTRIENTS)} FROM foods WHERE id IN ({marks})",
        list(left),
    )
    for f in rows:
        k = left[f["id"]] / f["basis_qty"]
        if f["kcal"] is None:
            out["kcal_missing"] += 1
        for n in _STOCK_NUTRIENTS:
            out[n] += (f[n] or 0) * k
    return out


def _fill_shortfalls(conn: sqlite3.Connection, food_id: int, since: str) -> None:
    """Entries of a food logged on or after ``since`` (and homemade stocked meals made
    since then) that couldn't take all they ate (nothing was in stock yet) take the rest
    now, oldest first. This way a cart entered a few days late still covers what was
    eaten or cooked from it meanwhile."""
    rows = conn.execute(
        """SELECT 'entry_id' AS col, e.id AS id, e.day AS day, e.created_at AS created_at,
                  e.quantity - COALESCE(SUM(u.quantity), 0) AS short
           FROM food_entries e LEFT JOIN stock_uses u ON u.entry_id = e.id
           WHERE e.food_id = ? AND e.day >= ? AND e.quantity IS NOT NULL AND NOT e.eaten_out
             AND NOT e.from_stocked_meal
           GROUP BY e.id HAVING short > ?
           UNION ALL
           SELECT 'stocked_item_id' AS col, i.id, m.made_on, m.created_at,
                  i.quantity - COALESCE(SUM(u.quantity), 0) AS short
           FROM stocked_meal_items i JOIN stocked_meals m ON m.id = i.stocked_meal_id
           LEFT JOIN stock_uses u ON u.stocked_item_id = i.id
           WHERE i.food_id = ? AND m.made_on >= ? AND m.homemade
           GROUP BY i.id HAVING short > ?
           ORDER BY day, created_at, id""",
        (food_id, since, EPS, food_id, since, EPS),
    ).fetchall()
    for r in rows:
        _take_from_lots(conn, (r["col"], r["id"]), food_id, r["day"], r["short"])


def _store_cart_items(conn: sqlite3.Connection, cart_id: int, cart: CartIn) -> set[int]:
    """Makes the cart's lots match ``cart.items``: items with an id update that lot,
    the others are added, and lots left out are removed. Its other items are replaced,
    and its discount checked against the new subtotal. Returns the foods touched."""
    prices = [it.price for it in [*cart.items, *cart.extras] if it.price is not None]
    subtotal = sum(prices)
    if cart.discount is not None and cart.discount > subtotal + EPS:
        raise HTTPException(
            UNPROCESSABLE,
            f"the discount ({cart.discount:g}) is more than the cart's subtotal ({subtotal:g})",
        )
    conn.execute(
        "UPDATE carts SET discount = ?, discount_pct = ?, delivery_fee = ?, gift = ? WHERE id = ?",
        (cart.discount, cart.discount_pct, cart.delivery_fee, int(cart.gift), cart_id),
    )
    conn.execute("DELETE FROM cart_extras WHERE cart_id = ?", (cart_id,))
    conn.executemany(
        "INSERT INTO cart_extras (cart_id, name, quantity, unit, price, position) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        [(cart_id, x.name, x.quantity, x.unit, x.price, i) for i, x in enumerate(cart.extras)],
    )
    old = {
        lot["id"]: lot
        for lot in conn.execute(
            _LOT_LEFT + " WHERE l.cart_id = ? GROUP BY l.id", (cart_id,)
        ).fetchall()
    }
    ids = [it.id for it in cart.items if it.id is not None]
    if len(ids) != len(set(ids)):
        raise HTTPException(UNPROCESSABLE, "an item appears twice in the cart")
    if strangers := set(ids) - old.keys():
        raise HTTPException(
            UNPROCESSABLE, f"not in this cart: item {', '.join(map(str, sorted(strangers)))}"
        )
    if cart.items:
        _food_exists(conn, {it.food_id for it in cart.items})
    foods = _foods_info(conn)
    for gone in old.keys() - set(ids):
        conn.execute("DELETE FROM stock_lots WHERE id = ?", (gone,))
    for pos, it in enumerate(cart.items):
        expires = it.expires_on.isoformat() if it.expires_on else None
        if it.id is None:
            conn.execute(
                "INSERT INTO stock_lots (cart_id, food_id, quantity, expires_on, price, position)"
                " VALUES (?, ?, ?, ?, ?, ?)",
                (cart_id, it.food_id, it.quantity, expires, it.price, pos),
            )
            continue
        lot = old[it.id]
        f = foods[lot["food_id"]]
        if it.food_id != lot["food_id"]:
            raise HTTPException(
                UNPROCESSABLE, f"an item's food can't change (it's {f['name']}): remove it instead"
            )
        used = lot["eaten"] + lot["expired"] + lot["others"]
        if it.quantity < used - EPS:
            raise HTTPException(
                UNPROCESSABLE,
                f"{f['name']}: {used:g} {f['unit']} of it is already used; "
                "the amount bought can't be less than that",
            )
        conn.execute(
            "UPDATE stock_lots SET quantity = ?, expires_on = ?, price = ?, position = ? "
            "WHERE id = ?",
            (it.quantity, expires, it.price, pos, it.id),
        )
    return {lot["food_id"] for lot in old.values()} | {it.food_id for it in cart.items}


@router.post("/groceries/carts", response_model=Cart, status_code=status.HTTP_201_CREATED)
def create_cart(cart: CartIn, conn: Conn) -> dict:
    """Log a trip to the shops: each item goes into the stock. Foods already logged
    on or after that day, while none were in stock, are taken from it."""
    _not_future(cart.bought_on)
    for it in cart.items:
        if it.id is not None:
            raise HTTPException(UNPROCESSABLE, "a new cart's items have no id yet")
    cur = conn.execute(
        "INSERT INTO carts (bought_on, store) VALUES (?, ?)",
        (cart.bought_on.isoformat(), cart.store),
    )
    for food_id in _store_cart_items(conn, cur.lastrowid, cart):
        _fill_shortfalls(conn, food_id, cart.bought_on.isoformat())
    _cross_off(conn, {it.food_id for it in cart.items}, {x.name for x in cart.extras})
    return _cart(conn, cur.lastrowid)


@router.get("/groceries/carts/{cart_id}", response_model=Cart)
def read_cart(cart_id: int, conn: Conn) -> dict:
    return _cart(conn, cart_id)


@router.put("/groceries/carts/{cart_id}", response_model=Cart)
def update_cart(cart_id: int, cart: CartIn, conn: Conn) -> dict:
    """Change a cart: its day and store, and its items (send every item; those with
    an ``id`` are kept and updated, new ones have none, missing ones are removed).
    An item can't be made smaller than what was already eaten or thrown out of it."""
    old = _cart(conn, cart_id)
    _not_future(cart.bought_on)
    day = cart.bought_on.isoformat()
    had = {db.fold(x["name"]) for x in old["extras"]}
    _cross_off(
        conn,
        {it.food_id for it in cart.items if it.id is None},
        {x.name for x in cart.extras if db.fold(x.name) not in had},
    )
    conn.execute(
        "UPDATE carts SET bought_on = ?, store = ?, updated_at = datetime('now') WHERE id = ?",
        (day, cart.store, cart_id),
    )
    foods = _store_cart_items(conn, cart_id, cart)
    # Bought later than thought: what was eaten (or cooked) before that day didn't come
    # from it.
    conn.execute(
        "DELETE FROM stock_uses WHERE kind IN ('eaten', 'cooked') AND day < ? "
        "AND lot_id IN (SELECT id FROM stock_lots WHERE cart_id = ?)",
        (day, cart_id),
    )
    for food_id in foods:
        _fill_shortfalls(conn, food_id, min(day, old["bought_on"]))
    _settle_places(conn)
    return _cart(conn, cart_id)


@router.delete("/groceries/carts/{cart_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_cart(cart_id: int, conn: Conn) -> Response:
    """Everything in it leaves the stock. Logged entries stay as they are; what they
    ate from it is taken from other carts, if there's any."""
    old = _cart(conn, cart_id)
    conn.execute("DELETE FROM carts WHERE id = ?", (cart_id,))
    for food_id in {it["food_id"] for it in old["items"]}:
        _fill_shortfalls(conn, food_id, old["bought_on"])
    _settle_places(conn)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- shopping list ----------------------------------------------------------------


def _cross_off(conn: sqlite3.Connection, food_ids: set[int], names: set[str] | None = None) -> None:
    """Bought: those foods, the meta foods they're one of, and the things that aren't
    food with those names (ignoring case and accents) leave the shopping list."""
    folded = sorted({db.fold(n) for n in names or ()})
    if folded:
        conn.execute(
            f"DELETE FROM shopping_items WHERE food_id IS NULL AND fold(name) IN "
            f"({', '.join('?' * len(folded))})",
            folded,
        )
    if not food_ids:
        return
    marks = ", ".join("?" * len(food_ids))
    conn.execute(
        f"""DELETE FROM shopping_items WHERE food_id IN ({marks})
            OR food_id IN (SELECT meta_id FROM foods WHERE id IN ({marks}))""",
        (*food_ids, *food_ids),
    )


def _shopping_list(conn: sqlite3.Connection, item_id: int | None = None) -> list[dict]:
    """The list, by name; each meta food with its foods, any of which will do. Things
    that aren't food have only a name."""
    rows = conn.execute(
        """SELECT s.id, s.food_id, s.note, date(s.created_at) AS added_on,
                  COALESCE(f.name, s.name) AS name, COALESCE(f.brand, '') AS brand,
                  COALESCE(f.unit, '') AS unit, f.basis_qty, f.package_qty,
                  COALESCE(f.food_group, '') AS food_group, COALESCE(f.is_meta, 0) AS is_meta
           FROM shopping_items s LEFT JOIN foods f ON f.id = s.food_id"""
        + (" WHERE s.id = ?" if item_id is not None else "")
        + " ORDER BY name COLLATE NOCASE, brand COLLATE NOCASE, s.id",
        () if item_id is None else (item_id,),
    ).fetchall()
    if not rows:
        return rows
    stock = _stock_left(conn)
    last = {
        r["food_id"]: r["quantity"]
        for r in conn.execute(
            """SELECT l.food_id, l.quantity FROM stock_lots l JOIN carts c ON c.id = l.cart_id
               ORDER BY c.bought_on, c.id, l.position, l.id"""
        )
    }  # the latest purchase wins
    options: dict[int, list[dict]] = {}
    metas = [r["food_id"] for r in rows if r["is_meta"]]
    if metas:
        marks = ", ".join("?" * len(metas))
        for f in conn.execute(
            f"""SELECT id, meta_id, name, brand, unit, basis_qty, package_qty FROM foods
                WHERE meta_id IN ({marks}) ORDER BY name COLLATE NOCASE, brand COLLATE NOCASE""",
            metas,
        ):
            f["last_quantity"] = last.get(f["id"])
            options.setdefault(f.pop("meta_id"), []).append(f)
    for r in rows:
        opts = options.get(r["food_id"], [])
        r["options"] = opts
        r["in_stock"] = (
            sum(stock.get(o["id"], 0) for o in opts) if r["is_meta"] else stock.get(r["food_id"], 0)
        )
        r["last_quantity"] = None if r["is_meta"] else last.get(r["food_id"])
    return rows


@router.get("/shopping-list", response_model=list[ShoppingItem])
def list_shopping(conn: Conn) -> list[dict]:
    """What to buy next. Saving a cart takes what's in it off the list."""
    return _shopping_list(conn)


@router.post("/shopping-list", response_model=ShoppingItem, status_code=status.HTTP_201_CREATED)
def add_shopping(item: ShoppingItemIn, conn: Conn) -> dict:
    """Put a food (or a meta food), or something that isn't food (by name), on the list.
    One already on it (for a name: the same, ignoring case and accents) stays as it
    was, unless a note is given."""
    if item.food_id is not None:
        _food_row(conn, item.food_id)
        row = conn.execute(
            "SELECT id FROM shopping_items WHERE food_id = ?", (item.food_id,)
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT id FROM shopping_items WHERE food_id IS NULL AND fold(name) = ?",
            (db.fold(item.name),),
        ).fetchone()
    if row is None:
        item_id = conn.execute(
            "INSERT INTO shopping_items (food_id, name, note) VALUES (?, ?, ?)",
            (item.food_id, item.name, item.note),
        ).lastrowid
    else:
        item_id = row["id"]
        if item.note:
            conn.execute("UPDATE shopping_items SET note = ? WHERE id = ?", (item.note, item_id))
    return _shopping_list(conn, item_id)[0]


@router.put("/shopping-list/{item_id}", response_model=ShoppingItem)
def update_shopping(item_id: int, body: ShoppingNoteIn, conn: Conn) -> dict:
    if (
        conn.execute(
            "UPDATE shopping_items SET note = ? WHERE id = ?", (body.note, item_id)
        ).rowcount
        == 0
    ):
        raise _not_found("shopping list item")
    return _shopping_list(conn, item_id)[0]


@router.delete("/shopping-list/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_shopping(item_id: int, conn: Conn) -> Response:
    if conn.execute("DELETE FROM shopping_items WHERE id = ?", (item_id,)).rowcount == 0:
        raise _not_found("shopping list item")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/shopping-list", status_code=status.HTTP_204_NO_CONTENT)
def clear_shopping(conn: Conn) -> Response:
    """Empty the whole list."""
    conn.execute("DELETE FROM shopping_items")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _lot_unit(conn: sqlite3.Connection, lot: dict) -> str:
    return conn.execute("SELECT unit FROM foods WHERE id = ?", (lot["food_id"],)).fetchone()["unit"]


@router.post("/groceries/lots/{lot_id}/expired", response_model=Lot)
def expire_lot(lot_id: int, body: ExpiredIn, conn: Conn) -> dict:
    """It expired or went off, or someone else ate it (``kind: "others"``): take it
    (or part of it) out of the stock. Neither counts toward the user's macros."""
    lot = _lot_row(conn, lot_id)
    _not_future(body.day)
    if body.day.isoformat() < lot["bought_on"]:
        raise HTTPException(UNPROCESSABLE, "it can't be taken out before the day it was bought")
    left = lot["remaining"]
    if left <= EPS:
        raise HTTPException(UNPROCESSABLE, "nothing is left of it")
    qty = body.quantity if body.quantity is not None else left
    if qty > left + EPS:
        raise HTTPException(UNPROCESSABLE, f"only {left:g} {_lot_unit(conn, lot)} of it is left")
    conn.execute(
        "INSERT INTO stock_uses (lot_id, kind, day, quantity) VALUES (?, ?, ?, ?)",
        (lot_id, body.kind, body.day.isoformat(), min(qty, left)),
    )
    _settle_places(conn)
    return _lot_row(conn, lot_id)


@router.delete("/groceries/expired/{use_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expired(use_id: int, conn: Conn) -> Response:
    """Undo marking something as expired or eaten by others: it's back in stock."""
    cur = conn.execute(
        "DELETE FROM stock_uses WHERE id = ? AND kind IN ('expired', 'others')", (use_id,)
    )
    if cur.rowcount == 0:
        raise _not_found("expiry")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- stocked meals ----------------------------------------------------------------
#
# A meal made on a day and kept for later, as so many servings. Homemade, its items took
# their foods from Groceries (and the Fridge's sectors) when it was made; else nothing.
# Eating some of it is a meal log of so many servings, whose entries are each item's
# share and take nothing from Groceries. What's left is its servings minus those eaten
# and those thrown out.


_STOCKED_ITEM_COLS = ", ".join(
    f"f.{c}" for c in ("name", "brand", "unit", "basis_qty", "food_group", *MACRO_FIELDS)
)


def _stocked_meals(
    conn: sqlite3.Connection, stocked_meal_id: int | None = None, every: bool = False
) -> list[dict]:
    """Stocked meals with servings left (``every``: also the ones finished or thrown
    out), the first to expire first, then the oldest."""
    one = stocked_meal_id is not None
    where, params = ("WHERE m.id = ?", (stocked_meal_id,)) if one else ("", ())
    meals = conn.execute(
        f"""SELECT m.*, s.name AS sector_name, COALESCE(s.emoji, '') AS sector_emoji,
                   COALESCE(e.eaten, 0) AS eaten, COALESCE(e.portions, 0) AS portions
            FROM stocked_meals m LEFT JOIN fridge_sectors s ON s.id = m.sector_id
            LEFT JOIN (SELECT stocked_meal_id, SUM(servings) AS eaten, COUNT(*) AS portions
                       FROM meal_logs WHERE stocked_meal_id IS NOT NULL
                       GROUP BY stocked_meal_id) e ON e.stocked_meal_id = m.id
            {where}
            ORDER BY m.expires_on IS NULL, m.expires_on, m.made_on, m.id""",
        params,
    ).fetchall()
    item_where = "WHERE i.stocked_meal_id = ?" if one else ""
    items = conn.execute(
        f"""SELECT i.id, i.stocked_meal_id, i.quantity, f.id AS food_id, {_STOCKED_ITEM_COLS},
                   COALESCE((SELECT SUM(u.quantity) FROM stock_uses u
                             WHERE u.stocked_item_id = i.id), 0) AS from_stock
            FROM stocked_meal_items i JOIN foods f ON f.id = i.food_id
            {item_where} ORDER BY i.position, i.id""",
        params,
    ).fetchall()
    by_meal: dict[int, list[dict]] = {m["id"]: [] for m in meals}
    for it in items:
        by_meal[it["stocked_meal_id"]].append(it | scale_macros(it, it["quantity"]))
    out = []
    for m in meals:
        left = m["servings"] - m["eaten"] - m["thrown_out"]
        rows = by_meal[m["id"]]
        totals = {k: sum(it[k] for it in rows) for k in MACRO_FIELDS}
        out.append(
            m
            | {
                "left": left if left > EPS else 0,
                "items": rows,
                "totals": totals,
                "per_serving": {k: v / m["servings"] for k, v in totals.items()},
            }
        )
    return out if every else [m for m in out if m["left"] > EPS]


def _stocked_meal(conn: sqlite3.Connection, stocked_meal_id: int) -> dict:
    found = _stocked_meals(conn, stocked_meal_id, every=True)
    if not found:
        raise _not_found("stocked meal")
    return found[0]


def _drop_empty_stocked_meals(conn: sqlite3.Connection) -> int:
    """A stocked meal whose foods were all deleted goes too."""
    return conn.execute(
        "DELETE FROM stocked_meals WHERE id NOT IN (SELECT stocked_meal_id FROM stocked_meal_items)"
    ).rowcount


def _check_sector(conn: sqlite3.Connection, sector_id: int | None) -> None:
    if (
        sector_id is not None
        and not conn.execute("SELECT 1 FROM fridge_sectors WHERE id = ?", (sector_id,)).fetchone()
    ):
        raise HTTPException(UNPROCESSABLE, "sector not found")


@router.get("/stocked-meals", response_model=list[StockedMeal])
def list_stocked_meals(conn: Conn, every: bool = False) -> list[dict]:
    """Meals made and kept for later, with servings left (``every``: also those finished
    or thrown out), the first to expire first."""
    return _stocked_meals(conn, every=every)


@router.post("/stocked-meals", response_model=StockedMeal, status_code=status.HTTP_201_CREATED)
def create_stocked_meal(meal: StockedMealIn, conn: Conn) -> dict:
    """Make a meal and keep it in the stock. Homemade, its foods are taken from Groceries
    as they were bought by that day (as far as there's any), and out of the Fridge's
    sectors like eaten food; else nothing is taken."""
    _not_future(meal.made_on)
    ids = {it.food_id for it in meal.items}
    marks = ", ".join("?" * len(ids))
    rows = conn.execute(
        f"SELECT id, name, is_meta FROM foods WHERE id IN ({marks})", (*ids,)
    ).fetchall()
    if missing := ids - {r["id"] for r in rows}:
        raise HTTPException(UNPROCESSABLE, f"food not found: {', '.join(map(str, missing))}")
    if meta := [r["name"] for r in rows if r["is_meta"]]:
        raise HTTPException(
            UNPROCESSABLE, f"pick which one of these meta foods you used: {', '.join(meta)}"
        )
    if (
        meal.saved_meal_id is not None
        and not conn.execute(
            "SELECT 1 FROM saved_meals WHERE id = ?", (meal.saved_meal_id,)
        ).fetchone()
    ):
        raise HTTPException(UNPROCESSABLE, "meal not found")
    _check_sector(conn, meal.sector_id)
    made_on = meal.made_on.isoformat()
    sm_id = conn.execute(
        """INSERT INTO stocked_meals (saved_meal_id, name, made_on, servings, homemade,
                                      expires_on, sector_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (
            meal.saved_meal_id,
            meal.name,
            made_on,
            meal.servings,
            int(meal.homemade),
            meal.expires_on.isoformat() if meal.expires_on else None,
            meal.sector_id,
        ),
    ).lastrowid
    for pos, it in enumerate(meal.items):
        item_id = conn.execute(
            "INSERT INTO stocked_meal_items (stocked_meal_id, food_id, quantity, position) "
            "VALUES (?, ?, ?, ?)",
            (sm_id, it.food_id, it.quantity, pos),
        ).lastrowid
        if meal.homemade:
            _retake(conn, ("stocked_item_id", item_id), it.food_id, made_on, it.quantity)
    return _stocked_meal(conn, sm_id)


@router.get("/stocked-meals/{stocked_meal_id}", response_model=StockedMeal)
def read_stocked_meal(stocked_meal_id: int, conn: Conn) -> dict:
    return _stocked_meal(conn, stocked_meal_id)


@router.put("/stocked-meals/{stocked_meal_id}", response_model=StockedMeal)
def update_stocked_meal(stocked_meal_id: int, meal: StockedMealUpdateIn, conn: Conn) -> dict:
    """Its name, servings, expiry date and sector. With other servings, a serving is
    another share of it: what was already eaten of it changes to match (the same
    servings, of the new size). Its servings can't be fewer than were eaten or thrown
    out."""
    old = _stocked_meal(conn, stocked_meal_id)
    used = old["eaten"] + old["thrown_out"]
    if meal.servings < used - EPS:
        raise HTTPException(
            UNPROCESSABLE,
            f"{used:g} servings of it were already eaten or thrown out: it can't make fewer",
        )
    made_on = dt.date.fromisoformat(old["made_on"])
    if meal.expires_on is not None and meal.expires_on < made_on:
        raise HTTPException(UNPROCESSABLE, "the expiry date can't be before the day it was made")
    _check_sector(conn, meal.sector_id)
    conn.execute(
        """UPDATE stocked_meals SET name = ?, servings = ?, expires_on = ?, sector_id = ?,
               updated_at = datetime('now') WHERE id = ?""",
        (
            meal.name,
            meal.servings,
            meal.expires_on.isoformat() if meal.expires_on else None,
            meal.sector_id,
            stocked_meal_id,
        ),
    )
    if abs(meal.servings - old["servings"]) > EPS:
        _rescale_entries(
            conn,
            "meal_log_id IN (SELECT id FROM meal_logs WHERE stocked_meal_id = ?)",
            (stocked_meal_id,),
            old["servings"] / meal.servings,
        )
    conn.execute(
        "UPDATE meal_logs SET name = ? WHERE stocked_meal_id = ?", (meal.name, stocked_meal_id)
    )
    return _stocked_meal(conn, stocked_meal_id)


def _rescale_entries(conn: sqlite3.Connection, where: str, params: tuple, ratio: float) -> None:
    """Multiplies the amount of the entries matching ``where`` by ``ratio``, and their
    macros with it (from their food, like any entry; as they were, if it's gone)."""
    rows = conn.execute(
        f"SELECT * FROM food_entries WHERE {where} AND quantity IS NOT NULL", params
    ).fetchall()
    for e in rows:
        q = e["quantity"] * ratio
        food = (
            conn.execute("SELECT * FROM foods WHERE id = ?", (e["food_id"],)).fetchone()
            if e["food_id"] is not None
            else None
        )
        if food is not None:
            values = scale_macros(food, q) | scale_micros(food, q)
        else:
            values = {
                k: (e[k] * ratio if e[k] is not None else None)
                for k in (*MACRO_FIELDS, *MICRO_FIELDS)
            }
        sets = ", ".join(f"{k} = ?" for k in values)
        conn.execute(
            f"UPDATE food_entries SET quantity = ?, {sets} WHERE id = ?",
            (q, *values.values(), e["id"]),
        )


@router.delete("/stocked-meals/{stocked_meal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_stocked_meal(stocked_meal_id: int, conn: Conn) -> Response:
    """Made by mistake: it goes, and what it took from Groceries goes back there (and to
    the Fridge's sectors it came from). Once some of it was eaten it can't be deleted:
    throw out what's left instead."""
    m = _stocked_meal(conn, stocked_meal_id)
    if m["portions"]:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"some of it was eaten already ({m['eaten']:g} servings): throw out what's left "
            "instead, or delete those meals in the Day tab first",
        )
    _give_back(
        conn,
        "stocked_item_id IN (SELECT id FROM stocked_meal_items WHERE stocked_meal_id = ?)",
        (stocked_meal_id,),
    )
    conn.execute("DELETE FROM stocked_meals WHERE id = ?", (stocked_meal_id,))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/stocked-meals/{stocked_meal_id}/throw-out", response_model=StockedMeal)
def throw_out_stocked_meal(stocked_meal_id: int, body: ThrowOutIn, conn: Conn) -> dict:
    """Some servings of it (or all that's left) went off or were thrown out: they leave the
    stock, without counting toward your macros. Undo with DELETE."""
    m = _stocked_meal(conn, stocked_meal_id)
    _not_future(body.day)
    if body.day.isoformat() < m["made_on"]:
        raise HTTPException(UNPROCESSABLE, "it can't be thrown out before the day it was made")
    if m["left"] <= EPS:
        raise HTTPException(UNPROCESSABLE, "nothing is left of it")
    if body.servings is not None and body.servings > m["left"] + EPS:
        raise HTTPException(UNPROCESSABLE, f"only {m['left']:g} servings of it are left")
    qty = m["left"] if body.servings is None else min(body.servings, m["left"])
    conn.execute(
        "UPDATE stocked_meals SET thrown_out = thrown_out + ?, thrown_on = ? WHERE id = ?",
        (qty, body.day.isoformat(), stocked_meal_id),
    )
    return _stocked_meal(conn, stocked_meal_id)


@router.delete("/stocked-meals/{stocked_meal_id}/throw-out", response_model=StockedMeal)
def undo_throw_out(stocked_meal_id: int, conn: Conn) -> dict:
    """What was thrown out of it is back in the stock."""
    _stocked_meal(conn, stocked_meal_id)
    conn.execute(
        "UPDATE stocked_meals SET thrown_out = 0, thrown_on = NULL WHERE id = ?",
        (stocked_meal_id,),
    )
    return _stocked_meal(conn, stocked_meal_id)


def _log_portion(
    conn: sqlite3.Connection, config: AppConfig, m: dict, portion: PortionIn
) -> list[int]:
    """Logs ``portion.servings`` of stocked meal ``m``: each of its foods' share, taking
    nothing from Groceries. Checks it was made by then and has that much left."""
    if portion.day.isoformat() < m["made_on"]:
        raise HTTPException(
            UNPROCESSABLE, f"it was made on {m['made_on']}: it can't be eaten before that"
        )
    if portion.servings > m["left"] + EPS:
        left = m["left"]
        raise HTTPException(
            UNPROCESSABLE,
            "none of it is left" if left <= EPS else f"only {left:g} servings of it are left",
        )
    if not m["items"]:
        raise HTTPException(UNPROCESSABLE, "it has no foods left in it")
    share = portion.servings / m["servings"]
    return [
        _insert_entry(
            conn,
            EntryIn(
                day=portion.day,
                meal=portion.meal,
                food_id=it["food_id"],
                quantity=it["quantity"] * share,
            ),
            config,
            from_stocked_meal=True,
        )
        for it in m["items"]
    ]


def _saved_meal_link(conn: sqlite3.Connection, m: dict) -> int | None:
    """The meal a stocked meal was made from, while it's still in Meals."""
    sm_id = m["saved_meal_id"]
    if sm_id is None:
        return None
    found = conn.execute("SELECT 1 FROM saved_meals WHERE id = ?", (sm_id,)).fetchone()
    return sm_id if found else None


@router.post(
    "/stocked-meals/{stocked_meal_id}/portions",
    response_model=list[Entry],
    status_code=status.HTTP_201_CREATED,
)
def eat_stocked_meal(
    stocked_meal_id: int, portion: PortionIn, conn: Conn, config: Config
) -> list[dict]:
    """Eat some servings of it: logged like a meal (one meal log with its foods' share),
    taking nothing from Groceries, since the meal did when it was made."""
    m = _stocked_meal(conn, stocked_meal_id)
    day = portion.day.isoformat()
    position = _next_food_position(conn, day, portion.meal)
    ids = _log_portion(conn, config, m, portion)
    sm_id = _saved_meal_link(conn, m)
    log_id = conn.execute(
        """INSERT INTO meal_logs (day, meal, saved_meal_id, name, position, stocked_meal_id,
                                  servings) VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (day, portion.meal, sm_id, m["name"], position, stocked_meal_id, portion.servings),
    ).lastrowid
    _link_to_log(conn, ids, sm_id, log_id)
    return [_entry_row(conn, i) for i in ids]


@router.put("/meal-logs/{meal_log_id}/portion", response_model=list[Entry])
def update_portion(meal_log_id: int, portion: PortionIn, conn: Conn, config: Config) -> list[dict]:
    """Changes what was eaten of a stocked meal: how many servings, and when. Moved to
    another day or meal, it goes after what's there; else it keeps its place."""
    log = conn.execute("SELECT * FROM meal_logs WHERE id = ?", (meal_log_id,)).fetchone()
    if log is None:
        raise _not_found("meal log")
    if log["servings"] is None or log["stocked_meal_id"] is None:
        raise HTTPException(UNPROCESSABLE, "it wasn't eaten from a meal in stock")
    conn.execute("DELETE FROM food_entries WHERE meal_log_id = ?", (meal_log_id,))
    # with this one's servings back in it (rolled back if the new ones don't fit)
    conn.execute("UPDATE meal_logs SET servings = NULL WHERE id = ?", (meal_log_id,))
    m = _stocked_meal(conn, log["stocked_meal_id"])
    day = portion.day.isoformat()
    moved = (day, portion.meal) != (log["day"], log["meal"])
    position = _next_food_position(conn, day, portion.meal) if moved else log["position"]
    ids = _log_portion(conn, config, m, portion)
    sm_id = _saved_meal_link(conn, m)
    conn.execute(
        "UPDATE meal_logs SET day = ?, meal = ?, position = ?, servings = ?, saved_meal_id = ? "
        "WHERE id = ?",
        (day, portion.meal, position, portion.servings, sm_id, meal_log_id),
    )
    _link_to_log(conn, ids, sm_id, meal_log_id)
    return [_entry_row(conn, i) for i in ids]


# --- activity types ----------------------------------------------------------

# Categories keep the order in which they first appear (the seed order).
_TYPE_SELECT = """
    SELECT t.*, COALESCE(u.uses, 0) AS uses
    FROM activity_types t
    LEFT JOIN (
        SELECT lower(type) AS k, COUNT(*) AS uses FROM activities
        WHERE day >= date('now', 'localtime', '-90 days') GROUP BY lower(type)
    ) u ON u.k = lower(t.name)
"""
_TYPE_ORDER = """
    ORDER BY (SELECT MIN(c.id) FROM activity_types c WHERE c.category = t.category),
             t.name COLLATE NOCASE
"""


def _type_row(conn: sqlite3.Connection, type_id: int) -> dict:
    row = conn.execute(_TYPE_SELECT + " WHERE t.id = ?", (type_id,)).fetchone()
    if row is None:
        raise _not_found("activity type")
    return _with_icons(row)


def _type_conflict(conn: sqlite3.Connection, t: ActivityTypeIn, type_id: int | None = None) -> None:
    other = conn.execute(
        "SELECT id FROM activity_types WHERE name = ? AND id IS NOT ?", (t.name, type_id)
    ).fetchone()
    if other:
        raise HTTPException(status.HTTP_409_CONFLICT, f"there is already a type named {t.name!r}")


def _with_icons(row: dict) -> dict:
    row["category_icon"] = db.category_emoji(row["category"])
    row["icon"] = row["emoji"] or row["category_icon"]
    return row


@router.get("/activity-types", response_model=list[ActivityType])
def list_activity_types(conn: Conn) -> list[dict]:
    return [_with_icons(r) for r in conn.execute(_TYPE_SELECT + _TYPE_ORDER).fetchall()]


@router.post("/activity-types", response_model=ActivityType, status_code=status.HTTP_201_CREATED)
def create_activity_type(t: ActivityTypeIn, conn: Conn) -> dict:
    _type_conflict(conn, t)
    cur = conn.execute(
        "INSERT INTO activity_types (name, category, met, distance, emoji, steps_per_min) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (t.name, t.category, t.met, int(t.distance), t.emoji, t.steps_per_min),
    )
    return _type_row(conn, cur.lastrowid)


@router.put("/activity-types/{type_id}", response_model=ActivityType)
def update_activity_type(type_id: int, t: ActivityTypeIn, conn: Conn) -> dict:
    """Logged activities keep the name they were logged with."""
    _type_row(conn, type_id)
    _type_conflict(conn, t, type_id)
    conn.execute(
        "UPDATE activity_types SET name = ?, category = ?, met = ?, distance = ?, emoji = ?,"
        " steps_per_min = ? WHERE id = ?",
        (t.name, t.category, t.met, int(t.distance), t.emoji, t.steps_per_min, type_id),
    )
    return _type_row(conn, type_id)


@router.delete("/activity-types/{type_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_activity_type(type_id: int, conn: Conn) -> Response:
    if conn.execute("DELETE FROM activity_types WHERE id = ?", (type_id,)).rowcount == 0:
        raise _not_found("activity type")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- fridge ------------------------------------------------------------------
#
# A food's places: a set amount in each sector it's in. Whatever stock isn't in one is
# in no sector, which is where food bought goes until it's put away. Eating takes from
# the sectors by priority (and entries remember from which, to put it back if they're
# deleted); throwing out takes from no sector first, then from the newest places.


def _places(conn: sqlite3.Connection) -> dict[int, list[dict]]:
    """Every food's places, oldest first, with how much is in each (``amount``), and a
    last place ``None`` (no sector) holding the stock that isn't in one. When there's
    less stock than its places hold, what's in no sector is gone first, then the newest
    places."""
    stock = _stock_left(conn)
    rows = conn.execute("SELECT * FROM fridge_places ORDER BY id").fetchall()
    by_food: dict[int, list[dict]] = {}
    for r in rows:
        by_food.setdefault(r["food_id"], []).append(r)
    for food_id in stock:
        by_food.setdefault(food_id, [])
    out = {}
    for food_id, places in by_food.items():
        left = stock.get(food_id, 0)
        for pl in places:
            pl["amount"] = min(pl["quantity"], left)
            left -= pl["amount"]
        if left > EPS:
            none = {"id": None, "food_id": food_id, "sector_id": None, "quantity": None}
            places.append(none | {"amount": left})
        out[food_id] = places
    return out


def _settle_places(conn: sqlite3.Connection) -> None:
    """Brings places down to what's really there (after food was thrown out, or a cart
    changed), and drops the empty ones."""
    for places in _places(conn).values():
        for pl in places:
            if pl["id"] is None or pl["amount"] >= pl["quantity"] - EPS:
                continue
            if pl["amount"] > EPS:
                conn.execute(
                    "UPDATE fridge_places SET quantity = ? WHERE id = ?", (pl["amount"], pl["id"])
                )
            else:
                conn.execute("DELETE FROM fridge_places WHERE id = ?", (pl["id"],))


def _fridge(conn: sqlite3.Connection) -> dict:
    """Every sector with the foods that have something there, the stock that isn't in a
    sector (where food bought goes), and what ran out lately."""
    _settle_places(conn)
    sectors = conn.execute("SELECT * FROM fridge_sectors ORDER BY position, id").fetchall()
    expiry = {
        r["food_id"]: r["next_expiry"]
        for r in conn.execute(
            f"""SELECT food_id, MIN(expires_on) AS next_expiry
                FROM ({_LOT_LEFT} GROUP BY l.id HAVING remaining > {EPS}) GROUP BY food_id"""
        )
    }
    stock = _stock_left(conn)
    foods = _foods_info(conn)

    def row(food_id: int, pl: dict, n: int) -> dict:
        f = foods[food_id]
        return {
            "food_id": food_id,
            **{k: f[k] for k in ("name", "brand", "unit", "package_qty", "food_group")},
            "quantity": pl["amount"],
            "places": n,
            "in_stock": stock.get(food_id, 0),
            "next_expiry": expiry.get(food_id),
        }

    def by_name(rows: list[dict]) -> list[dict]:
        return sorted(rows, key=lambda r: (r["name"].casefold(), r["brand"].casefold()))

    by_sector: dict[int | None, list[dict]] = {s["id"]: [] for s in sectors}
    by_sector[None] = []
    for food_id, places in _places(conn).items():
        shown = [pl for pl in places if pl["amount"] > EPS]
        n = sum(pl["sector_id"] is not None for pl in shown)
        for pl in shown:
            by_sector[pl["sector_id"]].append(row(food_id, pl, n))
    return {
        "sectors": [s | {"foods": by_name(by_sector[s["id"]])} for s in sectors],
        "unsorted": by_name(by_sector[None]),
        "recently_out": _recently_out(conn, stock, foods, sectors),
        "stocked_meals": _stocked_meals(conn),
    }


RECENTLY_OUT_DAYS = 30


def _recently_out(
    conn: sqlite3.Connection, stock: dict[int, float], foods: dict[int, dict], sectors: list
) -> list[dict]:
    """Foods with none left whose last bit was eaten or taken out at most
    ``RECENTLY_OUT_DAYS`` days ago (or, with nothing taken out, that were last bought
    then), newest first."""
    since = (dt.date.today() - dt.timedelta(days=RECENTLY_OUT_DAYS)).isoformat()
    by_id = {s["id"]: s for s in sectors}
    # the sector the last of it was eaten from, if any
    last_in: dict[int, dict] = {}
    for r in conn.execute("SELECT food_id, sector_id FROM entry_places ORDER BY id DESC"):
        last_in.setdefault(r["food_id"], by_id[r["sector_id"]])
    rows = conn.execute(
        """SELECT l.food_id, MAX(COALESCE(
                   (SELECT MAX(u.day) FROM stock_uses u WHERE u.lot_id = l.id), c.bought_on
               )) AS ran_out_on
           FROM stock_lots l JOIN carts c ON c.id = l.cart_id
           GROUP BY l.food_id HAVING ran_out_on >= ?""",
        (since,),
    ).fetchall()
    out = []
    for r in rows:
        if r["food_id"] in stock:
            continue  # still has some
        f, sec = foods[r["food_id"]], last_in.get(r["food_id"])
        out.append(
            {
                "food_id": r["food_id"],
                **{k: f[k] for k in ("name", "brand", "unit", "food_group")},
                "ran_out_on": r["ran_out_on"],
                "sector": sec["name"] if sec else None,
                "emoji": sec["emoji"] if sec else "",
            }
        )
    out.sort(key=lambda it: (it["name"].casefold(), it["brand"].casefold()))
    out.sort(key=lambda it: it["ran_out_on"], reverse=True)
    return out


def _sector_exists(conn: sqlite3.Connection, sector_id: int) -> None:
    if not conn.execute("SELECT 1 FROM fridge_sectors WHERE id = ?", (sector_id,)).fetchone():
        raise _not_found("sector")


def _sector(conn: sqlite3.Connection, sector_id: int) -> dict:
    return next(s for s in _fridge(conn)["sectors"] if s["id"] == sector_id)


@router.get("/fridge", response_model=Fridge)
def read_fridge(conn: Conn) -> dict:
    return _fridge(conn)


@router.post("/fridge/sectors", response_model=FridgeSector, status_code=status.HTTP_201_CREATED)
def create_sector(sector: FridgeSectorIn, conn: Conn) -> dict:
    """A new sector goes last."""
    cur = conn.execute(
        "INSERT INTO fridge_sectors (name, emoji, position) "
        "VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM fridge_sectors))",
        (sector.name, sector.emoji),
    )
    return _sector(conn, cur.lastrowid)


@router.put("/fridge/sectors/{sector_id}", response_model=FridgeSector)
def update_sector(sector_id: int, sector: FridgeSectorIn, conn: Conn) -> dict:
    _sector_exists(conn, sector_id)
    conn.execute(
        "UPDATE fridge_sectors SET name = ?, emoji = ? WHERE id = ?",
        (sector.name, sector.emoji, sector_id),
    )
    return _sector(conn, sector_id)


@router.delete("/fridge/sectors/{sector_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_sector(sector_id: int, conn: Conn) -> Response:
    """What was in it goes to no sector; nothing leaves Foods or Groceries."""
    if conn.execute("DELETE FROM fridge_sectors WHERE id = ?", (sector_id,)).rowcount == 0:
        raise _not_found("sector")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/fridge/order", response_model=Fridge)
def order_sectors(order: FridgeOrderIn, conn: Conn) -> dict:
    known = {r["id"] for r in conn.execute("SELECT id FROM fridge_sectors")}
    if set(order.ids) != known or len(order.ids) != len(known):
        raise HTTPException(UNPROCESSABLE, "send every sector's id once")
    conn.executemany(
        "UPDATE fridge_sectors SET position = ? WHERE id = ?",
        [(i, sector_id) for i, sector_id in enumerate(order.ids)],
    )
    return _fridge(conn)


@router.post("/fridge/take-out", response_model=Fridge)
def take_out_of_sector(body: FridgeTakeOutIn, conn: Conn) -> dict:
    """Throws out (or someone else ate) some of a food from one sector, or from what's in
    no sector. It leaves that place, and the stock from the carts it's used from first (the
    soonest to expire, then the oldest), as when taking out a cart's item in Stock."""
    _food_row(conn, body.food_id)
    _not_future(body.day)
    if body.sector_id is not None:
        _sector_exists(conn, body.sector_id)
    _settle_places(conn)
    places = _places(conn).get(body.food_id, [])
    src = next((pl for pl in places if pl["sector_id"] == body.sector_id), None)
    if src is None or src["amount"] <= EPS:
        raise HTTPException(UNPROCESSABLE, "it isn't there")
    there = src["amount"]
    if body.quantity is not None and body.quantity > there + EPS:
        raise HTTPException(UNPROCESSABLE, f"there are only {there:g} of it there")
    qty = there if body.quantity is None else min(body.quantity, there)
    day = body.day.isoformat()
    lots = _open_lots(conn, body.food_id, day)
    if sum(lot["remaining"] for lot in lots) < qty - EPS:
        raise HTTPException(
            UNPROCESSABLE, "not that much of it was bought by then: pick a later day"
        )
    if src["id"] is not None:
        _take_from_place(conn, src, qty)
    need = qty
    for lot in lots:
        take = min(lot["remaining"], need)
        conn.execute(
            "INSERT INTO stock_uses (lot_id, kind, day, quantity) VALUES (?, ?, ?, ?)",
            (lot["id"], body.kind, day, take),
        )
        need -= take
        if need <= EPS:
            break
    _settle_places(conn)
    return _fridge(conn)


@router.post("/fridge/move", response_model=Fridge)
def move_food(move: FridgeMoveIn, conn: Conn) -> dict:
    """Moves some or all of a food from one sector (or none) to another (or none)."""
    if not conn.execute("SELECT 1 FROM foods WHERE id = ?", (move.food_id,)).fetchone():
        raise _not_found("food")
    for sid in (move.from_sector_id, move.to_sector_id):
        if sid is not None:
            _sector_exists(conn, sid)
    if move.from_sector_id == move.to_sector_id:
        raise HTTPException(UNPROCESSABLE, "pick another sector to move it to")
    _settle_places(conn)
    places = _places(conn).get(move.food_id, [])
    src = next((pl for pl in places if pl["sector_id"] == move.from_sector_id), None)
    if src is None or src["amount"] <= EPS:
        raise HTTPException(UNPROCESSABLE, "it isn't there")
    there = src["amount"]
    qty = there if move.quantity is None else move.quantity
    if qty > there + EPS:
        raise HTTPException(UNPROCESSABLE, f"there are only {there:g} of it there")
    qty = min(qty, there)
    if src["id"] is not None:
        _take_from_place(conn, src, qty)
    if move.to_sector_id is not None:
        _add_to_place(conn, move.food_id, move.to_sector_id, qty)
    return _fridge(conn)


def _take_from_place(conn: sqlite3.Connection, place: dict, qty: float) -> None:
    """Takes ``qty`` out of a place with a set amount."""
    if qty >= place["amount"] - EPS:
        conn.execute("DELETE FROM fridge_places WHERE id = ?", (place["id"],))
    else:
        conn.execute(
            "UPDATE fridge_places SET quantity = ? WHERE id = ?",
            (place["amount"] - qty, place["id"]),
        )


# --- activities --------------------------------------------------------------


def _activity_values(activity: ActivityIn, conn: sqlite3.Connection, config: AppConfig) -> dict:
    _not_future(activity.day)
    values = activity.model_dump()
    values["day"] = activity.day.isoformat()
    if activity.kcal is None:
        atype = conn.execute(
            "SELECT met FROM activity_types WHERE name = ?", (activity.type,)
        ).fetchone()
        if atype is None:
            raise HTTPException(
                UNPROCESSABLE,
                f"unknown activity type {activity.type!r}: enter kcal manually "
                "or add the type in Settings",
            )
        weight = _estimate_weight(_last_weight(conn, values["day"]), config)
        values["kcal"] = estimate_kcal(atype["met"], weight, activity.duration_min)
        values["kcal_estimated"] = 1
    else:
        values["kcal_estimated"] = 0
    return values


def _activity_row(conn: sqlite3.Connection, activity_id: int) -> dict:
    row = conn.execute("SELECT * FROM activities WHERE id = ?", (activity_id,)).fetchone()
    if row is None:
        raise _not_found("activity")
    return row


def _next_activity_position(conn: sqlite3.Connection, day: str) -> int:
    """Last, once the day's activities were sorted by hand; until then 0, so they keep
    going by time of day."""
    row = conn.execute("SELECT MAX(position) AS p FROM activities WHERE day = ?", (day,)).fetchone()
    return (row["p"] + 1) if row["p"] else 0


@router.post("/activities", response_model=Activity, status_code=status.HTTP_201_CREATED)
def create_activity(activity: ActivityIn, conn: Conn, config: Config) -> dict:
    values = _activity_values(activity, conn, config)
    values["position"] = _next_activity_position(conn, values["day"])
    cols = ", ".join(values)
    marks = ", ".join("?" * len(values))
    cur = conn.execute(f"INSERT INTO activities ({cols}) VALUES ({marks})", tuple(values.values()))
    return _activity_row(conn, cur.lastrowid)


@router.put("/activities/{activity_id}", response_model=Activity)
def update_activity(activity_id: int, activity: ActivityIn, conn: Conn, config: Config) -> dict:
    old = _activity_row(conn, activity_id)
    values = _activity_values(activity, conn, config)
    if values["day"] != old["day"]:
        values["position"] = _next_activity_position(conn, values["day"])
    sets = ", ".join(f"{k} = ?" for k in values)
    conn.execute(f"UPDATE activities SET {sets} WHERE id = ?", (*values.values(), activity_id))
    return _activity_row(conn, activity_id)


@router.delete("/activities/{activity_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_activity(activity_id: int, conn: Conn) -> Response:
    if conn.execute("DELETE FROM activities WHERE id = ?", (activity_id,)).rowcount == 0:
        raise _not_found("activity")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- daily metrics -----------------------------------------------------------


def _metrics(conn: sqlite3.Connection, iso: str) -> dict:
    row = conn.execute("SELECT * FROM day_metrics WHERE day = ?", (iso,)).fetchone()
    if row is None:
        return DayMetrics().model_dump()
    return {
        "steps": row["steps"],
        "sleep_min": row["sleep_min"],
        "mood": row["mood"],
        "feelings": [f for f in row["feelings"].split(",") if f],
        "weight_kg": row["weight_kg"],
        "body_fat_pct": row["body_fat_pct"],
        "ailments": [a for a in row["ailments"].split(",") if a],
    }


@router.get("/days/{day}/metrics", response_model=DayMetrics)
def read_day_metrics(day: dt.date, conn: Conn) -> dict:
    return _metrics(conn, day.isoformat())


@router.put("/days/{day}/metrics", response_model=DayMetrics)
def update_day_metrics(day: dt.date, metrics: DayMetricsIn, conn: Conn) -> dict:
    """Steps, sleep, mood, feelings, weight, body fat and ailments for a day; send every
    field (empty ones are cleared)."""
    _not_future(day)
    iso = day.isoformat()
    m = metrics
    values = (m.steps, m.sleep_min, m.mood, m.weight_kg, m.body_fat_pct)
    if all(v is None for v in values) and not m.feelings and not m.ailments:
        conn.execute("DELETE FROM day_metrics WHERE day = ?", (iso,))
    else:
        conn.execute(
            """INSERT INTO day_metrics (day, steps, sleep_min, mood, weight_kg, body_fat_pct,
                                        feelings, ailments)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT (day) DO UPDATE SET
                 steps = excluded.steps, sleep_min = excluded.sleep_min,
                 mood = excluded.mood, weight_kg = excluded.weight_kg,
                 body_fat_pct = excluded.body_fat_pct, feelings = excluded.feelings,
                 ailments = excluded.ailments, updated_at = datetime('now')""",
            (iso, *values, ",".join(m.feelings), ",".join(m.ailments)),
        )
    return _metrics(conn, iso)


# --- day notes ---------------------------------------------------------------


def _note(conn: sqlite3.Connection, iso: str) -> str:
    row = conn.execute("SELECT text FROM day_notes WHERE day = ?", (iso,)).fetchone()
    return row["text"] if row else ""


@router.get("/days/{day}/note", response_model=DayNote)
def read_day_note(day: dt.date, conn: Conn) -> dict:
    return {"text": _note(conn, day.isoformat())}


@router.put("/days/{day}/note", response_model=DayNote)
def update_day_note(day: dt.date, note: DayNoteIn, conn: Conn) -> dict:
    """A few words on how the day went. Empty text deletes the note."""
    _not_future(day)
    iso = day.isoformat()
    if not note.text:
        conn.execute("DELETE FROM day_notes WHERE day = ?", (iso,))
    else:
        conn.execute(
            """INSERT INTO day_notes (day, text) VALUES (?, ?)
               ON CONFLICT (day) DO UPDATE SET text = excluded.text,
                 updated_at = datetime('now')""",
            (iso, note.text),
        )
    return {"text": _note(conn, iso)}


# --- days left out of the statistics -------------------------------------------


def _is_excluded(conn: sqlite3.Connection, iso: str) -> bool:
    return conn.execute("SELECT 1 FROM excluded_days WHERE day = ?", (iso,)).fetchone() is not None


@router.put("/days/{day}/excluded", response_model=DayExcluded)
def update_day_excluded(day: dt.date, body: DayExcludedIn, conn: Conn) -> dict:
    """Leave a day out of the statistics (History's averages and counts, the latest
    weight and body fat), or count it again. What it logs still counts for everything
    else: the food eaten, taken from the stock, the reminders."""
    _not_future(day)
    iso = day.isoformat()
    if body.excluded:
        conn.execute("INSERT OR IGNORE INTO excluded_days (day) VALUES (?)", (iso,))
    else:
        conn.execute("DELETE FROM excluded_days WHERE day = ?", (iso,))
    return {"excluded": _is_excluded(conn, iso)}


# --- aggregates --------------------------------------------------------------


@router.delete("/days/{day}", response_model=Deleted)
def clear_day(day: dt.date, conn: Conn) -> dict:
    """Everything logged for one day, as if it had never been filled in: food
    entries, activities, the check-in and the note."""
    iso = day.isoformat()
    _give_back_entries(conn, "day = ?", (iso,))
    counts = {
        key: conn.execute(f"DELETE FROM {table} WHERE day = ?", (iso,)).rowcount
        for key, table in (
            ("food_log", "food_entries"),
            ("activities", "activities"),
            ("checkins", "day_metrics"),
            ("notes", "day_notes"),
        )
    }
    conn.execute("DELETE FROM excluded_days WHERE day = ?", (iso,))
    _drop_empty_meal_logs(conn)
    return {"counts": counts}


def _drop_empty_carts(conn: sqlite3.Connection) -> int:
    return conn.execute(
        "DELETE FROM carts WHERE id NOT IN (SELECT cart_id FROM stock_lots) "
        "AND id NOT IN (SELECT cart_id FROM cart_extras)"
    ).rowcount


# table that each wipe target empties
_WIPE_TABLES = {
    "food_log": "food_entries",
    "activities": "activities",
    "checkins": "day_metrics",
    "notes": "day_notes",
    "saved_meals": "saved_meals",
    "fridge": "fridge_sectors",
    "groceries": "carts",
    "reminders": "reminders",
    "foods": "foods",
}


WIPE_COPIES_KEPT = 5


def _copy_before_wipe(settings) -> None:
    """A copy of everything as it was, in local/backups/ (the last few kept): the Danger
    Zone can't be undone in the app, but this file can bring it back."""
    folder = settings.backups_dir
    folder.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y-%m-%d-%H%M%S")
    db.backup(settings.db_path, folder / f"before-delete-{stamp}.sqlite3")
    for old in sorted(folder.glob("before-delete-*.sqlite3"))[:-WIPE_COPIES_KEPT]:
        old.unlink()


@router.post("/wipe", response_model=Deleted)
def wipe(body: WipeIn, conn: Conn, request: Request) -> dict:
    """Delete whole kinds of tracked data, for good (the Danger Zone). A copy of the
    database as it was goes to local/backups/ first."""
    # read from another connection: this one has changed nothing yet
    _copy_before_wipe(request.app.state.settings)
    counts = {}
    for key in dict.fromkeys(body.what):  # once each, in the order given
        if key == "food_log":
            _give_back_entries(conn, "1")
        counts[key] = conn.execute(f"DELETE FROM {_WIPE_TABLES[key]}").rowcount
        # the stock goes whole: stocked meals too (what was eaten of them stays logged)
        if key == "groceries" and (n := conn.execute("DELETE FROM stocked_meals").rowcount):
            counts["stocked_meals"] = n
    if "foods" in counts and "saved_meals" not in counts:
        # their items went with the foods: a meal left empty goes too
        counts["saved_meals"] = conn.execute(
            "DELETE FROM saved_meals WHERE id NOT IN (SELECT saved_meal_id FROM saved_meal_items)"
        ).rowcount
    if "foods" in counts and "groceries" not in counts:
        counts["groceries"] = _drop_empty_carts(conn)
    if "foods" in counts and (n := _drop_empty_stocked_meals(conn)):
        counts["stocked_meals"] = n
    if "food_log" in counts:
        _drop_empty_meal_logs(conn)
    return {"counts": counts}


@router.get("/days/{day}", response_model=Day)
def read_day(day: dt.date, conn: Conn, config: Config) -> dict:
    iso = day.isoformat()
    entries = conn.execute(_ENTRY_SELECT + " WHERE e.day = ? " + _DAY_ORDER, (iso,)).fetchall()
    activities = conn.execute(
        "SELECT * FROM activities WHERE day = ? "
        # as sorted by hand; then by time of day when given, the rest as they were logged
        "ORDER BY position, start_time IS NULL, start_time, created_at, id",
        (iso,),
    ).fetchall()
    totals = Macros(**{k: sum(e[k] for e in entries) for k in MACRO_FIELDS})
    last = _last_weight(conn, iso)
    weight = _estimate_weight(last, config)
    metrics = _metrics(conn, iso)
    covered = _steps_covered(conn, iso, iso).get(iso, 0)
    steps = steps_burn(metrics["steps"], covered, weight)
    return {
        "day": day,
        "entries": entries,
        "activities": activities,
        "totals": totals,
        "burned_kcal": sum(a["kcal"] for a in activities) + steps["kcal"],
        "active_min": sum(a["duration_min"] for a in activities) + steps["min"],
        "steps_burn": steps,
        "metrics": metrics,
        "note": _note(conn, iso),
        "previous_weight": _last_weight(conn, iso, before=True),
        "estimate_weight_kg": weight,
        "targets": _targets_on(_target_periods(conn), iso),
        "reminders": _day_reminders(conn, day),
        "expiry_warnings": _expiry_warnings(conn, day),
        "excluded": _is_excluded(conn, iso),
    }


def _steps_covered(conn: sqlite3.Connection, start: str, end: str) -> dict[str, float]:
    """Per day, the steps that its logged on-foot activities account for: minutes x
    their type's steps per minute (types matched by name, as when estimating kcal)."""
    return {
        r["day"]: r["covered"]
        for r in conn.execute(
            """SELECT a.day, SUM(a.duration_min * t.steps_per_min) AS covered
               FROM activities a JOIN activity_types t ON t.name = a.type
               WHERE a.day BETWEEN ? AND ? AND t.steps_per_min IS NOT NULL
               GROUP BY a.day""",
            (start, end),
        )
    }


@router.get("/history/baseline", response_model=BodyBaseline)
def read_history_baseline(conn: Conn, before: dt.date) -> dict:
    """The latest weight and body fat logged strictly before ``before``, on a day that
    counts in the statistics: what a period's latest values are compared with."""

    def last(col: str) -> dict | None:
        return conn.execute(
            f"SELECT day, {col} AS value FROM day_metrics WHERE {col} IS NOT NULL AND day < ? "
            "AND day NOT IN (SELECT day FROM excluded_days) ORDER BY day DESC LIMIT 1",
            (before.isoformat(),),
        ).fetchone()

    return {"weight_kg": last("weight_kg"), "body_fat_pct": last("body_fat_pct")}


@router.get("/history", response_model=list[HistoryDay])
def read_history(
    conn: Conn,
    config: Config,
    start: dt.date | None = None,
    end: dt.date | None = None,
) -> list[HistoryDay]:
    """Daily totals for every day in ``[start, end]`` (default: last 30 days)."""
    end = end or dt.date.today()
    start = start or end - dt.timedelta(days=29)
    if start > end:
        raise HTTPException(UNPROCESSABLE, "start must be <= end")
    if (end - start).days + 1 > MAX_HISTORY_DAYS:
        raise HTTPException(UNPROCESSABLE, f"range is limited to {MAX_HISTORY_DAYS} days")
    return _history_days(conn, config, start, end)


def _history_days(
    conn: sqlite3.Connection, config: AppConfig, start: dt.date, end: dt.date
) -> list[HistoryDay]:
    span = (start.isoformat(), end.isoformat())
    # SUM skips NULLs: a micro is the sum of the entries that have it (NULL if none
    # does), and how many entries lack it says how complete that sum is
    sums = ", ".join(
        [f"SUM({k}) AS {k}" for k in (*MACRO_FIELDS, *MICRO_FIELDS)]
        + [f"COUNT(*) - COUNT({k}) AS no_{k}" for k in MICRO_FIELDS]
    )
    food = {
        r["day"]: r
        for r in conn.execute(
            f"SELECT day, COUNT(*) AS n, {sums} FROM food_entries "
            "WHERE day BETWEEN ? AND ? GROUP BY day",
            span,
        )
    }
    act = {
        r["day"]: r
        for r in conn.execute(
            "SELECT day, SUM(kcal) AS kcal, SUM(duration_min) AS mins FROM activities "
            "WHERE day BETWEEN ? AND ? GROUP BY day",
            span,
        )
    }
    metrics = {
        r["day"]: r
        for r in conn.execute(
            "SELECT day, steps, sleep_min, mood, weight_kg, body_fat_pct, ailments "
            "FROM day_metrics "
            "WHERE day BETWEEN ? AND ?",
            span,
        )
    }
    noted = {
        r["day"] for r in conn.execute("SELECT day FROM day_notes WHERE day BETWEEN ? AND ?", span)
    }
    excluded = {
        r["day"]
        for r in conn.execute("SELECT day FROM excluded_days WHERE day BETWEEN ? AND ?", span)
    }
    periods = _target_periods(conn)
    covered = _steps_covered(conn, *span)
    last = _last_weight(conn, span[0], before=True)  # updated as days go by
    out = []
    for i in range((end - start).days + 1):
        d = start + dt.timedelta(days=i)
        iso = d.isoformat()
        f, a, m = food.get(iso), act.get(iso), metrics.get(iso)
        if m and m["weight_kg"] is not None:
            last = m
        steps = steps_burn(
            m["steps"] if m else None, covered.get(iso, 0), _estimate_weight(last, config)
        )
        out.append(
            HistoryDay(
                day=d,
                entry_count=f["n"] if f else 0,
                burned_kcal=(a["kcal"] if a else 0) + steps["kcal"],
                active_min=(a["mins"] if a else 0) + steps["min"],
                **({k: f[k] for k in (*MACRO_FIELDS, *MICRO_FIELDS)} if f else {}),
                micros_unknown={k: f[f"no_{k}"] for k in MICRO_FIELDS} if f else {},
                ailments=[a for a in m["ailments"].split(",") if a] if m else [],
                **({k: m[k] for k in METRIC_FIELDS if k != "steps"} if m else {}),
                steps=steps["total"],
                steps_estimated=steps["estimated"],
                has_note=iso in noted,
                excluded=iso in excluded,
                targets=_targets_on(periods, iso),
            )
        )
    return out


# --- your data: backup and exports ---------------------------------------------------


@router.get("/backup", response_class=FileResponse, tags=["data"])
def download_backup(request: Request, background: BackgroundTasks) -> FileResponse:
    """The whole database as one SQLite file, a consistent copy taken right now. To go
    back to it: close Pamela and put it in place of local/pamela.sqlite3."""
    fd, name = tempfile.mkstemp(prefix="pamela-backup-", suffix=".sqlite3")
    os.close(fd)
    try:
        db.backup(request.app.state.settings.db_path, Path(name))
    except BaseException:
        os.unlink(name)
        raise
    background.add_task(os.unlink, name)  # once it has been sent
    return FileResponse(
        name,
        media_type="application/vnd.sqlite3",
        filename=f"pamela-{dt.date.today().isoformat()}.sqlite3",
        headers={"Cache-Control": "no-store"},
    )


def _cell(value):
    """A CSV cell. Text that a spreadsheet would run as a formula (=, +, -, @ first)
    gets a ' in front, so a food or a note can't run anything when the file is opened."""
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, float):
        return round(value, 2)
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return "" if value is None else value


def _csv(filename: str, header: list[str], rows) -> Response:
    out = io.StringIO()
    out.write("﻿")  # so spreadsheets read it as UTF-8 (accents in names)
    writer = csv.writer(out)
    writer.writerow(header)
    writer.writerows([_cell(v) for v in row] for row in rows)
    return Response(
        out.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


_LOG_COLUMNS = (
    "day",
    "meal",
    "food",
    "brand",
    "quantity",
    "unit",
    *MACRO_FIELDS,
    *MICRO_FIELDS,
    "eaten_out",
    "logged_in",
    "from_stock",
)
_LOG_KEYS = tuple("name" if c == "food" else c for c in _LOG_COLUMNS)


@router.get("/export/food-log.csv", tags=["data"])
def export_food_log(conn: Conn, config: Config) -> Response:
    """Every food logged, one row each: day by day, meal by meal, as in the Day tab."""
    rows = conn.execute(
        """SELECT e.day, e.meal, e.name, COALESCE(f.brand, '') AS brand, e.quantity, e.unit,
                  e.kcal, e.protein_g, e.carbs_g, e.fat_g, e.fiber_g,
                  e.b12_ug, e.vit_d_ug, e.caffeine_mg, e.sodium_mg, e.eaten_out,
                  COALESCE(ml.name, '') AS logged_in,
                  COALESCE((SELECT SUM(quantity) FROM stock_uses WHERE entry_id = e.id), 0)
                  AS from_stock
           FROM food_entries e LEFT JOIN foods f ON f.id = e.food_id
           LEFT JOIN meal_logs ml ON ml.id = e.meal_log_id
           """
        + _DAY_ORDER.replace("ORDER BY", "ORDER BY e.day,", 1)
    ).fetchall()
    order = {m: i for i, m in enumerate(config.meals.names)}
    rows.sort(key=lambda r: (r["day"], order.get(r["meal"], len(order))))  # stable
    return _csv(
        f"pamela-food-log-{dt.date.today().isoformat()}.csv",
        list(_LOG_COLUMNS),
        ([r["eaten_out"] == 1 if k == "eaten_out" else r[k] for k in _LOG_KEYS] for r in rows),
    )


_HISTORY_COLUMNS = (
    "day",
    *MACRO_FIELDS,
    *MICRO_FIELDS,
    "foods_logged",
    "burned_kcal",
    "active_min",
    "steps",
    "steps_estimated",
    "sleep_h",
    "weight_kg",
    "body_fat_pct",
    "mood",
    "ailments",
    "note",
    "counted_in_statistics",
)


@router.get("/export/history.csv", tags=["data"])
def export_history(conn: Conn, config: Config) -> Response:
    """One row per day, from the first day anything was logged to today: what History
    shows, with each day's note."""
    first = conn.execute(
        """SELECT MIN(day) AS day FROM (
             SELECT MIN(day) AS day FROM food_entries UNION ALL
             SELECT MIN(day) FROM activities UNION ALL
             SELECT MIN(day) FROM day_metrics UNION ALL
             SELECT MIN(day) FROM day_notes)"""
    ).fetchone()["day"]
    today = dt.date.today()
    days = _history_days(conn, config, dt.date.fromisoformat(first), today) if first else []
    notes = {r["day"]: r["text"] for r in conn.execute("SELECT day, text FROM day_notes")}
    rows = (
        [
            h.day.isoformat(),
            *(getattr(h, k) for k in (*MACRO_FIELDS, *MICRO_FIELDS)),
            h.entry_count,
            h.burned_kcal,
            h.active_min,
            h.steps,
            h.steps_estimated,
            None if h.sleep_min is None else h.sleep_min / 60,
            h.weight_kg,
            h.body_fat_pct,
            h.mood,
            "; ".join(h.ailments),
            notes.get(h.day.isoformat(), ""),
            not h.excluded,
        ]
        for h in days
    )
    return _csv(f"pamela-history-{today.isoformat()}.csv", list(_HISTORY_COLUMNS), rows)
