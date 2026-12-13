import "dotenv/config";
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { access, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import makeWASocket, { DisconnectReason, useMultiFileAuthState } from "@whiskeysockets/baileys";
import pino from "pino";
import QRCode from "qrcode";
import { buildHistorySnapshot } from "./history.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const authRoot = path.resolve(process.env.WHATSAPP_AUTH_DIR || path.join(root, "auth"));
const backendUrl = new URL(process.env.BACKEND_API_URL || "http://127.0.0.1:8000");
const token = process.env.WHATSAPP_INTERNAL_TOKEN;
const port = Number(process.env.PORT || 8765);
const host = process.env.HOST || "0.0.0.0";
const sessions = new Map();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
process.umask(0o077);

if (!["http:", "https:"].includes(backendUrl.protocol)) {
  throw new Error("BACKEND_API_URL must be an HTTP or HTTPS backend URL.");
}
if (!token || token.length < 32) {
  throw new Error("Set WHATSAPP_INTERNAL_TOKEN to a random value of at least 32 characters.");
}

function sessionDirectory(sessionId) {
  if (!uuidPattern.test(sessionId)) throw new Error("Invalid session identifier.");
  const directory = path.resolve(authRoot, sessionId);
  if (!directory.startsWith(`${authRoot}${path.sep}`)) throw new Error("Invalid session directory.");
  return directory;
}

function stateFor(sessionId) {
  if (!sessions.has(sessionId)) {
    sessions.set(sessionId, {
      status: "disconnected",
      socket: null,
      starting: null,
      stopping: true,
      qrPng: null,
      qrRevision: 0,
      connectedAt: null,
      syncUnavailable: false,
      syncQueue: Promise.resolve(),
      reconnectTimer: null,
    });
  }
  return sessions.get(sessionId);
}

async function hasSavedCredentials(sessionId) {
  try {
    await access(path.join(sessionDirectory(sessionId), "creds.json"));
    return true;
  } catch {
    return false;
  }
}

async function publicStatus(sessionId) {
  const state = stateFor(sessionId);
  return {
    status: state.status,
    connected: state.status === "connected",
    qr_available: Boolean(state.qrPng),
    qr_revision: state.qrRevision,
    connected_at: state.connectedAt,
    stored_credentials: await hasSavedCredentials(sessionId),
    sync_unavailable: state.syncUnavailable,
  };
}

async function sendEvent(sessionId, event) {
  const response = await fetch(new URL("/api/v1/integrations/whatsapp/events", backendUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-WhatsApp-Internal-Token": token },
    body: JSON.stringify({ ...event, session_id: sessionId }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    const error = new Error(`Backend rejected the event with HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
}

async function sendEventWithRetry(sessionId, event) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await sendEvent(sessionId, event);
      return;
    } catch (error) {
      lastError = error;
      const status = error?.status;
      const retryable = status === undefined || status === 429 || status >= 500;
      if (!retryable || attempt === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 500 * (2 ** attempt)));
    }
  }
  throw lastError;
}

function reportEvent(sessionId, state, event) {
  state.syncQueue = state.syncQueue.catch(() => {}).then(async () => {
    try {
      await sendEventWithRetry(sessionId, event);
      state.syncUnavailable = false;
    } catch (error) {
      state.syncUnavailable = true;
      const cause = error?.cause;
      const detail = error instanceof Error ? error.message : "unknown error";
      const causeDetail = cause?.code || cause?.message;
      process.stderr.write(`[WhatsApp] Backend event sync failed: ${detail}${causeDetail ? ` (${causeDetail})` : ""}\n`);
    }
  });
}

async function startSession(sessionId) {
  const state = stateFor(sessionId);
  if (state.starting) return state.starting;
  if (state.socket && ["connecting", "pairing", "connected"].includes(state.status)) return;
  state.stopping = false;
  state.status = "connecting";
  state.syncUnavailable = false;
  state.starting = (async () => {
    const directory = sessionDirectory(sessionId);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const { state: authState, saveCreds } = await useMultiFileAuthState(directory);
    const socket = makeWASocket({
      auth: authState,
      logger: pino({ level: "silent" }),
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });
    state.socket = socket;
    socket.ev.on("creds.update", () => {
      void saveCreds().catch(() => { state.status = "error"; });
    });
    socket.ev.on("connection.update", (update) => {
      if (update.connection || update.qr || update.lastDisconnect) {
        const closeCode = update.lastDisconnect?.error?.output?.statusCode;
        process.stdout.write(`[WhatsApp] connection=${update.connection || "unchanged"} qr=${Boolean(update.qr)} closeCode=${closeCode ?? "none"}\n`);
      }
      void (async () => {
        if (update.qr) {
          state.status = "pairing";
          state.qrPng = await QRCode.toBuffer(update.qr, { type: "png", width: 280, margin: 1 });
          state.qrRevision += 1;
          reportEvent(sessionId, state, { event_type: "pairing_started", chats: [], messages: [] });
        }
        if (update.connection === "open") {
          state.status = "connected";
          state.connectedAt = new Date().toISOString();
          state.qrPng = null;
        }
        if (update.connection === "close") {
          state.socket = null;
          state.qrPng = null;
          const code = update.lastDisconnect?.error?.output?.statusCode;
          if (state.stopping || code === DisconnectReason.loggedOut) {
            state.status = "disconnected";
          } else {
            state.status = "disconnected";
            clearTimeout(state.reconnectTimer);
            state.reconnectTimer = setTimeout(() => {
              void startSession(sessionId).catch(() => { state.status = "error"; });
            }, 3_000);
          }
        }
      })().catch(() => {
        state.status = "error";
        state.qrPng = null;
      });
    });
    socket.ev.on("messaging-history.set", (history) => {
      const snapshot = buildHistorySnapshot({ sessionId, ...history }, token);
      reportEvent(sessionId, state, { event_type: "history", ...snapshot });
    });
    socket.ev.on("messages.upsert", (event) => {
      if (event.type !== "notify") return;
      const chats = new Map();
      for (const message of event.messages) {
        const jid = message?.key?.remoteJid;
        if (typeof jid !== "string" || jid === "status@broadcast") continue;
        const current = chats.get(jid) || { id: jid, name: message.pushName };
        chats.set(jid, current);
      }
      if (chats.size === 0) return;
      const snapshot = buildHistorySnapshot({
        sessionId,
        chats: [...chats.values()],
        messages: event.messages,
      }, token);
      reportEvent(sessionId, state, { event_type: "live", ...snapshot });
    });
  })();
  try {
    await state.starting;
  } catch (error) {
    state.status = "error";
    state.socket = null;
    throw error;
  } finally {
    state.starting = null;
  }
}

async function stopSession(sessionId) {
  const state = stateFor(sessionId);
  state.stopping = true;
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
  state.qrPng = null;
  const socket = state.socket;
  state.socket = null;
  if (socket) {
    try {
      await socket.logout();
    } catch {
      try { socket.end(); } catch {}
    }
  }
  await rm(sessionDirectory(sessionId), { recursive: true, force: true });
  state.status = "disconnected";
  state.connectedAt = null;
  state.starting = null;
  return publicStatus(sessionId);
}

function authorized(request) {
  const supplied = Buffer.from(request.headers["x-whatsapp-internal-token"] || "");
  const expected = Buffer.from(token);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function sendJson(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

const server = createServer(async (request, response) => {
  if (!authorized(request)) return sendJson(response, 401, { detail: "Not authorized." });
  const match = new URL(request.url || "/", "http://localhost").pathname.match(
    /^\/internal\/sessions\/([0-9a-f-]{36})\/(status|connect|qr|disconnect|session)$/,
  );
  if (!match || !uuidPattern.test(match[1])) return sendJson(response, 404, { detail: "Not found." });
  const [, sessionId, action] = match;
  try {
    if (request.method === "GET" && action === "status") {
      return sendJson(response, 200, await publicStatus(sessionId));
    }
    if (request.method === "POST" && action === "connect") {
      await startSession(sessionId);
      return sendJson(response, 200, await publicStatus(sessionId));
    }
    if (request.method === "GET" && action === "qr") {
      const state = stateFor(sessionId);
      if (!state.qrPng) return sendJson(response, 409, { detail: "QR code is not available." });
      response.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store, private", Pragma: "no-cache" });
      response.end(state.qrPng);
      return;
    }
    if (request.method === "POST" && action === "disconnect") {
      return sendJson(response, 200, await stopSession(sessionId));
    }
    if (request.method === "DELETE" && action === "session") {
      return sendJson(response, 200, await stopSession(sessionId));
    }
    return sendJson(response, 405, { detail: "Method not allowed." });
  } catch {
    return sendJson(response, 503, { detail: "The WhatsApp connection could not be completed." });
  }
});

server.listen(port, host, () => {
  process.stdout.write(`WhatsApp QR service listening on ${host}:${port}\n`);
});
