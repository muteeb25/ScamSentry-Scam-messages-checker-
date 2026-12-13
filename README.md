# ScamSentry

ScamSentry helps people assess suspicious SMS and WhatsApp messages in English and Roman Urdu. Paste a message or select one from an imported chat export or optional read-only WhatsApp inbox to see a cautious risk assessment, message signals, and practical next steps.

## Live Links

- **Frontend:** [http://localhost:3000](http://localhost:3000) (local development)
- **Backend API:** [http://localhost:8000](http://localhost:8000) (API docs at [`/docs`](http://localhost:8000/docs))

No public production deployment URL is configured yet.

## What it is for

- Checking pasted SMS and WhatsApp messages before clicking, replying, paying, or sharing information
- Highlighting cues such as urgency, account threats, requests for credentials or one-time codes, payment requests, impersonation wording, and suspicious links
- Reviewing a selected message from a WhatsApp `.txt` export without uploading the full export
- Optionally pairing the account owner's WhatsApp with a QR code, browsing recent chats, and explicitly selecting a message to analyze
- Viewing analysis progress, results, safety recommendations, and recent analysis history

ScamSentry is a decision-support demo, not a guarantee that a message is safe. Its current classifier is transparent local rules, not a trained or calibrated production model.

## Why it is built this way

| Choice | Reason |
|---|---|
| Local rules-based classifier | Keeps the core risk estimate available without sending raw message text to an AI provider |
| Risk agent, evidence agent, and supervisor | Separates risk scoring from evidence extraction and reconciles their results |
| Optional LLM for explanation wording | Can make a summary clearer without deciding or changing the verdict or score |
| SQLite for local development; PostgreSQL supported | Makes it simple to run locally while allowing a managed database for deployment |
| Explicit message selection for WhatsApp | The user chooses what to analyze; the integration does not send messages or automatically scan every incoming message |
| Bounded retention and deletion controls | Limits the amount of saved analysis and WhatsApp content |

## High-level design (HLD)

```mermaid
flowchart LR
    U[User] --> N[Next.js :3000]
    N --> F[FastAPI :8000]
    F --> G[LangGraph workflow]
    G --> R[ML Risk Agent<br/>local rules]
    R --> E[Evidence & Explanation Agent<br/>local text signals]
    E --> S[Supervisor]
    S -. optional wording .-> L[Configured LLM]
    S --> DB[(SQLite or PostgreSQL)]
    F --> N
    N -. optional QR .-> W[Loopback Node/Baileys sidecar]
    W <--> WA[WhatsApp linked device]
    W --> F
```

Analysis flow:

```mermaid
flowchart LR
    A[Submitted message] --> V[Validate request]
    V --> R[ML Risk Agent]
    R --> E[Evidence & Explanation Agent]
    E --> S[Supervisor reconciliation]
    S --> X[Verdict, score, signals, actions]
    X --> P[Save result and return]
```

The local classifier supplies the heuristic risk estimate and verdict. The Evidence & Explanation Agent extracts observable message cues. The supervisor combines their structured results and can return `needs_review` when a required result is missing or signals are inconclusive. An optional LLM can rewrite the summary, but cannot change the verdict or score. No link is opened as part of analysis.

## Low-level design (LLD)

### Backend (`backend/`)

| Path | Responsibility |
|---|---|
| `app/main.py` | FastAPI app, middleware, lifespan setup, and router registration |
| `app/core/config.py` | Environment-based application settings |
| `app/core/database.py` | SQLAlchemy models, SQLite/PostgreSQL engine, and data deletion helpers |
| `app/modules/analyses/router.py` | Analyze, stream, retrieve, history, feedback, and deletion endpoints |
| `app/modules/analyses/schema.py` | Request and response contracts |
| `app/modules/analyses/graph.py` | LangGraph nodes, agent execution, supervisor reconciliation, and checkpointer setup |
| `app/modules/classifier/service.py` | Versioned local rules-based risk estimate and matched classifier signals |
| `app/modules/evidence/tools.py` | Local message-signal and link-text extraction; does not fetch URLs |
| `app/modules/integrations/whatsapp/router.py` | Session-scoped QR lifecycle, inbox, message, and sidecar callback routes |
| `app/modules/integrations/whatsapp/store.py` | Bounded recent-chat and recent-message storage |
| `app/modules/assistant/` | Optional safety-guide assistant API |
| `whatsapp_service/server.mjs` | Loopback-only Baileys sidecar, QR lifecycle, and server-side linked-device auth |
| `whatsapp_service/history.js` | Filtering and bounding WhatsApp history and live-message updates |

### Agent tools

| Agent | Responsibility / tools |
|---|---|
| ML Risk Agent | Calls the local `predict(text, version)` rules classifier; no message-sending or network lookup tools |
| Evidence & Explanation Agent | Calls `extract_signals(text)` to identify text cues and link formatting; never opens a URL |
| Supervisor | Reconciles the agents' structured results and returns a cautious fallback when needed |
| Optional explanation wording | Uses the configured OpenAI-compatible LLM only to rewrite a summary; it does not set the score or verdict |

External domain reputation lookup is not implemented. A configured `THREAT_INTEL_API_KEY` alone does not perform a lookup.

### API

| Method and path | Purpose |
|---|---|
| `GET /health`, `GET /ready` | Health and readiness checks |
| `GET /api/v1/privacy` | Privacy and retention configuration |
| `POST /api/v1/analyses` | Analyze a message and return a saved result |
| `POST /api/v1/analyses/stream` | Analyze a message and stream agent progress as server-sent events |
| `GET /api/v1/analyses/{analysis_id}` | Retrieve a saved analysis for the current demo session |
| `GET /api/v1/analyses?limit=20&cursor=...` | Browse paginated analysis history |
| `DELETE /api/v1/analyses/{analysis_id}` | Delete an analysis and associated events/checkpoint |
| `DELETE /api/v1/sessions/{session_id}` | Delete data for the current session |
| `POST /api/v1/feedback` | Submit analysis feedback |
| `GET /api/v1/integrations/whatsapp/status` | Read WhatsApp connection state |
| `POST /api/v1/integrations/whatsapp/connect` | Start the QR pairing process |
| `GET /api/v1/integrations/whatsapp/qr` | Retrieve the temporary QR for display |
| `POST /api/v1/integrations/whatsapp/disconnect` | Log out and stop the linked-device session |
| `GET /api/v1/integrations/whatsapp/chats` | List recent chats |
| `GET /api/v1/integrations/whatsapp/chats/{chat_id}/messages` | Read messages in a selected chat |
| `DELETE /api/v1/integrations/whatsapp/session` | Clear the linked session and its saved chat snapshot |
| `POST /api/v1/assistant` | Ask the optional safety-guide assistant; requires `LLM_API_KEY` |

The browser sends an opaque `X-Session-ID` for local demo separation. It is not authentication.

### Data model

| Table | Stored information |
|---|---|
| `analyses` | Analysis ID, demo session, source, status, verdict, heuristic score, structured result, graph thread ID, and expiry time |
| `analysis_events` | Agent status and limited safe metadata for an analysis |
| `feedback` | Optional rating/comment and associated session or analysis ID |
| `whatsapp_chats` | Session-scoped chat ID, display title, and last-message time |
| `whatsapp_messages` | Session-scoped recent text messages and provider message IDs, bounded by retention limits |

Analysis results expire after the configured retention period (seven days by default). The submitted raw message is not stored as an analysis field; the bounded WhatsApp inbox does store recent message text so the user can select messages to analyze. Finished graph checkpoints are removed after the result is saved.

### Frontend (`frontend/src/`)

| Path | Responsibility |
|---|---|
| `app/` | Next.js routes and same-origin API proxy endpoints |
| `components/` | Message checker, progress/result views, history, WhatsApp inbox, sample messages, and safety-guide UI |
| `lib/api.ts` | Backend HTTP and streaming client |
| `lib/contracts.ts` | Typed request, response, and event contracts |

## Setup

### Requirements

- Python 3.11+ and [uv](https://docs.astral.sh/uv/)
- Node.js 22.17+ and npm
- SQLite for the default local setup; PostgreSQL is optional

### 1. Backend

```bash
cd backend
uv sync
```

Copy `backend/.env.example` to `backend/.env`. The example defaults to local SQLite and keeps optional provider settings blank:

```dotenv
DATABASE_URL=sqlite:///./scam_checker.db
MAX_MESSAGE_CHARS=10000
MESSAGE_RETENTION_DAYS=7
CLASSIFIER_MODEL_VERSION=rules-v4-dataset-informed
RISK_REVIEW_THRESHOLD=0.25
RISK_SUSPICIOUS_THRESHOLD=0.58
LLM_API_KEY=
LLM_MODEL=openai/gpt-oss-120b
LLM_BASE_URL=https://api.groq.com/openai/v1
THREAT_INTEL_API_KEY=
CORS_ORIGINS=http://localhost:3000
WHATSAPP_INTERNAL_TOKEN=replace-with-a-random-secret-of-at-least-32-characters
```

Start FastAPI from the `backend/` directory:

```bash
uv run --env-file .env fastapi dev app/main.py --port 8000
```

Keep `--env-file .env` so settings are loaded when the application starts.

### 2. Frontend

In a second terminal:

```bash
cd frontend
```

Copy `frontend/.env.example` to `frontend/.env.local`, then install and start Next.js:

```dotenv
BACKEND_URL=http://localhost:8000
```

```bash
npm ci
npm run dev
```

Open <http://localhost:3000>. FastAPI's interactive docs are at <http://localhost:8000/docs>.

### 3. Optional LLM wording and safety guide

Set `LLM_API_KEY` in `backend/.env` to enable optional explanation wording and the safety-guide assistant. Configure `LLM_MODEL` and `LLM_BASE_URL` for the provider you intend to use. The raw submitted message is not sent for explanation wording; evidence labels and a prewritten summary are sent instead. The assistant sends the current request's conversation turns and does not save that chat. Leave the key blank for local-only analysis without these features.

### 4. Optional WhatsApp QR setup

The QR connection uses the third-party open-source Baileys library with the **unofficial WhatsApp Web protocol**. It is not an official Meta integration, does not use Meta's Cloud API or a hosted connector, and WhatsApp may disconnect or restrict a linked account. Pairing grants the app server access to messages readable by that linked device. Only the account owner should scan the QR.

1. Set `WHATSAPP_INTERNAL_TOKEN` in `backend/.env` to a random secret of at least 32 characters. Keep it private.
2. Copy `backend/whatsapp_service/.env.example` to `backend/whatsapp_service/.env` and set the exact same `WHATSAPP_INTERNAL_TOKEN` there. Keep `BACKEND_API_URL` on loopback (`http://127.0.0.1:8000`).
3. In a separate terminal, install and start the sidecar:

   ```bash
   cd backend/whatsapp_service
   npm ci
   npm start
   ```

4. With the backend, frontend, and sidecar running, open **WhatsApp**, select **Connect with QR**, read the warning, and scan using WhatsApp → **Settings** → **Linked devices** → **Link a device**.

The sidecar listens only on `127.0.0.1:8765`. Its internal endpoints require the server-side token. The temporary QR is not saved; Baileys auth files are kept under the ignored `backend/whatsapp_service/auth/` directory and are never returned to the browser. The connector does not request full-history synchronization. It keeps at most the ten most recently active chats and 50 recent text messages per chat; new messages move chats to the top and older entries are evicted. **Disconnect** logs out the linked device but leaves the saved chat snapshot; **Clear session & messages** removes the auth files and that session's saved chats/messages. Never expose the sidecar publicly or commit `.env` files/auth data.

## Checks

Run checks from the corresponding directory:

```bash
# backend/
uv run pytest

# backend/whatsapp_service/
npm test

# frontend/
npm run lint
npm run typecheck
npm run build
```

## Known limitations

- The rules-based risk score is an **uncalibrated heuristic estimate**, not a probability. Evaluate it against a representative labeled dataset before relying on thresholds in production.
- A low-risk or “safe signals found” result does not guarantee that the message or sender is legitimate.
- The current implementation does not train a model on uploaded datasets; the classifier is the local rules service.
- Reputation checks are not performed. `THREAT_INTEL_API_KEY` does not enable them unless an approved provider adapter is implemented.
- Browser profiles and `X-Session-ID` provide local demo separation only, not production user authentication or secure multi-user ownership.
- Before public deployment, add real authentication and authorization, HTTPS, protected secrets/storage, and deployment hardening.
- WhatsApp pairing relies on an unofficial protocol through a third-party library. It may disconnect or lead to account restrictions; the linked device can read messages. The integration is read-only and never opens links.

See the [documentation index](docs/README.md) for product requirements, technical requirements, architecture, and implementation details.
