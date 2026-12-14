"""SQLite storage (``local/pamela.sqlite3``) with a tiny migration system.

Each entry of ``MIGRATIONS`` is applied once, in order; ``PRAGMA user_version``
records how many have run. Never edit an existing migration - append a new one.
"""

from __future__ import annotations

import datetime as dt
import sqlite3
import unicodedata
from collections.abc import Iterable, Iterator, Mapping
from contextlib import contextmanager
from pathlib import Path

MIGRATIONS: list[str] = [
    # 1: initial schema
    """
    CREATE TABLE foods (
        id           INTEGER PRIMARY KEY,
        name         TEXT    NOT NULL,
        brand        TEXT    NOT NULL DEFAULT '',
        basis_qty    REAL    NOT NULL DEFAULT 100 CHECK (basis_qty > 0),
        unit         TEXT    NOT NULL DEFAULT 'g',
        kcal         REAL    NOT NULL DEFAULT 0,
        protein_g    REAL    NOT NULL DEFAULT 0,
        carbs_g      REAL    NOT NULL DEFAULT 0,
        fat_g        REAL    NOT NULL DEFAULT 0,
        fiber_g      REAL    NOT NULL DEFAULT 0,
        created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
        updated_at   TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX foods_name ON foods (name COLLATE NOCASE);

    -- Macros are stored per entry; editing a food recomputes its entries, deleting
    -- it leaves them with their last values.
    CREATE TABLE food_entries (
        id           INTEGER PRIMARY KEY,
        day          TEXT    NOT NULL,          -- YYYY-MM-DD
        meal         TEXT    NOT NULL,
        food_id      INTEGER REFERENCES foods (id) ON DELETE SET NULL,
        name         TEXT    NOT NULL,
        quantity     REAL,                      -- in the food's unit; NULL for quick-add
        unit         TEXT    NOT NULL DEFAULT '',
        kcal         REAL    NOT NULL DEFAULT 0,
        protein_g    REAL    NOT NULL DEFAULT 0,
        carbs_g      REAL    NOT NULL DEFAULT 0,
        fat_g        REAL    NOT NULL DEFAULT 0,
        fiber_g      REAL    NOT NULL DEFAULT 0,
        created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX food_entries_day ON food_entries (day);

    CREATE TABLE activities (
        id             INTEGER PRIMARY KEY,
        day            TEXT    NOT NULL,        -- YYYY-MM-DD
        type           TEXT    NOT NULL,
        duration_min   REAL    NOT NULL CHECK (duration_min >= 0),
        distance_km    REAL,
        kcal           REAL    NOT NULL DEFAULT 0,
        kcal_estimated INTEGER NOT NULL DEFAULT 0,
        notes          TEXT    NOT NULL DEFAULT '',
        created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX activities_day ON activities (day);
    """,
    # 2: barcodes, portions and diet tags on foods; meals; activity types
    # move from info/config.toml into the database; daily steps, sleep and mood.
    """
    ALTER TABLE foods ADD COLUMN ean          TEXT;     -- normalized GTIN (8, 13 or 14 digits)
    ALTER TABLE foods ADD COLUMN serving_qty  REAL;     -- one serving, in the food's unit
    ALTER TABLE foods ADD COLUMN package_qty  REAL;     -- whole package, in the food's unit
    ALTER TABLE foods ADD COLUMN vegetarian   INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE foods ADD COLUMN vegan        INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE foods ADD COLUMN kosher       INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE foods ADD COLUMN lactose_free INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE foods ADD COLUMN peanut_free  INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE foods ADD COLUMN tacc_free    INTEGER NOT NULL DEFAULT 0;
    CREATE UNIQUE INDEX foods_ean ON foods (ean) WHERE ean IS NOT NULL;

    -- A saved meal is only a template: logging it copies its items into
    -- food_entries, so later edits on either side never affect the other.
    CREATE TABLE saved_meals (
        id           INTEGER PRIMARY KEY,
        name         TEXT    NOT NULL,
        default_meal TEXT    NOT NULL DEFAULT '',
        created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
        updated_at   TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE saved_meal_items (
        id             INTEGER PRIMARY KEY,
        saved_meal_id  INTEGER NOT NULL REFERENCES saved_meals (id) ON DELETE CASCADE,
        food_id        INTEGER NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
        quantity       REAL    NOT NULL CHECK (quantity > 0),
        position       INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX saved_meal_items_meal ON saved_meal_items (saved_meal_id, position);

    CREATE TABLE activity_types (
        id        INTEGER PRIMARY KEY,
        name      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
        category  TEXT    NOT NULL DEFAULT 'Other',
        met       REAL    NOT NULL CHECK (met > 0 AND met <= 30),
        distance  INTEGER NOT NULL DEFAULT 0
    );
    -- MET values approximate the Compendium of Physical Activities.
    INSERT INTO activity_types (name, category, met, distance) VALUES
        ('Walking', 'Cardio', 3.5, 1),
        ('Brisk walking', 'Cardio', 4.3, 1),
        ('Nordic walking', 'Cardio', 4.8, 1),
        ('Running', 'Cardio', 9.8, 1),
        ('Jogging', 'Cardio', 7.0, 1),
        ('Trail running', 'Cardio', 9.0, 1),
        ('Treadmill running', 'Cardio', 9.0, 1),
        ('Treadmill walking (incline)', 'Cardio', 6.0, 1),
        ('Cycling', 'Cardio', 7.5, 1),
        ('Mountain biking', 'Cardio', 8.5, 1),
        ('Stationary bike, light', 'Cardio', 3.5, 0),
        ('Stationary bike, moderate', 'Cardio', 6.8, 0),
        ('Stationary bike, vigorous', 'Cardio', 8.8, 0),
        ('Spinning class', 'Cardio', 8.5, 0),
        ('Elliptical trainer', 'Cardio', 5.0, 0),
        ('Rowing machine', 'Cardio', 7.0, 1),
        ('Stair climber', 'Cardio', 9.0, 0),
        ('Jump rope', 'Cardio', 11.8, 0),
        ('Strength training', 'Gym & strength', 5.0, 0),
        ('Weightlifting, vigorous', 'Gym & strength', 6.0, 0),
        ('Powerlifting', 'Gym & strength', 6.0, 0),
        ('CrossFit', 'Gym & strength', 8.0, 0),
        ('HIIT', 'Gym & strength', 8.0, 0),
        ('Circuit training', 'Gym & strength', 6.0, 0),
        ('Functional training', 'Gym & strength', 5.0, 0),
        ('Kettlebell training', 'Gym & strength', 8.0, 0),
        ('Calisthenics', 'Gym & strength', 3.8, 0),
        ('TRX / suspension training', 'Gym & strength', 5.0, 0),
        ('Core / abs workout', 'Gym & strength', 3.8, 0),
        ('Yoga', 'Mind & body', 2.5, 0),
        ('Power yoga', 'Mind & body', 4.0, 0),
        ('Pilates', 'Mind & body', 3.0, 0),
        ('Stretching', 'Mind & body', 2.3, 0),
        ('Tai chi', 'Mind & body', 3.0, 0),
        ('Aerobics', 'Classes & combat', 7.3, 0),
        ('Step aerobics', 'Classes & combat', 8.5, 0),
        ('Zumba', 'Classes & combat', 6.5, 0),
        ('Dancing', 'Classes & combat', 5.0, 0),
        ('Aqua aerobics', 'Classes & combat', 5.3, 0),
        ('Boxing (bag work)', 'Classes & combat', 5.5, 0),
        ('Boxing, sparring', 'Classes & combat', 7.8, 0),
        ('Kickboxing', 'Classes & combat', 7.5, 0),
        ('Martial arts', 'Classes & combat', 7.0, 0),
        ('Football (soccer)', 'Sports', 7.0, 0),
        ('Football 5-a-side', 'Sports', 8.0, 0),
        ('Basketball', 'Sports', 6.5, 0),
        ('Volleyball', 'Sports', 4.0, 0),
        ('Beach volleyball', 'Sports', 8.0, 0),
        ('Tennis', 'Sports', 7.3, 0),
        ('Padel', 'Sports', 6.0, 0),
        ('Squash', 'Sports', 7.3, 0),
        ('Badminton', 'Sports', 5.5, 0),
        ('Table tennis', 'Sports', 4.0, 0),
        ('Rugby', 'Sports', 8.3, 0),
        ('Field hockey', 'Sports', 7.8, 0),
        ('Handball', 'Sports', 8.0, 0),
        ('Golf (walking)', 'Sports', 4.8, 0),
        ('Swimming', 'Outdoors & water', 6.0, 1),
        ('Swimming laps, vigorous', 'Outdoors & water', 9.8, 1),
        ('Hiking', 'Outdoors & water', 6.0, 1),
        ('Climbing / bouldering', 'Outdoors & water', 7.5, 0),
        ('Inline skating', 'Outdoors & water', 7.5, 1),
        ('Ice skating', 'Outdoors & water', 7.0, 0),
        ('Skateboarding', 'Outdoors & water', 5.0, 0),
        ('Downhill skiing', 'Outdoors & water', 5.3, 0),
        ('Cross-country skiing', 'Outdoors & water', 9.0, 1),
        ('Snowboarding', 'Outdoors & water', 5.3, 0),
        ('Surfing', 'Outdoors & water', 3.0, 0),
        ('Kayaking / canoeing', 'Outdoors & water', 5.0, 1),
        ('Stand-up paddle', 'Outdoors & water', 6.0, 1),
        ('Horse riding', 'Outdoors & water', 5.5, 0),
        ('Walking the dog', 'Everyday', 3.0, 1),
        ('Gardening', 'Everyday', 3.8, 0),
        ('Housework', 'Everyday', 3.3, 0),
        ('Playing with kids (active)', 'Everyday', 5.8, 0),
        ('Other', 'Other', 4.0, 0);

    CREATE TABLE day_metrics (
        day        TEXT    PRIMARY KEY,             -- YYYY-MM-DD
        steps      INTEGER CHECK (steps >= 0),
        sleep_min  REAL    CHECK (sleep_min >= 0 AND sleep_min <= 1440),
        mood       INTEGER CHECK (mood BETWEEN 1 AND 5),
        feelings   TEXT    NOT NULL DEFAULT '',     -- comma-separated keys
        updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    """,
    # 3: daily targets move from info/config.toml into the database. Each value is
    # in force from start_day until the next period of the same target starts;
    # the first period of a target has no start_day.
    """
    CREATE TABLE target_periods (
        id         INTEGER PRIMARY KEY,
        key        TEXT    NOT NULL,
        start_day  TEXT,                            -- YYYY-MM-DD, NULL = beginning
        value      INTEGER NOT NULL CHECK (value > 0),
        UNIQUE (key, start_day)
    );
    """,
    # 4: body weight and body fat in the daily check-in, a free-text note per day,
    # and the profile (gender, height) in the database.
    """
    ALTER TABLE day_metrics ADD COLUMN weight_kg REAL
        CHECK (weight_kg > 0 AND weight_kg <= 500);
    ALTER TABLE day_metrics ADD COLUMN body_fat_pct REAL
        CHECK (body_fat_pct > 0 AND body_fat_pct < 100);

    CREATE TABLE day_notes (
        day        TEXT    PRIMARY KEY,             -- YYYY-MM-DD
        text       TEXT    NOT NULL,
        updated_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    -- A single row.
    CREATE TABLE profile (
        id         INTEGER PRIMARY KEY CHECK (id = 1),
        gender     TEXT    NOT NULL DEFAULT 'unspecified',
        height_cm  REAL    CHECK (height_cm >= 50 AND height_cm <= 280)
    );
    INSERT INTO profile (id) VALUES (1);
    """,
    # 5: an optional emoji per exercise type ('' = use its group's default), filled
    # in for the built-in types.
    """
    ALTER TABLE activity_types ADD COLUMN emoji TEXT NOT NULL DEFAULT '';
    CREATE TEMP TABLE _emoji (name TEXT PRIMARY KEY, emoji TEXT NOT NULL);
    INSERT INTO _emoji (name, emoji) VALUES
        ('Walking', '🚶'), ('Brisk walking', '🚶‍♀️'), ('Nordic walking', '🚶‍♂️'),
        ('Running', '🏃'), ('Jogging', '🏃‍♀️'), ('Trail running', '⛰️'),
        ('Treadmill running', '🏃‍♂️'), ('Treadmill walking (incline)', '📈'),
        ('Cycling', '🚴'), ('Mountain biking', '🚵'),
        ('Stationary bike, light', '🚲'), ('Stationary bike, moderate', '🚲'),
        ('Stationary bike, vigorous', '🚲'), ('Spinning class', '🚴‍♀️'),
        ('Elliptical trainer', '🔄'), ('Rowing machine', '🚣'), ('Stair climber', '🪜'),
        ('Jump rope', '🪢'),
        ('Strength training', '🏋️'), ('Weightlifting, vigorous', '🏋️‍♂️'),
        ('Powerlifting', '🏋️‍♀️'), ('CrossFit', '🔥'), ('HIIT', '⏱️'),
        ('Circuit training', '🔁'), ('Functional training', '🤸'),
        ('Kettlebell training', '💪'), ('Calisthenics', '🤸‍♂️'),
        ('TRX / suspension training', '⛓️'), ('Core / abs workout', '🎯'),
        ('Yoga', '🧘'), ('Power yoga', '🧘‍♀️'), ('Pilates', '🤸‍♀️'), ('Stretching', '🙆'),
        ('Tai chi', '☯️'),
        ('Aerobics', '🎽'), ('Step aerobics', '👟'), ('Zumba', '💃'), ('Dancing', '🕺'),
        ('Aqua aerobics', '🏊‍♀️'), ('Boxing (bag work)', '🥊'), ('Boxing, sparring', '🥊'),
        ('Kickboxing', '🦵'), ('Martial arts', '🥋'),
        ('Football (soccer)', '⚽'), ('Football 5-a-side', '🥅'), ('Basketball', '🏀'),
        ('Volleyball', '🏐'), ('Beach volleyball', '🏖️'), ('Tennis', '🎾'), ('Padel', '🎾'),
        ('Squash', '🧱'), ('Badminton', '🏸'), ('Table tennis', '🏓'), ('Rugby', '🏉'),
        ('Field hockey', '🏑'), ('Handball', '🤾'), ('Golf (walking)', '⛳'),
        ('Swimming', '🏊'), ('Swimming laps, vigorous', '🏊‍♂️'), ('Hiking', '🥾'),
        ('Climbing / bouldering', '🧗'), ('Inline skating', '🛼'), ('Ice skating', '⛸️'),
        ('Skateboarding', '🛹'), ('Downhill skiing', '⛷️'), ('Cross-country skiing', '🎿'),
        ('Snowboarding', '🏂'), ('Surfing', '🏄'), ('Kayaking / canoeing', '🛶'),
        ('Stand-up paddle', '🏄‍♂️'), ('Horse riding', '🏇'),
        ('Walking the dog', '🐕'), ('Gardening', '🌱'), ('Housework', '🧹'),
        ('Playing with kids (active)', '🧒');
    UPDATE activity_types
       SET emoji = (SELECT e.emoji FROM _emoji e WHERE e.name = activity_types.name)
     WHERE name IN (SELECT name FROM _emoji);
    DROP TABLE _emoji;
    """,
    # 6: a food's kcal may be empty (not known yet, counted as 0), which differs
    # from 0 (confirmed calorie-free). SQLite can't drop NOT NULL in place, so the
    # table is rebuilt (migrate() runs with foreign keys off, keeping ids and links).
    # Adds the pescatarian and ovo-lacto vegetarian tags, which vegetarian implies
    # (they are the two branches below it: fish vs eggs and dairy).
    """
    CREATE TABLE foods_new (
        id                 INTEGER PRIMARY KEY,
        name               TEXT    NOT NULL,
        brand              TEXT    NOT NULL DEFAULT '',
        ean                TEXT,     -- normalized GTIN (8, 13 or 14 digits)
        basis_qty          REAL    NOT NULL DEFAULT 100 CHECK (basis_qty > 0),
        unit               TEXT    NOT NULL DEFAULT 'g',
        kcal               REAL    CHECK (kcal >= 0),   -- NULL = not entered yet
        protein_g          REAL    NOT NULL DEFAULT 0,
        carbs_g            REAL    NOT NULL DEFAULT 0,
        fat_g              REAL    NOT NULL DEFAULT 0,
        fiber_g            REAL    NOT NULL DEFAULT 0,
        serving_qty        REAL,     -- one serving, in the food's unit
        package_qty        REAL,     -- whole package, in the food's unit
        pescatarian        INTEGER NOT NULL DEFAULT 0,
        ovolactovegetarian INTEGER NOT NULL DEFAULT 0,
        vegetarian         INTEGER NOT NULL DEFAULT 0,
        vegan              INTEGER NOT NULL DEFAULT 0,
        kosher             INTEGER NOT NULL DEFAULT 0,
        lactose_free       INTEGER NOT NULL DEFAULT 0,
        peanut_free        INTEGER NOT NULL DEFAULT 0,
        tacc_free          INTEGER NOT NULL DEFAULT 0,
        created_at         TEXT    NOT NULL DEFAULT (datetime('now')),
        updated_at         TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO foods_new (id, name, brand, ean, basis_qty, unit, kcal, protein_g,
        carbs_g, fat_g, fiber_g, serving_qty, package_qty, pescatarian,
        ovolactovegetarian, vegetarian, vegan, kosher, lactose_free, peanut_free,
        tacc_free, created_at, updated_at)
    SELECT id, name, brand, ean, basis_qty, unit, kcal, protein_g, carbs_g, fat_g,
        fiber_g, serving_qty, package_qty, vegetarian OR vegan, vegetarian OR vegan,
        vegetarian OR vegan, vegan, kosher, lactose_free, peanut_free, tacc_free,
        created_at, updated_at
    FROM foods;
    DROP TABLE foods;
    ALTER TABLE foods_new RENAME TO foods;
    CREATE INDEX foods_name ON foods (name COLLATE NOCASE);
    CREATE UNIQUE INDEX foods_ean ON foods (ean) WHERE ean IS NOT NULL;
    """,
    # 7: a food group per food ('' = none); the unit "unit" becomes "whole" (a whole
    # item, like an apple), next to the new "u" (one piece of a pack).
    """
    ALTER TABLE foods ADD COLUMN food_group TEXT NOT NULL DEFAULT '';
    UPDATE foods SET unit = 'whole' WHERE unit = 'unit';
    UPDATE food_entries SET unit = 'whole' WHERE unit = 'unit';
    """,
    # 8: the user's own BMI cutoffs for the weight references (a JSON list); NULL
    # means the defaults for their gender.
    """
    ALTER TABLE profile ADD COLUMN bmi_cutoffs TEXT;
    """,
    # 9: optional conditions on an activity: time of day, weather and how it felt.
    """
    ALTER TABLE activities ADD COLUMN start_time   TEXT;   -- HH:MM
    ALTER TABLE activities ADD COLUMN temp_c       REAL CHECK (temp_c BETWEEN -60 AND 60);
    ALTER TABLE activities ADD COLUMN humidity_pct REAL CHECK (humidity_pct BETWEEN 0 AND 100);
    ALTER TABLE activities ADD COLUMN wind_kmh     REAL CHECK (wind_kmh >= 0);
    ALTER TABLE activities ADD COLUMN comfort      INTEGER CHECK (comfort BETWEEN 1 AND 5);
    """,
    # 10: groceries. A lot is one purchase of a catalog food, in the food's unit.
    # What's left of it is its quantity minus its uses: eaten (taken by a logged food
    # entry, which goes with the entry) or expired (thrown out).
    """
    CREATE TABLE stock_lots (
        id          INTEGER PRIMARY KEY,
        food_id     INTEGER NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
        quantity    REAL    NOT NULL CHECK (quantity > 0),
        bought_on   TEXT    NOT NULL,               -- YYYY-MM-DD
        expires_on  TEXT,                           -- YYYY-MM-DD, NULL = no date
        price       REAL    CHECK (price >= 0),
        store       TEXT    NOT NULL DEFAULT '',
        created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX stock_lots_food ON stock_lots (food_id);

    CREATE TABLE stock_uses (
        id          INTEGER PRIMARY KEY,
        lot_id      INTEGER NOT NULL REFERENCES stock_lots (id) ON DELETE CASCADE,
        kind        TEXT    NOT NULL CHECK (kind IN ('eaten', 'expired')),
        entry_id    INTEGER REFERENCES food_entries (id) ON DELETE CASCADE,
        day         TEXT    NOT NULL,               -- YYYY-MM-DD
        quantity    REAL    NOT NULL CHECK (quantity > 0),
        created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
        CHECK ((kind = 'eaten') = (entry_id IS NOT NULL))
    );
    CREATE INDEX stock_uses_lot ON stock_uses (lot_id);
    CREATE INDEX stock_uses_entry ON stock_uses (entry_id);
    """,
    # 11: purchases come in carts, one per trip to the shops; the day and the store
    # move from each lot to its cart. Lots bought on the same day at the same store
    # become one cart. The table is rebuilt (ids kept, so stock_uses stay linked).
    """
    CREATE TABLE carts (
        id          INTEGER PRIMARY KEY,
        bought_on   TEXT    NOT NULL,               -- YYYY-MM-DD
        store       TEXT    NOT NULL DEFAULT '',
        created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
        updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX carts_day ON carts (bought_on);
    INSERT INTO carts (bought_on, store, created_at)
    SELECT bought_on, store, MIN(created_at) FROM stock_lots
    GROUP BY bought_on, store ORDER BY bought_on, MIN(created_at);

    CREATE TABLE stock_lots_new (
        id          INTEGER PRIMARY KEY,
        cart_id     INTEGER NOT NULL REFERENCES carts (id) ON DELETE CASCADE,
        food_id     INTEGER NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
        quantity    REAL    NOT NULL CHECK (quantity > 0),
        expires_on  TEXT,                           -- YYYY-MM-DD, NULL = no date
        price       REAL    CHECK (price >= 0),
        position    INTEGER NOT NULL DEFAULT 0,     -- order within the cart
        created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO stock_lots_new (id, cart_id, food_id, quantity, expires_on, price, position,
                                created_at)
    SELECT l.id, c.id, l.food_id, l.quantity, l.expires_on, l.price, l.id, l.created_at
    FROM stock_lots l JOIN carts c ON c.bought_on = l.bought_on AND c.store = l.store;
    DROP TABLE stock_lots;
    ALTER TABLE stock_lots_new RENAME TO stock_lots;
    CREATE INDEX stock_lots_food ON stock_lots (food_id);
    CREATE INDEX stock_lots_cart ON stock_lots (cart_id, position);
    """,
    # 12: a discount on a cart's subtotal (an amount or a percentage, not both), and
    # other items in a cart that aren't food (cleaning products, bags...). Those only
    # make the cart's total match the receipt: they're not in the catalog or the stock.
    """
    ALTER TABLE carts ADD COLUMN discount     REAL CHECK (discount > 0);
    ALTER TABLE carts ADD COLUMN discount_pct REAL CHECK (discount_pct > 0 AND discount_pct <= 100);

    CREATE TABLE cart_extras (
        id          INTEGER PRIMARY KEY,
        cart_id     INTEGER NOT NULL REFERENCES carts (id) ON DELETE CASCADE,
        name        TEXT    NOT NULL,
        quantity    REAL    NOT NULL DEFAULT 1 CHECK (quantity > 0),
        unit        TEXT    NOT NULL DEFAULT 'u',
        price       REAL    CHECK (price >= 0),
        position    INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX cart_extras_cart ON cart_extras (cart_id, position);
    """,
    # 13: an optional delivery fee per cart, added to the total after the discount.
    """
    ALTER TABLE carts ADD COLUMN delivery_fee REAL CHECK (delivery_fee >= 0);
    """,
    # 14: the Fridge: sectors (shelves, drawers, the pantry...) that mirror where food
    # is kept at home; each catalog food is in at most one sector, and stays there
    # when it runs out, so it goes back to its place when bought again. Meals get
    # an optional recipe. Exercise types done on foot get the steps they take per
    # minute, so a day's steps aren't counted twice (once as steps, once as activity).
    """
    CREATE TABLE fridge_sectors (
        id          INTEGER PRIMARY KEY,
        name        TEXT    NOT NULL,
        emoji       TEXT    NOT NULL DEFAULT '',
        position    INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE fridge_foods (
        food_id     INTEGER PRIMARY KEY REFERENCES foods (id) ON DELETE CASCADE,
        sector_id   INTEGER NOT NULL REFERENCES fridge_sectors (id) ON DELETE CASCADE
    );
    CREATE INDEX fridge_foods_sector ON fridge_foods (sector_id);

    ALTER TABLE saved_meals ADD COLUMN recipe TEXT NOT NULL DEFAULT '';

    ALTER TABLE activity_types ADD COLUMN steps_per_min REAL
        CHECK (steps_per_min > 0 AND steps_per_min <= 300);   -- NULL = not on foot
    CREATE TEMP TABLE _cadence (name TEXT PRIMARY KEY, spm REAL NOT NULL);
    INSERT INTO _cadence (name, spm) VALUES
        ('Walking', 100), ('Brisk walking', 115), ('Nordic walking', 110),
        ('Running', 160), ('Jogging', 150), ('Trail running', 150),
        ('Treadmill running', 160), ('Treadmill walking (incline)', 100),
        ('Hiking', 100), ('Walking the dog', 90), ('Golf (walking)', 70);
    UPDATE activity_types
       SET steps_per_min = (SELECT c.spm FROM _cadence c WHERE c.name = activity_types.name)
     WHERE name IN (SELECT name FROM _cadence);
    DROP TABLE _cadence;
    """,
    # 15: a food can be split over several sectors. Each food has at most one main
    # place (quantity NULL), which holds whatever isn't elsewhere, so new purchases
    # land there; other places hold a set amount. The old one-sector-per-food rows
    # become main places.
    """
    CREATE TABLE fridge_places (
        id          INTEGER PRIMARY KEY,
        food_id     INTEGER NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
        sector_id   INTEGER NOT NULL REFERENCES fridge_sectors (id) ON DELETE CASCADE,
        quantity    REAL    CHECK (quantity > 0),   -- in the food's unit; NULL = the rest
        UNIQUE (food_id, sector_id)
    );
    CREATE UNIQUE INDEX fridge_places_main ON fridge_places (food_id) WHERE quantity IS NULL;
    CREATE INDEX fridge_places_sector ON fridge_places (sector_id);
    INSERT INTO fridge_places (food_id, sector_id, quantity)
    SELECT food_id, sector_id, NULL FROM fridge_foods;
    DROP TABLE fridge_foods;
    """,
    # 16: entries logged from a meal in the Meals tab remember it, so the Day tab can
    # link back to it. Deleting the meal leaves them pointing at their food only.
    """
    ALTER TABLE food_entries ADD COLUMN saved_meal_id INTEGER
        REFERENCES saved_meals (id) ON DELETE SET NULL;
    """,
    # 17: a cart can be a gift: nothing in it was paid for, so it has no prices,
    # discount or delivery fee, and costs nothing.
    """
    ALTER TABLE carts ADD COLUMN gift INTEGER NOT NULL DEFAULT 0 CHECK (gift IN (0, 1));
    """,
    # 18: alcoholic drinks are entered by their alcohol content (% by volume).
    """
    ALTER TABLE foods ADD COLUMN abv_pct REAL CHECK (abv_pct BETWEEN 0 AND 100);
    """,
    # 19: a third way food leaves the stock: eaten by someone else ('others'). Like
    # 'expired' it has no food entry, so it never counts toward the user's macros.
    """
    CREATE TABLE stock_uses_new (
        id          INTEGER PRIMARY KEY,
        lot_id      INTEGER NOT NULL REFERENCES stock_lots (id) ON DELETE CASCADE,
        kind        TEXT    NOT NULL CHECK (kind IN ('eaten', 'expired', 'others')),
        entry_id    INTEGER REFERENCES food_entries (id) ON DELETE CASCADE,
        day         TEXT    NOT NULL,               -- YYYY-MM-DD
        quantity    REAL    NOT NULL CHECK (quantity > 0),
        created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
        CHECK ((kind = 'eaten') = (entry_id IS NOT NULL))
    );
    INSERT INTO stock_uses_new SELECT id, lot_id, kind, entry_id, day, quantity, created_at
    FROM stock_uses;
    DROP TABLE stock_uses;
    ALTER TABLE stock_uses_new RENAME TO stock_uses;
    CREATE INDEX stock_uses_lot ON stock_uses (lot_id);
    CREATE INDEX stock_uses_entry ON stock_uses (entry_id);
    """,
    # 20: meta foods: a kind of food with no brand ("mozzarella cheese"), with typical
    # values. A catalog food can be one of a meta food (meta_id); a meal can list
    # a meta food, and logging the meal asks which of its foods was used.
    """
    ALTER TABLE foods ADD COLUMN is_meta INTEGER NOT NULL DEFAULT 0 CHECK (is_meta IN (0, 1));
    ALTER TABLE foods ADD COLUMN meta_id INTEGER REFERENCES foods (id) ON DELETE SET NULL;
    CREATE INDEX foods_meta ON foods (meta_id);
    """,
    # 21: a meal can be usual for several meals (or none): a JSON list of meal
    # names replaces the single default_meal.
    """
    ALTER TABLE saved_meals ADD COLUMN default_meals TEXT NOT NULL DEFAULT '[]';
    UPDATE saved_meals SET default_meals = json_array(default_meal) WHERE default_meal != '';
    ALTER TABLE saved_meals DROP COLUMN default_meal;
    """,
    # 22: favorite foods and meals, listed first wherever they're listed.
    """
    ALTER TABLE foods ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1));
    ALTER TABLE saved_meals ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0
        CHECK (favorite IN (0, 1));
    """,
    # 23: food eaten out (at a restaurant, at a friend's) is logged like any other, but
    # never taken from Groceries: it didn't come from home.
    """
    ALTER TABLE food_entries ADD COLUMN eaten_out INTEGER NOT NULL DEFAULT 0
        CHECK (eaten_out IN (0, 1));
    """,
    # 24: reminders to eat a food or a meal, daily, weekly (every so many weeks) or
    # monthly. Logging it on a day it's due ticks it off for that day.
    """
    CREATE TABLE reminders (
        id            INTEGER PRIMARY KEY,
        food_id       INTEGER REFERENCES foods (id) ON DELETE CASCADE,
        saved_meal_id INTEGER REFERENCES saved_meals (id) ON DELETE CASCADE,
        repeat        TEXT    NOT NULL CHECK (repeat IN ('daily', 'weekly', 'monthly')),
        every         INTEGER NOT NULL DEFAULT 1 CHECK (every >= 1),  -- weeks, if weekly
        weekday       INTEGER CHECK (weekday BETWEEN 0 AND 6),        -- 0 = Monday
        month_day     INTEGER CHECK (month_day BETWEEN 1 AND 31),     -- else the last day
        start_day     TEXT    NOT NULL,                               -- YYYY-MM-DD
        note          TEXT    NOT NULL DEFAULT '',
        created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
        CHECK ((food_id IS NULL) != (saved_meal_id IS NULL))
    );
    CREATE INDEX reminders_food ON reminders (food_id);
    CREATE INDEX reminders_saved_meal ON reminders (saved_meal_id);
    """,
    # 25: vitamin B12 (µg per basis_qty of the food), NULL until it's entered.
    """
    ALTER TABLE foods ADD COLUMN b12_ug REAL CHECK (b12_ug >= 0);
    """,
    # 26: each time a meal is logged, its entries are grouped under one meal log,
    # so the Day tab shows (and deletes) the meal as a whole. The log keeps the meal's
    # name as it was, so it outlives the meal being renamed or deleted. Deleting
    # the log deletes its entries. Entries already logged from a meal are grouped by
    # day, meal and the meal they came from.
    """
    CREATE TABLE meal_logs (
        id            INTEGER PRIMARY KEY,
        day           TEXT    NOT NULL,         -- YYYY-MM-DD
        meal          TEXT    NOT NULL,
        saved_meal_id INTEGER REFERENCES saved_meals (id) ON DELETE SET NULL,
        name          TEXT    NOT NULL,
        created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX meal_logs_day ON meal_logs (day);
    ALTER TABLE food_entries ADD COLUMN meal_log_id INTEGER
        REFERENCES meal_logs (id) ON DELETE CASCADE;
    CREATE INDEX food_entries_meal_log ON food_entries (meal_log_id);
    INSERT INTO meal_logs (day, meal, saved_meal_id, name, created_at)
    SELECT e.day, e.meal, e.saved_meal_id, sm.name, MIN(e.created_at)
      FROM food_entries e JOIN saved_meals sm ON sm.id = e.saved_meal_id
     GROUP BY e.day, e.meal, e.saved_meal_id;
    UPDATE food_entries SET meal_log_id = (
        SELECT l.id FROM meal_logs l WHERE l.day = food_entries.day
           AND l.meal = food_entries.meal AND l.saved_meal_id = food_entries.saved_meal_id)
     WHERE saved_meal_id IS NOT NULL;
    """,
    # 27: no more main places: every place holds a set amount, so food bought lands in no
    # sector until it's put away. A main place keeps what it held (the stock not set
    # aside elsewhere); an emptied one, only remembered for the next purchase, goes.
    # Entries remember which sectors they ate from (entry_places), so deleting one, or
    # eating less, puts the food back there; older entries give it back to no sector.
    """
    CREATE TABLE fridge_places_new (
        id          INTEGER PRIMARY KEY,
        food_id     INTEGER NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
        sector_id   INTEGER NOT NULL REFERENCES fridge_sectors (id) ON DELETE CASCADE,
        quantity    REAL    NOT NULL CHECK (quantity > 0),   -- in the food's unit
        UNIQUE (food_id, sector_id)
    );
    INSERT INTO fridge_places_new (id, food_id, sector_id, quantity)
    SELECT id, food_id, sector_id, q FROM (
        SELECT p.id, p.food_id, p.sector_id, COALESCE(p.quantity, MAX(0,
                   COALESCE((SELECT SUM(MAX(l.quantity - COALESCE(
                       (SELECT SUM(u.quantity) FROM stock_uses u WHERE u.lot_id = l.id), 0), 0))
                    FROM stock_lots l WHERE l.food_id = p.food_id), 0)
                 - COALESCE((SELECT SUM(o.quantity) FROM fridge_places o
                    WHERE o.food_id = p.food_id AND o.quantity IS NOT NULL), 0))) AS q
        FROM fridge_places p
    ) WHERE q > 1e-6;
    DROP TABLE fridge_places;
    ALTER TABLE fridge_places_new RENAME TO fridge_places;
    CREATE INDEX fridge_places_sector ON fridge_places (sector_id);

    CREATE TABLE entry_places (
        id          INTEGER PRIMARY KEY,
        entry_id    INTEGER NOT NULL REFERENCES food_entries (id) ON DELETE CASCADE,
        food_id     INTEGER NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
        sector_id   INTEGER NOT NULL REFERENCES fridge_sectors (id) ON DELETE CASCADE,
        quantity    REAL    NOT NULL CHECK (quantity > 0)
    );
    CREATE INDEX entry_places_entry ON entry_places (entry_id);
    CREATE INDEX entry_places_food ON entry_places (food_id);
    """,
    # A food that is one of a meta food is in the meta food's group.
    """
    UPDATE foods SET food_group = (SELECT m.food_group FROM foods m WHERE m.id = foods.meta_id)
    WHERE meta_id IS NOT NULL
      AND food_group != (SELECT m.food_group FROM foods m WHERE m.id = foods.meta_id);
    """,
    # 29: the shopping list: foods to buy (a meta food too: any of its foods will do),
    # each once, with an optional note ("2 packs", "the big one"). Saving a cart with
    # one of them (or one of a meta food's foods) takes it off the list.
    """
    CREATE TABLE shopping_items (
        id          INTEGER PRIMARY KEY,
        food_id     INTEGER NOT NULL UNIQUE REFERENCES foods (id) ON DELETE CASCADE,
        note        TEXT    NOT NULL DEFAULT '',
        created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    """,
    # 30: the shopping list can hold things that aren't food too (dish soap, bags...),
    # by name only: like a cart's other items, they're never tracked. Saving a cart with
    # an other item of the same name takes it off the list.
    """
    CREATE TABLE shopping_items_new (
        id          INTEGER PRIMARY KEY,
        food_id     INTEGER UNIQUE REFERENCES foods (id) ON DELETE CASCADE,
        name        TEXT    NOT NULL DEFAULT '',      -- what to buy, when it isn't a food
        note        TEXT    NOT NULL DEFAULT '',
        created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
        CHECK ((food_id IS NULL) != (name = ''))
    );
    INSERT INTO shopping_items_new (id, food_id, note, created_at)
    SELECT id, food_id, note, created_at FROM shopping_items;
    DROP TABLE shopping_items;
    ALTER TABLE shopping_items_new RENAME TO shopping_items;
    """,
    # 31: vitamin D (µg) and caffeine (mg) per basis_qty of the food, like B12: NULL
    # until they're entered.
    """
    ALTER TABLE foods ADD COLUMN vit_d_ug REAL CHECK (vit_d_ug >= 0);
    ALTER TABLE foods ADD COLUMN caffeine_mg REAL CHECK (caffeine_mg >= 0);
    """,
    # 32: the Day tab's order, set by hand. Within a meal, the foods logged on their own
    # and the meals logged (meal logs) share one order; activities have their own.
    # Everything starts at 0, so what's already logged keeps its order: by when it was
    # logged (activities: by time of day).
    """
    ALTER TABLE food_entries ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE meal_logs ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE activities ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
    """,
    # 33: where a meal is eaten: 'home' (homemade: never eaten out), 'out' (always
    # eaten out) or 'both' (asked each time it's logged). Meals already saved could be
    # either, as before.
    """
    ALTER TABLE saved_meals ADD COLUMN place TEXT NOT NULL DEFAULT 'both'
        CHECK (place IN ('home', 'out', 'both'));
    """,
    # 34: vitamin B12, vitamin D and caffeine per log entry, from its food like the
    # macros (NULL while the food's value isn't known, and for quick adds), so History
    # can add them up; entries already logged get them from their food. Ailments (a
    # comma-separated list of keys, like the feelings) in the daily check-in.
    """
    ALTER TABLE food_entries ADD COLUMN b12_ug REAL;
    ALTER TABLE food_entries ADD COLUMN vit_d_ug REAL;
    ALTER TABLE food_entries ADD COLUMN caffeine_mg REAL;
    UPDATE food_entries SET
        b12_ug = (SELECT f.b12_ug * food_entries.quantity / f.basis_qty
                    FROM foods f WHERE f.id = food_entries.food_id),
        vit_d_ug = (SELECT f.vit_d_ug * food_entries.quantity / f.basis_qty
                      FROM foods f WHERE f.id = food_entries.food_id),
        caffeine_mg = (SELECT f.caffeine_mg * food_entries.quantity / f.basis_qty
                         FROM foods f WHERE f.id = food_entries.food_id)
     WHERE food_id IS NOT NULL AND quantity IS NOT NULL;
    ALTER TABLE day_metrics ADD COLUMN ailments TEXT NOT NULL DEFAULT '';
    """,
    # 35: an optional date of birth in the profile, for the age.
    """
    ALTER TABLE profile ADD COLUMN birth_date TEXT;   -- YYYY-MM-DD, NULL = not given
    """,
    # 36: stocked meals: a meal made on a day and kept in the stock for later, as so many
    # servings, with the amounts of its foods really used. A homemade one takes its foods
    # from Groceries (and the Fridge's sectors) when it's made ('cooked' uses, owned by its
    # items like 'eaten' ones are by entries); one that isn't homemade takes nothing. It
    # sits in one Fridge sector, or none. Eating some of it logs its share of each food
    # under a meal log (with the servings eaten), and those entries never take from
    # Groceries: the meal already did. stock_uses and entry_places are rebuilt for that.
    """
    CREATE TABLE stocked_meals (
        id            INTEGER PRIMARY KEY,
        saved_meal_id INTEGER REFERENCES saved_meals (id) ON DELETE SET NULL,
        name          TEXT    NOT NULL,
        made_on       TEXT    NOT NULL,                 -- YYYY-MM-DD
        servings      REAL    NOT NULL CHECK (servings > 0),
        homemade      INTEGER NOT NULL DEFAULT 1 CHECK (homemade IN (0, 1)),
        expires_on    TEXT,                             -- YYYY-MM-DD, NULL = no date
        sector_id     INTEGER REFERENCES fridge_sectors (id) ON DELETE SET NULL,
        thrown_out    REAL    NOT NULL DEFAULT 0 CHECK (thrown_out >= 0),   -- servings
        thrown_on     TEXT,                             -- YYYY-MM-DD
        created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
        updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE stocked_meal_items (
        id              INTEGER PRIMARY KEY,
        stocked_meal_id INTEGER NOT NULL REFERENCES stocked_meals (id) ON DELETE CASCADE,
        food_id         INTEGER NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
        quantity        REAL    NOT NULL CHECK (quantity > 0),   -- in all its servings
        position        INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX stocked_meal_items_meal ON stocked_meal_items (stocked_meal_id, position);
    CREATE INDEX stocked_meal_items_food ON stocked_meal_items (food_id);

    ALTER TABLE meal_logs ADD COLUMN stocked_meal_id INTEGER
        REFERENCES stocked_meals (id) ON DELETE SET NULL;
    ALTER TABLE meal_logs ADD COLUMN servings REAL CHECK (servings > 0);  -- of the stocked meal
    CREATE INDEX meal_logs_stocked ON meal_logs (stocked_meal_id);
    ALTER TABLE food_entries ADD COLUMN from_stocked_meal INTEGER NOT NULL DEFAULT 0
        CHECK (from_stocked_meal IN (0, 1));

    CREATE TABLE stock_uses_new (
        id              INTEGER PRIMARY KEY,
        lot_id          INTEGER NOT NULL REFERENCES stock_lots (id) ON DELETE CASCADE,
        kind            TEXT    NOT NULL CHECK (kind IN ('eaten', 'expired', 'others', 'cooked')),
        entry_id        INTEGER REFERENCES food_entries (id) ON DELETE CASCADE,
        stocked_item_id INTEGER REFERENCES stocked_meal_items (id) ON DELETE CASCADE,
        day             TEXT    NOT NULL,               -- YYYY-MM-DD
        quantity        REAL    NOT NULL CHECK (quantity > 0),
        created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
        CHECK ((kind = 'eaten') = (entry_id IS NOT NULL)),
        CHECK ((kind = 'cooked') = (stocked_item_id IS NOT NULL))
    );
    INSERT INTO stock_uses_new (id, lot_id, kind, entry_id, day, quantity, created_at)
    SELECT id, lot_id, kind, entry_id, day, quantity, created_at FROM stock_uses;
    DROP TABLE stock_uses;
    ALTER TABLE stock_uses_new RENAME TO stock_uses;
    CREATE INDEX stock_uses_lot ON stock_uses (lot_id);
    CREATE INDEX stock_uses_entry ON stock_uses (entry_id);
    CREATE INDEX stock_uses_stocked_item ON stock_uses (stocked_item_id);

    CREATE TABLE entry_places_new (
        id              INTEGER PRIMARY KEY,
        entry_id        INTEGER REFERENCES food_entries (id) ON DELETE CASCADE,
        stocked_item_id INTEGER REFERENCES stocked_meal_items (id) ON DELETE CASCADE,
        food_id         INTEGER NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
        sector_id       INTEGER NOT NULL REFERENCES fridge_sectors (id) ON DELETE CASCADE,
        quantity        REAL    NOT NULL CHECK (quantity > 0),
        CHECK ((entry_id IS NULL) != (stocked_item_id IS NULL))
    );
    INSERT INTO entry_places_new (id, entry_id, food_id, sector_id, quantity)
    SELECT id, entry_id, food_id, sector_id, quantity FROM entry_places;
    DROP TABLE entry_places;
    ALTER TABLE entry_places_new RENAME TO entry_places;
    CREATE INDEX entry_places_entry ON entry_places (entry_id);
    CREATE INDEX entry_places_stocked_item ON entry_places (stocked_item_id);
    CREATE INDEX entry_places_food ON entry_places (food_id);
    """,
    # Everything that looks up a food's log entries (how often it was logged, editing or
    # deleting a food, where it's used) read the whole log without this.
    """
    CREATE INDEX food_entries_food ON food_entries (food_id, day);
    """,
    # 38: days left out of the statistics (History's averages and counts, latest weight
    # and body fat): an odd day (ill, travelling, a feast) whose food still counts as
    # eaten, and as taken from the stock.
    """
    CREATE TABLE excluded_days (
        day        TEXT PRIMARY KEY,                    -- YYYY-MM-DD
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    """,
    # 39: a rock concert in Buenos Aires, in the pit, logged as the whole outing from
    # joining the queue to the last song. Its MET is the time-weighted average of a
    # typical night (Compendium-style values):
    #   queueing outside, standing / sitting on the pavement  150 min × 1.8
    #   inside, waiting by the barrier for the opener          60 min × 2.3
    #   opening band, jumping and pushing                      45 min × 5.0
    #   changeover, standing packed in                         30 min × 2.3
    #   main band, pogo / mosh in the pit                     120 min × 6.5
    # = 1482 MET-min over 405 min (6¾ h) ≈ 3.7 MET. Steps: about 30 a minute on
    # average (jumping in the pit counts on a phone or watch; queueing hardly does).
    """
    INSERT OR IGNORE INTO activity_types (name, category, met, distance, emoji, steps_per_min)
    VALUES ('Concert going (Arg)', 'Other', 3.7, 0, '🤘', 30);
    """,
    # 40: how long a food usually lasts from the day it's bought (3 weeks, 6 months...),
    # to expect an expiry date for what was bought without one; both columns or neither.
    # And the expiry warnings ignored in the Day tab: an item of a cart stays out of that
    # kind of warning for that day only.
    """
    ALTER TABLE foods ADD COLUMN shelf_life_qty INTEGER CHECK (shelf_life_qty > 0);
    ALTER TABLE foods ADD COLUMN shelf_life_unit TEXT
        CHECK (shelf_life_unit IN ('days', 'weeks', 'months', 'years'));
    CREATE TABLE ignored_expiries (
        lot_id  INTEGER NOT NULL REFERENCES stock_lots (id) ON DELETE CASCADE,
        kind    TEXT    NOT NULL CHECK (kind IN ('known', 'expected')),
        day     TEXT    NOT NULL,                       -- YYYY-MM-DD
        PRIMARY KEY (lot_id, kind)
    );
    """,
    # 41: sodium (mg) per basis_qty of the food, like caffeine: NULL until it's entered,
    # and per log entry, from its food (entries already logged get it from their food).
    # Its target is a most-per-day: 2000 mg, the WHO's limit for adults (5 g of salt),
    # whatever the weight or age; one already set keeps its value.
    """
    ALTER TABLE foods ADD COLUMN sodium_mg REAL CHECK (sodium_mg >= 0);
    ALTER TABLE food_entries ADD COLUMN sodium_mg REAL;
    UPDATE food_entries SET
        sodium_mg = (SELECT f.sodium_mg * food_entries.quantity / f.basis_qty
                       FROM foods f WHERE f.id = food_entries.food_id)
     WHERE food_id IS NOT NULL AND quantity IS NOT NULL;
    INSERT INTO target_periods (key, start_day, value)
    SELECT 'sodium_mg', NULL, 2000
     WHERE NOT EXISTS (SELECT 1 FROM target_periods WHERE key = 'sodium_mg');
    """,
    # 42: a night at a club (boliche) in Argentina, logged from walking in (~2 am) to
    # walking out (~6:30 am): the queue outside isn't part of it. Someone who dances most
    # of the night and walks around a fair bit. Its MET is the time-weighted average of
    # a typical night (Compendium-style values):
    #   dancing hard on the floor (reggaeton, cumbia, electronic)  120 min × 7.0
    #   dancing lighter, moving with the crowd                      60 min × 4.5
    #   walking around: bar, toilets, between rooms, stairs         40 min × 3.0
    #   standing at the bar, talking, queueing for drinks           50 min × 1.8
    # = 1320 MET-min over 270 min (4½ h) ≈ 4.9 MET. Steps: about 55 a minute on average
    # (~80 dancing hard or walking, ~40 dancing lighter, hardly any standing), which
    # makes the 15,000 or so a phone or watch counts on such a night.
    """
    INSERT OR IGNORE INTO activity_types (name, category, met, distance, emoji, steps_per_min)
    VALUES ('Going to the Club', 'Other', 4.9, 0, '🪩', 55);
    """,
]

