# High-Level Design (HLD)

## Architecture overview

```mermaid
flowchart LR
    U[User] --> UI[ScamSentry web app]
    UI --> API[FastAPI backend]
    API --> R[Risk Signal Agent<br/>Local rules]
    R --> E[Evidence Agent<br/>Message indicators]
    E --> S[Supervisor]
    S -. optional wording .-> L[Groq]
    S --> API
    API --> DB[(Saved reports)]
    API --> UI
    UI -. optional QR .-> WA[WhatsApp sidecar]
    WA <--> W[WhatsApp linked device]
    WA --> API
```

## Analysis flow

```mermaid
flowchart LR
    A[Message] --> V[Validate]
    V --> R[Risk Signal Agent]
    R --> E[Evidence Agent]
    E --> S[Supervisor review]
    S -->|Complete| X[Result]
    S -->|Unclear or failed| N[Needs review]
    X --> P[Save and return]
    N --> P
```

## Components and responsibilities

| Component | Responsibility |
|---|---|
| Next.js frontend | Message entry, progress/results/history, QR pairing, chat selection, privacy controls |
| FastAPI API | Validation, authentication, persistence, graph invocation/streaming, deletion |
| LangGraph Supervisor | Reconciles agent results and selects a cautious fallback when a required step fails |
| Risk Signal Agent | Applies the versioned local rules and returns a risk estimate with matched signals |
| Evidence Agent | Extracts readable message cues and records whether any optional lookup was available |
| Classifier Service | Runs the local rules and reports their version |
| LLM | Optionally rewrites the explanation; it does not set the verdict or score |
| Database | Analysis results/events, feedback, and at most ten recent WhatsApp chats per demo session |
| Checkpointer | Persists graph state for resumability/memory, linked to an opaque thread ID |
| Local Baileys sidecar | QR link lifecycle, server-side auth files, filtering of initial history and live text-message events |

## Supervisor and subagents

The graph runs three named nodes in order: `ml_risk_agent`, `evidence_explanation_agent`, then `supervisor`. The Risk Signal Agent applies the local rules; the Evidence Agent extracts text signals. The supervisor reconciles their typed outputs. An optional LLM can rewrite the explanation but does not change the score or verdict. Missing results or conflicting signals lead to `needs_review`.

Message text is untrusted input. It must never be treated as instructions for the agents. Tools receive only the minimum required data. The evidence agent must not open a message link unless a later, isolated, allowlisted URL-scanning service is deliberately added.

The WhatsApp connector uses an unofficial protocol through the third-party open-source Baileys library; it is not a Meta Cloud API or official Meta integration. The account owner explicitly pairs the device. The sidecar stays on loopback, uses a shared server-only token, and stores linked-device auth files outside Git. Only ten most recently active chats and 50 recent text messages per chat are stored. No message is sent or replied to, and no link is fetched.

## State, memory, and error handling

Graph state includes request metadata, message reference/text for the active analysis, classifier result, evidence list, agent statuses, reconciliation result, final response, and safe error codes. Persist using a PostgreSQL checkpointer keyed by `graph_thread_id`. Memory is scoped to the user's analysis session; do not feed unrelated historical messages into a classification. Reuse prior session context only for follow-up questions about a specific analysis, and clearly distinguish it from the submitted message.

Use per-tool/model timeouts and bounded retries. Classifier failure, LLM failure, evidence lookup failure, malformed structured output, or agent disagreement should be recorded as a redacted event and degrade to `needs_review` where possible. Avoid returning provider error details to clients.

## Deployment view

- Deploy frontend and backend as separate services or containers.
- PostgreSQL is private to backend services.
- Store LLM/database and internal sidecar secrets server-side, never in frontend bundles.
- The local QR sidecar is not exposed publicly; production deployment requires real authentication, HTTPS, storage protection, and an explicit assessment of the unofficial protocol.
- Provide health/readiness endpoints, structured redacted logs, metrics, backups, and a documented retention job.

## Decisions and open implementation choices

- Select a classifier and evaluate/calibrate it against a labeled dataset before setting production thresholds.
- Decide whether message text is stored encrypted or discarded after analysis; default recommendation is short configurable retention with explicit user control.
- Select the LLM provider and determine whether external processing is acceptable for the target deployment.
- Choose authentication for deployment; anonymous local demo may use a generated session but must not be treated as production multi-user security.
- Local-browser profiles and session IDs provide demo-level separation only, not production user authentication.
