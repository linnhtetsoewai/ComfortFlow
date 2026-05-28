"""
ComfortFlow Grasshopper Exporter

Rhino 8 / Grasshopper Python 3 compatible exporter for structured urban
comfort inputs.

Use this script to export semantic layers from Rhino / Grasshopper instead
of flattening the whole scene into a single OBJ:

- buildings
- trees
- walkways
- plazas
- playgrounds
- waiting areas
- car parks
- ground patches

The output is a single JSON package with local model coordinates and rich
metadata. The backend can later georeference or translate the payload into
Infrared SDK input formats.

Recommended Grasshopper inputs:

- `Export`: boolean trigger wired to a Grasshopper `Button` or `Boolean Toggle`
- `project_name`: text
- `out_dir`: folder path
- `buildings`: meshes or breps
- `tree_points`: point geometry
- `tree_species_keys`: matching species keys, one per tree point
- `tree_overrides`: optional metadata dicts, one per tree point
- `walkways`: breps or meshes, or `(geometry, metadata)` records
- `plazas`: breps or meshes, or `(geometry, metadata)` records
- `playgrounds`: breps or meshes, or `(geometry, metadata)` records
- `waiting_areas`: breps or meshes, or `(geometry, metadata)` records
- `car_parks`: breps or meshes, or `(geometry, metadata)` records
- `ground`: planar surfaces, breps, or meshes
- `origin`: optional model origin point
- `model_units`: usually `meters`
- `notes`: optional text

Optional metadata keys on layer items:

- id
- name
- category
- material
- species
- height_m
- canopy_radius_m
- layer
- notes
- species_key
"""

from __future__ import annotations

import json
import os
import re
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

try:  # Rhino / Grasshopper runtime only.
    from ghpythonlib.componentbase import executingcomponent as component
    import Rhino
    import Rhino.Geometry as rg
except Exception:  # pragma: no cover - allows static validation outside Rhino.
    component = object
    Rhino = None
    rg = None

try:  # Grasshopper UI metadata when running inside a component.
    ghenv.Component.Name = "ComfortFlow Exporter"
    ghenv.Component.NickName = "ComfortFlowExport"
    ghenv.Component.Message = "GH JSON exporter"
except Exception:
    pass


DEFAULT_EXPORT_NAME = "comfortflow_export"


@dataclass
class ExportResult:
    export_path: str
    project_name: str
    counts: dict[str, int]
    warnings: list[str]
    payload: dict[str, Any]


def _slugify(value: str) -> str:
    value = value.strip().lower()
    value = re.sub(r"[^a-z0-9]+", "-", value)
    value = re.sub(r"-+", "-", value).strip("-")
    return value or DEFAULT_EXPORT_NAME


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ensure_list(value: Any) -> list[Any]:
    if value is None:
        return []
    if isinstance(value, list):
        return value
    if isinstance(value, tuple):
        return list(value)
    return [value]


def _unwrap_record(item: Any) -> tuple[Any, dict[str, Any]]:
    """
    Support several Grasshopper wiring styles:

    - raw geometry
    - (geometry, metadata) tuples
    - dicts with {"geometry": ..., ...metadata}
    """
    if isinstance(item, dict):
        geometry = item.get("geometry", item.get("geom", item.get("shape")))
        metadata = {k: v for k, v in item.items() if k not in {"geometry", "geom", "shape"}}
        return geometry, metadata

    if isinstance(item, tuple) and len(item) == 2 and isinstance(item[1], dict):
        return item[0], dict(item[1])

    return item, {}


def _point_to_xyz(point: Any) -> list[float]:
    return [float(point.X), float(point.Y), float(point.Z)]


def _bbox_from_points(points: list[list[float]]) -> dict[str, list[float]]:
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    zs = [p[2] for p in points]
    return {
        "min": [min(xs), min(ys), min(zs)],
        "max": [max(xs), max(ys), max(zs)],
    }


def _geometry_kind(geometry: Any) -> str:
    if geometry is None:
        return "unknown"

    type_name = type(geometry).__name__.lower()
    if "mesh" in type_name:
        return "mesh"
    if "brep" in type_name or "surface" in type_name:
        return "brep"
    if "curve" in type_name or "polyline" in type_name:
        return "curve"
    if "point" in type_name:
        return "point"
    return "geometry"


