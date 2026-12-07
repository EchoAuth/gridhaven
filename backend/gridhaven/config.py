from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PLACEHOLDER_SECRET_KEYS = {"change-me", "changeme", "change_me", "replace-me"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="GRIDHAVEN_", populate_by_name=True)

    app_name: str = "Gridhaven"
    port: int = 8080
    data_dir: Path = Path("./data")
    secret_key: str
    cf_tunnel_token: str = Field(default="", validation_alias="CF_TUNNEL_TOKEN")
    tunnel_metrics_url: str = ""
    tunnel_timeout_s: float = 2.0
    static_dir: Path | None = None
    agent_latest_version: str | None = None
    agent_dist_dir: Path | None = Path(__file__).resolve().parents[2] / "agent" / "dist"
    database_url: str | None = None
    seed_demo: bool = False
    checks_enabled: bool = True
    check_retention_days: int = 14
    check_tick_s: float = 1.0
    observation_ttl_hours: int = 24
    snmp_enabled: bool = True
    scan_max_hosts: int = 1024
    scan_prefer_nmap: bool = True
    alerts_enabled: bool = True
    alert_fold_grace_s: int = 30
    alert_max_attempts: int = 6
    timezone: str = "UTC"
    session_days: int = 14
    cookie_secure: bool = False
    login_max_failures: int = 5
    login_window_s: int = 300
    setup_token: str = ""
    floor_plan_max_bytes: int = 10 * 1024 * 1024
    media_max_bytes: int = 20 * 1024 * 1024
    log_max_rows_per_node: int = 50000
    log_retention_days: int = 30
    config_max_bytes: int = 1024 * 1024
    agent_metrics_raw_hours: int = 48
    agent_metrics_5m_days: int = 7
    agent_metrics_days: int = 30
    agent_rate_per_min: int = 12
    agent_ingest_per_s: float = 50
    agent_ingest_burst: int = 100
    agent_jitter_pct: int = 10
    agent_metric_flush_ms: int = 1000
    agent_metric_batch_max: int = 500
    agent_rollout_pct: int = 100

    @field_validator("secret_key")
    @classmethod
    def _reject_placeholder_key(cls, v: str) -> str:
        if v.strip().lower() in PLACEHOLDER_SECRET_KEYS:
            raise ValueError(
                "GRIDHAVEN_SECRET_KEY is still the placeholder; "
                "generate a value with `openssl rand -hex 32`"
            )
        return v

    @field_validator("agent_rollout_pct")
    @classmethod
    def _clamp_rollout(cls, v: int) -> int:
        return max(0, min(100, v))

    @property
    def db_url(self) -> str:
        return self.database_url or f"sqlite:///{self.data_dir}/gridhaven.db"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
