"""Stocked meals: a meal made on a day and kept in the stock (and the Fridge) for later.
Homemade, making it takes its foods from Groceries; eating some of it takes nothing more."""

from __future__ import annotations

import datetime as dt
import sqlite3

import pytest

from pamela import db

TODAY = dt.date.today()
D = [(TODAY - dt.timedelta(days=n)).isoformat() for n in range(10)]  # D[0] = today


def food(client, name, unit="g", **kw) -> dict:
    r = client.post("/api/foods", json={"name": name, "unit": unit, "kcal": 100} | kw)
    assert r.status_code == 201, r.text
    return r.json()


def buy(client, food_id, quantity, day=D[5]) -> int:
    r = client.post(
        "/api/groceries/carts",
        json={"bought_on": day, "items": [{"food_id": food_id, "quantity": quantity}]},
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


def left(client) -> dict[str, float]:
    """Food name -> what's left of it in stock."""
    return {it["name"]: it["in_stock"] for it in client.get("/api/groceries").json()["items"]}


def make(client, items, status=201, **kw) -> dict:
    body = {"name": "Lasagna", "made_on": D[2], "servings": 4, "items": items} | kw
    r = client.post("/api/stocked-meals", json=body)
    assert r.status_code == status, r.text
    return r.json()


def eat(client, sm_id, servings, day=D[1], meal="Lunch", status=201):
    r = client.post(
        f"/api/stocked-meals/{sm_id}/portions",
        json={"day": day, "meal": meal, "servings": servings},
    )
    assert r.status_code == status, r.text
    return r.json()


@pytest.fixture
def pasta(client) -> dict:
    return food(client, "Pasta", kcal=350)


@pytest.fixture
def sauce(client) -> dict:
    return food(client, "Sauce", "ml", kcal=50)


def test_homemade_takes_its_foods_when_made_and_never_again(client, pasta, sauce):
    buy(client, pasta["id"], 1000)
    buy(client, sauce["id"], 500)
    sm = make(
        client,
        [{"food_id": pasta["id"], "quantity": 400}, {"food_id": sauce["id"], "quantity": 200}],
    )
    assert sm["homemade"] and sm["left"] == 4 and sm["eaten"] == 0
    assert [it["from_stock"] for it in sm["items"]] == [400, 200]
    assert sm["totals"]["kcal"] == pytest.approx(1400 + 100)
    assert sm["per_serving"]["kcal"] == pytest.approx(375)
    assert left(client) == {"Pasta": 600, "Sauce": 300}

    entries = eat(client, sm["id"], 1.5)
    # each food's share: 1.5 of 4 servings
    assert [(e["name"], e["quantity"]) for e in entries] == [("Pasta", 150), ("Sauce", 75)]
    assert all(e["from_stocked_meal"] and e["from_stock"] == 0 for e in entries)
    assert entries[0]["meal_log_name"] == "Lasagna"
    assert entries[0]["stocked_meal_id"] == sm["id"] and entries[0]["log_servings"] == 1.5
    assert sum(e["kcal"] for e in entries) == pytest.approx(375 * 1.5)
    assert left(client) == {"Pasta": 600, "Sauce": 300}  # nothing taken twice

    sm = client.get(f"/api/stocked-meals/{sm['id']}").json()
    assert (sm["eaten"], sm["left"], sm["portions"]) == (1.5, 2.5, 1)

    # more than is left, or before it was made: refused
    assert "only 2.5 servings" in eat(client, sm["id"], 3, status=422)["detail"]
    eat(client, sm["id"], 1, day=D[3], status=422)

    # a cart entered later doesn't make what was eaten of it take from Groceries
    buy(client, pasta["id"], 100, day=D[0])
    assert left(client)["Pasta"] == 700

    # all of it eaten: gone from the list, still there with every=true
    eat(client, sm["id"], 2.5, day=D[0], meal="Dinner")
    assert client.get("/api/stocked-meals").json() == []
    done = client.get("/api/stocked-meals", params={"every": True}).json()
    assert [(m["eaten"], m["left"]) for m in done] == [(4, 0)]


def test_not_homemade_takes_nothing(client, pasta):
    buy(client, pasta["id"], 1000)
    sm = make(client, [{"food_id": pasta["id"], "quantity": 300}], homemade=False, servings=2)
    assert not sm["homemade"] and sm["items"][0]["from_stock"] == 0
    assert left(client) == {"Pasta": 1000}
    eat(client, sm["id"], 1)
    assert left(client) == {"Pasta": 1000}


def test_checks_on_making(client, pasta):
    meta = food(client, "Cheese", is_meta=True)
    make(client, [{"food_id": meta["id"], "quantity": 10}], status=422)
    make(client, [{"food_id": 999, "quantity": 10}], status=422)
    make(
        client,
        [{"food_id": pasta["id"], "quantity": 10}],
        made_on=TODAY.isoformat(),
        expires_on=D[1],
        status=422,
    )
    future = (TODAY + dt.timedelta(days=1)).isoformat()
    make(client, [{"food_id": pasta["id"], "quantity": 10}], made_on=future, status=422)
    make(client, [{"food_id": pasta["id"], "quantity": 10}], sector_id=999, status=422)
    make(client, [{"food_id": pasta["id"], "quantity": 10}], saved_meal_id=999, status=422)
    make(client, [{"food_id": pasta["id"], "quantity": 10}], servings=0, status=422)


def test_deleting_one_gives_its_foods_back_unless_eaten(client, pasta):
    buy(client, pasta["id"], 1000)
    shelf = client.post("/api/fridge/sectors", json={"name": "Shelf"}).json()["id"]
    client.post(
        "/api/fridge/move",
        json={
            "food_id": pasta["id"],
            "from_sector_id": None,
            "to_sector_id": shelf,
            "quantity": 300,
        },
    )
    sm = make(client, [{"food_id": pasta["id"], "quantity": 400}], sector_id=shelf)
    fr = client.get("/api/fridge").json()
    # cooking took from the sector first, like eating does
    assert fr["sectors"][0]["foods"] == []
    assert [f["quantity"] for f in fr["unsorted"]] == [600]
    # the meal itself is in its sector
    assert [(m["name"], m["sector_name"]) for m in fr["stocked_meals"]] == [("Lasagna", "Shelf")]

    r = client.delete(f"/api/stocked-meals/{sm['id']}")
    assert r.status_code == 204
    assert left(client) == {"Pasta": 1000}
    fr = client.get("/api/fridge").json()
    assert [f["quantity"] for f in fr["sectors"][0]["foods"]] == [300]  # back where it was

    sm = make(client, [{"food_id": pasta["id"], "quantity": 400}])
    eat(client, sm["id"], 1)
    assert client.delete(f"/api/stocked-meals/{sm['id']}").status_code == 409
    assert client.delete("/api/stocked-meals/999").status_code == 404


def test_changing_servings_resizes_what_was_eaten(client, pasta):
    sm = make(client, [{"food_id": pasta["id"], "quantity": 400}])
    [e] = eat(client, sm["id"], 1)
    assert e["quantity"] == 100 and e["kcal"] == pytest.approx(350)
    body = {"name": "Big lasagna", "servings": 2, "expires_on": None, "sector_id": None}
    r = client.put(f"/api/stocked-meals/{sm['id']}", json=body)
    assert r.status_code == 200, r.text
    assert (r.json()["left"], r.json()["name"]) == (1, "Big lasagna")
    [e] = client.get(f"/api/days/{D[1]}").json()["entries"]
    # one serving of two is half of it now
    assert (e["quantity"], e["meal_log_name"]) == (200, "Big lasagna")
    assert e["kcal"] == pytest.approx(700)
    # fewer servings than were eaten, or an expiry before it was made: refused
    r = client.put(f"/api/stocked-meals/{sm['id']}", json=body | {"servings": 0.5})
    assert r.status_code == 422
    r = client.put(f"/api/stocked-meals/{sm['id']}", json=body | {"expires_on": D[5]})
    assert r.status_code == 422


def test_editing_and_deleting_a_portion(client, pasta):
    sm = make(client, [{"food_id": pasta["id"], "quantity": 400}])
    [e] = eat(client, sm["id"], 1)
    log_id = e["meal_log_id"]
    # as a meal's draft, it can't be logged again
    r = client.put(
        f"/api/meal-logs/{log_id}",
        json={"day": D[1], "meal": "Lunch", "items": [{"food_id": pasta["id"], "quantity": 50}]},
    )
    assert r.status_code == 422
    # its servings: all that's left counts its own
    r = client.put(
        f"/api/meal-logs/{log_id}/portion", json={"day": D[1], "meal": "Dinner", "servings": 4}
    )
    assert r.status_code == 200, r.text
    assert [(x["meal"], x["quantity"], x["meal_log_id"]) for x in r.json()] == [
        ("Dinner", 400, log_id)
    ]
    assert client.get(f"/api/stocked-meals/{sm['id']}").json()["left"] == 0
    r = client.put(
        f"/api/meal-logs/{log_id}/portion", json={"day": D[1], "meal": "Dinner", "servings": 5}
    )
    assert r.status_code == 422
    # a meal log that isn't from a stocked meal has no portion
    rice = food(client, "Rice")
    plain = client.post(
        "/api/entries/batch",
        json={
            "day": D[1],
            "meal": "Lunch",
            "items": [{"food_id": rice["id"], "quantity": 50}],
            "saved_meal_id": None,
        },
    ).json()
    assert client.put(
        f"/api/meal-logs/{plain[0]['meal_log_id'] or 0}/portion",
        json={"day": D[1], "meal": "Lunch", "servings": 1},
    ).status_code in (404, 422)

    assert client.delete(f"/api/meal-logs/{log_id}").status_code == 204
    assert client.get(f"/api/stocked-meals/{sm['id']}").json()["left"] == 4


def test_throwing_out_what_is_left(client, pasta):
    sm = make(client, [{"food_id": pasta["id"], "quantity": 400}])
    eat(client, sm["id"], 1)
    r = client.post(f"/api/stocked-meals/{sm['id']}/throw-out", json={"day": D[0]})
    assert r.status_code == 200 and (r.json()["left"], r.json()["thrown_out"]) == (0, 3)
    g = client.get("/api/groceries").json()
    assert g["stocked_meals"] == [] and [m["name"] for m in g["thrown_meals"]] == ["Lasagna"]
    assert (
        client.post(f"/api/stocked-meals/{sm['id']}/throw-out", json={"day": D[0]}).status_code
        == 422
    )  # nothing left
    r = client.delete(f"/api/stocked-meals/{sm['id']}/throw-out")
    assert r.status_code == 200 and r.json()["left"] == 3
    assert (
        client.post(f"/api/stocked-meals/{sm['id']}/throw-out", json={"day": D[5]}).status_code
        == 422
    )  # before it was made


def test_a_late_cart_covers_a_homemade_meal(client, pasta):
    sm = make(client, [{"food_id": pasta["id"], "quantity": 400}])
    assert sm["items"][0]["from_stock"] == 0  # nothing was in stock yet
    buy(client, pasta["id"], 1000, day=D[4])
    assert left(client) == {"Pasta": 600}
    sm = client.get(f"/api/stocked-meals/{sm['id']}").json()
    assert sm["items"][0]["from_stock"] == 400
    # bought after it was made, after all: it didn't come from that cart
    [cart] = client.get("/api/groceries").json()["carts"]
    r = client.put(
        f"/api/groceries/carts/{cart['id']}",
        json={
            "bought_on": D[1],
            "items": [{"id": cart["items"][0]["id"], "food_id": pasta["id"], "quantity": 1000}],
        },
    )
    assert r.status_code == 200, r.text
    assert left(client) == {"Pasta": 1000}


def test_it_logs_the_meal_it_was_made_from(client, pasta):
    saved = client.post(
        "/api/saved-meals",
        json={"name": "Lasagna", "items": [{"food_id": pasta["id"], "quantity": 100}]},
    ).json()
    client.post(
        "/api/reminders", json={"saved_meal_id": saved["id"], "repeat": "daily", "start_day": D[5]}
    )
    sm = make(client, [{"food_id": pasta["id"], "quantity": 400}], saved_meal_id=saved["id"])
    eat(client, sm["id"], 1, day=D[0])  # reminders show on today only
    day = client.get(f"/api/days/{D[0]}").json()
    assert day["entries"][0]["saved_meal_id"] == saved["id"]
    assert day["reminders"][0]["done"]


def test_deleting_its_foods(client, pasta, sauce):
    sm = make(
        client,
        [{"food_id": pasta["id"], "quantity": 400}, {"food_id": sauce["id"], "quantity": 100}],
    )
    [u] = client.get("/api/foods/uses", params={"ids": [pasta["id"]]}).json()
    assert u["stocked_meals"] == ["Lasagna"]
    client.delete(f"/api/foods/{sauce['id']}")
    assert [it["name"] for it in client.get(f"/api/stocked-meals/{sm['id']}").json()["items"]] == [
        "Pasta"
    ]
    client.delete(f"/api/foods/{pasta['id']}")  # left with no foods: it goes
    assert client.get(f"/api/stocked-meals/{sm['id']}").status_code == 404
    # a food in a stocked meal can't become a meta food
    rice = food(client, "Rice")
    make(client, [{"food_id": rice["id"], "quantity": 10}])
    r = client.put(f"/api/foods/{rice['id']}", json={"name": "Rice", "is_meta": True})
    assert r.status_code == 409


def test_wiping_groceries_takes_stocked_meals(client, pasta):
    sm = make(client, [{"food_id": pasta["id"], "quantity": 400}])
    eat(client, sm["id"], 1)
    r = client.post("/api/wipe", json={"what": ["groceries"]})
    assert r.json()["counts"] == {"groceries": 0, "stocked_meals": 1}
    # what was eaten of it stays logged
    assert len(client.get(f"/api/days/{D[1]}").json()["entries"]) == 1


def test_migration_keeps_stock_uses_and_entry_places(tmp_path):
    """Migration 36 rebuilds stock_uses and entry_places: their rows stay."""
    path = tmp_path / "p.sqlite3"
    conn = sqlite3.connect(path)
    for i, script in enumerate(db.MIGRATIONS[:35], start=1):
        conn.executescript(f"BEGIN;\n{script}\nPRAGMA user_version = {i}; COMMIT;")
    conn.executescript("""
        INSERT INTO foods (id, name) VALUES (1, 'Oats');
        INSERT INTO carts (id, bought_on) VALUES (1, '2026-01-01');
        INSERT INTO stock_lots (id, cart_id, food_id, quantity) VALUES (1, 1, 1, 500);
        INSERT INTO food_entries (id, day, meal, food_id, name, quantity)
            VALUES (1, '2026-01-02', 'Lunch', 1, 'Oats', 50);
        INSERT INTO stock_uses (lot_id, kind, entry_id, day, quantity)
            VALUES (1, 'eaten', 1, '2026-01-02', 50);
        INSERT INTO fridge_sectors (id, name) VALUES (1, 'Shelf');
        INSERT INTO entry_places (entry_id, food_id, sector_id, quantity) VALUES (1, 1, 1, 50);
    """)
    conn.close()
    assert db.migrate(path) == len(db.MIGRATIONS)
    with db.session(path) as c:
        assert c.execute("SELECT kind, entry_id, quantity FROM stock_uses").fetchall() == [
            {"kind": "eaten", "entry_id": 1, "quantity": 50}
        ]
        assert c.execute("SELECT entry_id, stocked_item_id FROM entry_places").fetchall() == [
            {"entry_id": 1, "stocked_item_id": None}
        ]
        assert c.execute("SELECT from_stocked_meal FROM food_entries").fetchone() == {
            "from_stocked_meal": 0
        }


def test_throwing_out_some_servings(client, pasta):
    sm = make(client, [{"food_id": pasta["id"], "quantity": 400}])
    url = f"/api/stocked-meals/{sm['id']}/throw-out"
    assert client.post(url, json={"day": D[0], "servings": 5}).status_code == 422
    r = client.post(url, json={"day": D[0], "servings": 1.5})
    assert r.status_code == 200 and (r.json()["left"], r.json()["thrown_out"]) == (2.5, 1.5)
    r = client.post(url, json={"day": D[0]})  # the rest
    assert (r.json()["left"], r.json()["thrown_out"]) == (0, 4)
