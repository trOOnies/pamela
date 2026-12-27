"""Editing what was logged in the Day tab: a logged meal is logged again in place
of how it was, all or nothing."""

from __future__ import annotations

import datetime as dt

TODAY = dt.date.today()
D = [(TODAY - dt.timedelta(days=n)).isoformat() for n in range(10)]  # D[0] = today


def food(client, name, unit="g", **kw) -> dict:
    r = client.post("/api/foods", json={"name": name, "unit": unit, "kcal": 100} | kw)
    assert r.status_code == 201, r.text
    return r.json()


def buy(client, food_id, quantity, day=D[5]) -> None:
    r = client.post(
        "/api/groceries/carts",
        json={"bought_on": day, "items": [{"food_id": food_id, "quantity": quantity}]},
    )
    assert r.status_code == 201, r.text


def in_stock(client, food_id) -> float:
    return client.get(f"/api/foods/{food_id}").json()["in_stock"]


def day_entries(client, day=D[1]) -> list[dict]:
    return client.get(f"/api/days/{day}").json()["entries"]


def logged_meal(client, *foods, place="both", eaten_out=False) -> tuple[dict, int]:
    items = [{"food_id": f["id"], "quantity": 100} for f in foods]
    sm = client.post("/api/saved-meals", json={"name": "Bowl", "items": items, "place": place})
    assert sm.status_code == 201, sm.text
    sm = sm.json()
    r = client.post(
        "/api/entries/batch",
        json={
            "day": D[1],
            "meal": "Lunch",
            "saved_meal_id": sm["id"],
            "eaten_out": eaten_out,
            "items": items,
        },
    )
    assert r.status_code == 201, r.text
    return sm, r.json()[0]["meal_log_id"]


def test_editing_a_logged_meal_replaces_its_foods(client):
    rice, beans, corn = food(client, "Rice"), food(client, "Beans"), food(client, "Corn")
    buy(client, rice["id"], 500)
    sm, log_id = logged_meal(client, rice, beans)
    before = client.post(
        "/api/entries", json={"day": D[1], "meal": "Lunch", "food_id": corn["id"], "quantity": 10}
    ).json()
    assert in_stock(client, rice["id"]) == 400

    body = {
        "day": D[1],
        "meal": "Lunch",
        "saved_meal_id": sm["id"],
        "eaten_out": False,
        "items": [
            {"food_id": rice["id"], "quantity": 250},
            {"food_id": corn["id"], "quantity": 50},
        ],
    }
    r = client.put(f"/api/meal-logs/{log_id}", json=body)
    assert r.status_code == 200, r.text
    assert {e["meal_log_id"] for e in r.json()} == {log_id}
    # what it took went back first, then the new amounts were taken
    assert in_stock(client, rice["id"]) == 250
    rows = day_entries(client)
    # it keeps its place: still before the food logged after it
    assert [(e["name"], e["quantity"]) for e in rows] == [("Rice", 250), ("Corn", 50), ("Corn", 10)]
    assert rows[-1]["id"] == before["id"]

    # eaten out now: it gives all of it back
    r = client.put(f"/api/meal-logs/{log_id}", json=body | {"eaten_out": True})
    assert r.status_code == 200, r.text
    assert in_stock(client, rice["id"]) == 500

    # moved to another meal: it goes after what's there
    r = client.put(f"/api/meal-logs/{log_id}", json=body | {"meal": "Dinner"})
    assert r.status_code == 200, r.text
    assert {e["meal"] for e in day_entries(client) if e["meal_log_id"] == log_id} == {"Dinner"}


def test_a_failed_edit_changes_nothing(client):
    rice = food(client, "Rice")
    buy(client, rice["id"], 500)
    sm, log_id = logged_meal(client, rice, place="home")
    before = day_entries(client)
    bad = {
        "day": D[1],
        "meal": "Lunch",
        "saved_meal_id": sm["id"],
        "items": [{"food_id": rice["id"], "quantity": 300}],
    }
    # homemade meal logged as eaten out, a food that isn't there, an unknown meal
    assert client.put(f"/api/meal-logs/{log_id}", json=bad | {"eaten_out": True}).status_code == 422
    assert (
        client.put(
            f"/api/meal-logs/{log_id}", json=bad | {"items": [{"food_id": 999, "quantity": 1}]}
        ).status_code
        == 422
    )
    r = client.put(f"/api/meal-logs/{log_id}", json=bad | {"meal": "Elevenses"})
    assert r.status_code == 422
    assert day_entries(client) == before
    assert in_stock(client, rice["id"]) == 400
    assert client.put("/api/meal-logs/999", json=bad).status_code == 404


def test_a_meal_deleted_since_keeps_its_logged_name(client):
    rice = food(client, "Rice")
    sm, log_id = logged_meal(client, rice)
    assert client.delete(f"/api/saved-meals/{sm['id']}").status_code == 204
    r = client.put(
        f"/api/meal-logs/{log_id}",
        json={
            "day": D[1],
            "meal": "Lunch",
            "saved_meal_id": None,
            "items": [{"food_id": rice["id"], "quantity": 30}],
        },
    )
    assert r.status_code == 200, r.text
    assert [(e["meal_log_name"], e["quantity"]) for e in r.json()] == [("Bowl", 30)]