# Shown for an exercise type without an emoji of its own.
CATEGORY_EMOJI: dict[str, str] = {
    "Cardio": "🏃",
    "Gym & strength": "🏋️",
    "Mind & body": "🧘",
    "Classes & combat": "🥊",
    "Sports": "🏅",
    "Outdoors & water": "🏞️",
    "Everyday": "🏡",
    "Other": "✨",
}
DEFAULT_CATEGORY_EMOJI = "💪"


def category_emoji(category: str) -> str:
    return CATEGORY_EMOJI.get(category, DEFAULT_CATEGORY_EMOJI)


def checkpoint(path: Path) -> None:
    """Fold the WAL into the main file, so the database is one self-contained file."""
    conn = connect(path)
    try:
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    finally:
        conn.close()


def backup(path: Path, dest: Path) -> None:
    """A copy of the database at ``path`` in ``dest``, one self-contained file. SQLite's
    backup API takes a consistent copy even while the app is writing."""
    src = connect(path)
    try:
        dst = sqlite3.connect(dest)
        try:
            src.backup(dst)
            dst.execute("PRAGMA journal_mode = DELETE")  # no -wal file next to the copy
        finally:
            dst.close()
    finally:
        src.close()


BACKUPS_KEPT = 14


def daily_backup(path: Path, folder: Path, day: dt.date, keep: int = BACKUPS_KEPT) -> Path:
    """Today's copy of the database in ``folder`` (``pamela-YYYY-MM-DD.sqlite3``, replaced
    by a later one of the same day), keeping the ``keep`` latest days. Written next to its
    final name first, so a copy cut short never replaces a good one."""
    folder.mkdir(parents=True, exist_ok=True)
    final = folder / f"pamela-{day.isoformat()}.sqlite3"
    partial = final.with_suffix(".partial")
    backup(path, partial)
    partial.replace(final)
    for old in sorted(folder.glob("pamela-????-??-??.sqlite3"))[:-keep]:
        old.unlink()
    return final


