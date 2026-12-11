# Product Requirements

## Product summary

**Scam Message Checker** helps people assess a suspicious SMS or WhatsApp message before they click, reply, pay, or share information. It returns a cautious risk label and a plain-language explanation.

## Users and problem

- **Primary user:** A person who received an unexpected message and wants a quick second opinion.
- **Secondary user:** A person who wants to review recent personal WhatsApp messages after explicitly pairing their own account.
- **Problem:** Scam messages imitate trusted organizations, create urgency, and contain suspicious links or payment requests. Users need understandable evidence, not only a probability score.

## Product goals

- Help a user make a safer next decision in under a minute.
- Explain the evidence in language a non-specialist can understand.
- Avoid false certainty and make model limitations visible.
- Demonstrate a real LangGraph supervisor coordinating distinct agents.

## Non-goals

- Guaranteeing that a message or sender is safe.
- Replacing banks, carriers, law enforcement, or official support channels.
- Importing or retaining lifetime WhatsApp chat history.
- Automatically contacting a sender, opening a link, or taking an account action.

## MVP user stories

1. As a user, I can paste a message and choose SMS or WhatsApp so I can request an assessment.
2. As a user, I can see a safe, suspicious, or needs-review result with a risk meter and reasons.
3. As a user, I can see which analysis agents ran and whether threat-intelligence lookup was available.
4. As a user, I can see practical next steps such as not clicking, verifying through an official channel, and never sharing a one-time code.
5. As a user, I can view recent analyses and delete an individual analysis or all my data.
6. As a user, I can report that an assessment seems wrong; feedback is stored separately from the message unless I explicitly submit the text.
7. As a user, I can use the checker without connecting WhatsApp.
8. As the account owner, I can opt in by scanning a QR code, review up to ten recent chats and their recent text messages, and select a message for analysis.
9. As a user, I can disconnect the linked device or clear its saved session and messages.

## Functional requirements

| ID | Requirement |
|---|---|
| PR-01 | Provide a message input, source selector, character count, and analyze action. |
| PR-02 | Validate empty/oversized input and show actionable errors. |
| PR-03 | Display verdict, confidence/risk score, explanation, observed indicators, and recommended actions. |
| PR-04 | Distinguish classifier signals from external reputation checks and from LLM-generated wording. |
| PR-05 | Display agent progress and gracefully handle partial results. |
| PR-06 | Save a user's analysis history only under the configured privacy/retention policy. |
| PR-07 | Provide deletion for analysis and session data. |
| PR-08 | Do not render message URLs as clickable links by default; never fetch a URL automatically in MVP. |
| PR-09 | WhatsApp connection is optional and QR-only; clearly disclose that it uses an unofficial WhatsApp Web protocol through the open-source Baileys library, not an official Meta API or hosted provider. |
| PR-10 | Keep only the ten most recently active chats and up to 50 recent text messages per chat; new activity moves a chat to the top and evicts older chats and their messages. |
| PR-11 | Pairing requires an explicit action by the account owner. Keep persistent auth on the server, never log or return auth credentials, and provide disconnect and clear-session/messages actions. |
| PR-12 | Connection is read-only: do not send/reply, mark messages read, fetch links, or expose lifetime history. |

## Verdict semantics

- **Safe signals found:** The available checks did not find strong scam indicators. This is not a guarantee of safety.
- **Suspicious:** Strong indicators were found, such as credential/OTP requests, unusual payment instructions, impersonation, or a known malicious URL/domain.
- **Needs review:** Evidence is mixed, a required component failed, or confidence is too low. The user should verify independently.

The score is a risk estimate, not a calibrated probability unless calibration has been measured and documented. Thresholds belong in versioned configuration and must be validated against a representative dataset.

## Success measures

- Percentage of analyses completed with both agents returning valid output.
- p50/p95 time from submit to result.
- User comprehension of the explanation in a small usability review.
- Precision/recall and false-positive/false-negative rates on a documented, held-out evaluation set.
- Percentage of failures that safely degrade to `needs_review`.
- Deletion request completion rate.

## Trust, safety, and privacy

- Treat message text as untrusted input and defend against prompt injection inside messages.
- Avoid sending full phone numbers or contact names to the LLM; strip or mask them when feasible.
- If an external LLM receives message content, disclose this clearly and offer local-only classifier mode if supported.
- Explain that pairing grants the app server access to readable linked-device messages and that WhatsApp may disconnect or restrict the account.
- Do not retain content indefinitely. Choose retention duration before production deployment and make it visible.
- Do not claim a sender identity based only on display name, profile image, or a text match.
- Present independent verification advice for high-risk results.

## Release stages

1. **MVP:** Paste a message, analyze it, explain result, view/delete history.
2. **Input convenience:** Upload a user-selected exported chat/text file with preview and per-message selection.
3. **WhatsApp input:** Opt-in linked-device QR pairing, bounded recent-chat sync, manual message selection, and explicit disconnect/data clearing.
4. **Hardening:** Authentication, abuse controls, evaluation dashboard, model monitoring, and deployment operations.