def _triangulate_mesh(mesh: Any):
    if rg is None:
        return mesh
    if hasattr(mesh, "Faces") and hasattr(mesh.Faces, "ConvertQuadsToTriangles"):
        mesh.Faces.ConvertQuadsToTriangles()
    if hasattr(mesh, "Normals") and hasattr(mesh.Normals, "ComputeNormals"):
        mesh.Normals.ComputeNormals()
    if hasattr(mesh, "Compact"):
        mesh.Compact()
    return mesh


def _brep_to_meshes(brep: Any) -> list[Any]:
    if rg is None:
        return []

    meshing_params = Rhino.Geometry.MeshingParameters.Default if Rhino is not None else None
    if meshing_params is None:
        return []

    try:
        meshes = rg.Mesh.CreateFromBrep(brep, meshing_params)
        return list(meshes or [])
    except Exception:
        return []


def _curve_to_polyline(curve: Any, segments: int = 24) -> list[list[float]]:
    if curve is None:
        return []

    if hasattr(curve, "TryGetPolyline"):
        success, polyline = curve.TryGetPolyline()
        if success and polyline is not None:
            return [[float(pt.X), float(pt.Y), float(pt.Z)] for pt in polyline]

    if hasattr(curve, "DivideByCount"):
        try:
            params = curve.DivideByCount(max(2, segments), True)
            if params:
                points = [curve.PointAt(t) for t in params]
                if not points or points[-1].DistanceTo(points[0]) > 1e-6:
                    points.append(curve.PointAtEnd)
                return [[float(pt.X), float(pt.Y), float(pt.Z)] for pt in points]
        except Exception:
            pass

    if hasattr(curve, "PointAtStart") and hasattr(curve, "PointAtEnd"):
        return [
            [float(curve.PointAtStart.X), float(curve.PointAtStart.Y), float(curve.PointAtStart.Z)],
            [float(curve.PointAtEnd.X), float(curve.PointAtEnd.Y), float(curve.PointAtEnd.Z)],
        ]

    return []


def _mesh_payload(mesh: Any, feature_id: str, metadata: dict[str, Any]) -> dict[str, Any]:
    mesh = _triangulate_mesh(mesh)

    vertices: list[list[float]] = []
    if hasattr(mesh, "Vertices"):
        for vertex in mesh.Vertices:
            vertices.append([float(vertex.X), float(vertex.Y), float(vertex.Z)])

    indices: list[int] = []
    if hasattr(mesh, "Faces"):
        for face in mesh.Faces:
            indices.extend([int(face.A), int(face.B), int(face.C)])

    bbox = _bbox_from_points(vertices) if vertices else None

    payload = {
        "id": feature_id,
        "kind": metadata.get("category", "building"),
        "name": metadata.get("name", feature_id),
        "layer": metadata.get("layer", ""),
        "material": metadata.get("material", ""),
        "geometry_type": "mesh",
        "coordinates": [coord for vertex in vertices for coord in vertex],
        "triangles": indices,
        "vertex_count": len(vertices),
        "face_count": len(indices) // 3,
        "bbox": bbox,
        "metadata": metadata,
    }
    return payload


def _surface_payloads(items: Any, feature_kind: str) -> tuple[list[dict[str, Any]], list[str]]:
    payloads: list[dict[str, Any]] = []
    warnings: list[str] = []

    for index, item in enumerate(_normalise_collection(items), start=1):
        geometry, metadata = _unwrap_record(item)
        feature_id = str(metadata.get("id") or f"{feature_kind}-{index:03d}")

        if geometry is None:
            warnings.append(f"Skipping empty {feature_kind} item at index {index}.")
            continue

        geometry_kind = _geometry_kind(geometry)
        if geometry_kind == "brep":
            meshes = _brep_to_meshes(geometry)
            if not meshes:
                warnings.append(f"Could not mesh {feature_kind} {feature_id}; skipped.")
                continue
            for mesh_index, mesh in enumerate(meshes, start=1):
                payload_id = f"{feature_id}-mesh-{mesh_index:02d}"
                payload = _mesh_payload(mesh, payload_id, {**metadata, "category": feature_kind})
                payload["kind"] = feature_kind
                payload["surface_type"] = feature_kind
                payloads.append(payload)
        elif geometry_kind == "mesh":
            payload = _mesh_payload(geometry, feature_id, {**metadata, "category": feature_kind})
            payload["kind"] = feature_kind
            payload["surface_type"] = feature_kind
            payloads.append(payload)
        else:
            warnings.append(f"Unsupported {feature_kind} geometry for {feature_id}; expected mesh or brep.")

    return payloads, warnings


