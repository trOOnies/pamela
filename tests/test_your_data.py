"""Your data: a backup to download, a copy on closing and before the Danger Zone, CSV
exports; and logging a meal of another day again."""

from __future__ import annotations

import csv
import datetime as dt
import io
import sqlite3
from contextlib import closing

import pytest
from fastapi.testclient import TestClient

from pamela import db
from pamela.app import create_app

LOCAL = "http://127.0.0.1:8000"
TODAY = dt.date.today()
D = [(TODAY - dt.timedelta(days=n)).isoformat() for n in range(10)]  # D[0] = today


def food(client, name, unit="g", **kw) -> dict:
    r = client.post("/api/foods", json={"name": name, "unit": unit, "kcal": 100} | kw)
    assert r.status_code == 201, r.text
    return r.json()


def log(client, food_id, quantity, day=D[1], meal="Breakfast", **kw) -> dict:
    r = client.post(
        "/api/entries",
        json={"day": day, "meal": meal, "food_id": food_id, "quantity": quantity} | kw,
    )
    assert r.status_code == 201, r.text
    return r.json()


def rows(r) -> list[dict]:
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("text/csv")
    assert r.content.startswith("﻿".encode())  # spreadsheets read it as UTF-8
    return list(csv.DictReader(io.StringIO(r.text.removeprefix("﻿"))))


# --- backups ------------------------------------------------------------------------


def test_download_a_backup(client, tmp_path):
    food(client, "Maní tostado")
    r = client.get("/api/backup")
    assert r.status_code == 200
    assert f'filename="pamela-{TODAY.isoformat()}.sqlite3"' in r.headers["content-disposition"]
    assert r.content.startswith(b"SQLite format 3\x00")
    copy = tmp_path / "copy.sqlite3"
    copy.write_bytes(r.content)
    with closing(sqlite3.connect(copy)) as conn:  # a whole database on its own
        assert conn.execute("SELECT name FROM foods").fetchall() == [("Maní tostado",)]
        assert conn.execute("PRAGMA journal_mode").fetchone() == ("delete",)


def test_closing_keeps_a_copy_of_the_day(settings):
    with TestClient(create_app(settings), base_url=LOCAL) as client:
        food(client, "Oats")
    copy = settings.backups_dir / f"pamela-{TODAY.isoformat()}.sqlite3"
    with closing(sqlite3.connect(copy)) as conn:
        assert conn.execute("SELECT name FROM foods").fetchall() == [("Oats",)]
    # closing again the same day replaces it
    with TestClient(create_app(settings), base_url=LOCAL) as client:
        food(client, "Rice")
    with closing(sqlite3.connect(copy)) as conn:
        assert conn.execute("SELECT COUNT(*) FROM foods").fetchone() == (2,)
    assert [p.name for p in settings.backups_dir.iterdir()] == [copy.name]


def test_only_the_latest_days_are_kept(settings, client):
    folder = settings.backups_dir
    days = [TODAY - dt.timedelta(days=n) for n in range(5, -1, -1)]  # oldest first
    for day in days:
        db.daily_backup(settings.db_path, folder, day, keep=3)
    assert sorted(p.name for p in folder.iterdir()) == [
        f"pamela-{d.isoformat()}.sqlite3" for d in days[-3:]
    ]


def test_the_danger_zone_keeps_a_copy_first(client, settings):
    oats = food(client, "Oats")
    log(client, oats["id"], 50)
    r = client.post("/api/wipe", json={"what": ["food_log", "foods"]})
    assert r.status_code == 200, r.text
    copies = list(settings.backups_dir.glob("before-delete-*.sqlite3"))
    assert len(copies) == 1
    with closing(sqlite3.connect(copies[0])) as conn:
        assert conn.execute("SELECT COUNT(*) FROM food_entries").fetchone() == (1,)
        assert conn.execute("SELECT name FROM foods").fetchall() == [("Oats",)]
    assert client.get("/api/foods").json() == []


