# UI/UX Brief

## Product character

A calm, trustworthy safety tool. Keep the interface direct and reassuring without implying certainty. The visual language should feel like the reference project's workbench: neutral surfaces, restrained color, clear hierarchy, and purposeful status indicators.

## Primary flow

1. User lands on **Check a message**.
2. User selects SMS or WhatsApp and pastes text.
3. User sees a short privacy note and presses **Check message**.
4. Progress view names the Supervisor, ML Risk Agent, and Evidence & Explanation Agent as they run.
5. Result view shows verdict, risk estimate, reasons, suggested action, and limitations.
6. User may copy a summary, give feedback, analyze another message, or delete the result.

## Main screens

### Checker

- Header: product name, privacy link, recent checks/history access.
- Large message text area with character count and paste affordance.
- Source selector: SMS / WhatsApp / Other.
- Optional language selection only if required by model support; otherwise detect and report it.
- Privacy note explaining whether content is sent to an external LLM.
- Primary action and validation/errors.

### Analysis in progress

- Honest live progress sourced from actual graph events.
- Steps: ML risk scan; evidence and explanation; supervisor review.
- Show unavailable/failed evidence checks rather than a fake completed state.
- Allow cancellation if the backend supports safe cancellation.

### Result

- Prominent verdict word and icon: Safe signals found / Suspicious / Needs review.
- Risk estimate with a label that does not imply certainty.
- Sections: **Why this result**, **Message signals**, **Recommended next steps**, **Checks performed**.
- Explain an absent URL reputation check as “not checked” rather than “clean.”
- Keep raw message content collapsed after analysis; avoid echoing it unnecessarily.
- Actions: check another, copy result, report feedback, delete.

### History and settings

- Recent analyses with date, source, verdict; avoid showing full message text in list rows.
- Delete one item and clear history.
- Privacy controls and optional retention setting if implemented.
- WhatsApp connection area offers optional QR pairing only. Display the unofficial-protocol, account-restriction, and linked-device message-access warnings before pairing. Show the ten latest chats, their recent messages, connect/disconnect and clear-session controls, and an explicit manual Analyze action on each message. Keep the separately selected `.txt` export flow.

## Visual direction

- Paper/near-white backgrounds, graphite text, one teal/green action accent.
- Amber for uncertain/review states; red only for strong suspicious warnings; green must not suggest a safety guarantee.
- Typography: readable sans-serif for interface; monospace only for technical details like model version.
- Risk should use text, icon, and shape in addition to color.
- Avoid alarmist illustrations, fake shields, and overly playful chat bubbles.

## Responsive behavior

- Desktop: centered analysis workspace with a result column and a compact activity/evidence column.
- Tablet: single-column form/results with collapsible details.
- Mobile: full-width input and result, sticky bottom analyze action when keyboard permits, touch targets at least 44px.

## Accessibility and content

- Full keyboard support and visible focus states.
- Announce result and progress updates via accessible live regions without reading every token.
- Do not rely on color alone.
- Plain-language copy; explain “risk estimate” and classifier limitations.
- Avoid exposing private message text in page title, notifications, or analytics.

## UI states to design

- Empty input; valid input; over limit; submitting; each agent running; partial check; complete safe-signals result; suspicious result; needs-review result; API unavailable; rate limited; deleted; empty history; mobile layout; dark mode if adopted.