def _dict_row(cursor: sqlite3.Cursor, row: tuple) -> dict:
    return {col[0]: value for col, value in zip(cursor.description, row, strict=True)}


def fold(text: str | None) -> str | None:
    """Text for searching: lowercase and without accents, so "mani" finds "Maní"."""
    if text is None:
        return None
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(c for c in decomposed if not unicodedata.combining(c)).casefold()


def connect(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    # check_same_thread=False: FastAPI may open the connection in one worker
    # thread and use it in another; each request still gets its own connection.
    conn = sqlite3.connect(path, check_same_thread=False)
    conn.row_factory = _dict_row
    conn.create_function("fold", 1, fold, deterministic=True)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


def migrate(path: Path) -> int:
    """Bring the database at ``path`` up to date. Returns the schema version."""
    conn = connect(path)
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        # Off, so a migration can rebuild a table: dropping the old one must not
        # cascade to the rows that point at it. Checked before each commit instead.
        conn.execute("PRAGMA foreign_keys = OFF")
        version = conn.execute("PRAGMA user_version").fetchone()["user_version"]
        for i, script in enumerate(MIGRATIONS[version:], start=version + 1):
            # executescript commits any pending transaction first; wrap each
            # migration in its own transaction so a failure leaves no half-state.
            conn.executescript(f"BEGIN;\n{script}\nPRAGMA user_version = {i};")
            if broken := conn.execute("PRAGMA foreign_key_check").fetchall():
                conn.rollback()
                raise RuntimeError(f"migration {i} broke foreign keys: {broken[:5]}")
            conn.commit()
        return conn.execute("PRAGMA user_version").fetchone()["user_version"]
    finally:
        conn.close()


CONFIG_ACTIVITY_TYPES_IMPORTED = "config_activity_types_imported"


def import_config_activity_types(conn: sqlite3.Connection, types: Iterable) -> bool:
    """One-time move of ``[[activity_types]]`` from info/config.toml into the database.

    Types already in the database (matched by name, ignoring case) take the config's
    MET and distance, since those were the user's own values; new ones are added under
    "Custom". Returns False when the import had already happened."""
    done = conn.execute(
        "SELECT 1 FROM meta WHERE key = ?", (CONFIG_ACTIVITY_TYPES_IMPORTED,)
    ).fetchone()
    if done:
        return False
    for t in types:
        cur = conn.execute(
            "UPDATE activity_types SET met = ?, distance = ? WHERE name = ?",
            (t.met, int(t.distance), t.name),
        )
        if cur.rowcount == 0:
            conn.execute(
                "INSERT INTO activity_types (name, category, met, distance) VALUES (?, ?, ?, ?)",
                (t.name, "Custom", t.met, int(t.distance)),
            )
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?, datetime('now'))",
        (CONFIG_ACTIVITY_TYPES_IMPORTED,),
    )
    return True


