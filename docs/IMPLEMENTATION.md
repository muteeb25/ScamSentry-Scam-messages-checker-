# Scam Message Checker

A full-stack MVP for checking a pasted SMS or WhatsApp message before clicking, replying, paying, or sharing information. The app returns a cautious verdict, visible text signals, practical next steps, and the checks that ran.

## What is implemented

- Responsive Next.js/TypeScript checker, source selector, character limit, accessible progress, result view, history, feedback, and deletion.
- FastAPI request validation, analysis retrieval, paginated history, per-analysis/session deletion, privacy status, feedback, health and readiness endpoints.
- A LangGraph supervisor flow that fans out to the **ML Risk Agent** and **Evidence & Explanation Agent**, joins their typed results, and degrades to `needs_review` on failure or conflicting evidence.
- A transparent, local rules-based classifier and local signal extraction for urgency, code/password requests, payment requests, impersonation language, links, and shortened URLs.
- No URL fetching. Reputation checks are reported as not configured/unavailable unless a provider adapter is added; merely setting an API key does not fabricate a lookup result.
- Optional OpenAI-compatible structured explanation. If enabled, the UI discloses that evidence labels and a prewritten summary are sent to the configured provider; the raw message is not sent. Provider wording cannot change the verdict.
- PostgreSQL result storage and LangGraph checkpoints when configured; SQLite for local development. Finished graph checkpoints containing the submitted text are removed after the result has been saved. Result history expires after the configured retention period (seven days by default).
- A local anonymous session for the demo. It is not multi-user authentication and should not be exposed publicly without authentication, HTTPS, managed secrets/storage, and deployment hardening.
- Optional QR pairing through a loopback-only Node sidecar using `@whiskeysockets/baileys`. The account owner scans the temporary QR; the sidecar stores auth files on the server, filters sync/live events to the ten most recent chats and 50 recent text messages per chat, and never logs or returns linked-device credentials. New messages move chats to the top and evict older chats/messages.
- A read-only WhatsApp inbox with explicit message selection; each selected message runs through the existing ML Risk Agent, Evidence & Explanation Agent, and supervisor graph. No message is sent/replied to and no URL is opened.
- Browser-side WhatsApp `.txt` export parsing with message preview, selection, and separate analysis reports. The full export is not uploaded; only selected message text is sent for analysis.
- A sign-in/sign-up front door and a separate local profile namespace for each browser demo account. This profile layer is intentionally local-only; it is suitable for a classroom demonstration, not public deployment authentication.
- A preloaded sample conversation inbox with four fictional scenarios. Choosing a message runs it through the same analysis graph and saves the resulting report.
- An in-app safety guide for open-ended questions. It uses the configured LLM provider, sends only the conversation turns in the current request, does not save the chat, and is unavailable until `LLM_API_KEY` is configured.

The score is an **uncalibrated heuristic risk estimate**, not a probability. Thresholds are configurable; they need representative evaluation before production use. “Safe signals found” is never a guarantee.

## Run locally

Requires Python 3.11+, `uv`, and Node.js 22.17+.

1. In `backend/`, create `.env` from `.env.example`, then install and start:

   ```powershell
   uv sync
   uv run --env-file .env fastapi dev app/main.py --port 8000
   ```

   The default local database is `backend/scam_checker.db`; graph checkpoints use `backend/scam_graph_checkpoints.sqlite`. Set `DATABASE_URL` to a PostgreSQL SQLAlchemy URL to use PostgreSQL for results and checkpoints.

2. In `frontend/`, create `.env.local` from `.env.example`, then install and start:

   ```powershell
   npm ci
   npm run dev
   ```

3. Open <http://localhost:3000>. The FastAPI OpenAPI page is at <http://localhost:8000/docs>.

To enable optional LLM wording, configure `LLM_API_KEY`, `LLM_MODEL`, and optionally `LLM_BASE_URL` in the backend environment. The raw message stays local; evidence labels and a prewritten summary are sent to that provider. Leave these unset for local-only analysis. `THREAT_INTEL_API_KEY` is reserved for a future approved reputation-provider adapter and does not enable lookups by itself.

### Optional WhatsApp QR setup

The QR path uses the open-source Baileys library with an unofficial WhatsApp Web protocol. It is not an official Meta API, does not use Meta's Cloud API or a hosted connector, and WhatsApp may disconnect or restrict the linked account. Pairing grants the app server access to messages readable by that linked device. The UI displays this warning before pairing. Only the account owner should scan the QR.

1. In `backend/.env`, set `WHATSAPP_INTERNAL_TOKEN` to a random secret of at least 32 characters. Keep it private.
2. In `backend/whatsapp_service/`, copy `.env.example` to `.env` and set `WHATSAPP_INTERNAL_TOKEN` to the exact same secret. Keep `BACKEND_API_URL` on loopback. `WHATSAPP_AUTH_DIR` defaults to the ignored `auth/` directory.
3. Install and start the local connector in its own terminal:

   ```powershell
   cd backend/whatsapp_service
   npm ci
   npm start
   ```

4. Start FastAPI and Next.js as described above. Open **WhatsApp**, choose **Connect with QR**, then scan it from WhatsApp → **Settings** → **Linked devices** → **Link a device**.

The Node service listens only on `127.0.0.1:8765`; its internal endpoints require the shared server-side token. The temporary QR is returned as a no-store image only for display and is not saved. Baileys credentials are stored under `backend/whatsapp_service/auth/<session-id>/`, excluded from Git, and never returned to the browser. The service does not request full-history synchronization; only ten recent chats and 50 recent text messages per chat are retained. User-selected messages are analyzed separately by FastAPI.

**Disconnect** logs out the linked device and stops syncing while leaving the saved ten-chat snapshot available. **Clear session & messages** removes the server-side auth files and that session's saved chats/messages. This demo uses browser-local profiles and client-generated session IDs; those provide convenience separation, not production authentication or a secure multi-user boundary. Do not expose the app or QR sidecar publicly.

## API

- `GET /health`, `GET /ready`
- `GET /api/v1/privacy`
- `GET /api/v1/integrations/whatsapp/status`, `POST /api/v1/integrations/whatsapp/connect`
- `GET /api/v1/integrations/whatsapp/qr`, `POST /api/v1/integrations/whatsapp/disconnect`
- `GET /api/v1/integrations/whatsapp/chats`, `GET /api/v1/integrations/whatsapp/chats/{chat_id}/messages`
- `DELETE /api/v1/integrations/whatsapp/session`
- `POST /api/v1/analyses`, `POST /api/v1/analyses/stream`
- `GET /api/v1/analyses/{analysis_id}`, `GET /api/v1/analyses?limit=20&cursor=...`
- `DELETE /api/v1/analyses/{analysis_id}`, `DELETE /api/v1/sessions/{session_id}`
- `POST /api/v1/feedback`
- `POST /api/v1/assistant` (requires `LLM_API_KEY`; request turns are not stored)

The browser keeps an opaque local session ID and sends it in `X-Session-ID`. This provides local demo separation only. Add real authentication/ownership before serving multiple users. The API limits analysis submissions per session/IP and redacts message text from SSE progress events.

## Scope boundaries

The QR connection is optional and user-initiated. It is not an official Meta integration: it uses the third-party open-source Baileys library to communicate via the unofficial WhatsApp Web protocol, with no Meta Cloud API or hosted connector. WhatsApp may disconnect or restrict the account; a linked device can read messages. Only the ten latest chats and 50 latest text messages per chat are kept. The app is read-only and never opens links. User-selected `.txt` chat exports remain a separate local-preview/import option.
