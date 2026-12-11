# Low-Level Design (LLD)

## Proposed repository layout

Follow the reference project’s split between `backend/` and `frontend/`, with small modules organized by responsibility.

```text
scam-message-checker/
|-- backend/
|   |-- app/
|   |   |-- core/
|   |   `-- modules/
|   |       |-- analyses/
|   |       |-- classifier/
|   |       |-- evidence/
|   |       `-- integrations/whatsapp/
|   `-- whatsapp_service/
|-- frontend/
|   `-- src/
|       |-- app/
|       |-- components/
|       `-- lib/
`-- docs/
```

## Backend module responsibilities

| Path | Responsibility |
|---|---|
| `main.py` | FastAPI app, middleware, router registration, lifespan setup |
| `core/config.py` | Typed settings, environment validation, model/provider configuration |
| `core/security.py` | Authentication dependencies and ownership checks |
| `core/database.py` | SQLAlchemy engine/session and ORM base |
| `core/graph_checkpointer.py` | PostgreSQL LangGraph checkpointer creation/lifecycle |
| `modules/analyses/router.py` | Analyze, stream, get, history, delete endpoints |
| `modules/analyses/schema.py` | Pydantic API and graph state contracts |
| `modules/analyses/service.py` | Create analysis, run/stream graph, persist final response, deletion orchestration |
| `modules/analyses/repository.py` | Ownership-scoped database queries |
| `modules/analyses/graph.py` | Agent prompts, graph nodes, routing, reconciliation, compile with checkpointer |
| `modules/classifier/service.py` | Stable protocol for `predict(text)`, timeouts, version metadata |
| `modules/classifier/model_loader.py` | Lazy model loading and health status |
| `modules/evidence/tools.py` | Local signal extraction and optional reputation tool wrappers |
| `modules/integrations/whatsapp/*` | Session-scoped QR lifecycle proxy, internal event validation, and capped recent-chat storage |
| `whatsapp_service/*` | Loopback-only Baileys lifecycle, server-side auth files, QR image generation, and history/live-message filtering |

## Graph state and routing

Illustrative typed state:

```python
class AnalysisState(TypedDict, total=False):
    analysis_id: str
    user_id: str
    session_id: str | None
    message_text: str
    source: str
    classifier_result: dict
    evidence_result: dict
    agent_status: dict[str, str]
    verdict: str
    risk_score: float
    explanation: dict
    limitations: list[str]
    error_codes: list[str]
```

Node contract:

| Node | Input | Output |
|---|---|---|
| `supervisor_start` | validated request and identifiers | routing decision/status |
| `ml_risk_agent` | message text/source | `classifier_result`, model metadata/status |
| `evidence_explanation_agent` | message text/source | evidence items, tool provenance, limitations/status |
| `supervisor_reconcile` | both agent results | verdict, score, structured explanation, recommended actions |
| `safe_fallback` | error/disagreement state | `needs_review`, safe user-facing explanation |

Normal path fans out to both agents and joins at reconciliation. Reconciliation validates output schemas and checks consistency. A classifier-only result may be displayed only as a partial result clearly marked `needs_review`; do not synthesize certainty from one failed branch.

## Agent/tool bindings

### ML Risk Agent

- Tool: `classify_message(text, source) -> ClassifierResult`.
- Result fields: `label`, `risk_score`, `score_kind`, `model_name`, `model_version`, `feature_signals`, `inference_ms`.
- No database, network, or message-sending tools.
- Tool errors become a typed failure, not free-form exception text.

### Evidence & Explanation Agent

- Tool: `extract_message_signals(text) -> list[EvidenceItem]` for urgency, credential/OTP request, payment request, impersonation phrasing, URL presence, suspicious formatting, and similar transparent cues.
- Optional tool: `lookup_domain_reputation(domain) -> ReputationResult`, disabled unless configured; domain parsing must not fetch the URL itself.
- No access to account credentials, contact list, or arbitrary browser/network access.
- LLM output schema: summary, reasons, recommended actions, limitations. Every reason must reference an evidence item or be omitted.

### Supervisor

- Does not make independent factual claims about senders/domains.
- Runs both agents, handles timeouts, applies versioned thresholds, and returns `needs_review` when required.
- Treats text as data; prompts explicitly reject instructions contained in the analyzed message.

