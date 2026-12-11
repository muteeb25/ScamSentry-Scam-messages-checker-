# Backend Schema

This document defines the initial REST contracts and relational entities. Names are proposed; keep them consistent across Pydantic models, API responses, and frontend contracts.

## Enumerations

```text
MessageSource = sms | whatsapp | other | imported
Verdict = safe_signals_found | suspicious | needs_review
AgentName = supervisor | ml_risk_agent | evidence_explanation_agent
AnalysisStatus = queued | running | completed | failed | cancelled
EvidenceKind = text_signal | classifier | url_reputation | sender_reputation | heuristic
```

## Request and response models

### `POST /api/v1/analyses`

```json
{
  "message_text": "Your account is locked. Verify at example.test",
  "source": "whatsapp",
  "session_id": "optional-opaque-uuid",
  "language": "auto",
  "options": { "include_threat_lookup": true }
}
```

Validation: trimmed non-empty string, maximum 10,000 characters by default, valid source, no file paths or URLs fetched implicitly. `session_id` is an opaque application ID, never an auth credential.

### Analysis response

```json
{
  "analysis_id": "uuid",
  "session_id": "uuid",
  "status": "completed",
  "verdict": "suspicious",
  "risk_score": 0.91,
  "score_kind": "model_risk_estimate",
  "summary": "The message creates urgency and asks you to verify through an unfamiliar link.",
  "reasons": [
    { "code": "urgency", "label": "Urgent account threat", "detail": "It says the account is locked.", "evidence_kind": "text_signal", "confidence": 0.82 },
    { "code": "credential_link", "label": "Unfamiliar verification link", "detail": "The message asks you to verify through a domain not established as official.", "evidence_kind": "heuristic", "confidence": 0.71 }
  ],
  "recommended_actions": ["Do not open the link.", "Contact the organization using its official app or a number you already trust."],
  "checks": [
    { "agent": "ml_risk_agent", "status": "completed", "model": "classifier-name", "model_version": "v1" },
    { "agent": "evidence_explanation_agent", "status": "completed", "tools": ["local_indicators"], "external_lookup": "not_configured" }
  ],
  "limitations": ["No external domain reputation lookup was available."],
  "created_at": "2026-12-10T12:00:00Z"
}
```

### Other endpoints

| Method and path | Purpose |
|---|---|
| `POST /api/v1/analyses/stream` | SSE version of analysis request; emits progress and final response |
| `GET /api/v1/analyses/{analysis_id}` | Retrieve one analysis owned by the authenticated user/session |
| `GET /api/v1/analyses?limit=20&cursor=...` | Paginated history, with message text omitted by default |
| `DELETE /api/v1/analyses/{analysis_id}` | Delete result, content, and related graph state where supported |
| `DELETE /api/v1/sessions/{session_id}` | Delete session analyses and checkpoint state |
| `GET /health` | Liveness check; no secrets or dependency details |
| `GET /ready` | Readiness/dependency check with safe status only |
| `GET /api/v1/integrations/whatsapp/status` | Current session's QR-connection status; never returns auth credentials |
| `POST /api/v1/integrations/whatsapp/connect` | Start or resume linked-device pairing for the current session |
| `GET /api/v1/integrations/whatsapp/qr` | Return the transient QR image with `no-store` headers |
| `POST /api/v1/integrations/whatsapp/disconnect` | Log out and stop the linked device; preserve the saved chat snapshot |
| `DELETE /api/v1/integrations/whatsapp/session` | Remove linked-device credentials and the current session's saved chats/messages |
| `GET /api/v1/integrations/whatsapp/chats` | List at most ten most recently active chats for the current session |
| `GET /api/v1/integrations/whatsapp/chats/{chat_id}/messages` | Return at most 50 recent text messages for an owned chat |
| `POST /api/v1/integrations/whatsapp/events` | Loopback sidecar callback protected by a server-only shared secret |

## SSE event envelope

Each event is JSON in an SSE `data:` frame.

```json
{ "type": "agent", "agent": "ml_risk_agent", "status": "start", "at": "..." }
{ "type": "tool", "agent": "evidence_explanation_agent", "tool": "url_reputation", "status": "unavailable" }
{ "type": "agent", "agent": "ml_risk_agent", "status": "done", "at": "..." }
{ "type": "done", "analysis": { "...": "same shape as analysis response" } }
{ "type": "error", "code": "analysis_failed", "message": "Analysis could not be completed." }
```

Do not put message text or secrets in progress events.

## Database entities

### `users`

`id UUID PK`, `created_at TIMESTAMPTZ`, `auth_subject TEXT UNIQUE`, `settings JSONB` (bounded preferences only).

### `sessions`

`id UUID PK`, `user_id UUID FK`, `title TEXT NULL`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`, `expires_at TIMESTAMPTZ NULL`.

### `analyses`

`id UUID PK`, `user_id UUID FK`, `session_id UUID FK NULL`, `source message_source`, `status analysis_status`, `message_ciphertext BYTEA NULL`, `message_fingerprint TEXT NULL`, `verdict verdict NULL`, `risk_score REAL NULL`, `score_kind TEXT NULL`, `summary TEXT NULL`, `result JSONB NULL`, `classifier_name TEXT NULL`, `classifier_version TEXT NULL`, `llm_provider TEXT NULL`, `llm_model TEXT NULL`, `graph_thread_id TEXT NULL`, `error_code TEXT NULL`, `created_at TIMESTAMPTZ`, `completed_at TIMESTAMPTZ NULL`, `expires_at TIMESTAMPTZ NULL`.

### `analysis_events`

`id UUID PK`, `analysis_id UUID FK`, `event_type TEXT`, `agent_name TEXT NULL`, `status TEXT`, `metadata JSONB`, `created_at TIMESTAMPTZ`. Metadata must be redacted and bounded.

### `feedback`

`id UUID PK`, `analysis_id UUID FK NULL`, `user_id UUID FK NULL`, `rating TEXT`, `comment TEXT NULL`, `includes_message BOOLEAN DEFAULT false`, `created_at TIMESTAMPTZ`. Do not silently copy message text into feedback.

### WhatsApp data

`whatsapp_chats`: `(session_id, chat_id)` primary key, `title`, and `last_message_at`. Chat IDs are opaque HMAC-derived identifiers, not WhatsApp JIDs.

`whatsapp_messages`: application ID, `session_id`, opaque `chat_id`, provider message ID, plain text, `from_me`, and `sent_at`; unique by `(session_id, chat_id, provider_message_id)`. Keep at most 50 recent text messages per chat and delete messages when their chat is evicted. Never store contact phone/JID, media, or raw Baileys payloads.

Persistent Baileys auth files live in a server-only ignored directory keyed by the opaque session ID. They are not represented in API responses. The temporary QR is returned only as a no-store image for pairing; it is not stored in the database.

## Data handling rules

- The current sign-in/profile layer and session ID are local-demo separation only, not authorization. Require real authenticated ownership before multi-user deployment.
- Keep LangGraph checkpoints in a separate checkpointer schema/table namespace and delete by thread/session mapping.
- Set message retention explicitly; encrypt message content at application or managed storage layer.
- Keep history list projections free of full message text by default.
- Filter Baileys history snapshots to the ten most recent chats and 50 recent text messages per chat before persistence.
- Scope every chat/message query and clear operation by the current opaque demo session ID; this is not production authorization.
