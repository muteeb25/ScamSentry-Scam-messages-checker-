from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Index, String, Text, UniqueConstraint, create_engine, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


class Analysis(Base):
    __tablename__ = "analyses"
    __table_args__ = (Index("uq_analyses_session_idempotency", "session_id", "idempotency_key", unique=True),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    session_id: Mapped[str] = mapped_column(String(36), index=True)
    source: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default="completed")
    message_ciphertext: Mapped[str | None] = mapped_column(Text, nullable=True)
    message_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    verdict: Mapped[str] = mapped_column(String(30))
    risk_score: Mapped[float] = mapped_column(Float)
    score_kind: Mapped[str] = mapped_column(String(50))
    result: Mapped[dict] = mapped_column(JSON().with_variant(JSONB, "postgresql"))
    graph_thread_id: Mapped[str] = mapped_column(String(36), index=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(200), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class AnalysisEvent(Base):
    __tablename__ = "analysis_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    analysis_id: Mapped[str] = mapped_column(ForeignKey("analyses.id", ondelete="CASCADE"), index=True)
    event_type: Mapped[str] = mapped_column(String(30))
    agent_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    status: Mapped[str] = mapped_column(String(20))
    metadata_json: Mapped[dict] = mapped_column("metadata", JSON().with_variant(JSONB, "postgresql"), default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class Feedback(Base):
    __tablename__ = "feedback"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    analysis_id: Mapped[str | None] = mapped_column(ForeignKey("analyses.id", ondelete="SET NULL"), nullable=True)
    session_id: Mapped[str] = mapped_column(String(36), index=True)
    rating: Mapped[str] = mapped_column(String(30))
    comment: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    includes_message: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class WhatsAppChat(Base):
    __tablename__ = "whatsapp_chats"
    __table_args__ = (Index("ix_whatsapp_chats_session_recent", "session_id", "last_message_at"),)

    session_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    chat_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    last_message_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class WhatsAppMessage(Base):
    __tablename__ = "whatsapp_messages"
    __table_args__ = (
        UniqueConstraint("session_id", "chat_id", "provider_message_id", name="uq_whatsapp_message_session_chat"),
        Index("ix_whatsapp_messages_chat_recent", "session_id", "chat_id", "sent_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    session_id: Mapped[str] = mapped_column(String(36), index=True)
    chat_id: Mapped[str] = mapped_column(String(64), index=True)
    provider_message_id: Mapped[str] = mapped_column(String(200))
    text: Mapped[str] = mapped_column(Text)
    from_me: Mapped[bool] = mapped_column(default=False)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


def make_engine():
    url = get_settings().database_url
    kwargs = {"check_same_thread": False} if url.startswith("sqlite") else {}
    return create_engine(url, connect_args=kwargs, pool_pre_ping=True)


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


def init_db():
    Base.metadata.create_all(engine)


def delete_analysis(analysis_id: str, session_id: str) -> bool:
    with SessionLocal.begin() as db:
        record = db.scalar(select(Analysis).where(Analysis.id == analysis_id, Analysis.session_id == session_id))
        if not record:
            return False
        db.query(AnalysisEvent).filter_by(analysis_id=analysis_id).delete(synchronize_session=False)
        db.query(Feedback).filter_by(analysis_id=analysis_id).delete(synchronize_session=False)
        db.delete(record)
    return True


def delete_session_data(session_id: str) -> None:
    with SessionLocal.begin() as db:
        db.query(Feedback).filter_by(session_id=session_id).delete()
        rows = db.scalars(select(Analysis.id).where(Analysis.session_id == session_id)).all()
        if rows:
            db.query(AnalysisEvent).filter(AnalysisEvent.analysis_id.in_(rows)).delete(synchronize_session=False)
        db.query(Analysis).filter_by(session_id=session_id).delete(synchronize_session=False)


def delete_whatsapp_data(session_id: str) -> None:
    with SessionLocal.begin() as db:
        db.query(WhatsAppMessage).filter_by(session_id=session_id).delete(synchronize_session=False)
        db.query(WhatsAppChat).filter_by(session_id=session_id).delete(synchronize_session=False)


def expire_old_data() -> int:
    with SessionLocal.begin() as db:
        expired = db.query(Analysis).filter(Analysis.expires_at < datetime.now(timezone.utc))
        count = expired.count()
        expired.delete(synchronize_session=False)
        return count
