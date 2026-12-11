# Technical Requirements Document

## Purpose

Define the technical scope for a web application that classifies a submitted SMS or WhatsApp message as **safe**, **suspicious**, or **needs review**, and explains the signals behind the result. The system combines a locally hosted ML classifier with an LLM-driven LangGraph workflow.

## Scope and constraints

### MVP

- Responsive web app with message paste and single-message analysis.
- Optional QR pairing for the account owner, recent-chat browsing, and manual message selection.
- FastAPI REST API with Pydantic request/response models.
- LangGraph supervisor coordinating at least two specialized subagents.
- ML model inference behind a typed service boundary.
- LLM explanation grounded in classifier output and available evidence.
- Persist analysis results and graph checkpoint state with a conversation/session identifier.
- Show live agent/tool progress using SSE where practical.
- Store only the data needed for analysis; provide deletion controls and configurable retention.

### Explicitly outside MVP

- Importing lifetime WhatsApp history or monitoring messages without explicit QR pairing.
- Sending replies, blocking numbers, or reporting messages on the user's behalf.
- Claiming that a message is safe with certainty.

### WhatsApp integration boundary

The optional connector is an opt-in linked-device session using the open-source `@whiskeysockets/baileys` library and the unofficial WhatsApp Web protocol. It does not use Meta's Cloud/Graph API or a hosted connector; it is also not an official Meta integration. The account owner scans a temporary QR code. The app server can read messages available to that linked device, so the UI must warn users before pairing. WhatsApp may disconnect or restrict the account. Store only the ten most recently active chats and the latest 50 text messages in each; never request full-history synchronization. Users select individual messages before analysis. The connector is read-only: no sending, replying, automatic link fetches, or background analysis.

Baileys is a third-party open-source library, so this is not literally a no-third-party implementation. The library communicates with WhatsApp Web directly; no third-party hosted provider or Meta business API is involved. Keep the Baileys service bound to loopback, store its linked-device auth files server-side, and never log or expose auth credentials. The app's local-browser profiles and opaque session IDs provide demo-level separation only, not production authentication.

## System requirements

| ID | Requirement |
|---|---|
| TR-01 | Accept plain text up to a configurable limit (initial target: 10,000 characters) and identify SMS/WhatsApp/source type when supplied. |
| TR-02 | Return verdict, calibrated risk score, concise explanation, evidence signals, recommended next steps, model/version metadata, and analysis ID. |
| TR-03 | Supervisor must route to both the ML Risk Agent and Evidence & Explanation Agent for a normal analysis, then reconcile results. |
| TR-04 | ML Risk Agent must call the project's classifier service and return a validated structured result. |
| TR-05 | Evidence & Explanation Agent must distinguish observed message evidence from external reputation evidence; it must not invent search results or claim links were visited. |
| TR-06 | Supervisor must handle missing tools, timeouts, malformed model output, and disagreement by returning `needs_review` with a clear limitation. |
| TR-07 | Maintain LangGraph state and conversation memory using a checkpointer keyed by an opaque session/thread ID. |
| TR-08 | Expose health, analyze, result retrieval, history, and deletion endpoints. |
| TR-09 | Frontend must show which agent is working and whether evidence lookup was available. |
| TR-10 | Require explicit QR pairing by the account owner and expose only a transient QR image; never return linked-device credentials. |
| TR-11 | Scope saved chats/messages and auth directories to the current opaque demo session; cap retention at 10 chats and 50 text messages per chat, with disconnect and clear actions. |
| TR-12 | Never log QR payloads, auth credentials, message text, or contact JIDs; do not send, reply, fetch links, or request full-history sync. |
| TR-13 | Keep the local Baileys sidecar on loopback and protect its internal requests with a server-only shared secret. |
| TR-14 | Keep classifier and LLM providers replaceable through interfaces and environment configuration. |

## Quality attributes

- **Privacy:** HTTPS in deployment; encryption at rest provided by the database/storage platform; message text access is restricted; retention is configurable; deletion covers results and associated checkpoints where feasible.
- **Security:** Pydantic validation, request size limits, rate limiting, CORS allowlist, secret management, authentication before multi-user deployment, a loopback-only WhatsApp sidecar, and no client-held linked-device credentials.
- **Reliability:** Component timeouts, bounded retries only for safe idempotent operations, graceful degradation, and a clear `needs_review` fallback.
- **Explainability:** Explanations cite concrete text indicators and separate model score, heuristic signals, and external evidence.
- **Accessibility:** Keyboard usable, semantic controls, sufficient contrast, risk communicated by text/icon as well as color.
- **Performance target:** Paste-to-result p95 under 12 seconds under normal provider conditions; return a timeout/fallback state rather than hang indefinitely.
- **Observability:** Correlation IDs, latency and error metrics, agent/tool lifecycle events, and redacted traces.

## Initial technology choices

| Layer | Choice |
|---|---|
| Frontend | Next.js + TypeScript, matching the reference project's frontend conventions |
| API | Python 3.11+, FastAPI, Pydantic |
| WhatsApp connector | Local Node.js sidecar with `@whiskeysockets/baileys` and `qrcode`; no hosted WhatsApp provider |
| Orchestration | LangGraph supervisor/subagent graph with a database-backed checkpointer |
| Classifier | Existing or selected local ML model behind `ClassifierService`; model choice remains an implementation decision |
| LLM | Provider adapter configurable by environment; use structured output for explanations |
| Database | PostgreSQL; JSONB only for bounded structured metadata, not arbitrary full transcripts |
| Streaming | Server-Sent Events for progress and final result |
| Tests/CI | Unit, API, graph, and privacy/security checks should be added during implementation |

## Acceptance criteria

1. A pasted message can be analyzed and produces a schema-valid response.
2. The graph invokes the ML Risk Agent and Evidence & Explanation Agent, and the UI displays their progress.
3. A tool failure or agent disagreement produces `needs_review`, never an unsupported safe verdict.
4. A result can be retrieved by ID, and a user can delete their stored result/session data.
5. The account owner explicitly starts QR pairing; auth files remain server-only and are never logged or returned.
6. Only ten most recently active chats and up to 50 recent text messages per chat are stored; live messages update ordering and evict older chats.
7. Clicking a message invokes the existing ML Risk Agent, Evidence & Explanation Agent, and supervisor graph. No message is sent and no URL is opened.
8. UI clearly warns that Baileys uses an unofficial protocol, may disconnect/restrict the account, and lets the linked device read messages.
9. Disconnect and clear-session actions work; local browser profile separation is not represented as production authentication.
