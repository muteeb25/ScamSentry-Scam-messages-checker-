import asyncio
import json
import logging
import re
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from fastapi import APIRouter, Header, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import Analysis, AnalysisEvent, Feedback, SessionLocal, delete_analysis, delete_session_data
from app.modules.analyses.graph import get_graph
from app.modules.analyses.schema import AnalysisRequest, AnalysisResponse, FeedbackRequest

router = APIRouter(prefix="/api/v1")
logger = logging.getLogger(__name__)


def session_key(value: str | None) -> str:
    if value:
        try:
            return str(UUID(value))
        except ValueError as exc:
            raise HTTPException(400, "Invalid session identifier.") from exc
    return str(uuid4())


async def analyze(body: AnalysisRequest, sid: str, idempotency_key: str | None = None) -> dict:
    settings = get_settings()
    if len(body.message_text) > settings.max_message_chars:
        raise HTTPException(422, f"Message must be {settings.max_message_chars:,} characters or fewer.")
    aid = str(uuid4())
    thread_id = aid
    try:
        state = await asyncio.wait_for(get_graph().ainvoke(
            {"analysis_id": aid, "message_text": body.message_text, "source": body.source,
             "options": body.options.model_dump()}, {"configurable": {"thread_id": thread_id}}), timeout=10)
        output = state.get("output")
        if not output:
            raise RuntimeError("No graph output")
    except Exception:
        logger.exception("Analysis graph failed; using a needs-review fallback.")
        output = {"verdict": "needs_review", "risk_score": 0.5, "score_kind": "unavailable",
                  "summary": "A full assessment could not be completed. Verify independently before acting.",
                  "reasons": [], "checks": [{"agent": "ml_risk_agent", "status": "failed"},
                                               {"agent": "evidence_explanation_agent", "status": "failed"}],
                  "limitations": ["An analysis component did not respond in time or returned an invalid result."]}
    now = datetime.now(timezone.utc)
    result = AnalysisResponse(analysis_id=aid, session_id=sid, source=body.source, created_at=now,
                              recommended_actions=actions(output["verdict"]), **output)
    save_result(result, body, sid, thread_id, now, idempotency_key)
    # The graph checkpoint served its purpose for the run; avoid retaining raw message text in graph memory.
    await drop_checkpoint(thread_id)
    return result.model_dump(mode="json")


def actions(verdict: str) -> list[str]:
    if verdict == "suspicious":
        return ["Do not click links or reply to this message.", "Never share a one-time code, password, or PIN.", "Contact the organization through its official app, website, or a number you already trust."]
    if verdict == "needs_review":
        return ["Pause before clicking, paying, or sharing information.", "Verify through an official contact method you already trust.", "Never share a one-time code or password with someone who contacts you."]
    return ["No strong signals were found, but this is not a safety guarantee.", "Use the organization's official app or a trusted contact method if anything feels unexpected."]


def save_result(result: AnalysisResponse, body: AnalysisRequest, sid: str, thread_id: str, now: datetime, idempotency_key: str | None = None):
    settings = get_settings()
    with SessionLocal.begin() as db:
        db.add(Analysis(id=result.analysis_id, session_id=sid, source=body.source, status="completed",
                        message_ciphertext=None, message_fingerprint=None,
                        verdict=result.verdict, risk_score=result.risk_score, score_kind=result.score_kind,
                        result=result.model_dump(mode="json"), graph_thread_id=thread_id,
                        created_at=now, expires_at=now + timedelta(days=settings.message_retention_days),
                        idempotency_key=idempotency_key))
        for check_model in result.checks:
            check = check_model.model_dump()
            safe_metadata = {key: check.get(key) for key in ("model", "model_version", "tools", "external_lookup") if key in check}
            db.add(AnalysisEvent(analysis_id=result.analysis_id, event_type="agent", agent_name=check.get("agent"),
                                status=check.get("status", "unknown"), metadata_json=safe_metadata, created_at=now))


