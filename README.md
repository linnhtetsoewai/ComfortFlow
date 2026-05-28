# ComfortFlow

Human-centric urban microclimate intelligence platform combining UTCI, wind comfort, solar exposure, irradiance, SVF, and dynamic shading analysis into semantic urban comfort mapping.

## Overview

ComfortFlow is designed to help teams explore and communicate urban comfort conditions through a combined backend, frontend, and Rhino/Grasshopper workflow. The project is structured to stay open-source friendly and easy to extend.

## What’s In The Repo

- `backend/` - Python API and comfort-analysis logic
- `frontend/` - Node.js app for the user interface
- `rhino/` - Rhino and Grasshopper support scripts
- `dataExport/` - generated analysis exports and simulation outputs
- `ref/` - reference material and supporting assets

## Branch Workflow

- `main` - stable, release-ready work
- `develop` - integration branch for ongoing work
- `feature/*` - focused feature branches

## Local Setup

### Backend

```powershell
cd backend
python -m pip install -r requirements.txt
copy .env.example .env
```

### Frontend

```powershell
cd frontend
npm install
copy .env.example .env
```

## Notes

- Keep secrets out of the repository.
- Commit generated exports only when they are intentionally part of the project history.
- Prefer small, descriptive commits on feature branches.

## License

MIT

### `GET /api/v1/health`

Returns service status.

### `GET /api/v1/dashboard`

Returns the full dashboard payload used by the frontend.

### `GET /api/v1/analysis/{analysis_name}`

Supported analysis names:

- `thermal_comfort_index`
- `wind_speed`
- `pedestrian_wind_comfort`
- `direct_sun_hours`
- `solar_radiation`
- `sky_view_factors`

### `GET /api/v1/mock/city`

Returns the raw mock climate dataset.

### `GET /api/v1/trees/library`

Returns the built-in tree species library used by ComfortFlow for tree ROI and planting guidance.

## Mock API Response Shape

### Dashboard

```json
{
  "scenario_id": "downtown-core-summer",
  "city_name": "ComfortFlow District",
  "summary": {
    "peak_heat_trap": "Central plaza and west-facing hardscape corridor",
    "best_refuge": "Canopy-lined riverwalk",
    "dominant_risk": "False shade over high-irradiance paving"
  },
  "layers": [
    { "id": "utci", "label": "UTCI", "enabled": true }
  ],
  "comfort_samples": [
    {
      "feature_id": "node-riverwalk",
      "utci": 26.4,
      "wind_comfort": 0.89,
      "shade": 0.77,
      "irradiance": 0.32,
      "svf": 0.41,
      "comfort_flow_index": 0.81,
      "classification": "Cool Oasis",
      "penalties": []
    }
  ],
  "tree_roi": [
    {
      "zone_id": "tree-zone-riverwalk",
      "label": "Riverwalk shade densification",
      "utci_reduction_c": 2.8,
      "comfort_hours_added": 1.9,
      "wind_blockage_penalty": 0.12,
      "thermal_roi_score": 0.91
    }
  ]
}
```

### Analysis Example

```json
{
  "analysis_name": "thermal_comfort_index",
  "feature_key": "comfort_samples",
  "results": []
}
```

## Comfort Classification

The app uses a lightweight weighted interpretation layer:

```text
Comfort Flow Index =
0.45 UTCI
0.20 Wind Comfort
0.15 Shade
0.10 Irradiance
0.10 SVF
minus penalties
```

This is a visualization and decision-support score, not a scientific replacement for UTCI.

## Tree ROI Placeholder Logic

The MVP includes placeholder outputs for:

- UTCI reduction
- added comfort hours
- wind blockage penalty
- thermal ROI score
- recommended tree placement zones

## Rhino / Grasshopper Export

If your source model lives in Rhino or Grasshopper, use the structured exporter in
[`rhino/ComfortFlow_GH_Exporter.py`](./rhino/ComfortFlow_GH_Exporter.py).

That exporter is better than raw OBJ when you have multiple semantic layers:

- buildings
- trees
- pathways
- ground patches

It writes a single JSON package with local coordinates and metadata, which the backend can later translate into Infrared SDK inputs.

The backend dashboard will prefer a Rhino export automatically when one exists in `dataExport/`, or you can point it at a specific file with `RHINO_EXPORT_PATH`.

Usage notes:

- Rhino 8 Grasshopper Python 3 is the intended runtime
- wire category-separated geometry into the exporter
- keep units in meters if possible
- preserve metadata like species, material, and layer names

## Infrared SDK Integration

The backend is prepared for the Infrared SDK using:

- `INFRARED_API_KEY` in `backend/.env` or the backend environment
- a dedicated `infrared_client.py` adapter
- mock JSON fallback for local development
- the live UTCI endpoint at `POST /api/v1/analysis/live/thermal_comfort_index`

For UTCI specifically, the live path currently needs:

- an API key
- a latitude / longitude pair
- either a `weather_file_uuid` or a weather lookup radius
- a `time_period` when you want something other than the default June daytime window
- geometry data from the Rhino export or dashboard scene payload so buildings, vegetation, and ground layers can be sent to Infrared

The SDK methods already wired or inspected for this first pass are:

- `weather.get_weather_file_from_location`
- `weather.get_weather_file_from_identifier`
- `weather.filter_weather_data`
- `buildings.get_area`
- `vegetation.get_area`
- `ground_materials.get_area`
- `run_area_and_wait`
- `preview_area`
- `merge_area_jobs`

The frontend never receives the API key.

## Validation

The project was validated with:

- `python -m compileall backend/app`
- FastAPI `TestClient` checks against:
  - `/`
  - `/api/v1/health`
  - `/api/v1/dashboard`
  - `/api/v1/analysis/thermal_comfort_index`
- `npm run build`

## Notes

- The dashboard currently uses mock climate data, but the API contract is ready for Infrared-backed results.
- The UI is deliberately modular so map rendering, routing preview, tree ROI, and future data layers can evolve independently.
- The visual style is cinematic and consultant-friendly, while keeping the architecture simple enough for a hackathon MVP.