def _tree_payload(geometry: Any, feature_id: str, metadata: dict[str, Any]) -> dict[str, Any]:
    if geometry is None:
        center = [0.0, 0.0, 0.0]
        bbox = None
    elif _geometry_kind(geometry) == "point" or hasattr(geometry, "X"):
        center = _point_to_xyz(geometry)
        bbox = {"min": center[:], "max": center[:]}
    else:
        pts = _extract_points(geometry)
        center = _centroid(pts) if pts else [0.0, 0.0, 0.0]
        bbox = _bbox_from_points(pts) if pts else None

    canopy_radius = float(metadata.get("canopy_radius_m", metadata.get("radius_m", 2.5)))
    height_m = float(metadata.get("height_m", 6.0))

    return {
        "id": feature_id,
        "kind": "tree",
        "name": metadata.get("name", feature_id),
        "species_key": metadata.get("species_key", metadata.get("species", "")),
        "species": metadata.get("species", ""),
        "geometry_type": "point",
        "coordinates": center,
        "canopy_radius_m": canopy_radius,
        "height_m": height_m,
        "bbox": bbox,
        "metadata": metadata,
    }


def _extract_points(geometry: Any) -> list[list[float]]:
    if geometry is None:
        return []

    if hasattr(geometry, "Vertices"):
        return [[float(v.X), float(v.Y), float(v.Z)] for v in geometry.Vertices]

    if hasattr(geometry, "TryGetPolyline"):
        success, polyline = geometry.TryGetPolyline()
        if success and polyline is not None:
            return [[float(pt.X), float(pt.Y), float(pt.Z)] for pt in polyline]

    if hasattr(geometry, "PointAtStart") and hasattr(geometry, "PointAtEnd"):
        return _curve_to_polyline(geometry)

    if hasattr(geometry, "X"):
        return [_point_to_xyz(geometry)]

    return []


def _centroid(points: list[list[float]]) -> list[float]:
    if not points:
        return [0.0, 0.0, 0.0]
    count = float(len(points))
    return [
        sum(p[0] for p in points) / count,
        sum(p[1] for p in points) / count,
        sum(p[2] for p in points) / count,
    ]


def _feature_payload(
    geometry: Any,
    feature_id: str,
    feature_kind: str,
    metadata: dict[str, Any],
) -> dict[str, Any]:
    geometry_kind = _geometry_kind(geometry)
    coords = _extract_points(geometry)

    if geometry_kind == "point" and coords:
        coordinates = coords[0]
        geometry_type = "Point"
    elif geometry_kind == "curve":
        coordinates = coords
        geometry_type = "LineString"
    elif geometry_kind in {"brep", "mesh"} and coords:
        coordinates = coords
        geometry_type = "Polygon" if feature_kind == "ground" else "MultiPoint"
    else:
        coordinates = coords
        geometry_type = "GeometryCollection"

    bbox = _bbox_from_points(coords) if coords else None

    return {
        "id": feature_id,
        "kind": feature_kind,
        "name": metadata.get("name", feature_id),
        "geometry_type": geometry_type,
        "coordinates": coordinates,
        "bbox": bbox,
        "metadata": metadata,
    }


def _normalise_collection(items: Any) -> list[Any]:
    return _ensure_list(items)


def _project_origin(origin: Any) -> dict[str, float] | None:
    if origin is None:
        return None
    if hasattr(origin, "X"):
        return {"x": float(origin.X), "y": float(origin.Y), "z": float(origin.Z)}
    if isinstance(origin, dict):
        return {
            "x": float(origin.get("x", 0.0)),
            "y": float(origin.get("y", 0.0)),
            "z": float(origin.get("z", 0.0)),
        }
    return None


