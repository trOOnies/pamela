"""Pure calculation helpers (no I/O)."""

from __future__ import annotations

import calendar
import datetime as dt
from collections.abc import Mapping

from .schemas import MACRO_FIELDS, MICRO_FIELDS


def expected_expiry(bought_on: dt.date, qty: int, unit: str) -> dt.date:
    """The day a food bought on ``bought_on`` should expire, if it lasts ``qty`` days,
    weeks, months or years. Calendar months: one from January 31st is the end of February."""
    if unit in ("days", "weeks"):
        return bought_on + dt.timedelta(days=qty * (7 if unit == "weeks" else 1))
    months = bought_on.year * 12 + bought_on.month - 1 + qty * (12 if unit == "years" else 1)
    year, month = months // 12, months % 12 + 1
    return dt.date(year, month, min(bought_on.day, calendar.monthrange(year, month)[1]))


def is_expiring(bought_on: dt.date, expires_on: dt.date, today: dt.date) -> bool:
    """Whether it's close to its expiry date, or past it: in the last third of the time
    between buying it and that date when that's under two weeks, else in the last quarter."""
    period = (expires_on - bought_on).days
    return (expires_on - today).days * (3 if period < 14 else 4) <= period


def scale_macros(food: Mapping[str, float | None], quantity: float) -> dict[str, float]:
    """Macros for ``quantity`` of a food whose values are given per ``basis_qty``.
    A value not entered yet (None, e.g. a food's unknown kcal) counts as 0."""
    factor = quantity / food["basis_qty"]
    return {k: (food[k] or 0) * factor for k in MACRO_FIELDS}


def scale_micros(food: Mapping[str, float | None], quantity: float) -> dict[str, float | None]:
    """The optional values (B12, vitamin D, caffeine, sodium) for ``quantity`` of a food; one
    not entered yet stays None (unknown), unlike the macros."""
    factor = quantity / food["basis_qty"]
    return {k: None if food[k] is None else food[k] * factor for k in MICRO_FIELDS}


# Caffeine: up to 400 mg a day is considered safe for healthy adults (EFSA, FDA), which
# EFSA puts at about 5.7 mg per kg of body weight: lighter people get less.
CAFFEINE_MAX_MG = 400
CAFFEINE_MG_PER_KG = 5.7


def age_on(birth: dt.date, day: dt.date) -> int:
    """Age in whole years on ``day``."""
    return day.year - birth.year - ((day.month, day.day) < (birth.month, birth.day))


def micro_targets(weight_kg: float, age: int | None = None) -> dict[str, int]:
    """Starting targets for the optional values, for an adult of ``weight_kg``:
    vitamin B12 4 µg (EFSA's adequate intake for adults), vitamin D 15 µg (600 IU,
    the adult RDA and EFSA's adequate intake; 20 µg over 70; neither depends on
    gender) and caffeine as a most-per-day. ``age`` None: not known, taken as under 70."""
    return {
        "b12_ug": 4,
        "vit_d_ug": 20 if age is not None and age > 70 else 15,
        "caffeine_mg": min(CAFFEINE_MAX_MG, round(CAFFEINE_MG_PER_KG * weight_kg)),
    }


def target_on(periods: list[tuple[str | None, int]], day: str) -> int | None:
    """The value in force on ``day`` (ISO date), given ``(start_day, value)`` pairs
    sorted by start day with the open-ended first period (start ``None``) first."""
    value = None
    for start, v in periods:
        if start is None or start <= day:
            value = v
        else:
            break
    return value


def estimate_kcal(met: float, weight_kg: float, duration_min: float) -> float:
    """Calories burned: MET x body weight (kg) x hours."""
    return met * weight_kg * duration_min / 60


# Steps outside logged activities count as easy walking: about 100 steps a minute
# (the usual threshold for "moderate" walking) at 3.5 MET (walking ~4.5-5 km/h, as
# in the Compendium of Physical Activities).
STEP_CADENCE = 100
STEP_MET = 3.5


def steps_burn(
    steps: int | None, covered: float, weight_kg: float
) -> dict[str, float]:
    """What a day's steps add to its activities. ``covered`` is how many of them the
    day's logged on-foot activities already account for (minutes x steps per minute):
    only the rest counts, so a logged walk isn't counted twice."""
    extra = max((steps or 0) - covered, 0)
    minutes = extra / STEP_CADENCE
    # The day's step count: a step counter counts a logged walk's steps too, so it's
    # the larger of the two; the activities' when they're more (or nothing's logged).
    estimated = round(covered) > (steps or 0)
    return {
        "total": round(covered) if estimated else steps,
        "estimated": estimated,
        "steps": extra,
        "min": minutes,
        "kcal": estimate_kcal(STEP_MET, weight_kg, minutes),
    }
