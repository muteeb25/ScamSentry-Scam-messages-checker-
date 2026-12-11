import type { Analysis, StreamEvent, WhatsAppChat, WhatsAppMessage, WhatsAppStatus } from "./contracts";

export function getSessionId(): string {
  const owner = localStorage.getItem("signal-check.active-account") || "guest";
  const key = `scam-checker.session.${owner}`;
  let id = localStorage.getItem(key);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(key, id); }
  return id;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/v1/${path}`, { ...init, headers: { "Content-Type": "application/json", "X-Session-ID": getSessionId(), ...init.headers } });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === "string" ? body.detail : "We couldn’t reach the checker. Please try again.");
  }
  return response.status === 204 ? undefined as T : response.json();
}

export const getHistory = () => request<{ items: Analysis[] }>("analyses?limit=30");
export const deleteAnalysis = (id: string) => request<void>(`analyses/${id}`, { method: "DELETE" });
export const clearHistory = () => request<void>(`sessions/${getSessionId()}`, { method: "DELETE" });
export const getAnalysis = (id: string) => request<Analysis>(`analyses/${id}`);
export const getPrivacy = () => request<{ llm_configured: boolean; retention_days: number; max_message_chars: number; message_text_stored: boolean }>("privacy");
export const sendFeedback = (body: { analysis_id: string; rating: string }) => request("feedback", { method: "POST", body: JSON.stringify(body) });
export const getWhatsAppStatus = () => request<WhatsAppStatus>("integrations/whatsapp/status");
export const connectWhatsApp = () => request<{ status: string; connected: boolean; qr_available: boolean }>("integrations/whatsapp/connect", { method: "POST" });
export const disconnectWhatsApp = () => request<{ status: string }>("integrations/whatsapp/disconnect", { method: "POST" });
export const clearWhatsAppSession = () => request<void>("integrations/whatsapp/session", { method: "DELETE" });
export const getWhatsAppChats = () => request<{ items: WhatsAppChat[]; max_chats: number }>("integrations/whatsapp/chats");
export const getWhatsAppMessages = (chatId: string) => request<{ items: WhatsAppMessage[] }>(`integrations/whatsapp/chats/${encodeURIComponent(chatId)}/messages`);
export async function getWhatsAppQr(): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const response = await fetch("/api/v1/integrations/whatsapp/qr", {
      headers: { "X-Session-ID": getSessionId() },
      cache: "no-store",
    });
    if (response.ok) return URL.createObjectURL(await response.blob());
    if (response.status !== 409 && response.status !== 404) {
      const body = await response.json().catch(() => ({}));
      throw new Error(typeof body.detail === "string" ? body.detail : "The QR code could not be loaded.");
    }
    if (attempt < 7) await new Promise((resolve) => window.setTimeout(resolve, 750));
  }
  throw new Error("The QR code is still not ready. Use Refresh QR to try again.");
}
export const askAssistant = (messages: { role: "user" | "assistant"; content: string }[]) => request<{ reply: string }>("assistant", { method: "POST", body: JSON.stringify({ messages }) });

export async function analyzeStream(message_text: string, source: string, onEvent: (event: StreamEvent) => void) {
  const response = await fetch("/api/v1/analyses/stream", { method: "POST", headers: { "Content-Type": "application/json", "X-Session-ID": getSessionId(), "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify({ message_text, source }) });
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === "string" ? body.detail : "We couldn’t reach the checker. Please try again.");
  }
  const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ""; let completed = false; let streamError = "";
  const dispatch = (frame: string) => {
    const line = frame.split("\n").find((part) => part.startsWith("data: "));
    if (!line) return;
    const event = JSON.parse(line.slice(6)) as StreamEvent;
    if (event.type === "done") completed = true;
    if (event.type === "error") streamError = event.message;
    onEvent(event);
  };
  while (true) {
    const { done, value } = await reader.read(); buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    const frames = buffer.split("\n\n"); buffer = frames.pop() || "";
    for (const frame of frames) dispatch(frame);
    if (done) break;
  }
  if (buffer.trim()) dispatch(buffer);
  if (streamError) throw new Error(streamError);
  if (!completed) throw new Error("The analysis stream ended before a report was saved. Check that the backend is running, then try again.");
}
