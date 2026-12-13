"""The Day tab's expiry warnings: what's close to its date, entered or expected."""

from __future__ import annotations

import datetime as dt

import pytest

from pamela import db
from pamela.tracking import expected_expiry, is_expiring

TODAY = dt.date.today()
D = dt.date


def ago(days: int) -> str:
    return (TODAY - dt.timedelta(days=days)).isoformat()


def food(client, name, **kw) -> dict:
    r = client.post("/api/foods", json={"name": name, "kcal": 100} | kw)
    assert r.status_code == 201, r.text
    return r.json()


def buy(client, food_id, bought, **kw) -> dict:
    item = {"food_id": food_id, "quantity": 100} | kw
    r = client.post("/api/groceries/carts", json={"bought_on": bought, "items": [item]})
    assert r.status_code == 201, r.text
    return r.json()["items"][0]


def warnings(client, day=None) -> dict[str, list]:
    w = client.get(f"/api/days/{day or TODAY.isoformat()}").json()["expiry_warnings"]
    return {k: [f["name"] for f in v] for k, v in w.items()}


def ignore(client, kind) -> None:
    w = client.get(f"/api/days/{TODAY.isoformat()}").json()["expiry_warnings"][kind]
    ids = [i for f in w for i in f["lot_ids"]]
    r = client.post("/api/expiry-warnings/ignore", json={"kind": kind, "lot_ids": ids})
    assert r.status_code == 204, r.text


@pytest.mark.parametrize(
    ("qty", "unit", "expected"),
    [
        (10, "days", D(2026, 2, 10)),
        (2, "weeks", D(2026, 2, 14)),
        (1, "months", D(2026, 2, 28)),  # no February 31st
        (11, "months", D(2026, 12, 31)),
        (2, "years", D(2028, 1, 31)),
    ],
)
def test_expected_expiry(qty, unit, expected):
    assert expected_expiry(D(2026, 1, 31), qty, unit) == expected


@pytest.mark.parametrize(
    ("period", "first_day_left"),
    # under two weeks: the last third; from two weeks up, the last quarter
    [(0, 0), (1, 0), (3, 1), (12, 4), (13, 4), (14, 3), (28, 7), (365, 91)],
)
def test_close_to_expiry(period, first_day_left):
    bought = D(2026, 1, 1)
    expires = bought + dt.timedelta(days=period)
    left = [
        n for n in range(period + 1)
        if is_expiring(bought, expires, expires - dt.timedelta(days=n))
    ]
    assert max(left) == first_day_left
    assert is_expiring(bought, expires, expires + dt.timedelta(days=5))  # past it


def test_shelf_life_of_a_food(client):
    f = food(client, "Milk", shelf_life_qty=3, shelf_life_unit="weeks")
    assert (f["shelf_life_qty"], f["shelf_life_unit"]) == (3, "weeks")
    body = {"name": "Milk", "shelf_life_unit": "weeks"}
    f = client.put(f"/api/foods/{f['id']}", json=body).json()
    assert (f["shelf_life_qty"], f["shelf_life_unit"]) == (None, None)
    for bad in (
        {"shelf_life_qty": 3},
        {"shelf_life_qty": 0, "shelf_life_unit": "days"},
        {"shelf_life_qty": 1.5, "shelf_life_unit": "years"},
        {"shelf_life_qty": 3, "shelf_life_unit": "hours"},
    ):
        assert client.post("/api/foods", json={"name": "X"} | bad).status_code == 422


def test_known_and_expected_are_apart(client):
    milk = food(client, "Milk", shelf_life_qty=10, shelf_life_unit="days")
    rice = food(client, "Rice")
    assert warnings(client) == {"known": [], "expected": []}
    buy(client, milk["id"], ago(5))  # 5 of 10 days left
    buy(client, rice["id"], ago(400))  # nothing known about it
    assert warnings(client) == {"known": [], "expected": []}
    buy(client, milk["id"], ago(7))  # 3 of 10 left
    buy(client, milk["id"], ago(20))  # past its expected date: the same food, once
    assert warnings(client) == {"known": [], "expected": ["Milk"]}
    # a date that was entered wins over the expected one
    buy(client, milk["id"], ago(8), expires_on=ago(-30))
    buy(client, rice["id"], ago(8), expires_on=ago(-2))
    buy(client, milk["id"], ago(8), expires_on=ago(1))
    assert warnings(client) == {"known": ["Milk", "Rice"], "expected": ["Milk"]}
    assert warnings(client, ago(1)) == {"known": [], "expected": []}  # today only


def test_gone_once_consumed_or_thrown_out(client):
    milk = food(client, "Milk", shelf_life_qty=10, shelf_life_unit="days")
    lot = buy(client, milk["id"], ago(9))
    entry = {"day": ago(0), "meal": "Breakfast", "food_id": milk["id"], "quantity": 60}
    assert client.post("/api/entries", json=entry).status_code == 201
    assert warnings(client)["expected"] == ["Milk"]
    r = client.post(f"/api/groceries/lots/{lot['id']}/expired", json={"day": ago(0)})
    assert r.status_code == 200
    assert warnings(client)["expected"] == []


def test_ignored_until_tomorrow(client, settings):
    milk = food(client, "Milk", shelf_life_qty=10, shelf_life_unit="days")
    eggs = food(client, "Eggs")
    lot = buy(client, milk["id"], ago(9))
    buy(client, eggs["id"], ago(9), expires_on=ago(0))
    ignore(client, "expected")
    assert warnings(client) == {"known": ["Eggs"], "expected": []}  # only that one
    ignore(client, "known")
    assert warnings(client) == {"known": [], "expected": []}
    # something else that gets close the same day still shows up, alone
    buy(client, milk["id"], ago(8))
    assert warnings(client)["expected"] == ["Milk"]
    ignore(client, "expected")
    # the next day: as if it had been ignored yesterday
    with db.session(settings.db_path) as conn:
        conn.execute("UPDATE ignored_expiries SET day = ?", (ago(1),))
    assert warnings(client) == {"known": ["Eggs"], "expected": ["Milk"]}
    ignore(client, "expected")  # and it can be ignored again
    assert warnings(client)["expected"] == []
    # an item deleted meanwhile is skipped; deleting a cart takes what was ignored with it
    body = {"kind": "known", "lot_ids": [9999]}
    assert client.post("/api/expiry-warnings/ignore", json=body).status_code == 204
    assert client.delete(f"/api/groceries/carts/{lot['cart_id']}").status_code == 204
