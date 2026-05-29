from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from math import cos, radians, sin
from pathlib import Path
from typing import Any

import json
import logging
import time

from app.config import Settings
from app.models.comfort import LiveAnalysisRequest, TimePeriodInput


logger = logging.getLogger(__name__)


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
        results = self._mock_data.get(feature_key, [])
        payload = {
            "analysis_name": analysis_name,
            "feature_key": feature_key,
            "results": results,
        }
        if analysis_name in {"direct_sun_hours", "daylight_availability"}:
            site_shade_fraction = self._mock_shade_fraction(results)
            payload["site_shade_fraction"] = site_shade_fraction
            payload["site_shade_percentage"] = round(site_shade_fraction * 100.0, 1) if site_shade_fraction is not None else None
            time_period_hours = self._time_period_hours(None) or 704.0
            mean_shade = site_shade_fraction if site_shade_fraction is not None else 0.5
            grid: list[list[float]] = []
            for row in range(10):
                grid_row: list[float] = []
                for col in range(10):
                    normalized = ((row - 4.5) ** 2 + (col - 4.5) ** 2) / 40.5
                    shade = max(0.0, min(1.0, mean_shade + 0.14 - normalized * 0.28))
                    grid_row.append(round(time_period_hours * (1.0 - shade), 2))
                grid.append(grid_row)
            min_value = min(min(row) for row in grid)
            max_value = max(max(row) for row in grid)
            payload.update(
                {
                    "unit": "hours",
                    "grid": grid,
                    "grid_rows": len(grid),
                    "grid_cols": len(grid[0]) if grid else 0,
                    "grid_shape": [len(grid), len(grid[0]) if grid else 0],
                    "min": min_value,
                    "max": max_value,
                    "min_legend": min_value,
                    "max_legend": max_value,
                    "time_period_hours": time_period_hours,
                    "grid_span_m": 500.0,
                    "footprint_side_m": 500.0,
                }
            )
        return InfraredAnalysisResult(
            analysis_name=analysis_name,
            source="mock-json",
            payload=payload,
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

    def _offset_to_geo(self, latitude: float, longitude: float, east_m: float, north_m: float) -> tuple[float, float]:
        lon = longitude + (east_m / (111_320.0 * max(cos(radians(latitude)), 0.2)))
        lat = latitude + (north_m / 111_320.0)
        return lon, lat

    def _square_polygon(
        self,
        latitude: float,
        longitude: float,
        half_extent_m: float,
    ) -> dict[str, Any]:
        safe_radius = max(float(half_extent_m), 1.0)
        corners = [
            (-safe_radius, -safe_radius),
            (safe_radius, -safe_radius),
            (safe_radius, safe_radius),
            (-safe_radius, safe_radius),
        ]
        points: list[list[float]] = []
        for east_m, north_m in corners:
            lon, lat = self._offset_to_geo(latitude, longitude, east_m, north_m)
            points.append([lon, lat])
        if points:
            points.append(points[0][:])
        return {
            "type": "Polygon",
            "coordinates": [points],
        }

    def _scene_bounds(self, scene: dict[str, Any] | None) -> dict[str, list[float]] | None:
        bounds = scene.get("bounds") if isinstance(scene, dict) else None
        if not isinstance(bounds, dict):
            return None
        minimum = bounds.get("min")
        maximum = bounds.get("max")
        if not (isinstance(minimum, list) and isinstance(maximum, list) and len(minimum) >= 3 and len(maximum) >= 3):
            return None
        return {
            "min": [float(minimum[0]), float(minimum[1]), float(minimum[2])],
            "max": [float(maximum[0]), float(maximum[1]), float(maximum[2])],
        }

    def _scene_span_m(self, bounds: dict[str, list[float]] | None) -> float:
        if not bounds:
            return 0.0
        span_x = max(bounds["max"][0] - bounds["min"][0], 0.0)
        span_y = max(bounds["max"][1] - bounds["min"][1], 0.0)
        return max(span_x, span_y)

    def _scene_point_to_geo(
        self,
        latitude: float,
        longitude: float,
        anchor: list[float] | None,
        point: list[float],
    ) -> list[float]:
        if not anchor:
            return [longitude, latitude]
        east_m = float(point[0]) - float(anchor[0])
        north_m = float(point[1]) - float(anchor[1])
        lon, lat = self._offset_to_geo(latitude, longitude, east_m, north_m)
        return [lon, lat]

    def _scene_polygon(self, latitude: float, longitude: float, radius_m: float) -> dict[str, Any]:
        return self._square_polygon(latitude, longitude, radius_m)

    def _scene_footprint_polygon(
        self,
        latitude: float,
        longitude: float,
        scene: dict[str, Any],
        bounds: dict[str, list[float]] | None,
        anchor: list[float] | None,
        half_extent_m: float,
    ) -> dict[str, Any]:
        if not bounds:
            return self._square_polygon(latitude, longitude, half_extent_m)

        minimum = bounds["min"]
        maximum = bounds["max"]
        anchor_point = anchor or [
            (minimum[0] + maximum[0]) / 2.0,
            (minimum[1] + maximum[1]) / 2.0,
            (minimum[2] + maximum[2]) / 2.0,
        ]
        anchor_height = float(anchor_point[2]) if len(anchor_point) >= 3 else 0.0
        corners = [
            [minimum[0], minimum[1], anchor_height],
            [maximum[0], minimum[1], anchor_height],
            [maximum[0], maximum[1], anchor_height],
            [minimum[0], maximum[1], anchor_height],
        ]
        points: list[list[float]] = []
        for point in corners:
            points.append(self._scene_point_to_geo(latitude, longitude, anchor_point, point))
        if points:
            points.append(points[0][:])
        return {
            "type": "Polygon",
            "coordinates": [points],
        }

    def _buildings_in_polygon_sw_frame(
        self,
        buildings: dict[str, Any],
        polygon: dict[str, Any],
        latitude: float,
        longitude: float,
    ) -> dict[str, Any]:
        """Shift building coordinates from anchor-relative metres to polygon-bbox-SW metres.

        The SDK's assign_buildings_to_tiles expects flat [x, y, z, …] coordinates
        measured from the SW corner of the analysis-polygon bounding box.
        _scene_buildings produces coordinates centred on the analysis anchor,
        which maps to (latitude, longitude) — the polygon centre.
        The centre is (offset_x, offset_y) metres from the SW corner, so we
        add that offset to every building's x and y values.
        """
        ring = polygon["coordinates"][0]
        sw_lon = min(p[0] for p in ring)
        sw_lat = min(p[1] for p in ring)
        offset_x = (longitude - sw_lon) * 111_320.0 * cos(radians(latitude))
        offset_y = (latitude - sw_lat) * 111_320.0

        result: dict[str, Any] = {}
        for key, bldg in buildings.items():
            coords: list[float] = bldg["coordinates"]
            shifted: list[float] = []
            for i in range(0, len(coords), 3):
                shifted.append(coords[i] + offset_x)
                shifted.append(coords[i + 1] + offset_y)
                shifted.append(coords[i + 2])
            result[key] = {**bldg, "coordinates": shifted}
        return result

    def _transform_mesh_coordinates(
        self,
        coordinates: list[Any],
        anchor: list[float] | None,
    ) -> list[float]:
        if not anchor:
            flat_coordinates: list[float] = []
            for value in coordinates:
                if isinstance(value, (list, tuple)):
                    flat_coordinates.extend(float(component) for component in value[:3])
                else:
                    flat_coordinates.append(float(value))
            return flat_coordinates

        transformed: list[float] = []
        if coordinates and isinstance(coordinates[0], (list, tuple)):
            points = coordinates  # already a list of triplets from the scene exporter
        else:
            points = [coordinates[index : index + 3] for index in range(0, len(coordinates), 3)]

        for point in points:
            if len(point) < 3:
                continue
            x = float(point[0]) - float(anchor[0])
            y = float(point[1]) - float(anchor[1])
            z = float(point[2]) - float(anchor[2])
            transformed.extend([x, y, z])
        return transformed

    def _scene_anchor(self, scene: dict[str, Any] | None, bounds: dict[str, list[float]] | None) -> list[float] | None:
        if isinstance(scene, dict):
            analysis_anchor = scene.get("analysis_anchor")
            if isinstance(analysis_anchor, list) and len(analysis_anchor) >= 3:
                return [float(analysis_anchor[0]), float(analysis_anchor[1]), float(analysis_anchor[2])]
            center = scene.get("center")
            if isinstance(center, list) and len(center) >= 3:
                return [float(center[0]), float(center[1]), float(center[2])]
        if bounds:
            min_x, min_y, min_z = bounds["min"]
            max_x, max_y, max_z = bounds["max"]
            return [(min_x + max_x) / 2.0, (min_y + max_y) / 2.0, (min_z + max_z) / 2.0]
        return None

    def _scene_buildings(self, scene: dict[str, Any], anchor: list[float] | None) -> dict[str, Any]:
        buildings: dict[str, Any] = {}
        geometry = scene.get("geometry", {}) if isinstance(scene, dict) else {}
        for index, item in enumerate(geometry.get("buildings", []), start=1):
            coordinates = item.get("coordinates") or []
            if not coordinates:
                continue
            building_id = str(item.get("id") or f"building-{index:03d}")
            buildings[building_id] = {
                "mesh_id": index - 1,
                "coordinates": self._transform_mesh_coordinates(coordinates, anchor),
                "indices": [int(value) for value in item.get("triangles", [])] or None,
            }
        return buildings

    def _scene_vegetation(
        self,
        scene: dict[str, Any],
        latitude: float,
        longitude: float,
        anchor: list[float] | None,
    ) -> dict[str, Any]:
        vegetation: dict[str, Any] = {}
        geometry = scene.get("geometry", {}) if isinstance(scene, dict) else {}
        for index, tree in enumerate(geometry.get("trees", []), start=1):
            position = tree.get("position") or tree.get("coordinates")
            if not isinstance(position, list) or len(position) < 2:
                continue
            tree_id = str(tree.get("id") or f"tree-{index:03d}")
            lon_lat = self._scene_point_to_geo(latitude, longitude, anchor, position)
            vegetation[tree_id] = {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": lon_lat},
                "properties": {
                    "id": tree_id,
                    "species_key": tree.get("species_key", ""),
                    "species": tree.get("species", ""),
                    "height_m": float(tree.get("height_m", 6.0)),
                    "canopy_radius_m": float(tree.get("canopy_radius_m", 2.5)),
                },
            }
        return vegetation

    def _scene_ground_materials(
        self,
        scene: dict[str, Any],
        latitude: float,
        longitude: float,
        anchor: list[float] | None,
    ) -> dict[str, Any]:
        material_map = {
            "walkway": "concrete",
            "plaza": "concrete",
            "playground": "concrete",
            "waiting_area": "concrete",
            "car_park": "asphalt",
            "ground": "soil",
        }

        ground_materials: dict[str, dict[str, Any]] = {}
        geometry = scene.get("geometry", {}) if isinstance(scene, dict) else {}
        for kind, material_name in material_map.items():
            features = []
            for index, item in enumerate(geometry.get(kind if kind != "waiting_area" else "waiting_areas", []), start=1):
                coordinates = item.get("coordinates") or []
                if not coordinates:
                    continue
                point_count = len(coordinates) // 3
                if point_count < 3:
                    continue
                ring: list[list[float]] = []
                for offset in range(0, len(coordinates), 3):
                    point = [float(coordinates[offset]), float(coordinates[offset + 1]), float(coordinates[offset + 2])]
                    ring.append(self._scene_point_to_geo(latitude, longitude, anchor, point))
                if ring and ring[0] != ring[-1]:
                    ring.append(ring[0])
                features.append(
                    {
                        "type": "Feature",
                        "geometry": {"type": "Polygon", "coordinates": [ring]},
                        "properties": {
                            "id": item.get("id") or f"{kind}-{index:03d}",
                            "kind": kind,
                            "surface_type": item.get("surface_type", kind),
                        },
                    }
                )
            if features:
                ground_materials[material_name] = {
                    "type": "FeatureCollection",
                    "features": features,
                }

        return ground_materials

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

    def _time_period_hours(self, time_period: TimePeriodInput | None) -> float | None:
        if time_period is None:
            time_period = TimePeriodInput(
                start_month=6,
                start_day=1,
                start_hour=9,
                end_month=6,
                end_day=30,
                end_hour=17,
            )

        start = datetime(2001, time_period.start_month, time_period.start_day, time_period.start_hour)
        end = datetime(2001, time_period.end_month, time_period.end_day, time_period.end_hour)
        if end <= start:
            end = end.replace(year=end.year + 1)

        duration_hours = (end - start).total_seconds() / 3600.0
        return duration_hours if duration_hours > 0 else None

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

    def _grid_shape(self, grid: Any) -> tuple[int, int]:
        if hasattr(grid, "shape") and len(grid.shape) >= 2:
            return int(grid.shape[0]), int(grid.shape[1])

        if isinstance(grid, list) and grid:
            rows = len(grid)
            cols = max((len(row) for row in grid if isinstance(row, list)), default=0)
            return rows, cols

        return 0, 0

    def _grid_bounds(self, polygon: dict[str, Any], grid: Any) -> list[float]:
        coordinates = polygon["coordinates"][0]
        west = min(point[0] for point in coordinates)
        south = min(point[1] for point in coordinates)
        east = max(point[0] for point in coordinates)
        north = max(point[1] for point in coordinates)
        return [west, south, east, north]

    def _run_area_jobs(
        self,
        client: Any,
        payload: Any,
        polygon: dict[str, Any],
        *,
        buildings: dict[str, Any],
        vegetation: dict[str, Any],
        ground_materials: dict[str, Any],
        merge_strategy: str = "default",
        wind_direction_deg: float | None = None,
    ) -> Any:
        schedule = client.run_area(
            payload,
            polygon,
            buildings=buildings,
            vegetation=vegetation,
            ground_materials=ground_materials,
        )

        while True:
            state = client.check_area_state(schedule)
            if getattr(state, "is_complete", False):
                break
            time.sleep(1.5)

        if merge_strategy == "default":
            return client.merge_area_jobs(schedule)

        return client.merge_area_jobs(
            schedule,
            strategy=merge_strategy,
            wind_direction_deg=wind_direction_deg,
        )

    def _merge_strategy_for_analysis(self, analysis_name: str) -> str:
        if analysis_name in {"wind_speed", "pedestrian_wind_comfort"}:
            return "directional_blend"
        return "default"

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

    def _utci_notebook_layers(
        self,
        client: Any,
        polygon: dict[str, Any],
    ) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
        """Mirror the public notebook flow: fetch every live layer for the polygon.

        The reference UTCI recipe pulls buildings, vegetation, and ground
        materials directly from the SDK, then trims ground materials if the
        polygon is too dense for a safe request payload.
        """

        buildings_area = client.buildings.get_area(polygon)
        vegetation_area = client.vegetation.get_area(polygon) if hasattr(client, "vegetation") and client.vegetation is not None else None
        ground_materials_area = (
            client.ground_materials.get_area(polygon)
            if hasattr(client, "ground_materials") and client.ground_materials is not None
            else None
        )

        buildings = getattr(buildings_area, "buildings", {}) or {}
        vegetation = getattr(vegetation_area, "features", {}) or {}

        if ground_materials_area is None:
            ground_materials = {}
        elif getattr(ground_materials_area, "total_features", 0) <= 5000:
            ground_materials = getattr(ground_materials_area, "layers", {}) or {}
        else:
            # Large material layers can trigger oversized payload errors on the API.
            ground_materials = {}

        return buildings, vegetation, ground_materials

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
        scene = request.scene if isinstance(request.scene, dict) else None
        scene_bounds = self._scene_bounds(scene)
        scene_anchor = self._scene_anchor(scene, scene_bounds)
        scene_span = self._scene_span_m(scene_bounds)
        requested_side = (
            float(request.footprint_side_m)
            if request.footprint_side_m is not None
            else (float(request.radius_m) * 2.0 if request.radius_m is not None else float(request.area_size_m))
        )
        requested_half_extent = max(requested_side / 2.0, 1.0)
        scene_half_extent = max(requested_half_extent, scene_span / 2.0) if scene_bounds else requested_half_extent
        polygon = (
            self._scene_footprint_polygon(latitude, longitude, scene, scene_bounds, scene_anchor, scene_half_extent)
            if scene_bounds
            else self._square_polygon(latitude, longitude, requested_half_extent)
        )
        # Footprint actually analysed, in model-local metres. Echoed in the result so
        # the frontend renders the heatmap on the same rectangle it was computed on
        # (output bbox == input bbox).
        footprint_model: dict[str, Any] | None = None
        if scene_bounds:
            fp_min = scene_bounds["min"]
            fp_max = scene_bounds["max"]
            footprint_model = {
                "min": [float(fp_min[0]), float(fp_min[1]), float(fp_min[2])],
                "max": [float(fp_max[0]), float(fp_max[1]), float(fp_max[2])],
                "center": [
                    float(value)
                    for value in (
                        scene_anchor
                        or [
                            (fp_min[0] + fp_max[0]) / 2.0,
                            (fp_min[1] + fp_max[1]) / 2.0,
                            (fp_min[2] + fp_max[2]) / 2.0,
                        ]
                    )
                ],
            }
        if scene and scene_bounds:
            buildings_raw = self._scene_buildings(scene, scene_anchor)
            buildings = self._buildings_in_polygon_sw_frame(buildings_raw, polygon, latitude, longitude)
            vegetation = self._scene_vegetation(scene, latitude, longitude, scene_anchor)
            ground_materials = self._scene_ground_materials(scene, latitude, longitude, scene_anchor)
        else:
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
            result = self._run_area_jobs(
                client,
                payload,
                polygon,
                buildings=buildings,
                vegetation=vegetation,
                ground_materials=ground_materials,
                merge_strategy=self._merge_strategy_for_analysis(analysis_name),
                wind_direction_deg=float(request.wind_direction),
            )
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "m/s", scene_radius_m=scene_half_extent, footprint_model=footprint_model))

        if analysis_name == "sky_view_factors":
            payload = SvfModelRequest(
                analysis_type=AnalysesName.sky_view_factors,
                latitude=latitude,
                longitude=longitude,
            )
            result = client.run_area_and_wait(payload, polygon, buildings=buildings, vegetation=vegetation, ground_materials=ground_materials)
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "%", scene_radius_m=scene_half_extent, footprint_model=footprint_model))

        if analysis_name in {"direct_sun_hours", "daylight_availability"}:
            analysis_type = (
                AnalysesName.direct_sun_hours
                if analysis_name == "direct_sun_hours"
                else AnalysesName.daylight_availability
            )
            payload = SolarModelRequest(
                analysis_type=analysis_type,
                latitude=latitude,
                longitude=longitude,
                time_period=self._time_period(request.time_period),
            )
            result = client.run_area_and_wait(payload, polygon, buildings=buildings, vegetation=vegetation, ground_materials=ground_materials)
            return InfraredAnalysisResult(
                analysis_name,
                "infrared-sdk",
                self._result_payload(
                    result,
                    polygon,
                    "hours",
                    scene_radius_m=scene_half_extent,
                    footprint_model=footprint_model,
                    analysis_name=analysis_name,
                    time_period_hours=self._time_period_hours(request.time_period),
                ),
            )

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
            result = self._run_area_jobs(
                client,
                payload,
                polygon,
                buildings=buildings,
                vegetation=vegetation,
                ground_materials=ground_materials,
                merge_strategy=self._merge_strategy_for_analysis(analysis_name),
                wind_direction_deg=float(wind_fields.get("wind_direction", request.wind_direction)),
            )
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "class index", scene_radius_m=scene_half_extent, footprint_model=footprint_model))

        if analysis_name == "solar_radiation":
            payload = SolarRadiationModelRequest.from_weatherfile_payload(
                payload=BaseAnalysisPayload(analysis_type=AnalysesName.solar_radiation),
                location=location,
                time_period=tp,
                weather_data=weather_data,
            )
            result = client.run_area_and_wait(payload, polygon, buildings=buildings, vegetation=vegetation, ground_materials=ground_materials)
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "W/m^2", scene_radius_m=scene_half_extent, footprint_model=footprint_model))

        if analysis_name == "thermal_comfort_index":
            payload = UtciModelRequest.from_weatherfile_payload(
                payload=UtciModelBaseRequest(analysis_type=AnalysesName.thermal_comfort_index),
                location=location,
                time_period=tp,
                weather_data=weather_data,
            )
            result = client.run_area_and_wait(payload, polygon, buildings=buildings, vegetation=vegetation, ground_materials=ground_materials)
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "degC", scene_radius_m=scene_half_extent, footprint_model=footprint_model))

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
            return InfraredAnalysisResult(analysis_name, "infrared-sdk", self._result_payload(result, polygon, "fraction", scene_radius_m=scene_half_extent, footprint_model=footprint_model))

        return None

    def _run_utci_notebook_analysis(self, request: LiveAnalysisRequest) -> InfraredAnalysisResult | None:
        client = self._ensure_sdk()
        if client is None:
            return None

        latitude = request.latitude
        longitude = request.longitude
        requested_side = (
            float(request.footprint_side_m)
            if request.footprint_side_m is not None
            else (float(request.radius_m) * 2.0 if request.radius_m is not None else float(request.area_size_m))
        )
        requested_half_extent = max(requested_side / 2.0, 1.0)
        polygon = self._square_polygon(latitude, longitude, requested_half_extent)

        buildings, vegetation, ground_materials = self._utci_notebook_layers(client, polygon)
        _weather_uuid, weather_data, tp = self._weather_bundle(
            latitude,
            longitude,
            request.time_period,
            weather_file_uuid=request.weather_file_uuid,
        )

        if weather_data is None or tp is None:
            return None

        from infrared_sdk.analyses.types import AnalysesName, UtciModelBaseRequest, UtciModelRequest
        from infrared_sdk.models import Location

        payload = UtciModelRequest.from_weatherfile_payload(
            payload=UtciModelBaseRequest(analysis_type=AnalysesName.thermal_comfort_index),
            location=Location(latitude=latitude, longitude=longitude),
            time_period=tp,
            weather_data=weather_data,
        )
        result = client.run_area_and_wait(
            payload,
            polygon,
            buildings=buildings,
            vegetation=vegetation,
            ground_materials=ground_materials,
        )
        return InfraredAnalysisResult(
            "thermal_comfort_index",
            "infrared-sdk",
            self._result_payload(result, polygon, "degC", scene_radius_m=requested_half_extent),
        )

    def direct_sun_hours_analysis(
        self,
        request: LiveAnalysisRequest,
        *,
        shade_threshold_percent: float = 50.0,
    ) -> InfraredAnalysisResult:
        try:
            live = self._run_real_analysis("direct_sun_hours", request)
        except Exception:
            logger.exception("Direct sun hours live analysis failed")
            raise

        if live is None:
            raise RuntimeError("Direct sun hours analysis could not run with the Infrared SDK.")

        grid = live.payload.get("grid")
        period_hours = live.payload.get("time_period_hours")
        summary = self._shade_coverage_from_grid(grid, float(period_hours) if period_hours is not None else None, shade_threshold_percent)
        if summary is not None:
            live.payload = {**live.payload, **summary}
        return live

    def _shade_fraction_summary(self, grid: Any, period_hours: float | None) -> float | None:
        if grid is None or not period_hours or period_hours <= 0:
            return None

        try:
            import numpy as np
        except Exception:
            np = None

        if np is not None and isinstance(grid, np.ndarray):
            with np.errstate(invalid="ignore"):
                valid = grid[~np.isnan(grid)]
                if valid.size == 0:
                    return None
                shade_fraction = 1.0 - (float(np.nanmean(valid)) / period_hours)
        else:
            values: list[float] = []
            for row in grid if isinstance(grid, list) else []:
                if not isinstance(row, list):
                    continue
                for value in row:
                    if value is None:
                        continue
                    try:
                        numeric = float(value)
                    except Exception:
                        continue
                    if numeric == numeric:
                        values.append(numeric)
            if not values:
                return None
            shade_fraction = 1.0 - (sum(values) / float(len(values))) / period_hours

        return max(0.0, min(1.0, shade_fraction))

    def _mock_shade_fraction(self, results: list[dict[str, Any]]) -> float | None:
        shade_values: list[float] = []
        for item in results:
            try:
                shade_values.append(float(item["shade"]))
            except Exception:
                continue
        if not shade_values:
            return None
        return max(0.0, min(1.0, sum(shade_values) / float(len(shade_values))))

    def _shade_coverage_from_grid(self, grid: Any, period_hours: float | None, threshold_percent: float) -> dict[str, Any] | None:
        if grid is None or not period_hours or period_hours <= 0:
            return None

        try:
            import numpy as np
        except Exception:
            np = None

        threshold = max(0.0, min(100.0, float(threshold_percent))) / 100.0

        shade_values: list[float] = []
        if np is not None and isinstance(grid, np.ndarray):
            with np.errstate(invalid="ignore"):
                for value in grid.flatten():
                    if value is None:
                        continue
                    try:
                        numeric = float(value)
                    except Exception:
                        continue
                    if numeric == numeric:
                        shade_values.append(max(0.0, min(1.0, 1.0 - numeric / period_hours)))
        else:
            for row in grid if isinstance(grid, list) else []:
                if not isinstance(row, list):
                    continue
                for value in row:
                    if value is None:
                        continue
                    try:
                        numeric = float(value)
                    except Exception:
                        continue
                    if numeric == numeric:
                        shade_values.append(max(0.0, min(1.0, 1.0 - numeric / period_hours)))

        if not shade_values:
            return None

        covered_cells = sum(1 for shade_fraction in shade_values if shade_fraction >= threshold)
        valid_cells = len(shade_values)
        site_shaded_fraction = covered_cells / float(valid_cells)
        mean_shade_fraction = sum(shade_values) / float(valid_cells)
        return {
            "shade_threshold_percent": round(threshold * 100.0, 1),
            "covered_cells": covered_cells,
            "valid_cells": valid_cells,
            "site_shaded_fraction": max(0.0, min(1.0, site_shaded_fraction)),
            "site_shaded_percentage": round(max(0.0, min(1.0, site_shaded_fraction)) * 100.0, 1),
            "mean_shade_fraction": max(0.0, min(1.0, mean_shade_fraction)),
            "mean_shade_percentage": round(max(0.0, min(1.0, mean_shade_fraction)) * 100.0, 1),
        }

    def _result_payload(
        self,
        result: Any,
        polygon: dict[str, Any],
        unit: str,
        scene_radius_m: float | None = None,
        *,
        analysis_name: str | None = None,
        time_period_hours: float | None = None,
        footprint_model: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        grid = getattr(result, "merged_grid", None)
        serialized_grid = self._serialize_grid(grid) if grid is not None else []
        grid_rows, grid_cols = self._grid_shape(grid) if grid is not None else (0, 0)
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
        footprint_side_m = float(scene_radius_m) * 2.0 if scene_radius_m is not None else None
        cell_size_m = None
        if footprint_side_m is not None and grid_rows > 0 and grid_cols > 0:
            grid_side = max(grid_rows, grid_cols)
            cell_size_m = footprint_side_m / float(max(grid_side - 1, 1))

        # Rectangular footprint actually analysed, in model-local metres. The frontend
        # renders the heatmap on exactly this rectangle so the OUTPUT bbox == the INPUT
        # (analysis-polygon) bbox. east span -> cols/X, north span -> rows/Z.
        grid_width_m: float | None = None
        grid_height_m: float | None = None
        cell_size_x_m: float | None = None
        cell_size_y_m: float | None = None
        if (
            isinstance(footprint_model, dict)
            and isinstance(footprint_model.get("min"), (list, tuple))
            and isinstance(footprint_model.get("max"), (list, tuple))
        ):
            fp_min = footprint_model["min"]
            fp_max = footprint_model["max"]
            grid_width_m = float(fp_max[0]) - float(fp_min[0])
            grid_height_m = float(fp_max[1]) - float(fp_min[1])
            if grid_cols > 0:
                cell_size_x_m = grid_width_m / float(grid_cols)
            if grid_rows > 0:
                cell_size_y_m = grid_height_m / float(grid_rows)
        payload = {
            "analysis_name": str(getattr(result, "analysis_type", "")),
            "unit": unit,
            "grid": serialized_grid,
            "grid_rows": grid_rows,
            "grid_cols": grid_cols,
            "grid_shape": [grid_rows, grid_cols],
            "bounds": self._grid_bounds(polygon, grid) if grid is not None else [],
            "min": min_value,
            "max": max_value,
            "min_legend": float(getattr(result, "min_legend", min_value)) if getattr(result, "min_legend", None) is not None else min_value,
            "max_legend": float(getattr(result, "max_legend", max_value)) if getattr(result, "max_legend", None) is not None else max_value,
            "scene_radius_m": scene_radius_m,
            "footprint_side_m": footprint_side_m,
            "cell_size_m": cell_size_m,
            "grid_span_m": footprint_side_m,
            "footprint_model": footprint_model,
            "grid_width_m": grid_width_m,
            "grid_height_m": grid_height_m,
            "cell_size_x_m": cell_size_x_m,
            "cell_size_y_m": cell_size_y_m,
            "debug_polygon": polygon,
            "tile_count": int(getattr(result, "total_jobs", 0) or 0),
            "total_jobs": int(getattr(result, "total_jobs", 0) or 0),
            "succeeded_jobs": int(getattr(result, "succeeded_jobs", 0) or 0),
            "failed_jobs": int(getattr(result, "failed_jobs", 0) or 0),
            "skipped_jobs": int(getattr(result, "skipped_jobs", 0) or 0),
            "merge_strategy": getattr(result, "merge_strategy", None) or "default",
        }
        if analysis_name in {"direct_sun_hours", "daylight_availability"}:
            site_shade_fraction = self._shade_fraction_summary(grid, time_period_hours)
            payload["time_period_hours"] = time_period_hours
            payload["site_shade_fraction"] = site_shade_fraction
            payload["site_shade_percentage"] = round(site_shade_fraction * 100.0, 1) if site_shade_fraction is not None else None
        return payload

    def run_live_analysis(self, analysis_name: str, request: LiveAnalysisRequest) -> InfraredAnalysisResult:
        try:
            live = self._run_real_analysis(analysis_name, request)
        except Exception:
            logger.exception("Live analysis failed; falling back to mock response", extra={"analysis_name": analysis_name})
            live = None

        if live is not None:
            return live
        return self._mock_response(analysis_name)

    def run_utci_notebook_analysis(self, request: LiveAnalysisRequest) -> InfraredAnalysisResult:
        try:
            live = self._run_utci_notebook_analysis(request)
        except Exception:
            logger.exception("Notebook UTCI analysis failed; falling back to mock response")
            live = None

        if live is not None:
            return live
        return self._mock_response("thermal_comfort_index")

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
