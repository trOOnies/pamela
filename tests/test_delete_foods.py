"""Deleting several foods at once from Food items, and what each one is used in."""

from __future__ import annotations

import datetime as dt

TODAY = dt.date.today().isoformat()


def food(client, name, **kw) -> dict:
    r = client.post("/api/foods", json={"name": name, "unit": "g", "kcal": 100} | kw)
    assert r.status_code == 201, r.text
    return r.json()


def log(client, food_id) -> None:
    body = {"day": TODAY, "meal": "Lunch", "food_id": food_id, "quantity": 40}
    assert client.post("/api/entries", json=body).status_code == 201


def buy(client, food_id):
    items = [{"food_id": food_id, "quantity": 500}]
    r = client.post("/api/groceries/carts", json={"bought_on": TODAY, "items": items})
    assert r.status_code == 201, r.text


def uses(client, *ids) -> dict[int, dict]:
    r = client.get("/api/foods/uses", params={"ids": list(ids)})
    assert r.status_code == 200, r.text
    return {u["food_id"]: u for u in r.json()}


def test_uses_say_where_a_food_is(client, oats):
    rice = food(client, "Rice")
    meta = food(client, "Grains", is_meta=True)
    food(client, "Brown rice", meta_id=meta["id"])
    log(client, oats["id"])
    items = [{"food_id": oats["id"], "quantity": 50}]
    client.post("/api/saved-meals", json={"name": "Porridge", "items": items})
    buy(client, oats["id"])
    client.post("/api/shopping-list", json={"food_id": oats["id"]})  # a cart crosses it off

    u = uses(client, oats["id"], rice["id"], meta["id"], 9999)
    assert set(u) == {oats["id"], rice["id"], meta["id"]}  # unknown ids are left out
    o = u[oats["id"]]
    assert (o["entries"], o["saved_meals"], o["lots"], o["shopping"]) == (1, ["Porridge"], 1, True)
    assert u[rice["id"]] == {
        "food_id": rice["id"],
        "entries": 0,
        "saved_meals": [],
        "lots": 0,
        "stocked_meals": [],
        "fridge": False,
        "shopping": False,
        "reminders": 0,
        "variants": 0,
    }
    assert u[meta["id"]]["variants"] == 1
    assert client.get("/api/foods/uses").status_code == 422


def test_delete_several_at_once(client, oats):
    rice = food(client, "Rice")
    keep = food(client, "Beans")
    log(client, oats["id"])
    buy(client, rice["id"])

    r = client.post("/api/foods/delete", json={"ids": [oats["id"], rice["id"]]})
    assert r.status_code == 204
    assert [f["id"] for f in client.get("/api/foods").json()] == [keep["id"]]
    day = client.get(f"/api/days/{TODAY}").json()
    assert [e["name"] for e in day["entries"]] == ["Rolled oats"]  # logged days keep theirs
    assert client.get("/api/groceries").json()["carts"] == []  # its only cart went with it


def test_delete_is_all_or_nothing(client, oats):
    r = client.post("/api/foods/delete", json={"ids": [oats["id"], 9999]})
    assert r.status_code == 404
    assert client.get(f"/api/foods/{oats['id']}").status_code == 200
    assert client.post("/api/foods/delete", json={"ids": []}).status_code == 422
