from functools import lru_cache

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "sqlite:///./scam_checker.db"
    max_message_chars: int = Field(default=10_000, ge=1, le=100_000)
    message_retention_days: int = Field(default=7, ge=1, le=3_650)
    classifier_model_version: str = "rules-v4-dataset-informed"
    risk_review_threshold: float = Field(default=0.25, ge=0, le=1)
    risk_suspicious_threshold: float = Field(default=0.58, ge=0, le=1)
    llm_api_key: str | None = None
    llm_model: str = "gpt-4o-mini"
    llm_base_url: str | None = None
    threat_intel_api_key: str | None = None
    cors_origins: str = "http://localhost:3000"
    whatsapp_internal_token: str | None = None
    whatsapp_service_url: str = "http://127.0.0.1:8765"

    @model_validator(mode="after")
    def validate_threshold_order(self):
        if self.risk_suspicious_threshold <= self.risk_review_threshold:
            raise ValueError("RISK_SUSPICIOUS_THRESHOLD must be greater than RISK_REVIEW_THRESHOLD.")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
