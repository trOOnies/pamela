"""Requests one after another (the write lock), and the indexes the queries rely on."""

from __future__ import annotations

import sqlite3
from contextlib import closing

import pytest

from pamela import barcode, db


def _can_write_now(path) -> bool:
    """Whether another connection could start writing right away (no waiting)."""
    other = sqlite3.connect(path, timeout=0)
    try:
        other.execute("BEGIN IMMEDIATE")
        other.rollback()
        return True
    except sqlite3.OperationalError as e:
        assert "locked" in str(e)
        return False
    finally:
        other.close()


def test_a_session_holds_the_write_lock_from_the_start(tmp_path):
    """What a request reads (the stock left…) can't change before it writes."""
    path = tmp_path / "x.sqlite3"
    db.migrate(path)
    with db.session(path) as conn:
        assert conn.in_transaction
        conn.execute("SELECT COUNT(*) FROM foods").fetchone()  # only read so far
        assert not _can_write_now(path)
    assert _can_write_now(path)


def test_a_failed_session_rolls_back_and_lets_go(tmp_path):
    path = tmp_path / "x.sqlite3"
    db.migrate(path)
    with pytest.raises(RuntimeError), db.session(path) as conn:
        conn.execute("INSERT INTO foods (name) VALUES ('Oats')")
        raise RuntimeError
    with db.session(path) as conn:
        assert conn.execute("SELECT COUNT(*) AS n FROM foods").fetchone()["n"] == 0
    assert _can_write_now(path)


def test_barcode_lookup_lets_go_of_the_lock_before_going_online(client, settings, monkeypatch):
    seen = []

    def fake_fetch(code):
        seen.append(_can_write_now(settings.db_path))
        return None

    monkeypatch.setattr(barcode, "fetch_product", fake_fetch)
    r = client.get("/api/barcode/7790070012050")
    assert r.status_code == 200, r.text
    assert seen == [True]


def test_log_entries_are_indexed_by_food(settings, client):
    with closing(sqlite3.connect(settings.db_path)) as conn:
        plan = conn.execute(
            "EXPLAIN QUERY PLAN SELECT id FROM food_entries WHERE food_id = 1"
        ).fetchall()
    assert any("food_entries_food" in row[-1] for row in plan), plan
