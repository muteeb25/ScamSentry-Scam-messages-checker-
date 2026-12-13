# ScamSentry

ScamSentry helps people assess suspicious SMS and WhatsApp messages in English and Roman Urdu. Paste a message or select one from an imported chat export or optional read-only WhatsApp inbox to see a cautious risk assessment, message signals, and practical next steps.

- ![ScamSentry screenshot](docs/screenshot.png)

## Live Links

- **Frontend:** [http://scamsentry.com](https://scamsentryproject.vercel.app/) 
- **Backend API:** [http://backend-url.com](https://keen-quietude-production-28383b29.up.railway.app/)

## Features

- Check a message before clicking, replying, paying or sharing information
- Highlight urgency, account threats, requests for passwords or one-time codes, payment requests, impersonation and suspicious links
- Analyze a selected message from a WhatsApp `.txt` export without uploading the whole file
- Optionally link your own WhatsApp by QR code and choose a recent message to analyze
- View analysis progress, results, safety recommendations and history

> **Note:** ScamSentry is a decision-support demo, not a guarantee that a message is safe. Its classifier uses transparent local rules, not a trained or calibrated model.

## High-Level Design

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

### Analysis Flow

```mermaid
flowchart LR
    A[Submitted message] --> V[Validate request]
    V --> R[ML Risk Agent]
    R --> E[Evidence & Explanation Agent]
    E --> S[Supervisor reconciliation]
    S --> X[Verdict, score, signals, actions]
    X --> P[Save result and return]
```

The **Risk Agent** produces a risk score and verdict using local rules, and the **Evidence Agent** extracts warning signs from the text. The **Supervisor** combines both results, returning `needs_review` if a result is missing or the signals are inconclusive. An optional LLM can reword the summary but cannot change the verdict or score. Links are never opened.

## Privacy

- The core risk estimate runs locally, without sending the message to an AI provider.
- Saved results expire after seven days by default and can be deleted.
- The raw submitted message is not stored with the analysis. The optional WhatsApp inbox does store recent message text.
- WhatsApp access is read-only: nothing is sent, and you choose which messages to analyze.

## Setup

### Requirements

- Python 3.11+ and [uv](https://docs.astral.sh/uv/)
- Node.js 22.17+ and npm
- SQLite (default) or PostgreSQL

### 1. Backend

Copy `backend/.env.example` to `backend/.env`. The defaults use a local SQLite database. Then run:

```bash
cd backend
uv sync
uv run --env-file .env fastapi dev app/main.py --port 8000
```

### 2. Frontend

Copy `frontend/.env.example` to `frontend/.env.local` and check that `BACKEND_URL=http://localhost:8000`. Then, in a second terminal, run:

```bash
cd frontend
npm ci
npm run dev
```

Open <http://localhost:3000>. API documentation is available at <http://localhost:8000/docs>.

### 3. LLM Features (Optional)

Set `LLM_API_KEY`, `LLM_MODEL` and `LLM_BASE_URL` in `backend/.env` to enable clearer explanations and the safety-guide assistant.

For explanations, only evidence labels and a prewritten summary are sent, not your raw message. The assistant sends your conversation with it to the provider and does not save the chat.

### 4. WhatsApp QR (Optional)

> **Warning:** This uses the third-party [Baileys](https://github.com/WhiskeySockets/Baileys) library and the **unofficial WhatsApp Web protocol**. WhatsApp may disconnect or restrict your account. Linking gives the app server access to messages readable by the linked device, so only scan the QR with your own account.

1. Set `WHATSAPP_INTERNAL_TOKEN` in `backend/.env` to a random secret of at least 32 characters.
2. Copy `backend/whatsapp_service/.env.example` to `backend/whatsapp_service/.env`. Use the same token and keep `BACKEND_API_URL=http://127.0.0.1:8000`.
3. In a third terminal, start the sidecar:

   ```bash
   cd backend/whatsapp_service
   npm ci
   npm start
   ```

4. In the app, open **WhatsApp** and select **Connect with QR**. On your phone, go to **Settings → Linked devices → Link a device** and scan the code.

The app keeps up to 10 recent chats with 50 text messages each. **Disconnect** logs out but keeps saved messages. **Clear session & messages** removes both the login data and saved messages.

Never expose the sidecar publicly or commit `.env` files or auth data.

## Tests

| Directory | Commands |
|---|---|
| `backend/` | `uv run pytest` |
| `backend/whatsapp_service/` | `npm test` |
| `frontend/` | `npm run lint`, `npm run typecheck`, `npm run build` |

## Known Limitations

- The risk score is an uncalibrated estimate, not a probability.
- A low-risk result does not guarantee that a message or sender is legitimate.
- Link and domain reputation checks are not implemented.
- There is no real user authentication. `X-Session-ID` only separates demo sessions.
- Production use needs authentication, authorization, HTTPS, secure secret storage and deployment hardening.

## Documentation

See the [documentation index](docs/README.md) for requirements, architecture and implementation details.
