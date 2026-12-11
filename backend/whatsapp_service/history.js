import { createHmac } from "node:crypto";

export const MAX_CHATS = 10;
export const MAX_MESSAGES_PER_CHAT = 50;
export const MAX_MESSAGE_LENGTH = 10_000;

function timestampMillis(value) {
  const numeric = typeof value?.toNumber === "function" ? value.toNumber() : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return numeric > 1_000_000_000_000 ? numeric : numeric * 1000;
}

function messageText(message) {
  let content = message?.message;
  for (let depth = 0; depth < 3 && content; depth += 1) {
    const wrapped = content.ephemeralMessage?.message
      ?? content.viewOnceMessage?.message
      ?? content.viewOnceMessageV2?.message;
    if (!wrapped) break;
    content = wrapped;
  }
  const text = content?.conversation
    ?? content?.extendedTextMessage?.text
    ?? content?.imageMessage?.caption
    ?? content?.videoMessage?.caption
    ?? content?.documentMessage?.caption
    ?? content?.buttonsResponseMessage?.selectedDisplayText
    ?? content?.listResponseMessage?.title;
  return typeof text === "string" ? text.trim().slice(0, MAX_MESSAGE_LENGTH) : "";
}

function opaqueChatId(sessionId, jid, secret) {
  return createHmac("sha256", secret).update(`${sessionId}\0${jid}`).digest("hex");
}

function safeTitle(chat, contact, messages) {
  const pushName = messages.find((message) => message.pushName)?.pushName;
  const title = chat?.name ?? chat?.subject ?? contact?.name ?? contact?.notify ?? contact?.verifiedName ?? pushName;
  return typeof title === "string" && title.trim() ? title.trim().slice(0, 200) : "WhatsApp contact";
}

export function buildHistorySnapshot({ sessionId, chats = [], contacts = [], messages = [] }, secret) {
  const contactsByJid = new Map(contacts.filter((item) => typeof item.id === "string").map((item) => [item.id, item]));
  const chatByJid = new Map();
  for (const chat of chats) {
    if (typeof chat.id !== "string" || chat.id === "status@broadcast") continue;
    const current = chatByJid.get(chat.id) ?? { chat, messages: [], lastAt: 0 };
    current.chat = chat;
    current.lastAt = Math.max(current.lastAt, timestampMillis(chat.conversationTimestamp));
    chatByJid.set(chat.id, current);
  }

  for (const message of messages) {
    const jid = message?.key?.remoteJid;
    const text = messageText(message);
    const id = message?.key?.id;
    if (typeof jid !== "string" || jid === "status@broadcast" || !text || typeof id !== "string" || !id) continue;
    const current = chatByJid.get(jid) ?? { chat: { id: jid }, messages: [], lastAt: 0 };
    const sentAt = timestampMillis(message.messageTimestamp);
    current.lastAt = Math.max(current.lastAt, sentAt);
    current.messages.push({
      chat_id: opaqueChatId(sessionId, jid, secret),
      message_id: id.slice(0, 200),
      text,
      from_me: Boolean(message.key?.fromMe),
      sent_at: new Date(sentAt || Date.now()).toISOString(),
    });
    chatByJid.set(jid, current);
  }

  const latest = [...chatByJid.entries()]
    .map(([jid, value]) => ({ jid, ...value }))
    .sort((left, right) => right.lastAt - left.lastAt || left.jid.localeCompare(right.jid))
    .slice(0, MAX_CHATS);
  const resultChats = [];
  const resultMessages = [];
  for (const item of latest) {
    if (!item.lastAt) continue;
    const chatId = opaqueChatId(sessionId, item.jid, secret);
    resultChats.push({
      chat_id: chatId,
      title: safeTitle(item.chat, contactsByJid.get(item.jid), item.messages),
      last_message_at: new Date(item.lastAt).toISOString(),
    });
    resultMessages.push(...item.messages
      .sort((left, right) => Date.parse(left.sent_at) - Date.parse(right.sent_at))
      .slice(-MAX_MESSAGES_PER_CHAT));
  }
  return { chats: resultChats, messages: resultMessages };
}