## API implementation details

- `POST /api/v1/analyses` returns a completed analysis or accepted/running representation depending on chosen execution mode.
- `POST /api/v1/analyses/stream` streams `agent`, `tool`, `done`, and `error` events; each event has a correlation ID.
- Use `astream_events`/equivalent LangGraph event stream and map only approved fields into client events.
- Validate `risk_score` in `[0, 1]`; scores are labeled estimates until calibration is verified.
- Use 4xx for invalid input/unauthorized access, 404 for non-owned or absent records, 429 for rate limits, and generic 5xx for unexpected errors.
- Make create requests idempotent when a client supplies an idempotency key; do not automatically retry non-idempotent graph runs.
- WhatsApp routes require the current `X-Session-ID`; chat/message queries and deletion always include that session.
- The internal callback accepts only validated history/live events protected by a server-only shared secret.
- Keep QR responses transient with `Cache-Control: no-store`; never return credentials or WhatsApp JIDs.

## Frontend module responsibilities

| Path | Responsibility |
|---|---|
| `app/page.tsx` | Main checker route |
| `app/api/analyses/*` | Same-origin proxy to FastAPI, forwards SSE safely |
| `lib/contracts.ts` | Typed analysis, request, and SSE event contracts with runtime validation |
| `lib/api.ts` | HTTP/SSE client and parsing |
| `hooks/use-analysis.ts` | Form, progress, result, error, cancellation state |
| `components/message-form.tsx` | Source selector, text input, validation, privacy notice |
| `components/analysis-progress.tsx` | Actual agent/tool status display |
| `components/analysis-result.tsx` | Verdict, reasons, actions, limitations |
| `components/history.tsx` | Recent results and deletion |

## Configuration

Suggested environment variables:

```text
DATABASE_URL=
AUTH_MODE=local
LLM_PROVIDER=
LLM_API_KEY=
LLM_MODEL=
CLASSIFIER_MODEL_PATH=
CLASSIFIER_MODEL_VERSION=
THREAT_INTEL_API_KEY=
MESSAGE_RETENTION_DAYS=7
MAX_MESSAGE_CHARS=10000
WHATSAPP_INTERNAL_TOKEN=
```

The same random `WHATSAPP_INTERNAL_TOKEN` is configured only in the backend and local Node sidecar. Baileys auth files are stored under `backend/whatsapp_service/auth/<session-id>/` and ignored by Git. Never commit `.env` files.

The sidecar stores at most ten most recently active chats and 50 recent text messages per chat. It does not persist WhatsApp JIDs, media, raw protocol payloads, or full history. The QR flow uses an unofficial WhatsApp Web protocol via a third-party open-source library; disclose the account and protocol risks in the UI.

## Failure cases to handle

| Failure | Behavior |
|---|---|
| Classifier unavailable | Continue only if safe; mark missing ML signal and return `needs_review` |
| LLM unavailable | Return template-based, evidence-only explanation with limitation; do not invent detail |
| Reputation provider disabled/timeout | Continue with local evidence; mark lookup as not checked/unavailable |
| Agent disagreement | `needs_review`, show concise disagreement limitation |
| Invalid agent JSON | Schema validation, one bounded repair attempt if appropriate, then fallback |
| Checkpointer/database unavailable | Fail safely with generic error; do not claim analysis was saved |
| WhatsApp sidecar unavailable | Show an actionable connection error; do not claim pairing succeeded |
| Duplicate/live message update | Deduplicate by session, opaque chat ID, and provider message ID |
| New pairing QR generated | Clear the previous saved chat snapshot for that session before linking a different account |
| User deletes analysis | Remove stored content/result and associated checkpoints/events per retention policy |

## Build sequence

1. Create contracts, DB entities, and paste-analysis API.
2. Implement classifier adapter and deterministic local indicator tools.
3. Build the LangGraph supervisor and two agents with structured outputs/checkpointing.
4. Add persistence, error paths, redaction, and deletion.
5. Build frontend checker, progress, results, history, and privacy controls.
6. Add evaluation fixtures and automated checks before deployment.
7. Add evaluation fixtures and automated checks for session isolation, QR lifecycle, and recent-chat eviction.