# --- CSV exports ----------------------------------------------------------------------


def test_food_log_csv(client):
    oats = food(client, "Oats", brand="Acme", kcal=380, protein_g=13)
    evil = food(client, '=HYPERLINK("http://x")')
    log(client, oats["id"], 50, meal="Dinner")
    log(client, oats["id"], 40, meal="Breakfast")
    log(client, evil["id"], 10, day=D[0], meal="Lunch", eaten_out=True)
    client.post("/api/entries", json={"day": D[2], "meal": "Snack", "name": "Cookie", "kcal": 90})
    got = rows(client.get("/api/export/food-log.csv"))
    # day by day, then meal by meal in the configured order
    assert [(r["day"], r["meal"], r["food"]) for r in got] == [
        (D[2], "Snack", "Cookie"),
        (D[1], "Breakfast", "Oats"),
        (D[1], "Dinner", "Oats"),
        (D[0], "Lunch", '\'=HYPERLINK("http://x")'),  # never run as a formula
    ]
    breakfast = got[1]
    assert (breakfast["brand"], breakfast["quantity"], breakfast["unit"]) == ("Acme", "40.0", "g")
    assert (breakfast["kcal"], breakfast["protein_g"]) == ("152.0", "5.2")
    assert breakfast["eaten_out"] == "no" and got[3]["eaten_out"] == "yes"
    assert got[0]["b12_ug"] == ""  # unknown stays empty


def test_history_csv(client):
    oats = food(client, "Oats", kcal=380)
    log(client, oats["id"], 100, day=D[3])
    client.put(f"/api/days/{D[2]}/metrics", json={"steps": 9000, "sleep_min": 450})
    client.put(f"/api/days/{D[1]}/note", json={"text": "-Felt great"})
    got = rows(client.get("/api/export/history.csv"))
    # from the first day with anything logged, to today
    assert [r["day"] for r in got] == [D[3], D[2], D[1], D[0]]
    assert got[0]["kcal"] == "380.0" and got[0]["foods_logged"] == "1"
    assert got[1]["steps"] == "9000" and got[1]["sleep_h"] == "7.5"
    assert got[2]["note"] == "'-Felt great"
    assert float(got[3]["kcal"]) == 0 and got[3]["note"] == ""


def test_empty_exports_have_their_headers(client):
    assert rows(client.get("/api/export/history.csv")) == []
    r = client.get("/api/export/food-log.csv")
    assert r.text.removeprefix("﻿").startswith("day,meal,food,brand,quantity,unit,kcal")


# --- logging a meal again ------------------------------------------------------------


@pytest.fixture
def breakfast(client) -> dict:
    """Yesterday's breakfast: a food on its own, a quick add, and a meal from Meals."""
    oats = food(client, "Oats", kcal=380)
    milk = food(client, "Milk", "ml", kcal=60)
    log(client, oats["id"], 50)
    client.post(
        "/api/entries",
        json={"day": D[1], "meal": "Breakfast", "name": "Coffee", "kcal": 5, "eaten_out": True},
    )
    sm = client.post(
        "/api/saved-meals",
        json={
            "name": "Porridge",
            "items": [
                {"food_id": oats["id"], "quantity": 40},
                {"food_id": milk["id"], "quantity": 200},
            ],
        },
    ).json()
    r = client.post(
        "/api/entries/batch",
        json={
            "day": D[1],
            "meal": "Breakfast",
            "saved_meal_id": sm["id"],
            "items": [
                {"food_id": oats["id"], "quantity": 40},
                {"food_id": milk["id"], "quantity": 250},
            ],
        },
    )
    assert r.status_code == 201, r.text
    return {"oats": oats, "milk": milk, "meal": sm}