CONFIG_TARGETS_IMPORTED = "config_targets_imported"


def import_config_targets(conn: sqlite3.Connection, targets: Mapping[str, float]) -> bool:
    """One-time move of ``[targets]`` from info/config.toml into the database, as a
    single value for all history. Values become positive integers within ``maxima``.
    Returns False when the import had already happened."""
    from .schemas import TARGETS

    if conn.execute("SELECT 1 FROM meta WHERE key = ?", (CONFIG_TARGETS_IMPORTED,)).fetchone():
        return False
    for key, (_label, _unit, top) in TARGETS.items():
        if key not in targets:
            continue  # added after the move: never in the config file
        value = max(1, round(targets[key]))
        if top is not None:
            value = min(value, top)
        conn.execute("DELETE FROM target_periods WHERE key = ?", (key,))
        conn.execute(
            "INSERT INTO target_periods (key, start_day, value) VALUES (?, NULL, ?)", (key, value)
        )
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?, datetime('now'))", (CONFIG_TARGETS_IMPORTED,)
    )
    return True


MICRO_TARGETS_SET = "micro_targets_set"


def set_micro_targets(conn: sqlite3.Connection, weight_kg: float) -> bool:
    """One-time starting values for the vitamin B12, vitamin D and caffeine targets
    (sodium's is a fixed 2000 mg, set by migration 41),
    for the user's body weight and age, if their date of birth is in the profile (see
    ``tracking.micro_targets``), as a single value for all history. A target that
    already has a value keeps it. Returns False when this had already happened."""
    import datetime as dt

    from .tracking import age_on, micro_targets

    if conn.execute("SELECT 1 FROM meta WHERE key = ?", (MICRO_TARGETS_SET,)).fetchone():
        return False
    born = conn.execute("SELECT birth_date FROM profile WHERE id = 1").fetchone()["birth_date"]
    age = age_on(dt.date.fromisoformat(born), dt.date.today()) if born else None
    for key, value in micro_targets(weight_kg, age).items():
        conn.execute(
            "INSERT INTO target_periods (key, start_day, value) SELECT ?, NULL, ? "
            "WHERE NOT EXISTS (SELECT 1 FROM target_periods WHERE key = ?)",
            (key, value, key),
        )
    conn.execute("INSERT INTO meta (key, value) VALUES (?, datetime('now'))", (MICRO_TARGETS_SET,))
    return True


@contextmanager
def session(path: Path) -> Iterator[sqlite3.Connection]:
    """A connection in one transaction, committed on success and rolled back on error.

    The transaction starts right away and holds the write lock (BEGIN IMMEDIATE), so
    sessions run one after another: what one reads (the stock left, say) can't change
    before it writes, and two requests at once can't both take the same stock. Readers
    outside a session aren't blocked (WAL). Keep sessions short: a slow one makes the
    others wait (up to the busy timeout)."""
    conn = connect(path)
    conn.isolation_level = None  # transactions by hand, not opened before each write
    try:
        conn.execute("BEGIN IMMEDIATE")
        yield conn
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()
