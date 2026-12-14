from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from pamela.app import create_app
from pamela.config import Settings
from pamela.tracking import micro_targets

LOCAL = "http://127.0.0.1:8000"  # TestClient's own host name isn't one Pamela answers to

DAY = "2026-11-09"


# --- ailments ----------------------------------------------------------------


def test_ailments_in_vocab_grouped(client):
    ailments = client.get("/api/vocab").json()["ailments"]
    groups = {a["group"] for a in ailments}
    assert groups == {"Food", "Activity", "Climate"}
    keys = {a["key"] for a in ailments}
    assert {"diarrhea", "shivers", "cramps"} <= keys


def test_ailments_roundtrip(client):
    body = {"ailments": ["shivers", "diarrhea", "shivers"]}
    r = client.put(f"/api/days/{DAY}/metrics", json=body)
    assert r.status_code == 200, r.text
    assert r.json()["ailments"] == ["diarrhea", "shivers"]  # canonical order, deduplicated
    assert client.get(f"/api/days/{DAY}").json()["metrics"]["ailments"] == ["diarrhea", "shivers"]
    days = client.get("/api/history", params={"start": DAY, "end": "2026-11-10"}).json()
    assert days[0]["ailments"] == ["diarrhea", "shivers"] and days[1]["ailments"] == []
    # ailments alone keep the row; clearing them removes it
    client.put(f"/api/days/{DAY}/metrics", json={})
    assert client.get(f"/api/days/{DAY}/metrics").json()["ailments"] == []


def test_unknown_ailment_rejected(client):
    r = client.put(f"/api/days/{DAY}/metrics", json={"ailments": ["dragon_pox"]})
    assert r.status_code == 422


# --- vitamins and caffeine in days -----------------------------------------------


def _coffee(client: TestClient, **micros) -> dict:
    body = {"name": "Coffee", "basis_qty": 100, "unit": "ml", "kcal": 2} | micros
    r = client.post("/api/foods", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _log(client, food_id, qty, meal="Breakfast"):
    body = {"day": DAY, "meal": meal, "food_id": food_id, "quantity": qty}
    r = client.post("/api/entries", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _history_day(client):
    return client.get("/api/history", params={"start": DAY, "end": DAY}).json()[0]


def test_entries_carry_micros_and_history_sums_them(client, oats):
    coffee = _coffee(client, caffeine_mg=40, b12_ug=0.1)
    e = _log(client, coffee["id"], 250)
    assert e["caffeine_mg"] == pytest.approx(100) and e["b12_ug"] == pytest.approx(0.25)
    assert e["vit_d_ug"] is None  # not known
    _log(client, oats["id"], 50)  # nothing known
    d = _history_day(client)
    assert d["caffeine_mg"] == pytest.approx(100)
    assert d["vit_d_ug"] is None
    assert d["micros_unknown"] == {"b12_ug": 1, "vit_d_ug": 2, "caffeine_mg": 1, "sodium_mg": 2}


def test_editing_food_updates_entry_micros(client):
    coffee = _coffee(client)
    e = _log(client, coffee["id"], 200)
    assert e["caffeine_mg"] is None
    body = {k: coffee[k] for k in ("name", "brand", "basis_qty", "unit", "kcal")}
    client.put(f"/api/foods/{coffee['id']}", json=body | {"caffeine_mg": 50})
    assert _history_day(client)["caffeine_mg"] == pytest.approx(100)


def test_quick_add_has_no_micros(client):
    body = {"day": DAY, "meal": "Lunch", "name": "Sandwich", "kcal": 400}
    r = client.post("/api/entries", json=body)
    assert r.status_code == 201, r.text
    assert all(r.json()[k] is None for k in ("b12_ug", "vit_d_ug", "caffeine_mg", "sodium_mg"))


# --- default targets -------------------------------------------------------------


def test_micro_targets_by_weight():
    assert micro_targets(89.6) == {"b12_ug": 4, "vit_d_ug": 15, "caffeine_mg": 400}
    assert micro_targets(50)["caffeine_mg"] == 285  # 5.7 mg per kg below 70 kg


def test_micro_targets_set_once(client):
    t = {x["key"]: x for x in client.get("/api/targets").json()}
    assert t["caffeine_mg"]["limit"] is True and t["b12_ug"]["limit"] is False
    assert t["b12_ug"]["periods"] == [{"start": None, "value": 4}]
    assert t["vit_d_ug"]["periods"][0]["value"] == 15
    assert t["caffeine_mg"]["periods"][0]["value"] == 400  # 75 kg from the config
    assert t["sodium_mg"]["limit"] is True
    assert t["sodium_mg"]["periods"] == [{"start": None, "value": 2000}]  # WHO, for everyone


def test_entries_carry_sodium(client):
    soup = _coffee(client, sodium_mg=300)
    e = _log(client, soup["id"], 250)
    assert e["sodium_mg"] == pytest.approx(750)
    assert _history_day(client)["sodium_mg"] == pytest.approx(750)
    csv = client.get("/api/export/food-log.csv").text
    assert "sodium_mg" in csv.splitlines()[0]


def test_micro_targets_follow_logged_weight_and_keep_changes(tmp_path):
    settings = Settings(local_dir=tmp_path / "local", info_dir=tmp_path / "info")
    with TestClient(create_app(settings), base_url=LOCAL) as c:
        c.put("/api/targets/b12_ug", json={"periods": [{"start": None, "value": 6}]})
    # a later start never resets them
    with TestClient(create_app(settings), base_url=LOCAL) as c:
        t = {x["key"]: x for x in c.get("/api/targets").json()}
        assert t["b12_ug"]["periods"][0]["value"] == 6


def test_micro_targets_from_latest_weight(tmp_path):
    from pamela import db

    settings = Settings(local_dir=tmp_path / "local", info_dir=tmp_path / "info")
    db.migrate(settings.db_path)
    with db.session(settings.db_path) as conn:
        conn.execute("INSERT INTO day_metrics (day, weight_kg) VALUES ('2026-11-01', 52)")
    with TestClient(create_app(settings), base_url=LOCAL) as c:
        t = {x["key"]: x for x in c.get("/api/targets").json()}
        assert t["caffeine_mg"]["periods"][0]["value"] == round(5.7 * 52)


# --- date of birth -------------------------------------------------------------


def test_birth_date_and_age(client):
    import datetime as dt

    from pamela.tracking import age_on

    today = dt.date.today()
    born = today.replace(year=today.year - 40) - dt.timedelta(days=1)
    r = client.put("/api/profile", json={"gender": "male_cis", "birth_date": born.isoformat()})
    assert r.status_code == 200, r.text
    assert r.json()["birth_date"] == born.isoformat() and r.json()["age"] == 40
    assert age_on(dt.date(2000, 5, 10), dt.date(2026, 5, 9)) == 25
    assert age_on(dt.date(2000, 5, 10), dt.date(2026, 5, 10)) == 26
    # clearing it
    assert client.put("/api/profile", json={}).json()["age"] is None
    future = (today + dt.timedelta(days=1)).isoformat()
    assert client.put("/api/profile", json={"birth_date": future}).status_code == 422
    assert client.put("/api/profile", json={"birth_date": "1800-01-01"}).status_code == 422


def test_vitamin_d_over_70():
    assert micro_targets(80, 71)["vit_d_ug"] == 20
    assert micro_targets(80, 70)["vit_d_ug"] == 15
    assert micro_targets(80)["vit_d_ug"] == 15
