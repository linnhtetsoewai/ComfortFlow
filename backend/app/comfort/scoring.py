from __future__ import annotations

from collections.abc import Iterable

from app.models.comfort import ComfortClass


def clamp(value: float, minimum: float = 0.0, maximum: float = 1.0) -> float:
    return max(minimum, min(maximum, value))


def comfort_flow_index(
    *,
    utci_score: float,
    wind_comfort: float,
    shade: float,
    irradiance: float,
    svf: float,
    penalties: Iterable[str] = (),
) -> float:
    base = (
        0.45 * utci_score
        + 0.20 * wind_comfort
        + 0.15 * shade
        + 0.10 * (1.0 - irradiance)
        + 0.10 * (1.0 - svf)
    )
    penalty_map = {
        "high_irradiance": 0.08,
        "low_shade": 0.05,
        "shade_not_cooling": 0.04,
        "high_wind_exposure": 0.12,
        "heat_storage": 0.09,
    }
    penalty = sum(penalty_map.get(item, 0.03) for item in penalties)
    return round(clamp(base - penalty), 2)


def classify_comfort(index: float, *, utci: float, shade: float, wind_comfort: float, irradiance: float) -> ComfortClass:
    if index >= 0.8 and shade >= 0.7 and utci <= 30:
        return ComfortClass.cool_oasis
    if index >= 0.72 and wind_comfort >= 0.75 and irradiance <= 0.35:
        return ComfortClass.wind_relief_zone
    if index >= 0.6:
        return ComfortClass.comfortable
    if wind_comfort <= 0.3 and irradiance >= 0.55:
        return ComfortClass.wind_discomfort_zone
    if shade < 0.3 and irradiance > 0.7 and utci >= 33:
        return ComfortClass.heat_trap
    if shade < 0.4 and irradiance > 0.6:
        return ComfortClass.false_shade
    return ComfortClass.thermal_fatigue_zone

