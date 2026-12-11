from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class WhatsAppChatSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    chat_id: str = Field(pattern=r"^[0-9a-f]{64}$")
    title: str = Field(min_length=1, max_length=200)
    last_message_at: datetime


class WhatsAppMessageSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    chat_id: str = Field(pattern=r"^[0-9a-f]{64}$")
    message_id: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=10_000)
    from_me: bool
    sent_at: datetime


class WhatsAppEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_type: Literal["history", "live", "pairing_started"]
    session_id: UUID
    chats: list[WhatsAppChatSnapshot] = Field(default_factory=list, max_length=10)
    messages: list[WhatsAppMessageSnapshot] = Field(default_factory=list, max_length=500)

    @model_validator(mode="after")
    def messages_belong_to_included_chats(self):
        chat_ids = {chat.chat_id for chat in self.chats}
        if any(message.chat_id not in chat_ids for message in self.messages):
            raise ValueError("Every message must belong to a chat in the same event.")
        return self
