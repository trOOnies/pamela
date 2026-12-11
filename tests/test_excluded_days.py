from __future__ import annotations

import csv
import datetime as dt
import io

DAY = "2026-11-09"


def _history(client, start=DAY, end="2026-11-10"):
    return client.get("/api/history", params={"start": start, "end": end}).json()


def test_a_day_left_out_of_the_statistics(client, oats):
    assert client.get(f"/api/days/{DAY}").json()["excluded"] is False
    client.post(
        "/api/entries", json={"day": DAY, "meal": "Lunch", "food_id": oats["id"], "quantity": 50}
    )
    r = client.put(f"/api/days/{DAY}/excluded", json={"excluded": True})
    assert r.status_code == 200, r.text
    assert r.json() == {"excluded": True}
    # twice is fine
    assert client.put(f"/api/days/{DAY}/excluded", json={"excluded": True}).json()["excluded"]

    day = client.get(f"/api/days/{DAY}").json()
    assert day["excluded"] is True
    assert day["totals"]["kcal"] > 0  # its food still counts as eaten
    assert [d["excluded"] for d in _history(client)] == [True, False]

    client.put(f"/api/days/{DAY}/excluded", json={"excluded": False})
    assert client.get(f"/api/days/{DAY}").json()["excluded"] is False
    assert [d["excluded"] for d in _history(client)] == [False, False]


def test_not_for_a_later_day(client):
    tomorrow = (dt.date.today() + dt.timedelta(days=1)).isoformat()
    r = client.put(f"/api/days/{tomorrow}/excluded", json={"excluded": True})
    assert r.status_code == 422


def test_clearing_a_day_counts_it_again(client):
    client.put(f"/api/days/{DAY}/note", json={"text": "ill"})
    client.put(f"/api/days/{DAY}/excluded", json={"excluded": True})
    client.delete(f"/api/days/{DAY}")
    assert client.get(f"/api/days/{DAY}").json()["excluded"] is False


def test_baseline_skips_left_out_days(client):
    put = lambda day, body: client.put(f"/api/days/{day}/metrics", json=body)  # noqa: E731
    put("2026-10-01", {"weight_kg": 80})
    put("2026-10-05", {"weight_kg": 90})
    client.put("/api/days/2026-10-05/excluded", json={"excluded": True})
    r = client.get("/api/history/baseline", params={"before": "2026-10-10"}).json()
    assert r["weight_kg"] == {"day": "2026-10-01", "value": 80}


def test_history_export_says_which_days_count(client):
    client.put(f"/api/days/{DAY}/note", json={"text": "ill"})
    client.put(f"/api/days/{DAY}/excluded", json={"excluded": True})
    text = client.get("/api/export/history.csv").text.lstrip("﻿")
    rows = {r["day"]: r for r in csv.DictReader(io.StringIO(text))}
    assert rows[DAY]["counted_in_statistics"] == "no"
    assert rows[dt.date.today().isoformat()]["counted_in_statistics"] == "yes"
