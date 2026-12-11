import unittest
from datetime import datetime, timedelta, timezone

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.modules.integrations.whatsapp.schema import WhatsAppChatSnapshot, WhatsAppMessageSnapshot
from app.modules.integrations.whatsapp.store import (
    MAX_CHATS,
    MAX_MESSAGES_PER_CHAT,
    apply_event,
    list_chats,
    list_messages,
)


class WhatsAppStoreTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    @staticmethod
    def chat(index: int, last_at: datetime) -> WhatsAppChatSnapshot:
        return WhatsAppChatSnapshot(
            chat_id=f"{index:064x}",
            title=f"Chat {index}",
            last_message_at=last_at,
        )

    @staticmethod
    def message(chat_id: str, message_id: str, text: str, sent_at: datetime) -> WhatsAppMessageSnapshot:
        return WhatsAppMessageSnapshot(
            chat_id=chat_id,
            message_id=message_id,
            text=text,
            from_me=False,
            sent_at=sent_at,
        )

    def test_live_chats_are_promoted_and_only_ten_chats_remain(self):
        base = datetime(2026, 12, 1, tzinfo=timezone.utc)
        chats = [self.chat(index, base + timedelta(minutes=index)) for index in range(MAX_CHATS)]
        messages = [self.message(chat.chat_id, f"old-{index}", f"Chat {index} message", chat.last_message_at)
                    for index, chat in enumerate(chats)]
        apply_event(self.db, "session-a", "history", chats, messages)
        self.db.commit()

        newest_at = base + timedelta(days=1)
        live_chat = self.chat(MAX_CHATS, newest_at)
        apply_event(
            self.db,
            "session-a",
            "live",
            [live_chat],
            [self.message(live_chat.chat_id, "new-live", "New message", newest_at)],
        )
        self.db.commit()

        result = list_chats(self.db, "session-a")
        self.assertEqual(len(result), MAX_CHATS)
        self.assertEqual(result[0].chat_id, live_chat.chat_id)
        self.assertNotIn(chats[0].chat_id, {item.chat_id for item in result})
        self.assertEqual(list_messages(self.db, "session-a", chats[0].chat_id), [])
        self.assertEqual(list_messages(self.db, "session-a", live_chat.chat_id)[0].text, "New message")

    def test_messages_and_chats_are_isolated_by_session(self):
        sent_at = datetime(2026, 12, 1, tzinfo=timezone.utc)
        shared_chat = self.chat(1, sent_at)
        apply_event(self.db, "session-a", "history", [shared_chat],
                    [self.message(shared_chat.chat_id, "same-id", "Private A", sent_at)])
        apply_event(self.db, "session-b", "history", [shared_chat],
                    [self.message(shared_chat.chat_id, "same-id", "Private B", sent_at)])
        self.db.commit()

        self.assertEqual(list_messages(self.db, "session-a", shared_chat.chat_id)[0].text, "Private A")
        self.assertEqual(list_messages(self.db, "session-b", shared_chat.chat_id)[0].text, "Private B")
        self.assertEqual(len(list_chats(self.db, "session-a")), 1)

    def test_pairing_start_clears_only_that_sessions_saved_chats(self):
        sent_at = datetime(2026, 12, 1, tzinfo=timezone.utc)
        chat = self.chat(1, sent_at)
        for session_id in ("session-a", "session-b"):
            apply_event(self.db, session_id, "history", [chat],
                        [self.message(chat.chat_id, f"{session_id}-message", session_id, sent_at)])
        apply_event(self.db, "session-a", "pairing_started", [], [])
        self.db.commit()

        self.assertEqual(list_chats(self.db, "session-a"), [])
        self.assertEqual(list_messages(self.db, "session-a", chat.chat_id), [])
        self.assertEqual(list_messages(self.db, "session-b", chat.chat_id)[0].text, "session-b")

    def test_only_latest_fifty_messages_per_chat_are_retained(self):
        base = datetime(2026, 12, 1, tzinfo=timezone.utc)
        chat = self.chat(1, base)
        messages = [
            self.message(chat.chat_id, f"message-{index}", f"Message {index}", base + timedelta(seconds=index))
            for index in range(MAX_MESSAGES_PER_CHAT + 2)
        ]
        apply_event(self.db, "session-a", "history", [chat], messages)
        self.db.commit()

        result = list_messages(self.db, "session-a", chat.chat_id)
        self.assertEqual(len(result), MAX_MESSAGES_PER_CHAT)
        self.assertEqual(result[0].text, "Message 2")
        self.assertEqual(result[-1].text, f"Message {MAX_MESSAGES_PER_CHAT + 1}")


if __name__ == "__main__":
    unittest.main()
