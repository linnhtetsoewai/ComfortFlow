"""Smoke tests for the live-analysis grid -> geometry alignment.

These guard the two bugs fixed for the Rhino/GH import heatmap overlay:

1. The backend preserves the SDK grid orientation (row 0 = south); the frontend
   must NOT vertically flip it (that re-introduced an N-S mirror).
2. The OUTPUT footprint reported in the result equals the INPUT analysis-polygon
   footprint, as a rectangle in model-local metres (not a square).

No Infrared API key required: the SDK call is replaced with a fake result.
"""
from __future__ import annotations

from math import cos, radians

import numpy as np
import pytest

from app.config import Settings
from app.infrared_client import InfraredClient


LAT, LON = 1.3602, 103.9899  # Changi-ish; cos(lat) ~ 0.9997 (no 0.2 clamp)
# Rectangular model footprint: 300 m east-west x 180 m north-south.
BOUNDS = {"min": [-150.0, -90.0, 0.0], "max": [150.0, 90.0, 20.0]}
ANCHOR = [0.0, 0.0, 0.0]


class _FakeAreaResult:
    """Minimal stand-in for the SDK AreaResult."""

    # 2 rows (north-south) x 3 cols (east-west); row 0 = south by SDK convention.
    merged_grid = np.array([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]])
    analysis_type = "thermal-comfort-index"
    min_legend = None
    max_legend = None
    total_jobs = 1
    succeeded_jobs = 1
    failed_jobs = 0
    skipped_jobs = 0
    merge_strategy = "default"


@pytest.fixture()
def client() -> InfraredClient:
    return InfraredClient(Settings())


def _polygon_to_model_bbox(ring: list[list[float]]) -> dict[str, float]:
    """Invert _offset_to_geo to recover model-local metres from the lon/lat ring."""
    denom_lon = 111_320.0 * max(cos(radians(LAT)), 0.2)
    easts = [(p[0] - LON) * denom_lon for p in ring]
    norths = [(p[1] - LAT) * 111_320.0 for p in ring]
    return {"min_e": min(easts), "max_e": max(easts), "min_n": min(norths), "max_n": max(norths)}


def test_input_polygon_matches_model_footprint(client: InfraredClient) -> None:
    """The analysis polygon (INPUT bbox) is exactly the model footprint rectangle."""
    polygon = client._scene_footprint_polygon(LAT, LON, {}, BOUNDS, ANCHOR, 200.0)
    bbox = _polygon_to_model_bbox(polygon["coordinates"][0])
    assert bbox["min_e"] == pytest.approx(BOUNDS["min"][0], abs=1.0)
    assert bbox["max_e"] == pytest.approx(BOUNDS["max"][0], abs=1.0)
    assert bbox["min_n"] == pytest.approx(BOUNDS["min"][1], abs=1.0)
    assert bbox["max_n"] == pytest.approx(BOUNDS["max"][1], abs=1.0)


def test_output_footprint_equals_input_and_is_rectangular(client: InfraredClient) -> None:
    """The result echoes the SAME rectangle (OUTPUT bbox == INPUT bbox), not a square."""
    polygon = client._scene_footprint_polygon(LAT, LON, {}, BOUNDS, ANCHOR, 200.0)
    footprint_model = {"min": BOUNDS["min"], "max": BOUNDS["max"], "center": ANCHOR}

    payload = client._result_payload(
        _FakeAreaResult(),
        polygon,
        "degC",
        scene_radius_m=200.0,
        footprint_model=footprint_model,
    )

    assert payload["footprint_model"] == footprint_model
    assert payload["grid_cols"] == 3 and payload["grid_rows"] == 2
    # Rectangular spans, NOT a single square side.
    assert payload["grid_width_m"] == pytest.approx(300.0)
    assert payload["grid_height_m"] == pytest.approx(180.0)
    assert payload["grid_width_m"] != payload["grid_height_m"]
    # Cell size differs per axis -> proves the square assumption is gone.
    assert payload["cell_size_x_m"] == pytest.approx(100.0)
    assert payload["cell_size_y_m"] == pytest.approx(90.0)


def test_grid_orientation_not_flipped(client: InfraredClient) -> None:
    """Backend keeps SDK row 0 = south first; the frontend relies on this (no flip)."""
    payload = client._result_payload(
        _FakeAreaResult(),
        client._scene_footprint_polygon(LAT, LON, {}, BOUNDS, ANCHOR, 200.0),
        "degC",
        scene_radius_m=200.0,
        footprint_model={"min": BOUNDS["min"], "max": BOUNDS["max"], "center": ANCHOR},
    )
    assert payload["grid"][0] == [1.0, 2.0, 3.0]  # south row stays first
    assert payload["grid"][-1] == [4.0, 5.0, 6.0]  # north row stays last
