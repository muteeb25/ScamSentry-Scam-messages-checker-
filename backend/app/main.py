import asyncio
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import get_settings
from sqlalchemy import select
from app.core.database import Analysis, SessionLocal, delete_analysis, init_db
from app.modules.analyses.router import router
from app.modules.analyses.router import drop_checkpoint
from app.modules.analyses.graph import close_graph, init_graph
from app.modules.integrations.whatsapp.router import router as whatsapp_router
from app.modules.assistant.router import router as assistant_router


async def retention_worker():
    while True:
        with SessionLocal() as db:
            expired = db.execute(select(Analysis.id, Analysis.session_id, Analysis.graph_thread_id)
                                 .where(Analysis.expires_at < datetime.now(timezone.utc))).all()
        for analysis_id, session_id, thread_id in expired:
            delete_analysis(analysis_id, session_id)
            if thread_id:
                await drop_checkpoint(thread_id)
        await asyncio.sleep(60 * 60 * 24)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    await init_graph()
    task = asyncio.create_task(retention_worker())
    try:
        yield
    finally:
        task.cancel()
        await close_graph()


app = FastAPI(title="Scam Message Checker API", version="0.1.0", lifespan=lifespan)
origins = [item.strip() for item in get_settings().cors_origins.split(",") if item.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST", "DELETE"],
                   allow_headers=["Content-Type", "X-Session-ID", "Idempotency-Key", "X-WhatsApp-Dashboard-Key"], expose_headers=["X-Correlation-ID"])
app.include_router(router)
app.include_router(whatsapp_router)
app.include_router(assistant_router)

_request_windows: dict[str, list[float]] = {}
_rate_window_seconds = 60
_rate_limit = 20


@app.middleware("http")
async def request_safeguards(request: Request, call_next):
    correlation_id = request.headers.get("x-correlation-id") or str(uuid4())
    request.state.correlation_id = correlation_id
    if request.method == "POST" and request.url.path in {"/api/v1/analyses", "/api/v1/analyses/stream", "/api/v1/assistant"}:
        key = request.headers.get("x-session-id") or (request.client.host if request.client else "unknown")
        now = time.monotonic()
        recent = [stamp for stamp in _request_windows.get(key, []) if now - stamp < _rate_window_seconds]
        if len(recent) >= _rate_limit:
            return JSONResponse(status_code=429, content={"detail": "Too many requests in a short time. Please wait a minute and try again."}, headers={"Retry-After": "60", "X-Correlation-ID": correlation_id})
        recent.append(now)
        _request_windows[key] = recent
        if len(_request_windows) > 2048:
            _request_windows.clear()
            _request_windows[key] = recent
    response = await call_next(request)
    response.headers["X-Correlation-ID"] = correlation_id
    return response


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/ready")
def ready():
    from app.core.database import engine
    try:
        with engine.connect() as connection:
            connection.exec_driver_sql("SELECT 1")
        return {"status": "ready"}
    except Exception:
        from fastapi import HTTPException
        raise HTTPException(503, "Service is not ready.")
