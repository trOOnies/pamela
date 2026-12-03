from __future__ import annotations

import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from pamela import db
from pamela.app import create_app
from pamela.config import Settings

LOCAL = "http://127.0.0.1:8000"  # TestClient's own host name isn't one Pamela answers to


@pytest.fixture(scope="session")
def migrated_db(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """A database with every migration run, made once: running them takes most of a
    test's setup otherwise. Only the migrations: the one-time imports on start still run."""
    path = tmp_path_factory.mktemp("template") / "pamela.sqlite3"
    db.migrate(path)  # closed: the WAL is folded back into the one file
    return path


@pytest.fixture
def settings(tmp_path: Path, migrated_db: Path) -> Settings:
    settings = Settings(local_dir=tmp_path / "local", info_dir=tmp_path / "info")
    settings.local_dir.mkdir()
    shutil.copyfile(migrated_db, settings.db_path)
    return settings


@pytest.fixture
def client(settings: Settings):
    with TestClient(create_app(settings), base_url=LOCAL) as c:
        yield c


@pytest.fixture
def oats(client: TestClient) -> dict:
    r = client.post(
        "/api/foods",
        json={
            "name": "Rolled oats",
            "brand": "Acme",
            "basis_qty": 100,
            "unit": "g",
            "kcal": 380,
            "protein_g": 13,
            "carbs_g": 60,
            "fat_g": 7,
            "fiber_g": 10,
        },
    )
    assert r.status_code == 201, r.text
    return r.json()
