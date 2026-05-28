from enum import Enum
from typing import Any

from pydantic import BaseModel, Field


class AnalysisName(str, Enum):
    thermal_comfort_index = "thermal_comfort_index"
    wind_speed = "wind_speed"
    pedestrian_wind_comfort = "pedestrian_wind_comfort"
    direct_sun_hours = "direct_sun_hours"
    solar_radiation = "solar_radiation"
    sky_view_factors = "sky_view_factors"


class ComfortClass(str, Enum):
    cool_oasis = "Cool Oasis"
    wind_relief_zone = "Wind Relief Zone"
    comfortable = "Comfortable"
    thermal_fatigue_zone = "Thermal Fatigue Zone"
    heat_trap = "Heat Trap"
    false_shade = "False Shade"
    wind_discomfort_zone = "Wind Discomfort Zone"


class Point2D(BaseModel):
    x: float
    y: float


class CityFeature(BaseModel):
    id: str
    kind: str
    name: str
    center: Point2D
    properties: dict[str, Any] = Field(default_factory=dict)


class LayerToggle(BaseModel):
    id: str
    label: str
    enabled: bool


class TimeFrame(BaseModel):
    label: str
    hour: int
    minute: int = 0


class TimePeriodInput(BaseModel):
    start_month: int = Field(ge=1, le=12)
    start_day: int = Field(ge=1, le=31)
    start_hour: int = Field(ge=0, le=23)
    end_month: int = Field(ge=1, le=12)
    end_day: int = Field(ge=1, le=31)
    end_hour: int = Field(ge=0, le=23)


class LiveAnalysisRequest(BaseModel):
    latitude: float = 48.1983
    longitude: float = 11.575
    area_size_m: int = 500
    footprint_side_m: int | None = None
    radius_m: int | None = None
    wind_speed: int = 10
    wind_direction: int = 180
    weather_radius_km: int = 50
    weather_file_uuid: str | None = None
    time_period: TimePeriodInput | None = None
    scene: dict[str, Any] | None = None
    criteria: str = "lawson-lddc"
    subtype: str = "heat-stress"


class ComfortSample(BaseModel):
    feature_id: str
    utci: float
    wind_comfort: float
    shade: float
    irradiance: float
    svf: float
    comfort_flow_index: float
    classification: ComfortClass
    penalties: list[str] = Field(default_factory=list)


class TreeROI(BaseModel):
    zone_id: str
    label: str
    utci_reduction_c: float
    comfort_hours_added: float
    wind_blockage_penalty: float
    thermal_roi_score: float
    recommended_species: list[str]
    placement_reason: str


class RoutePreviewNode(BaseModel):
    id: str
    label: str
    score: float
    classification: ComfortClass


class DashboardResponse(BaseModel):
    scenario_id: str
    city_name: str
    summary: dict[str, Any]
    layers: list[LayerToggle]
    time_frames: list[TimeFrame]
    features: list[CityFeature]
    comfort_samples: list[ComfortSample]
    tree_roi: list[TreeROI]
    route_preview: list[RoutePreviewNode]
    mock_source: str
    scene: dict[str, Any] = Field(default_factory=dict)