def test_log_a_meal_again_today(client, breakfast):
    # what's in stock is taken from it, as when logging by hand
    client.post(
        "/api/groceries/carts",
        json={"bought_on": D[3], "items": [{"food_id": breakfast["oats"]["id"], "quantity": 500}]},
    )
    r = client.post("/api/entries/copy", json={"from_day": D[1], "meal": "Breakfast"})
    assert r.status_code == 201, r.text
    copied = r.json()
    assert copied["left_out"] == []
    got = [
        (e["day"], e["meal"], e["name"], e["quantity"], e["eaten_out"]) for e in copied["entries"]
    ]
    assert got == [
        (D[0], "Breakfast", "Oats", 50, False),
        (D[0], "Breakfast", "Coffee", None, True),
        (D[0], "Breakfast", "Oats", 40, False),
        (D[0], "Breakfast", "Milk", 250, False),  # the amounts logged, not the meal's
    ]
    coffee = copied["entries"][1]
    assert coffee["food_id"] is None and coffee["kcal"] == 5
    # the meal from Meals is one group again, linked to it
    porridge = copied["entries"][2:]
    assert porridge[0]["meal_log_id"] == porridge[1]["meal_log_id"] is not None
    assert {e["saved_meal_id"] for e in porridge} == {breakfast["meal"]["id"]}
    assert porridge[0]["meal_log_name"] == "Porridge"
    # stock taken for the oats (50 + 40), nothing for what isn't in stock
    assert [e["from_stock"] for e in copied["entries"]] == [50, 0, 40, 0]
    # the day it came from is untouched; today shows them in the same order
    assert len(client.get(f"/api/days/{D[1]}").json()["entries"]) == 4
    today = client.get(f"/api/days/{D[0]}").json()["entries"]
    assert [e["id"] for e in today] == [e["id"] for e in copied["entries"]]


def test_log_again_after_the_food_changed(client, breakfast):
    """A catalog food is logged again by its current values."""
    oats = breakfast["oats"]
    body = {k: v for k, v in oats.items() if k in ("name", "unit", "basis_qty")}
    client.put(f"/api/foods/{oats['id']}", json=body | {"kcal": 400})
    r = client.post("/api/entries/copy", json={"from_day": D[1], "meal": "Breakfast"})
    assert r.json()["entries"][0]["kcal"] == pytest.approx(200)


def test_meals_in_stock_are_left_out(client):
    pasta = food(client, "Pasta", kcal=350)
    client.post(
        "/api/groceries/carts",
        json={"bought_on": D[5], "items": [{"food_id": pasta["id"], "quantity": 1000}]},
    )
    sm = client.post(
        "/api/stocked-meals",
        json={
            "name": "Lasagna",
            "made_on": D[3],
            "servings": 4,
            "items": [{"food_id": pasta["id"], "quantity": 400}],
        },
    ).json()
    client.post(
        f"/api/stocked-meals/{sm['id']}/portions",
        json={"day": D[1], "meal": "Lunch", "servings": 1},
    )
    r = client.post("/api/entries/copy", json={"from_day": D[1], "meal": "Lunch"})
    assert r.status_code == 422
    assert "meals in stock" in r.json()["detail"]
    log(client, pasta["id"], 30, meal="Lunch")
    r = client.post("/api/entries/copy", json={"from_day": D[1], "meal": "Lunch"})
    assert r.status_code == 201, r.text
    assert r.json()["left_out"] == ["Lasagna"]
    assert [e["name"] for e in r.json()["entries"]] == ["Pasta"]


def test_log_again_checks(client, breakfast):
    future = (TODAY + dt.timedelta(days=1)).isoformat()
    body = {"from_day": D[1], "meal": "Breakfast"}
    assert client.post("/api/entries/copy", json=body | {"to_day": future}).status_code == 422
    r = client.post("/api/entries/copy", json={"from_day": D[1], "meal": "Dinner"})
    assert r.status_code == 422 and "empty" in r.json()["detail"]
    # all or nothing
    assert client.get(f"/api/days/{D[0]}").json()["entries"] == []
    # another day than today
    r = client.post("/api/entries/copy", json=body | {"to_day": D[3]})
    assert r.status_code == 201
    assert {e["day"] for e in r.json()["entries"]} == {D[3]}
