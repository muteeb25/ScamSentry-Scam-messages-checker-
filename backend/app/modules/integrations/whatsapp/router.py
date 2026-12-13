import asyncio
import hmac
import json
import re
import urllib.error
import urllib.request
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException, Response
from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import SessionLocal, WhatsAppChat, WhatsAppMessage, delete_whatsapp_data
from app.modules.integrations.whatsapp.schema import WhatsAppEvent
from app.modules.integrations.whatsapp.store import MAX_CHATS, apply_event, list_chats, list_messages

router = APIRouter(prefix="/api/v1")
CHAT_ID_PATTERN = re.compile(r"^[0-9a-f]{64}$")
MAX_SERVICE_RESPONSE_BYTES = 1_000_000


def whatsapp_session_id(value: str | None) -> str:
    if not value:
        raise HTTPException(400, "A session identifier is required.")
    try:
        return str(UUID(value))
    except ValueError as exc:
        raise HTTPException(400, "Invalid session identifier.") from exc


def _request_service_sync(method: str, path: str, payload: dict | None = None) -> tuple[int, bytes]:
    settings = get_settings()
    token = settings.whatsapp_internal_token
    if not token:
        raise HTTPException(503, "The WhatsApp QR service is not configured.")
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(
        f"{settings.whatsapp_service_url.rstrip('/')}{path}",
        data=body,
        headers={"X-WhatsApp-Internal-Token": token, "Content-Type": "application/json"},
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=8) as response:
            data = response.read(MAX_SERVICE_RESPONSE_BYTES + 1)
            if len(data) > MAX_SERVICE_RESPONSE_BYTES:
                raise HTTPException(502, "The WhatsApp QR service returned an oversized response.")
            return response.status, data
    except urllib.error.HTTPError as exc:
        if exc.code == 409 and path.endswith("/qr"):
            raise HTTPException(409, "A QR code is not available yet.") from exc
        if exc.code == 404 and path.endswith("/qr"):
            raise HTTPException(409, "A QR code is not available yet.") from exc
        raise HTTPException(502, "The WhatsApp QR service could not complete the request.") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise HTTPException(
            503,
            "The WhatsApp QR service is unavailable. Check that its Railway service is running and WHATSAPP_SERVICE_URL is correct.",
        ) from exc


async def request_service(method: str, path: str, payload: dict | None = None) -> tuple[int, bytes]:
    return await asyncio.to_thread(_request_service_sync, method, path, payload)


def _service_path(session_id: str, action: str) -> str:
    return f"/internal/sessions/{session_id}/{action}"


def _public_status(raw: bytes) -> dict:
    try:
        result = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(502, "The WhatsApp QR service returned an invalid connection status.") from exc
    if not isinstance(result, dict):
        raise HTTPException(502, "The WhatsApp QR service returned an invalid connection status.")
    status = result.get("status")
    if status not in {"disconnected", "connecting", "pairing", "connected", "error"}:
        raise HTTPException(502, "The WhatsApp QR service returned an invalid connection status.")
    revision = result.get("qr_revision", 0)
    if not isinstance(revision, int) or revision < 0:
        raise HTTPException(502, "The WhatsApp QR service returned an invalid connection status.")
    return {
        "status": status,
        "connected": status == "connected",
        "qr_available": status == "pairing" and result.get("qr_available") is True,
        "qr_revision": revision,
        "connected_at": result.get("connected_at") if isinstance(result.get("connected_at"), str) else None,
        "stored_credentials": result.get("stored_credentials") is True,
        "sync_unavailable": result.get("sync_unavailable") is True,
    }


@router.get("/integrations/whatsapp/status")
async def whatsapp_status(x_session_id: str | None = Header(default=None)):
    session_id = whatsapp_session_id(x_session_id)
    if not get_settings().whatsapp_internal_token:
        return {"configured": False, "service_available": False, "status": "unavailable",
                "connected": False, "qr_available": False, "qr_revision": 0,
                "stored_credentials": False, "chat_count": 0, "max_chats": MAX_CHATS}
    _, raw = await request_service("GET", _service_path(session_id, "status"))
    result = _public_status(raw)
    with SessionLocal() as db:
        count = len(list_chats(db, session_id))
    return {**result, "configured": True, "service_available": True,
            "chat_count": count, "max_chats": MAX_CHATS}


