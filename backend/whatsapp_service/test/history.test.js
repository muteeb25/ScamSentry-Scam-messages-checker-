import test from "node:test";
import assert from "node:assert/strict";
import { buildHistorySnapshot, MAX_CHATS, MAX_MESSAGES_PER_CHAT } from "../history.js";

test("history snapshot keeps only the ten newest chats and caps messages per chat", () => {
  const chats = Array.from({ length: 12 }, (_, index) => ({
    id: `chat-${index}@s.whatsapp.net`,
    name: `Contact ${index}`,
    conversationTimestamp: 1_700_000_000 + index,
  }));
  const messages = chats.flatMap((chat, chatIndex) => Array.from(
    { length: MAX_MESSAGES_PER_CHAT + 2 },
    (_, messageIndex) => ({
      key: { remoteJid: chat.id, id: `${chatIndex}-${messageIndex}`, fromMe: false },
      messageTimestamp: 1_700_000_000 + chatIndex + messageIndex / 100,
      message: { conversation: `Message ${messageIndex}` },
    }),
  ));

  const snapshot = buildHistorySnapshot({ sessionId: "session-a", chats, messages }, "secret");

  assert.equal(snapshot.chats.length, MAX_CHATS);
  assert.equal(snapshot.messages.length, MAX_CHATS * MAX_MESSAGES_PER_CHAT);
  assert.deepEqual(snapshot.chats.map((chat) => chat.title), Array.from({ length: 10 }, (_, index) => `Contact ${11 - index}`));
  assert.ok(snapshot.chats.every((chat) => !chat.chat_id.includes("@s.whatsapp.net")));
});

test("new live messages update the correct chat and expose text only", () => {
  const snapshot = buildHistorySnapshot({
    sessionId: "session-a",
    chats: [{ id: "15551234567@s.whatsapp.net", name: "Friend" }],
    messages: [{
      key: { remoteJid: "15551234567@s.whatsapp.net", id: "msg-1", fromMe: true },
      messageTimestamp: 1_700_000_000,
      message: { extendedTextMessage: { text: "Check this link: example.test" } },
    }],
  }, "secret");

  assert.equal(snapshot.chats[0].title, "Friend");
  assert.equal(snapshot.messages[0].text, "Check this link: example.test");
  assert.equal(snapshot.messages[0].from_me, true);
  assert.equal(snapshot.messages[0].message_id, "msg-1");
});

test("chat identifiers are session-scoped and non-text messages are omitted", () => {
  const input = {
    sessionId: "session-a",
    chats: [{ id: "15551234567@s.whatsapp.net", conversationTimestamp: 1_700_000_000 }],
    messages: [{
      key: { remoteJid: "15551234567@s.whatsapp.net", id: "msg-1" },
      messageTimestamp: 1_700_000_000,
      message: { imageMessage: {} },
    }],
  };
  const first = buildHistorySnapshot(input, "secret");
  const second = buildHistorySnapshot({ ...input, sessionId: "session-b" }, "secret");

  assert.notEqual(first.chats[0].chat_id, second.chats[0].chat_id);
  assert.deepEqual(first.messages, []);
});