def build_export_payload(
    project_name: str,
    buildings: Any = None,
    trees: Any = None,
    walkways: Any = None,
    plazas: Any = None,
    playgrounds: Any = None,
    waiting_areas: Any = None,
    car_parks: Any = None,
    ground: Any = None,
    origin: Any = None,
    model_units: str = "meters",
    notes: str = "",
) -> dict[str, Any]:
    building_payloads: list[dict[str, Any]] = []
    tree_payloads: list[dict[str, Any]] = []
    walkway_payloads: list[dict[str, Any]] = []
    plaza_payloads: list[dict[str, Any]] = []
    playground_payloads: list[dict[str, Any]] = []
    waiting_payloads: list[dict[str, Any]] = []
    car_park_payloads: list[dict[str, Any]] = []
    ground_payloads: list[dict[str, Any]] = []
    warnings: list[str] = []

    for index, item in enumerate(_normalise_collection(buildings), start=1):
        geometry, metadata = _unwrap_record(item)
        feature_id = str(metadata.get("id") or f"building-{index:03d}")

        if geometry is None:
            warnings.append(f"Skipping empty building item at index {index}.")
            continue

        if _geometry_kind(geometry) == "brep":
            meshes = _brep_to_meshes(geometry)
            if not meshes:
                warnings.append(f"Could not mesh building {feature_id}; skipped.")
                continue
            for mesh_index, mesh in enumerate(meshes, start=1):
                payload_id = f"{feature_id}-mesh-{mesh_index:02d}"
                building_payloads.append(_mesh_payload(mesh, payload_id, metadata))
        elif _geometry_kind(geometry) == "mesh":
            building_payloads.append(_mesh_payload(geometry, feature_id, metadata))
        else:
            warnings.append(f"Unsupported building geometry for {feature_id}; expected mesh or brep.")

    for index, item in enumerate(_normalise_collection(trees), start=1):
        geometry, metadata = _unwrap_record(item)
        feature_id = str(metadata.get("id") or f"tree-{index:03d}")
        tree_payloads.append(_tree_payload(geometry, feature_id, metadata))

    walkway_payloads, walkway_warnings = _surface_payloads(walkways, "walkway")
    plaza_payloads, plaza_warnings = _surface_payloads(plazas, "plaza")
    playground_payloads, playground_warnings = _surface_payloads(playgrounds, "playground")
    waiting_payloads, waiting_warnings = _surface_payloads(waiting_areas, "waiting-area")
    car_park_payloads, car_park_warnings = _surface_payloads(car_parks, "car-park")
    warnings.extend(walkway_warnings)
    warnings.extend(plaza_warnings)
    warnings.extend(playground_warnings)
    warnings.extend(waiting_warnings)
    warnings.extend(car_park_warnings)

    for index, item in enumerate(_normalise_collection(ground), start=1):
        geometry, metadata = _unwrap_record(item)
        feature_id = str(metadata.get("id") or f"ground-{index:03d}")
        ground_payloads.append(_feature_payload(geometry, feature_id, "ground", metadata))

    payload = {
        "schema": "comfortflow.rhino_export.v1",
        "project": {
            "name": project_name,
            "slug": _slugify(project_name),
            "created_at": _now_iso(),
            "notes": notes,
        },
        "space": {
            "coordinate_space": "model-local",
            "units": model_units,
            "origin": _project_origin(origin),
        },
        "layers": {
            "buildings": building_payloads,
            "trees": tree_payloads,
            "walkways": walkway_payloads,
            "plazas": plaza_payloads,
            "playgrounds": playground_payloads,
            "waiting_areas": waiting_payloads,
            "car_parks": car_park_payloads,
            "ground": ground_payloads,
        },
        "summary": {
            "building_count": len(building_payloads),
            "tree_count": len(tree_payloads),
            "walkway_count": len(walkway_payloads),
            "plaza_count": len(plaza_payloads),
            "playground_count": len(playground_payloads),
            "waiting_area_count": len(waiting_payloads),
            "car_park_count": len(car_park_payloads),
            "ground_count": len(ground_payloads),
        },
        "warnings": warnings,
        "export_id": str(uuid.uuid4()),
    }
    return payload


def export_package_to_disk(payload: dict[str, Any], out_dir: str, project_name: str) -> str:
    target_dir = Path(out_dir).expanduser().resolve()
    target_dir.mkdir(parents=True, exist_ok=True)

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    file_name = f"{_slugify(project_name)}-{timestamp}.json"
    export_path = target_dir / file_name
    export_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return str(export_path)


