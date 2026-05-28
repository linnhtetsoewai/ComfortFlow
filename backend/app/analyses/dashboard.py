from __future__ import annotations

import json
from math import sqrt
from pathlib import Path
from typing import Any

from app.comfort.scoring import classify_comfort, clamp, comfort_flow_index
from app.comfort.tree_library import get_tree_library, get_tree_species_by_key
from app.models.comfort import DashboardResponse


DEFAULT_TIME_FRAMES = [
    {"label": "08:00", "hour": 8, "minute": 0},
    {"label": "10:00", "hour": 10, "minute": 0},
    {"label": "12:00", "hour": 12, "minute": 0},
    {"label": "14:00", "hour": 14, "minute": 0},
    {"label": "16:00", "hour": 16, "minute": 0},
    {"label": "18:00", "hour": 18, "minute": 0},
]

DEFAULT_LAYERS = [
    {"id": "utci", "label": "UTCI", "enabled": True},
    {"id": "wind", "label": "Wind", "enabled": True},
    {"id": "shade", "label": "Shade", "enabled": True},
    {"id": "irradiance", "label": "Solar Irradiance", "enabled": True},
    {"id": "svf", "label": "Sky View Factor", "enabled": True},
    {"id": "walkways", "label": "Walkways", "enabled": True},
    {"id": "trees", "label": "Trees", "enabled": True},
    {"id": "tree_roi", "label": "Tree ROI", "enabled": True},
]