@router.post("/integrations/whatsapp/connect")
async def connect_whatsapp(x_session_id: str | None = Header(default=None)):
    session_id = whatsapp_session_id(x_session_id)
    _, raw = await request_service("POST", _service_path(session_id, "connect"))
    return _public_status(raw)


@router.get("/integrations/whatsapp/qr")
async def whatsapp_qr(x_session_id: str | None = Header(default=None)):
    session_id = whatsapp_session_id(x_session_id)
    _, image = await request_service("GET", _service_path(session_id, "qr"))
    return Response(content=image, media_type="image/png",
                    headers={"Cache-Control": "no-store, private", "Pragma": "no-cache"})


@router.post("/integrations/whatsapp/disconnect", status_code=200)
async def disconnect_whatsapp(x_session_id: str | None = Header(default=None)):
    session_id = whatsapp_session_id(x_session_id)
    _, raw = await request_service("POST", _service_path(session_id, "disconnect"))
    return _public_status(raw)


@router.delete("/integrations/whatsapp/session", status_code=204)
async def clear_whatsapp_session(x_session_id: str | None = Header(default=None)):
    session_id = whatsapp_session_id(x_session_id)
    if get_settings().whatsapp_internal_token:
        await request_service("DELETE", _service_path(session_id, "session"))
    delete_whatsapp_data(session_id)


@router.get("/integrations/whatsapp/chats")
def whatsapp_chats(x_session_id: str | None = Header(default=None)):
    session_id = whatsapp_session_id(x_session_id)
    with SessionLocal() as db:
        chats = list_chats(db, session_id)
        items = []
        for chat in chats:
            last_message = db.scalar(
                select(WhatsAppMessage)
                .where(WhatsAppMessage.session_id == session_id, WhatsAppMessage.chat_id == chat.chat_id)
                .order_by(WhatsAppMessage.sent_at.desc(), WhatsAppMessage.id)
                .limit(1)
            )
            items.append({
                "chat_id": chat.chat_id,
                "title": chat.title,
                "last_message_at": chat.last_message_at,
                "preview": last_message.text if last_message else "",
            })
    return {"items": items, "max_chats": MAX_CHATS}


@router.get("/integrations/whatsapp/chats/{chat_id}/messages")
def whatsapp_chat_messages(chat_id: str, x_session_id: str | None = Header(default=None)):
    session_id = whatsapp_session_id(x_session_id)
    if not CHAT_ID_PATTERN.fullmatch(chat_id):
        raise HTTPException(404, "Chat not found.")
    with SessionLocal() as db:
        chat_exists = db.scalar(select(WhatsAppChat.chat_id).where(
            WhatsAppChat.session_id == session_id,
            WhatsAppChat.chat_id == chat_id,
        ))
        if chat_exists is None:
            raise HTTPException(404, "Chat not found.")
        messages = list_messages(db, session_id, chat_id)
    return {"items": [
        {"message_id": item.provider_message_id, "text": item.text,
         "from_me": item.from_me, "sent_at": item.sent_at}
        for item in messages
    ]}


@router.post("/integrations/whatsapp/events", status_code=204)
def receive_whatsapp_event(
    event: WhatsAppEvent,
    x_whatsapp_internal_token: str | None = Header(default=None),
):
    expected = get_settings().whatsapp_internal_token
    if not expected or not x_whatsapp_internal_token or not hmac.compare_digest(x_whatsapp_internal_token, expected):
        raise HTTPException(401, "Not authorized.")
    session_id = str(event.session_id)
    with SessionLocal.begin() as db:
        apply_event(db, session_id, event.event_type, event.chats, event.messages)
