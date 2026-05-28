# ComfortFlow Rhino / Grasshopper Export

Use [ComfortFlow_GH_Exporter.py](./ComfortFlow_GH_Exporter.py) inside a Rhino 8 Grasshopper Python 3 component.

## Recommended Inputs

- `run`: boolean toggle
- `project_name`: text
- `out_dir`: folder path on disk
- `buildings`: meshes or breps
- `trees`: points, meshes, breps, or `(geometry, metadata)` records
- `pathways`: curves, polylines, or `(geometry, metadata)` records
- `ground`: planar surfaces, breps, curves, or `(geometry, metadata)` records
- `origin`: optional model origin point
- `model_units`: usually `meters`
- `notes`: optional text

## Recommended Metadata

When possible, wrap items as dictionaries or `(geometry, metadata)` tuples so the exporter can preserve semantics.

Example metadata:

- `id`
- `name`
- `category`
- `material`
- `species`
- `height_m`
- `canopy_radius_m`
- `layer`
- `notes`

## Output

The exporter writes one JSON file with:

- project metadata
- model-local coordinate space
- separate `buildings`, `trees`, `pathways`, and `ground` layers
- summary counts
- warnings

## Why This Approach

This keeps the model semantically rich for ComfortFlow and is easier to convert into Infrared SDK inputs than a raw OBJ dump.
