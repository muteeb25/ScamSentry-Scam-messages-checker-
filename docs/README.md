# ScamSentry documentation

This folder contains the product, implementation, and technical documentation for ScamSentry, built with FastAPI, Next.js, and a LangGraph analysis flow.

## Documents

1. [Technical Requirements](TECHNICAL_REQUIREMENTS.md)
2. [Product Requirements](PRODUCT_REQUIREMENTS.md)
3. [UI/UX Brief](UI_UX_BRIEF.md)
4. [Backend Schema](BACKEND_SCHEMA.md)
5. [High-Level Design](HIGH_LEVEL_DESIGN.md)
6. [Low-Level Design](LOW_LEVEL_DESIGN.md)
7. [Implementation and setup](IMPLEMENTATION.md)

## Product boundary

The app can check pasted messages and user-selected chat exports. It also offers an optional, read-only QR connection to the account owner's linked devices. This uses the open-source Baileys library and an unofficial WhatsApp Web protocol; it is not an official Meta integration, does not use Meta's Cloud API or a hosted connector, and WhatsApp may disconnect or restrict the account. Pairing grants the app server access to readable linked-device messages. The user must see and accept that warning before pairing.

The QR connection stores only the ten most recent chats and up to 50 recent text messages per chat. It does not send or reply, fetch links, or keep lifetime chat history. Persistent linked-device credentials stay in a server-only ignored directory; the temporary QR is not persisted. Disconnect logs out the linked device; clearing the session also removes the saved chat snapshot. The sign-in/profile layer is local browser demo separation, not production authentication or a secure multi-user boundary.

The **Risk Signal Agent** runs the versioned local rules, while the **Evidence Agent** extracts message indicators. The supervisor combines their structured results. Groq is optional and can rewrite the explanation; it does not determine the score or verdict.