async def sse(body: AnalysisRequest, sid: str, correlation_id: str, idempotency_key: str | None = None):
    if idempotency_key:
        with SessionLocal() as db:
            existing = db.scalar(select(Analysis).where(Analysis.session_id == sid, Analysis.idempotency_key == idempotency_key))
        if existing:
            result = {**existing.result, "analysis_id": existing.id, "session_id": sid,
                      "source": existing.source, "created_at": existing.created_at, "status": existing.status}
            yield frame({"type": "done", "analysis": result}, correlation_id)
            return
    # Events reflect actual graph node completion, with no message content in the stream.
    aid = str(uuid4())
    yield frame({"type": "agent", "agent": "ml_risk_agent", "status": "start"}, correlation_id)
    completed_agents: set[str] = set()
    accumulated: dict = {}
    try:
        initial = {"analysis_id": aid, "message_text": body.message_text, "source": body.source,
                   "options": body.options.model_dump()}
        async with asyncio.timeout(10):
            async for update in get_graph().astream(initial, {"configurable": {"thread_id": aid}}, stream_mode="updates"):
                for node, values in update.items():
                    accumulated.update(values)
                    if node == "ml_risk_agent":
                        completed_agents.add(node)
                        yield frame({"type": "agent", "agent": node, "status": "done"}, correlation_id)
                        await asyncio.sleep(0.3)
                        yield frame({"type": "agent", "agent": "evidence_explanation_agent", "status": "start"}, correlation_id)
                    elif node == "evidence_explanation_agent":
                        completed_agents.add(node)
                        yield frame({"type": "tool", "agent": node, "tool": "local_indicators", "status": "done"}, correlation_id)
                        yield frame({"type": "agent", "agent": node, "status": "done"}, correlation_id)
                        await asyncio.sleep(0.3)
                        yield frame({"type": "agent", "agent": "supervisor", "status": "start"}, correlation_id)
                    elif node == "supervisor_reconcile":
                        yield frame({"type": "agent", "agent": "supervisor", "status": "done"}, correlation_id)
        result = await persist_output(body, sid, aid, accumulated.get("output"), idempotency_key)
        yield frame({"type": "done", "analysis": result}, correlation_id)
    except Exception:
        logger.exception("Analysis stream failed; using a needs-review fallback.")
        for agent in ("ml_risk_agent", "evidence_explanation_agent"):
            if agent not in completed_agents:
                yield frame({"type": "agent", "agent": agent, "status": "failed"}, correlation_id)
        yield frame({"type": "agent", "agent": "supervisor", "status": "failed"}, correlation_id)
        fallback_output = {"verdict": "needs_review", "risk_score": 0.5, "score_kind": "unavailable",
                           "summary": "A full assessment could not be completed. Verify independently before acting.",
                           "reasons": accumulated.get("evidence_result", {}).get("items", []),
                           "checks": [
                               {"agent": "ml_risk_agent", "status": "completed", "model": accumulated["ml_result"].get("model_name"),
                                "model_version": accumulated["ml_result"].get("model_version")} if "ml_result" in accumulated else {"agent": "ml_risk_agent", "status": "failed"},
                               {"agent": "evidence_explanation_agent", "status": "completed", "tools": ["local_indicators"],
                                "external_lookup": accumulated["evidence_result"].get("external_lookup")} if "evidence_result" in accumulated else {"agent": "evidence_explanation_agent", "status": "failed"},
                           ],
                           "limitations": ["An analysis component did not respond in time or returned an invalid result."]}
        try:
            result = await persist_output(body, sid, aid, fallback_output, idempotency_key)
            yield frame({"type": "done", "analysis": result}, correlation_id)
        except Exception:
            logger.exception("Could not save the fallback analysis result.")
            yield frame({"type": "error", "code": "analysis_not_saved", "message": "The analysis could not be saved. Check the backend database, then try again."}, correlation_id)


async def persist_output(body: AnalysisRequest, sid: str, aid: str, output: dict | None, idempotency_key: str | None = None):
    if not output:
        output = {"verdict": "needs_review", "risk_score": 0.5, "score_kind": "unavailable", "summary": "A full assessment could not be completed.", "reasons": [], "checks": [], "limitations": ["A required analysis component did not return a result."]}
    now = datetime.now(timezone.utc)
    result = AnalysisResponse(analysis_id=aid, session_id=sid, source=body.source, created_at=now,
                              recommended_actions=actions(output["verdict"]), **output)
    save_result(result, body, sid, aid, now, idempotency_key)
    await drop_checkpoint(aid)
    return result.model_dump(mode="json")


def frame(data: dict, correlation_id: str | None = None) -> str:
    data["correlation_id"] = correlation_id or str(uuid4())
    if data.get("type") == "agent":
        data["at"] = datetime.now(timezone.utc).isoformat()
    return f"data: {json.dumps(data, separators=(',', ':'))}\n\n"


async def drop_checkpoint(thread_id: str) -> None:
    # Delete graph memory alongside the associated analysis.
    try:
        checkpointer = get_graph().checkpointer
        await checkpointer.adelete_thread(thread_id)
    except Exception:
        # Keep a saved report visible even if checkpoint cleanup needs attention.
        logger.exception("Could not remove graph checkpoint for thread %s.", thread_id)


