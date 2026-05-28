from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "ComfortFlow"
    app_env: str = "development"
    api_v1_prefix: str = "/api/v1"
    infrared_api_key: str | None = Field(default=None, alias="INFRARED_API_KEY")
    mock_data_path: str = "app/data/mock_city.json"
    rhino_export_path: str | None = Field(default=None, alias="RHINO_EXPORT_PATH")
    weather_radius_km: int = 50
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def resolved_mock_data_path(self) -> Path:
        return Path(__file__).resolve().parent / self.mock_data_path.replace("app/", "")

    @property
    def resolved_rhino_export_path(self) -> Path | None:
        if not self.rhino_export_path:
            return self._latest_export_path()

        candidate = Path(self.rhino_export_path).expanduser()
        if not candidate.is_absolute():
            candidate = Path(__file__).resolve().parents[2] / candidate
        if candidate.is_dir():
            latest = self._latest_export_path(candidate)
            if latest is not None:
                return latest
        return candidate if candidate.exists() else None

    def _latest_export_path(self, directory: Path | None = None) -> Path | None:
        root = directory or Path(__file__).resolve().parents[2] / "dataExport"
        if not root.exists() or not root.is_dir():
            return None
        candidates = sorted(
            (path for path in root.glob("*.json") if path.is_file()),
            key=lambda path: path.stat().st_mtime,
            reverse=True,
        )
        return candidates[0] if candidates else None


@lru_cache
def get_settings() -> Settings:
    return Settings()