def load_mock_city(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def load_dashboard_source(path: Path) -> dict[str, Any]:
    return load_mock_city(path)


def build_dashboard_response(source: dict[str, Any]) -> DashboardResponse:
    if source.get("schema") == "comfortflow.rhino_export.v1":
        return build_dashboard_response_from_rhino_export(source)
    return build_dashboard_response_from_mock_city(source)


def build_dashboard_response_from_mock_city(mock_city: dict[str, Any]) -> DashboardResponse:
    comfort_samples: list[dict[str, Any]] = []
    for sample in mock_city["comfort_samples"]:
        cfi = comfort_flow_index(
            utci_score=1.0 - min(max((sample["utci"] - 20.0) / 20.0, 0.0), 1.0),
            wind_comfort=sample["wind_comfort"],
            shade=sample["shade"],
            irradiance=sample["irradiance"],
            svf=sample["svf"],
            penalties=sample.get("penalties", []),
        )
        classification = classify_comfort(
            cfi,
            utci=sample["utci"],
            shade=sample["shade"],
            wind_comfort=sample["wind_comfort"],
            irradiance=sample["irradiance"],
        )
        comfort_samples.append(
            {
                **sample,
                "comfort_flow_index": cfi,
                "classification": classification,
            }
        )
    return DashboardResponse(
        scenario_id=mock_city["scenario_id"],
        city_name=mock_city["city_name"],
        summary=mock_city["summary"],
        layers=mock_city["layers"],
        time_frames=mock_city["time_frames"],
        features=mock_city["features"],
        comfort_samples=comfort_samples,
        tree_roi=mock_city["tree_roi"],
        route_preview=mock_city["route_preview"],
        mock_source="mock-json",
        scene=mock_city.get("scene", {}),
    )


def build_dashboard_response_from_rhino_export(export_data: dict[str, Any]) -> DashboardResponse:
    scene = build_scene_from_rhino_export(export_data)
    features = scene["features"]
    comfort_samples = _generate_comfort_samples(features, scene)
    tree_roi = _generate_tree_roi(scene, export_data)
    route_preview = _build_route_preview(comfort_samples, features)
    summary = _build_summary(export_data, scene, comfort_samples, tree_roi)

    return DashboardResponse(
        scenario_id=scene["scenario_id"],
        city_name=scene["city_name"],
        summary=summary,
        layers=DEFAULT_LAYERS,
        time_frames=DEFAULT_TIME_FRAMES,
        features=features,
        comfort_samples=comfort_samples,
        tree_roi=tree_roi,
        route_preview=route_preview,
        mock_source="rhino-export",
        scene=scene,
    )


def build_scene_from_rhino_export(export_data: dict[str, Any]) -> dict[str, Any]:
    project = export_data.get("project", {})
    layers = export_data.get("layers", {})

    geometry_layers = {
        "buildings": _scene_geometry_items(layers.get("buildings", []), "building"),
        "walkways": _scene_geometry_items(layers.get("walkways", []), "walkway"),
        "plazas": _scene_geometry_items(layers.get("plazas", []), "plaza"),
        "playgrounds": _scene_geometry_items(layers.get("playgrounds", []), "playground"),
        "waiting_areas": _scene_geometry_items(layers.get("waiting_areas", []), "waiting_area"),
        "car_parks": _scene_geometry_items(layers.get("car_parks", []), "car_park"),
        "ground": _scene_geometry_items(layers.get("ground", []), "ground"),
        "trees": _scene_tree_items(layers.get("trees", [])),
    }

    all_points = []
    for items in geometry_layers.values():
        for item in items:
            all_points.extend(item.get("vertices", []))
            if item.get("position") is not None:
                all_points.append(item["position"])

    bounds = _bbox_from_points(all_points) if all_points else None
    center = _centroid(all_points) if all_points else [0.0, 0.0, 0.0]
    analysis_anchor = _analysis_anchor_from_buildings(geometry_layers["buildings"], center)

    feature_sources = (
        geometry_layers["buildings"][:3]
        + geometry_layers["walkways"][:2]
        + geometry_layers["plazas"][:2]
        + geometry_layers["waiting_areas"][:1]
        + geometry_layers["car_parks"][:1]
        + geometry_layers["playgrounds"][:1]
    )
    features = [
        _scene_feature(item, bounds or item.get("bbox"), index)
        for index, item in enumerate(feature_sources, start=1)
    ]

    scene = {
        "schema": "comfortflow.scene.v1",
        "scenario_id": project.get("slug") or "rhino-export",
        "city_name": project.get("name") or "Rhino Export Scene",
        "project": project,
        "space": export_data.get("space", {}),
        "bounds": bounds,
        "center": center,
        "analysis_anchor": analysis_anchor,
        "geometry": geometry_layers,
        "features": features,
        "tree_library": get_tree_library(),
    }
    return scene


def _generate_comfort_samples(features: list[dict[str, Any]], scene: dict[str, Any]) -> list[dict[str, Any]]:
    samples: list[dict[str, Any]] = []
    for feature in features:
        kind = feature.get("kind", "feature")
        defaults = _comfort_defaults_for_kind(kind)
        tree_density = _tree_density_near_feature(feature, scene)
        shade = clamp(defaults["shade"] + tree_density * 0.18)
        irradiance = clamp(defaults["irradiance"] - tree_density * 0.18)
        wind_comfort = clamp(defaults["wind_comfort"] + tree_density * 0.08)
        svf = clamp(defaults["svf"] - tree_density * 0.07)
        utci = round(18.0 + (1.0 - shade) * 18.0 + irradiance * 7.0 - tree_density * 2.5, 1)
        penalties = list(defaults["penalties"])
        if kind in {"building", "car_park"}:
            penalties.append("heat_storage")
        cfi = comfort_flow_index(
            utci_score=1.0 - min(max((utci - 20.0) / 20.0, 0.0), 1.0),
            wind_comfort=wind_comfort,
            shade=shade,
            irradiance=irradiance,
            svf=svf,
            penalties=penalties,
        )
        classification = classify_comfort(
            cfi,
            utci=utci,
            shade=shade,
            wind_comfort=wind_comfort,
            irradiance=irradiance,
        )
        samples.append(
            {
                "feature_id": feature["id"],
                "utci": utci,
                "wind_comfort": round(wind_comfort, 2),
                "shade": round(shade, 2),
                "irradiance": round(irradiance, 2),
                "svf": round(svf, 2),
                "comfort_flow_index": cfi,
                "classification": classification,
                "penalties": penalties,
            }
        )
    return samples


def _generate_tree_roi(scene: dict[str, Any], export_data: dict[str, Any]) -> list[dict[str, Any]]:
    tree_items = scene["geometry"]["trees"]
    tree_library = scene["tree_library"]
    zones = [item for item in scene["features"] if item["kind"] in {"plaza", "walkway", "car_park", "waiting_area", "playground"}]
    zones = sorted(zones, key=lambda item: item.get("area", 0.0), reverse=True)[:3]
    if not zones:
        zones = scene["features"][:3]

    tree_items_count = max(1, len(tree_items))
    tree_density_factor = min(1.0, tree_items_count / max(1.0, len(scene["features"]) * 2.5))

    roi_rows: list[dict[str, Any]] = []
    for index, zone in enumerate(zones, start=1):
        kind = zone.get("kind", "feature")
        recommended_species = _recommended_species_for_zone(kind, tree_library)
        utci_reduction = round(1.4 + zone.get("area", 0.0) * 0.00002 + (0.8 * tree_density_factor), 1)
        comfort_hours = round(0.8 + zone.get("area", 0.0) * 0.000015, 1)
        wind_penalty = round(0.06 + (0.07 if kind in {"plaza", "car_park"} else 0.03), 2)
        score = clamp(0.48 + utci_reduction * 0.08 + comfort_hours * 0.06 - wind_penalty * 0.35)
        roi_rows.append(
            {
                "zone_id": f"tree-zone-{zone['id']}",
                "label": f"{zone['name']} canopy relief",
                "utci_reduction_c": utci_reduction,
                "comfort_hours_added": comfort_hours,
                "wind_blockage_penalty": wind_penalty,
                "thermal_roi_score": round(score, 2),
                "recommended_species": recommended_species,
                "placement_reason": _placement_reason_for_zone(kind, zone["name"], recommended_species),
            }
        )
    return roi_rows


def _build_route_preview(comfort_samples: list[dict[str, Any]], features: list[dict[str, Any]]) -> list[dict[str, Any]]:
    feature_by_id = {feature["id"]: feature for feature in features}
    ranked = sorted(comfort_samples, key=lambda item: item["comfort_flow_index"], reverse=True)[:3]
    preview: list[dict[str, Any]] = []
    for sample in ranked:
        feature = feature_by_id.get(sample["feature_id"], {})
        preview.append(
            {
                "id": sample["feature_id"],
                "label": feature.get("name", sample["feature_id"]),
                "score": sample["comfort_flow_index"],
                "classification": sample["classification"],
            }
        )
    return preview


def _build_summary(
    export_data: dict[str, Any],
    scene: dict[str, Any],
    comfort_samples: list[dict[str, Any]],
    tree_roi: list[dict[str, Any]],
) -> dict[str, Any]:
    export_summary = export_data.get("summary", {})
    feature_names = {feature["id"]: feature["name"] for feature in scene["features"]}
    heat_trap = _worst_sample_label(comfort_samples, feature_names, {"Heat Trap", "False Shade", "Wind Discomfort Zone"})
    refuge = _best_sample_label(comfort_samples, feature_names)
    dominant_risk = _dominant_risk(comfort_samples, feature_names)
    return {
        "peak_heat_trap": heat_trap,
        "best_refuge": refuge,
        "dominant_risk": dominant_risk,
        "geometry_counts": {
            "buildings": len(scene["geometry"]["buildings"]),
            "trees": len(scene["geometry"]["trees"]),
            "walkways": len(scene["geometry"]["walkways"]),
            "plazas": len(scene["geometry"]["plazas"]),
            "playgrounds": len(scene["geometry"]["playgrounds"]),
            "waiting_areas": len(scene["geometry"]["waiting_areas"]),
            "car_parks": len(scene["geometry"]["car_parks"]),
            "ground": len(scene["geometry"]["ground"]),
        },
        "tree_roi_hotspot": tree_roi[0]["label"] if tree_roi else "",
        "source_counts": export_summary,
    }


def _scene_geometry_items(items: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [_scene_geometry_item(item, kind, index) for index, item in enumerate(items, start=1)]


def _analysis_anchor_from_buildings(buildings: list[dict[str, Any]], fallback: list[float]) -> list[float]:
    if not buildings:
        return fallback

    points: list[list[float]] = []
    for building in buildings:
        points.extend(building.get("coordinates", []))

    if not points:
        return fallback

    return _centroid(points)


def _scene_geometry_item(item: dict[str, Any], kind: str, index: int) -> dict[str, Any]:
    coordinates = _triplets(item.get("coordinates", []))
    bbox = _item_bbox(item, coordinates)
    centroid = _centroid(coordinates) if coordinates else [0.0, 0.0, 0.0]
    area = _footprint_area(bbox)
    return {
        "id": item.get("id") or f"{kind}-{index:03d}",
        "kind": item.get("kind", kind),
        "name": item.get("name") or item.get("id") or f"{kind}-{index:03d}",
        "geometry_type": item.get("geometry_type", "mesh"),
        "coordinates": coordinates,
        "triangles": [int(value) for value in item.get("triangles", [])],
        "bbox": bbox,
        "centroid": centroid,
        "area": area,
        "surface_type": item.get("surface_type", kind),
        "material": item.get("material", ""),
        "layer": item.get("layer", ""),
        "metadata": item.get("metadata", {}),
        "vertices": coordinates,
    }


def _scene_tree_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    trees: list[dict[str, Any]] = []
    for index, item in enumerate(items, start=1):
        position = _triplet(item.get("coordinates", []))
        species = get_tree_species_by_key(item.get("species_key", "")) or {}
        source_height = float(item.get("height_m", species.get("height_m", 6.0)))
        source_canopy = float(item.get("canopy_radius_m", species.get("canopy_radius_m", 2.5)))
        height_m = source_height if source_height > 0 else float(species.get("height_m", 6.0))
        canopy_radius_m = source_canopy if source_canopy > 0 else float(species.get("canopy_radius_m", 2.5))
        trees.append(
            {
                "id": item.get("id") or f"tree-{index:03d}",
                "kind": "tree",
                "name": item.get("name") or item.get("id") or f"tree-{index:03d}",
                "position": position,
                "species_key": item.get("species_key", ""),
                "species": item.get("species", ""),
                "height_m": height_m,
                "canopy_radius_m": canopy_radius_m,
                "shade_potential": float(species.get("shade_potential", 0.5)),
                "leaf_density": float(species.get("leaf_density", 0.5)),
                "bbox": item.get("bbox", {"min": position, "max": position}),
                "metadata": item.get("metadata", {}),
            }
        )
    return trees


def _scene_feature(item: dict[str, Any], fallback_bbox: dict[str, list[float]] | None, index: int) -> dict[str, Any]:
    centroid = item.get("centroid") or _bbox_center(item.get("bbox") or fallback_bbox)
    bounds = fallback_bbox or item.get("bbox")
    center_2d = _normalize_point(centroid, bounds)
    return {
        "id": item["id"],
        "kind": item["kind"],
        "name": item["name"],
        "center": {"x": center_2d[0], "y": center_2d[1]},
        "properties": {
            "index": index,
            "world_center": {"x": centroid[0], "y": centroid[1], "z": centroid[2]},
            "area": item.get("area", 0.0),
            "surface_type": item.get("surface_type", item["kind"]),
            "geometry_type": item.get("geometry_type", ""),
        },
    }


def _comfort_defaults_for_kind(kind: str) -> dict[str, Any]:
    defaults = {
        "building": {"shade": 0.22, "irradiance": 0.82, "wind_comfort": 0.34, "svf": 0.88, "penalties": ["heat_storage"]},
        "walkway": {"shade": 0.46, "irradiance": 0.53, "wind_comfort": 0.56, "svf": 0.63, "penalties": []},
        "plaza": {"shade": 0.18, "irradiance": 0.9, "wind_comfort": 0.4, "svf": 0.87, "penalties": ["high_irradiance", "low_shade"]},
        "playground": {"shade": 0.52, "irradiance": 0.48, "wind_comfort": 0.58, "svf": 0.54, "penalties": []},
        "waiting_area": {"shade": 0.64, "irradiance": 0.36, "wind_comfort": 0.6, "svf": 0.5, "penalties": []},
        "car_park": {"shade": 0.12, "irradiance": 0.94, "wind_comfort": 0.28, "svf": 0.92, "penalties": ["high_irradiance", "heat_storage"]},
        "ground": {"shade": 0.38, "irradiance": 0.56, "wind_comfort": 0.5, "svf": 0.58, "penalties": []},
    }
    return defaults.get(kind, {"shade": 0.45, "irradiance": 0.5, "wind_comfort": 0.5, "svf": 0.5, "penalties": []})


def _tree_density_near_feature(feature: dict[str, Any], scene: dict[str, Any]) -> float:
    world_center = feature.get("properties", {}).get("world_center")
    if not world_center:
        return 0.0
    center = [world_center["x"], world_center["y"], world_center["z"]]
    tree_items = scene["geometry"]["trees"]
    if not tree_items:
        return 0.0
    radius = max(12.0, sqrt(max(feature.get("properties", {}).get("area", 0.0), 1.0)) * 0.35)
    nearby = 0
    for tree in tree_items:
        pos = tree["position"]
        dx = pos[0] - center[0]
        dy = pos[1] - center[1]
        if sqrt(dx * dx + dy * dy) <= radius:
            nearby += 1
    return clamp(nearby / 20.0)


def _recommended_species_for_zone(kind: str, tree_library: list[dict[str, Any]]) -> list[str]:
    if kind in {"plaza", "car_park"}:
        keys = ["gleditsia_triacanthos_inermis", "celtis_australis", "pistacia_atlantica", "zelkova_serrata"]
    elif kind in {"walkway", "waiting_area"}:
        keys = ["platanus_acerifolia", "tilia_cordata", "ulmus_pumila", "quercus_ilex"]
    elif kind == "playground":
        keys = ["cercis_siliquastrum", "lagerstroemia_indica", "celtis_australis"]
    else:
        keys = ["platanus_acerifolia", "zelkova_serrata", "celtis_australis"]

    lookup = {entry["species_key"]: entry["common_name"] for entry in tree_library}
    return [lookup[key] for key in keys if key in lookup][:3]


def _placement_reason_for_zone(kind: str, label: str, recommended_species: list[str]) -> str:
    if kind in {"plaza", "car_park"}:
        return f"Adds filtered shade to {label.lower()} without overwhelming airflow."
    if kind in {"walkway", "waiting_area"}:
        return f"Improves pedestrian comfort along {label.lower()} while preserving passage width."
    if kind == "playground":
        return f"Provides lighter canopy for {label.lower()} with a safer, open feel."
    return f"Balances shade and visibility for {label.lower()}."


def _worst_sample_label(samples: list[dict[str, Any]], feature_names: dict[str, str], classifications: set[str]) -> str:
    worst = None
    for sample in samples:
        if sample["classification"] not in classifications:
            continue
        if worst is None or sample["comfort_flow_index"] < worst["comfort_flow_index"]:
            worst = sample
    return feature_names.get(worst["feature_id"], worst["feature_id"]) if worst else ""


def _best_sample_label(samples: list[dict[str, Any]], feature_names: dict[str, str]) -> str:
    if not samples:
        return ""
    best = max(samples, key=lambda sample: sample["comfort_flow_index"])
    return feature_names.get(best["feature_id"], best["feature_id"])


def _dominant_risk(samples: list[dict[str, Any]], feature_names: dict[str, str]) -> str:
    if not samples:
        return ""
    worst = min(samples, key=lambda sample: sample["comfort_flow_index"])
    classification = worst["classification"].value if hasattr(worst["classification"], "value") else str(worst["classification"])
    return f"{classification} at {feature_names.get(worst['feature_id'], worst['feature_id'])}"


def _triplets(values: list[float]) -> list[list[float]]:
    return [list(map(float, values[index : index + 3])) for index in range(0, len(values), 3) if len(values[index : index + 3]) == 3]


def _triplet(values: list[float]) -> list[float]:
    if len(values) >= 3:
        return [float(values[0]), float(values[1]), float(values[2])]
    if len(values) == 2:
        return [float(values[0]), float(values[1]), 0.0]
    if len(values) == 1:
        return [float(values[0]), 0.0, 0.0]
    return [0.0, 0.0, 0.0]


def _item_bbox(item: dict[str, Any], coordinates: list[list[float]]) -> dict[str, list[float]] | None:
    if item.get("bbox"):
        bbox = item["bbox"]
        if isinstance(bbox, dict) and "min" in bbox and "max" in bbox:
            return {
                "min": [float(value) for value in bbox["min"]],
                "max": [float(value) for value in bbox["max"]],
            }
    return _bbox_from_points(coordinates) if coordinates else None


def _bbox_from_points(points: list[list[float]]) -> dict[str, list[float]] | None:
    if not points:
        return None
    xs = [point[0] for point in points]
    ys = [point[1] for point in points]
    zs = [point[2] for point in points]
    return {"min": [min(xs), min(ys), min(zs)], "max": [max(xs), max(ys), max(zs)]}


def _centroid(points: list[list[float]]) -> list[float]:
    if not points:
        return [0.0, 0.0, 0.0]
    count = float(len(points))
    return [
        sum(point[0] for point in points) / count,
        sum(point[1] for point in points) / count,
        sum(point[2] for point in points) / count,
    ]


def _bbox_center(bbox: dict[str, list[float]] | None) -> list[float]:
    if not bbox:
        return [0.0, 0.0, 0.0]
    minimum = bbox["min"]
    maximum = bbox["max"]
    return [
        (minimum[0] + maximum[0]) / 2.0,
        (minimum[1] + maximum[1]) / 2.0,
        (minimum[2] + maximum[2]) / 2.0,
    ]


def _normalize_point(point: list[float], bbox: dict[str, list[float]] | None) -> list[float]:
    if not bbox:
        return [0.5, 0.5]
    minimum = bbox["min"]
    maximum = bbox["max"]
    dx = maximum[0] - minimum[0] or 1.0
    dy = maximum[1] - minimum[1] or 1.0
    return [
        clamp((point[0] - minimum[0]) / dx),
        clamp((point[1] - minimum[1]) / dy),
    ]


def _footprint_area(bbox: dict[str, list[float]] | None) -> float:
    if not bbox:
        return 0.0
    minimum = bbox["min"]
    maximum = bbox["max"]
    return abs((maximum[0] - minimum[0]) * (maximum[1] - minimum[1]))