def run_export(
    run: bool,
    project_name: str,
    out_dir: str,
    buildings: Any = None,
    tree_points: Any = None,
    tree_species_keys: Any = None,
    tree_overrides: Any = None,
    walkways: Any = None,
    plazas: Any = None,
    playgrounds: Any = None,
    waiting_areas: Any = None,
    car_parks: Any = None,
    ground: Any = None,
    origin: Any = None,
    model_units: str = "meters",
    notes: str = "",
) -> ExportResult:
    if not run:
        payload = build_export_payload(
            project_name=project_name,
            buildings=buildings,
            trees=_compose_tree_records(tree_points, tree_species_keys, tree_overrides),
            walkways=walkways,
            plazas=plazas,
            playgrounds=playgrounds,
            waiting_areas=waiting_areas,
            car_parks=car_parks,
            ground=ground,
            origin=origin,
            model_units=model_units,
            notes=notes,
        )
        return ExportResult(
            export_path="",
            project_name=project_name,
            counts=payload["summary"],
            warnings=payload["warnings"],
            payload=payload,
        )

    payload = build_export_payload(
        project_name=project_name,
        buildings=buildings,
        trees=_compose_tree_records(tree_points, tree_species_keys, tree_overrides),
        walkways=walkways,
        plazas=plazas,
        playgrounds=playgrounds,
        waiting_areas=waiting_areas,
        car_parks=car_parks,
        ground=ground,
        origin=origin,
        model_units=model_units,
        notes=notes,
    )
    export_path = export_package_to_disk(payload, out_dir, project_name)
    return ExportResult(
        export_path=export_path,
        project_name=project_name,
        counts=payload["summary"],
        warnings=payload["warnings"],
        payload=payload,
    )


def _compose_tree_records(tree_points: Any, tree_species_keys: Any, tree_overrides: Any) -> list[dict[str, Any]]:
    points = _ensure_list(tree_points)
    species_keys = _ensure_list(tree_species_keys)
    overrides = _ensure_list(tree_overrides)
    records: list[dict[str, Any]] = []

    for index, point in enumerate(points, start=1):
        species_key = str(species_keys[index - 1]).strip().lower() if index - 1 < len(species_keys) else ""
        metadata: dict[str, Any] = {
            "id": f"tree-{index:03d}",
            "species_key": species_key,
            "species": species_key,
            "name": f"Tree {index:03d}",
            "category": "tree",
        }
        if index - 1 < len(overrides) and isinstance(overrides[index - 1], dict):
            metadata.update(overrides[index - 1])
        records.append({
            "geometry": point,
            **metadata,
        })

    return records


class CustomComponent(component):
    def RunScript(
        self,
        Export: bool,
        project_name: str,
        out_dir: str,
        buildings: Any,
        tree_points: list[Rhino.Geometry.Point3d],
        tree_species_keys: list[str],
        tree_overrides: Any,
        walkways: list[Rhino.Geometry.Mesh],
        plazas: list[Rhino.Geometry.Mesh],
        playgrounds: list[Rhino.Geometry.Mesh],
        waiting_areas: list[Rhino.Geometry.Mesh],
        car_parks: list[Rhino.Geometry.Mesh],
        ground: list[Rhino.Geometry.Mesh],
        origin: Any,
        model_units: str,
        notes: str,
    ):
        """
        Individual-input Grasshopper component.

        Wire a Grasshopper Button or Boolean Toggle into `Export`.
        """
        result = run_export(
            run=bool(Export),
            project_name=str(project_name or "ComfortFlow Study"),
            out_dir=str(out_dir or os.path.join(os.getcwd(), "exports")),
            buildings=buildings,
            tree_points=tree_points,
            tree_species_keys=tree_species_keys,
            tree_overrides=tree_overrides,
            walkways=walkways,
            plazas=plazas,
            playgrounds=playgrounds,
            waiting_areas=waiting_areas,
            car_parks=car_parks,
            ground=ground,
            origin=origin,
            model_units=str(model_units or "meters"),
            notes=str(notes or ""),
        )

        export_json = json.dumps(result.payload, indent=2)
        return result.export_path, export_json, result.counts, result.warnings


# -----------------------------------------------------------------------------
# Grasshopper usage
# -----------------------------------------------------------------------------
# In a GhPython / Python 3 component, wire inputs named:
#   Export, project_name, out_dir, buildings, tree_points, tree_species_keys,
#   tree_overrides, walkways, plazas, playgrounds, waiting_areas, car_parks,
#   ground, origin, model_units, notes
#
# Then set outputs named:
#   export_path, export_json, summary, warnings
#
# Example:
#   result = run_export(Export, project_name, out_dir, buildings, tree_points, tree_species_keys, tree_overrides, walkways, plazas, playgrounds, waiting_areas, car_parks, ground, origin, model_units, notes)
#   export_path = result.export_path
#   export_json = json.dumps(result.payload, indent=2)
#   summary = result.counts
#   warnings = result.warnings
#
if __name__ == "__main__":  # pragma: no cover
    # Running outside Rhino is only for syntax checks and local debugging.
    demo = run_export(
        run=False,
        project_name="ComfortFlow Demo",
        out_dir=os.path.join(os.getcwd(), "exports"),
    )
    print(json.dumps(demo.payload, indent=2))
