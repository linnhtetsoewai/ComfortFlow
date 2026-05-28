from __future__ import annotations

from dataclasses import dataclass
from math import cos, radians
from pathlib import Path
from typing import Any

import json

from app.config import Settings
from app.models.comfort import LiveAnalysisRequest, TimePeriodInput


@dataclass
class InfraredAnalysisResult:
    analysis_name: str
    source: str
    payload: dict[str, Any]


class InfraredClient:
    """
    Adapter around the real Infrared SDK.

    The MVP remains mock-first for the dashboard, but this adapter can run
    live analyses when INFRARED_API_KEY is available. That keeps the app
    presentable offline while preserving a production path to real outputs.
    """

    def __init__(self, settings: Settings):
        self.settings = settings
        self._sdk_client = None
        self._mock_data = self._load_mock_data(Path(settings.resolved_mock_data_path))

    def _load_mock_data(self, path: Path) -> dict[str, Any]:
        return json.loads(path.read_text(encoding="utf-8"))

    def _mock_response(self, analysis_name: str) -> InfraredAnalysisResult:
        feature_key = {
            "thermal_comfort_index": "comfort_samples",
            "wind_speed": "features",
            "pedestrian_wind_comfort": "comfort_samples",
            "direct_sun_hours": "comfort_samples",
            "solar_radiation": "comfort_samples",
            "sky_view_factors": "features",
        }.get(analysis_name, "comfort_samples")
        return InfraredAnalysisResult(
            analysis_name=analysis_name,
            source="mock-json",
            payload={
                "analysis_name": analysis_name,
                "feature_key": feature_key,
                "results": self._mock_data.get(feature_key, []),
            },
        )

    def _ensure_sdk(self) -> Any:
        if self._sdk_client is not None:
            return self._sdk_client
        if not self.settings.infrared_api_key:
            return None
        try:
            from infrared_sdk import InfraredClient as SDKInfraredClient
        except Exception:
            return None
        self._sdk_client = SDKInfraredClient(api_key=self.settings.infrared_api_key)
        return self._sdk_client

    def _square_polygon(self, latitude: float, longitude: float, side_m: float) -> dict[str, Any]:
        half = side_m / 2.0
        lat_delta = half / 111_320.0
        lon_delta = half / (111_320.0 * max(cos(radians(latitude)), 0.2))
        west = longitude - lon_delta
        east = longitude + lon_delta
        south = latitude - lat_delta
        north = latitude + lat_delta
        return {
            "type": "Polygon",
            "coordinates": [[
                [west, south],
                [east, south],
                [east, north],
                [west, north],
                [west, south],
            ]],
        }

    def _time_period(self, time_period: TimePeriodInput | None):
        from infrared_sdk.models import TimePeriod

        if time_period is None:
            return TimePeriod(
                start_month=6,
                start_day=1,
                start_hour=9,
                end_month=6,
                end_day=30,
                end_hour=17,
            )
        return TimePeriod(**time_period.model_dump())

    def _location(self, latitude: float, longitude: float):
        from infrared_sdk.models import Location

        return Location(latitude=latitude, longitude=longitude)

    def _weather_station_identifier(self, station: Any) -> str | None:
        if not isinstance(station, dict):
            return None
        for key in ("identifier", "uuid", "id"):
            value = station.get(key)
            if value:
                return str(value)
        return None

    def _serialize_grid(self, grid: Any) -> list[list[float | None]]:
        try:
            import numpy as np
        except Exception:
            np = None

        if np is not None and isinstance(grid, np.ndarray):
            values = grid.tolist()
        else:
            values = grid

        serialized: list[list[float | None]] = []
        for row in values:
            clean_row: list[float | None] = []
            for value in row:
                if value is None:
                    clean_row.append(None)
                    continue
                try:
                    numeric = float(value)
                except Exception:
                    clean_row.append(None)
                    continue
                clean_row.append(None if numeric != numeric else numeric)
            serialized.append(clean_row)
        return serialized

    def _grid_bounds(self, polygon: dict[str, Any], grid: Any) -> list[float]:
        coordinates = polygon["coordinates"][0]
        west = min(point[0] for point in coordinates)
        south = min(point[1] for point in coordinates)
        east = max(point[0] for point in coordinates)
        north = max(point[1] for point in coordinates)
        if hasattr(grid, "shape") and len(grid.shape) >= 2:
            width = float(grid.shape[1])
            height = float(grid.shape[0])
        else:
            height = float(len(grid))
            width = float(len(grid[0])) if grid else 0.0
        # Approximate merged-grid bounds for the MVP dashboard.
        return [west, south, east, north + (height * 0.0) + (width * 0.0)]

    def _area_layers(self, polygon: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
        client = self._ensure_sdk()
        if client is None:
            return {}, {}, {}

        buildings = client.buildings.get_area(polygon)
        vegetation = {}
        ground_materials = {}

        if hasattr(client, "vegetation") and client.vegetation is not None:
            veg_area = client.vegetation.get_area(polygon)
            vegetation = getattr(veg_area, "features", {}) or {}

        if hasattr(client, "ground_materials") and client.ground_materials is not None:
            ground_area = client.ground_materials.get_area(polygon)
            ground_materials = getattr(ground_area, "layers", {}) or {}

        return buildings.buildings, vegetation, ground_materials

    def _weather_bundle(
        self,
        latitude: float,
        longitude: float,
        time_period: TimePeriodInput | None,
        *,
        weather_file_uuid: str | None = None,
    ) -> tuple[str, Any, Any]:
        client = self._ensure_sdk()
        if client is None:
            return "", None, None

        tp = self._time_period(time_period)
        weather_uuid = weather_file_uuid
        if not weather_uuid:
            stations = client.weather.get_weather_file_from_location(
                lat=latitude,
                lon=longitude,
                radius=self.settings.weather_radius_km,
            )
            weather_uuid = self._weather_station_identifier(stations[0]) if stations else None

        if not weather_uuid:
            return "", None, tp

        weather_data = client.weather.filter_weather_data(identifier=weather_uuid, time_period=tp)
        if not weather_data:
            return weather_uuid, None, tp
        return weather_uuid, weather_data, tp

    def _run_real_analysis(self, analysis_name: str, request: LiveAnalysisRequest) -> InfraredAnalysisResult | None:
        client = self._ensure_sdk()
        if client is None:
            return None

        latitude = request.latitude
        longitude = request.longitude
        polygon = self._square_polygon(latitude, longitude, request.area_size_m)
        buildings, vegetation, ground_materials = self._area_layers(polygon)
        location = self._location(latitude, longitude)

        from infrared_sdk.analyses.types import (
            AnalysesName,
            BaseAnalysisPayload,
            PwcCriteria,
            PwcModelRequest,
            SolarModelRequest,
            SolarRadiationModelRequest,
            SvfModelRequest,
            TcsModelBaseRequest,
            TcsModelRequest,
            TcsSubtype,
            UtciModelBaseRequest,
            UtciModelRequest,
            WindModelRequest,
        )
        from infrared_sdk.models import extract_weather_fields

        if analysis_name == "wind_speed":
            payload = WindModelRequest(
                analysis_type=AnalysesName.wind_speed,
                wind_speed=request.wind_speed,
                wind_direction=request.wind_direction,
                latitude=latitude,
                longitude=longitude,
            )
            result = client.run_area_and_wait(payload, polygon, buildings=buildings, vegetation=vegetation, ground_materials=ground_materials)
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "m/s"))

        if analysis_name == "sky_view_factors":
            payload = SvfModelRequest(
                analysis_type=AnalysesName.sky_view_factors,
                latitude=latitude,
                longitude=longitude,
            )
            result = client.run_area_and_wait(payload, polygon, buildings=buildings, vegetation=vegetation, ground_materials=ground_materials)
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "%"))

        if analysis_name in {"direct_sun_hours", "daylight_availability"}:
            payload = SolarModelRequest(
                analysis_type=AnalysesName(analysis_name),
                latitude=latitude,
                longitude=longitude,
                time_period=self._time_period(request.time_period),
            )
            result = client.run_area_and_wait(payload, polygon, buildings=buildings, vegetation=vegetation, ground_materials=ground_materials)
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "hours"))

        _weather_uuid, weather_data, tp = self._weather_bundle(
            latitude,
            longitude,
            request.time_period,
            weather_file_uuid=request.weather_file_uuid,
        )

        if weather_data is None or tp is None:
            return None

        if analysis_name == "pedestrian_wind_comfort":
            wind_fields = extract_weather_fields(weather_data, ["windSpeed", "windDirection"])
            payload = PwcModelRequest(
                analysis_type=AnalysesName.pedestrian_wind_comfort,
                criteria=PwcCriteria.lawson_lddc,
                latitude=latitude,
                longitude=longitude,
                **wind_fields,
            )
            result = client.run_area_and_wait(payload, polygon, buildings=buildings, vegetation=vegetation, ground_materials=ground_materials)
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "class index"))

        if analysis_name == "solar_radiation":
            payload = SolarRadiationModelRequest.from_weatherfile_payload(
                payload=BaseAnalysisPayload(analysis_type=AnalysesName.solar_radiation),
                location=location,
                time_period=tp,
                weather_data=weather_data,
            )
            result = client.run_area_and_wait(payload, polygon, buildings=buildings, vegetation=vegetation, ground_materials=ground_materials)
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "W/m^2"))

        if analysis_name == "thermal_comfort_index":
            payload = UtciModelRequest.from_weatherfile_payload(
                payload=UtciModelBaseRequest(analysis_type=AnalysesName.thermal_comfort_index),
                location=location,
                time_period=tp,
                weather_data=weather_data,
            )
            result = client.run_area_and_wait(payload, polygon, buildings=buildings, vegetation=vegetation, ground_materials=ground_materials)
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "degC"))

        if analysis_name == "thermal_comfort_statistics":
            payload = TcsModelRequest.from_weatherfile_payload(
                payload=TcsModelBaseRequest(
                    analysis_type=AnalysesName.thermal_comfort_statistics,
                    subtype=TcsSubtype(request.subtype),
                ),
                location=location,
                time_period=tp,
                weather_data=weather_data,
            )
            result = client.run_area_and_wait(payload, polygon, buildings=buildings, vegetation=vegetation, ground_materials=ground_materials)
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "fraction"))

        return None

    def _result_payload(self, result: Any, polygon: dict[str, Any], unit: str) -> dict[str, Any]:
        grid = getattr(result, "merged_grid", None)
        serialized_grid = self._serialize_grid(grid) if grid is not None else []
        min_value = None
        max_value = None
        if grid is not None:
            try:
                import numpy as np

                min_value = float(np.nanmin(grid))
                max_value = float(np.nanmax(grid))
            except Exception:
                min_value = None
                max_value = None
        return {
            "analysis_name": str(getattr(result, "analysis_type", "")),
            "unit": unit,
            "grid": serialized_grid,
            "bounds": self._grid_bounds(polygon, grid) if grid is not None else [],
            "min": min_value,
            "max": max_value,
            "min_legend": float(getattr(result, "min_legend", min_value)) if getattr(result, "min_legend", None) is not None else min_value,
            "max_legend": float(getattr(result, "max_legend", max_value)) if getattr(result, "max_legend", None) is not None else max_value,
        }

    def run_live_analysis(self, analysis_name: str, request: LiveAnalysisRequest) -> InfraredAnalysisResult:
        live = self._run_real_analysis(analysis_name, request)
        if live is not None:
            return live
        return self._mock_response(analysis_name)

    def thermal_comfort_index(self, **_: Any) -> InfraredAnalysisResult:
        return self._mock_response("thermal_comfort_index")

    def wind_speed(self, **_: Any) -> InfraredAnalysisResult:
        return self._mock_response("wind_speed")

    def pedestrian_wind_comfort(self, **_: Any) -> InfraredAnalysisResult:
        return self._mock_response("pedestrian_wind_comfort")

    def direct_sun_hours(self, **_: Any) -> InfraredAnalysisResult:
        return self._mock_response("direct_sun_hours")

    def solar_radiation(self, **_: Any) -> InfraredAnalysisResult:
        return self._mock_response("solar_radiation")

    def sky_view_factors(self, **_: Any) -> InfraredAnalysisResult:
        return self._mock_response("sky_view_factors")