@router.post("/analyses", response_model=AnalysisResponse)
async def create_analysis(body: AnalysisRequest, request: Request, x_session_id: str | None = Header(default=None), idempotency_key: str | None = Header(default=None, alias="Idempotency-Key")):
    sid = session_key(x_session_id or body.session_id)
    if idempotency_key:
        if len(idempotency_key) > 200:
            raise HTTPException(400, "Idempotency key is too long.")
        with SessionLocal() as db:
            existing = db.scalar(select(Analysis).where(Analysis.session_id == sid, Analysis.idempotency_key == idempotency_key))
        if existing:
            return {**existing.result, "analysis_id": existing.id, "session_id": sid,
                    "source": existing.source, "created_at": existing.created_at, "status": existing.status}
    result = await analyze(body, sid)
    return AnalysisResponse(**result)


@router.post("/analyses/stream")
async def stream_analysis(body: AnalysisRequest, request: Request, x_session_id: str | None = Header(default=None), idempotency_key: str | None = Header(default=None, alias="Idempotency-Key")):
    sid = session_key(x_session_id or body.session_id)
    if idempotency_key and len(idempotency_key) > 200:
        raise HTTPException(400, "Idempotency key is too long.")
    correlation_id = getattr(request.state, "correlation_id", None) or str(uuid4())
    return StreamingResponse(sse(body, sid, correlation_id, idempotency_key), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/analyses/{analysis_id}", response_model=AnalysisResponse)
def get_analysis(analysis_id: str, x_session_id: str = Header()):
    sid = session_key(x_session_id)
    with SessionLocal() as db:
        row = db.scalar(select(Analysis).where(Analysis.id == analysis_id, Analysis.session_id == sid))
    if not row:
        raise HTTPException(404, "Analysis not found.")
    return {**row.result, "analysis_id": row.id, "session_id": sid, "source": row.source,
            "created_at": row.created_at, "status": row.status}


@router.get("/analyses")
def history(x_session_id: str = Header(), limit: int = Query(default=20, ge=1, le=100), cursor: str | None = None):
    sid = session_key(x_session_id)
    with SessionLocal() as db:
        query = select(Analysis).where(Analysis.session_id == sid).order_by(Analysis.created_at.desc()).limit(limit + 1)
        if cursor:
            query = query.where(Analysis.created_at < datetime.fromisoformat(cursor))
        rows = db.scalars(query).all()
    more = len(rows) > limit
    rows = rows[:limit]
    return {"items": [{**row.result, "analysis_id": row.id, "session_id": sid, "source": row.source,
                        "created_at": row.created_at, "status": row.status, "message_text": None} for row in rows],
            "next_cursor": rows[-1].created_at.isoformat() if more and rows else None}


@router.delete("/analyses/{analysis_id}", status_code=204)
async def remove_analysis(analysis_id: str, x_session_id: str = Header()):
    sid = session_key(x_session_id)
    with SessionLocal() as db:
        row = db.scalar(select(Analysis).where(Analysis.id == analysis_id, Analysis.session_id == sid))
        thread_id = row.graph_thread_id if row else None
    if not delete_analysis(analysis_id, sid):
        raise HTTPException(404, "Analysis not found.")
    if thread_id:
        await drop_checkpoint(thread_id)


@router.delete("/sessions/{session_id}", status_code=204)
async def remove_session(session_id: str, x_session_id: str = Header()):
    sid = session_key(x_session_id)
    if session_key(session_id) != sid:
        raise HTTPException(404, "Session not found.")
    with SessionLocal() as db:
        thread_ids = db.scalars(select(Analysis.graph_thread_id).where(Analysis.session_id == sid)).all()
    delete_session_data(sid)
    for thread_id in thread_ids:
        if thread_id:
            await drop_checkpoint(thread_id)


@router.post("/feedback", status_code=201)
def submit_feedback(body: FeedbackRequest, x_session_id: str = Header()):
    sid = session_key(x_session_id)
    if body.analysis_id:
        with SessionLocal() as db:
            exists = db.scalar(select(Analysis.id).where(Analysis.id == body.analysis_id, Analysis.session_id == sid))
        if not exists:
            raise HTTPException(404, "Analysis not found.")
    with SessionLocal.begin() as db:
        db.add(Feedback(analysis_id=body.analysis_id, session_id=sid, rating=body.rating,
                        comment=body.comment, includes_message=body.includes_message))
    return {"status": "received"}


@router.get("/privacy")
def privacy_info():
    settings = get_settings()
    return {"llm_configured": bool(settings.llm_api_key),
            "retention_days": settings.message_retention_days,
            "max_message_chars": settings.max_message_chars,
            "message_text_stored": False,
            "explanation_provider": settings.llm_model if settings.llm_api_key else "local template"}
