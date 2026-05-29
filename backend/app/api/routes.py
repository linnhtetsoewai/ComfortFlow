from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from app.config import Settings, get_settings
from app.infrared_client import InfraredClient
from app.analyses.dashboard import build_dashboard_response, load_dashboard_source, load_mock_city
from app.api.tree_library_routes import router as tree_library_router
from app.models.comfort import LiveAnalysisRequest

router = APIRouter()
router.include_router(tree_library_router)


def get_infrared_client(settings: Settings = Depends(get_settings)) -> InfraredClient:
    return InfraredClient(settings)


@router.get("/health")
def health(settings: Settings = Depends(get_settings)) -> dict[str, str]:
    return {
        "status": "ok",
        "app": settings.app_name,
        "mode": settings.app_env,
    }


@router.get("/dashboard")
def dashboard(settings: Settings = Depends(get_settings)) -> dict:
    export_path = settings.resolved_rhino_export_path
    if export_path is not None and export_path.exists():
        source = load_dashboard_source(export_path)
    else:
        source = load_mock_city(settings.resolved_mock_data_path)
    return build_dashboard_response(source).model_dump(mode="json")


@router.get("/analysis/{analysis_name}")
def analysis(
    analysis_name: str,
    client: InfraredClient = Depends(get_infrared_client),
) -> dict:
    analysis_map = {
        "thermal_comfort_index": client.thermal_comfort_index,
        "wind_speed": client.wind_speed,
        "pedestrian_wind_comfort": client.pedestrian_wind_comfort,
        "direct_sun_hours": client.direct_sun_hours,
        "solar_radiation": client.solar_radiation,
        "sky_view_factors": client.sky_view_factors,
    }
    handler = analysis_map.get(analysis_name)
    if handler is None:
        raise HTTPException(status_code=404, detail={"error": "unknown_analysis", "analysis_name": analysis_name})
    return handler().payload


@router.post("/analysis/live/thermal_comfort_index_notebook")
def live_utci_notebook_analysis(
    request: LiveAnalysisRequest,
    client: InfraredClient = Depends(get_infrared_client),
) -> dict:
    result = client.run_utci_notebook_analysis(request)
    return result.payload


@router.post("/analysis/live/direct_sun_hours")
def live_direct_sun_hours_analysis(
    request: LiveAnalysisRequest,
    client: InfraredClient = Depends(get_infrared_client),
) -> dict:
    result = client.direct_sun_hours_analysis(request)
    return result.payload


@router.post("/analysis/live/{analysis_name}")
def live_analysis(
    analysis_name: str,
    request: LiveAnalysisRequest,
    client: InfraredClient = Depends(get_infrared_client),
) -> dict:
    result = client.run_live_analysis(analysis_name, request)
    return result.payload


@router.get("/mock/city")
def mock_city(settings: Settings = Depends(get_settings)) -> dict:
    return load_mock_city(settings.resolved_mock_data_path)
