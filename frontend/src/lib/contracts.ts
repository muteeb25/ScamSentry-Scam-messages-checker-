export type Verdict = "safe_signals_found" | "suspicious" | "needs_review";
export type Reason = { code: string; label: string; detail: string; evidence_kind: string; confidence: number };
export type Check = { agent: string; status: string; model?: string; model_version?: string; tools?: string[]; external_lookup?: string };
export type Analysis = {
  analysis_id: string; session_id: string; status: string; source: string; verdict: Verdict; risk_score: number;
  score_kind: string; summary: string; reasons: Reason[]; recommended_actions: string[]; checks: Check[];
  limitations: string[]; created_at: string; message_text?: string | null;
};
export type StreamEvent = { correlation_id: string } & ({ type: "agent"; agent: string; status: string; at?: string } | { type: "tool"; agent: string; tool: string; status: string } | { type: "done"; analysis: Analysis } | { type: "error"; code: string; message: string });
export type WhatsAppStatus = {
  configured: boolean; service_available: boolean; status: string; connected: boolean; qr_available: boolean;
  qr_revision: number; connected_at: string | null; stored_credentials: boolean; sync_unavailable: boolean;
  chat_count: number; max_chats: number;
};
export type WhatsAppChat = { chat_id: string; title: string; last_message_at: string; preview: string };
export type WhatsAppMessage = { message_id: string; text: string; from_me: boolean; sent_at: string };
