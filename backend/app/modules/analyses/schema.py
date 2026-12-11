from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
from app.core.config import get_settings

Source = Literal["sms", "whatsapp", "other", "imported"]
Verdict = Literal["safe_signals_found", "suspicious", "needs_review"]


class AnalysisOptions(BaseModel):
    include_threat_lookup: bool = True


class AnalysisRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    message_text: str
    source: Source = "other"
    session_id: str | None = None
    language: str = "auto"
    options: AnalysisOptions = Field(default_factory=AnalysisOptions)

    @field_validator("message_text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Paste a message to analyze.")
        limit = get_settings().max_message_chars
        if len(value) > limit:
            raise ValueError(f"Message exceeds the {limit:,} character limit.")
        return value


class Reason(BaseModel):
    code: str
    label: str
    detail: str
    evidence_kind: str
    confidence: float = Field(ge=0, le=1)


class Check(BaseModel):
    agent: str
    status: str
    model: str | None = None
    model_version: str | None = None
    tools: list[str] = Field(default_factory=list)
    external_lookup: str | None = None


class AnalysisResponse(BaseModel):
    analysis_id: str
    session_id: str
    status: str = "completed"
    source: Source
    verdict: Verdict
    risk_score: float = Field(ge=0, le=1)
    score_kind: str
    summary: str
    reasons: list[Reason]
    recommended_actions: list[str]
    checks: list[Check]
    limitations: list[str]
    created_at: datetime


class FeedbackRequest(BaseModel):
    analysis_id: str | None = None
    rating: Literal["helpful", "not_helpful", "incorrect"]
    comment: str | None = Field(default=None, max_length=1000)
    includes_message: bool = False


class FeedbackResponse(BaseModel):
    status: str


class HistoryResponse(BaseModel):
    items: list[AnalysisResponse]
    next_cursor: str | None = None
