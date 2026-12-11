from datetime import datetime, timezone

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.database import WhatsAppChat, WhatsAppMessage

MAX_CHATS = 10
MAX_MESSAGES_PER_CHAT = 50


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def apply_event(db: Session, session_id: str, event_type: str, chats: list, messages: list) -> None:
    if event_type == "pairing_started":
        db.execute(delete(WhatsAppMessage).where(WhatsAppMessage.session_id == session_id))
        db.execute(delete(WhatsAppChat).where(WhatsAppChat.session_id == session_id))
        return

    included_chat_ids = set()
    latest_times: dict[str, datetime] = {}
    for snapshot in chats:
        chat_id = snapshot.chat_id
        included_chat_ids.add(chat_id)
        last_message_at = _utc(snapshot.last_message_at)
        latest_times[chat_id] = last_message_at
        chat = db.get(WhatsAppChat, (session_id, chat_id))
        if chat is None:
            db.add(WhatsAppChat(session_id=session_id, chat_id=chat_id, title=snapshot.title,
                                last_message_at=last_message_at))
        else:
            chat.title = snapshot.title
            if last_message_at > _utc(chat.last_message_at):
                chat.last_message_at = last_message_at

    for snapshot in messages:
        chat_id = snapshot.chat_id
        if chat_id not in included_chat_ids:
            continue
        sent_at = _utc(snapshot.sent_at)
        if sent_at > latest_times[chat_id]:
            latest_times[chat_id] = sent_at
        existing = db.scalar(select(WhatsAppMessage).where(
            WhatsAppMessage.session_id == session_id,
            WhatsAppMessage.chat_id == chat_id,
            WhatsAppMessage.provider_message_id == snapshot.message_id,
        ))
        if existing is None:
            db.add(WhatsAppMessage(session_id=session_id, chat_id=chat_id,
                                   provider_message_id=snapshot.message_id,
                                   text=snapshot.text, from_me=snapshot.from_me, sent_at=sent_at))

    for chat_id, latest_at in latest_times.items():
        chat = db.get(WhatsAppChat, (session_id, chat_id))
        if chat and latest_at > _utc(chat.last_message_at):
            chat.last_message_at = latest_at

    db.flush()
    retained_chat_ids = db.scalars(
        select(WhatsAppChat.chat_id)
        .where(WhatsAppChat.session_id == session_id)
        .order_by(WhatsAppChat.last_message_at.desc(), WhatsAppChat.chat_id)
        .limit(MAX_CHATS)
    ).all()
    evicted_chat_ids = db.scalars(
        select(WhatsAppChat.chat_id).where(
            WhatsAppChat.session_id == session_id,
            WhatsAppChat.chat_id.not_in(retained_chat_ids),
        )
    ).all() if retained_chat_ids else db.scalars(
        select(WhatsAppChat.chat_id).where(WhatsAppChat.session_id == session_id)
    ).all()
    if evicted_chat_ids:
        db.execute(delete(WhatsAppMessage).where(
            WhatsAppMessage.session_id == session_id,
            WhatsAppMessage.chat_id.in_(evicted_chat_ids),
        ))
        db.execute(delete(WhatsAppChat).where(
            WhatsAppChat.session_id == session_id,
            WhatsAppChat.chat_id.in_(evicted_chat_ids),
        ))

    for chat_id in retained_chat_ids:
        old_messages = db.scalars(
            select(WhatsAppMessage.id)
            .where(WhatsAppMessage.session_id == session_id, WhatsAppMessage.chat_id == chat_id)
            .order_by(WhatsAppMessage.sent_at.desc(), WhatsAppMessage.id)
            .offset(MAX_MESSAGES_PER_CHAT)
        ).all()
        if old_messages:
            db.execute(delete(WhatsAppMessage).where(WhatsAppMessage.id.in_(old_messages)))


def list_chats(db: Session, session_id: str) -> list[WhatsAppChat]:
    return db.scalars(
        select(WhatsAppChat)
        .where(WhatsAppChat.session_id == session_id)
        .order_by(WhatsAppChat.last_message_at.desc(), WhatsAppChat.chat_id)
        .limit(MAX_CHATS)
    ).all()


def list_messages(db: Session, session_id: str, chat_id: str) -> list[WhatsAppMessage]:
    chat_exists = db.scalar(select(WhatsAppChat.chat_id).where(
        WhatsAppChat.session_id == session_id,
        WhatsAppChat.chat_id == chat_id,
    ))
    if chat_exists is None:
        return []
    return db.scalars(
        select(WhatsAppMessage)
        .where(WhatsAppMessage.session_id == session_id, WhatsAppMessage.chat_id == chat_id)
        .order_by(WhatsAppMessage.sent_at, WhatsAppMessage.id)
    ).all()
