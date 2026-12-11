import re
from ipaddress import ip_address
from urllib.parse import urlsplit


PATTERNS = [
    ("account_threat", "Account block or restriction threat", r"\b(?:account|a[c]?count)\b.{0,45}\b(?:is\s+)?(?:temporarily\s+)?(?:block(?:ed)?|band|locked|restricted|suspended|disabled|unblock(?:ed)?|unlock(?:ed)?)\b|\b(?:block(?:ed)?|band|locked|restricted|suspended|disabled|unblock(?:ed)?|unlock(?:ed)?)\b.{0,45}\b(?:account|a[c]?count)\b", "It says an account is blocked, restricted, or needs to be unblocked."),
    ("urgency", "Urgent pressure or deadline", r"\b(?:urg(?:e)?nt(?:ly)?|immediately|foran|abhi|jaldi|bohat zaroori|aaj hi|aaj raat|aaj|today|tonight|by tonight|within\s+\d+\s+(?:minutes?|mins?|hours?|days?)|expir(?:e|es|ing)\s+(?:in|within)\s+\d+\s+(?:minutes?|mins?|hours?)|link\s+(?:will\s+)?expir(?:e|es)\s+in\s+\d+\s+(?:minutes?|mins?|hours?)|final notice|final warning|last chance|warna\s+block)\b", "It creates a short deadline or pressures the recipient to act quickly."),
    ("sensitive_data_request", "Sensitive information request", r"\b(?:send(?:\s+(?:me|us))?|share|provide|enter|submit|reply with|give|tell|bhej(?:o|ain|na)?|btao|batao|likh(?:\s+kar)?\s+bhej(?:o|ain)?|(?:send|share)\s+(?:kro|kar[o]|do|dain))\b.{0,55}\b(?:your\s+|apna\s+|apni\s+|apne\s+)?(?:credit\s+card|debit\s+card|card\s+(?:details?|number|no\.?|info)|cvv|cvc|pin|password|passcode|cnic(?:\s*(?:no\.?|number))?|national\s+id(?:entity)?(?:\s*(?:no\.?|number))?|account\s*(?:no\.?|number)|bank\s+details|personal\s+details)\b|\b(?:credit\s+card|debit\s+card|card\s+(?:details?|number|no\.?|info)|cvv|cvc|pin|password|passcode|cnic(?:\s*(?:no\.?|number))?|national\s+id(?:entity)?(?:\s*(?:no\.?|number))?|account\s*(?:no\.?|number)|bank\s+details|personal\s+details)\b.{0,55}\b(?:send|share|provide|enter|submit|reply|give|tell|bhej(?:o|ain|na)?|btao|batao|kro|karo|do|dain)\b", "It asks for card, identity, account, or other sensitive information."),
    ("otp_request", "One-time code request", r"\b(?:send|share|tell|give|forward|reply with|provide|enter)\b.{0,35}\b(?:otp|one[- ]time (?:code|password)|verification code|security code|\d[- ]?digit code)\b|\b(?:otp|one[- ]time (?:code|password)|verification code|security code)\b.{0,25}\b(?:send|share|reply|provide)\b", "It asks you to send, share, or enter a one-time or security code."),
    ("credential_request", "Account detail request", r"\b(?:send|share|provide|enter|submit|reply with|confirm)\b.{0,30}\b(?:your\s+)?(?:password|passcode|login details|account details)\b|\b(?:password|passcode|login details|account details)\b.{0,30}\b(?:send|share|provide|enter|submit|reply)\b|\b(?:verify|confirm|update|validate)\s+(?:your\s+)?(?:account(?: access)?|identity|details|information)\b", "It asks you to verify or update account details through an unsolicited message."),
    ("payment_request", "Unusual payment request", r"\b(pay (now|immediately)|gift card|crypto(currency)?|wire transfer|payment required)\b", "It asks for an unusual or urgent payment."),
    ("impersonation", "Organization impersonation language", r"\b(bank|tax office|delivery|parcel|government|support team)\b.{0,70}\b(verify|suspend(?:ed)?|fee|payment|restricted|restrict(?:ed|ion)|locked|block(?:ed)?|limited|limit(?:ed|ation)|transaction|otp|security code|se\s+bol\s+raha|se\s+baat|calling|speaking)\b", "It combines an organization reference with a verification, payment, or account warning."),
]

NEGATION = re.compile(r"\b(?:never|don't|do not|dont|avoid|without)\b(?:\W+\w+){0,2}\W*$")
LINK_ACTION = re.compile(r"\b(?:click|open|follow|verify|confirm|update|sign\s*in|log\s*in|claim|pay|download|unlock|restore)\b")
REQUEST_VERB = re.compile(r"\b(?:send|share|provide|enter|submit|reply|give|tell|confirm|verify|pay|transfer|jama|ada|bhej(?:o|e(?:in)?|ain|na|\s+(?:do|dein|dijiye|dijye))?|btao|batao|kro|karo|dain|karein)\b")


def _not_negated(text: str, start: int) -> bool:
    return not NEGATION.search(text[max(0, start - 48):start])


def _has_non_negated_request(text: str, match: re.Match[str]) -> bool:
    actions = [action for action in REQUEST_VERB.finditer(text, match.start(), match.end())]
    return not actions or any(_not_negated(text, action.start()) for action in actions)


def extract_signals(text: str) -> tuple[list[dict], list[str]]:
    items = []
    normalized = re.sub(r"\\(?=://)", "", text)
    lowered = normalized.lower()
    matches = re.findall(r"https?://[^\s<>\]\[(){}\"']+", normalized, re.IGNORECASE)
    text_without_urls = re.sub(r"https?://[^\s<>\]\[(){}\"']+", " ", lowered, flags=re.IGNORECASE)
    for code, label, pattern, detail in PATTERNS:
        match = re.search(pattern, text_without_urls)
        if match and _not_negated(text_without_urls, match.start()):
            if code in {"sensitive_data_request", "credential_request", "otp_request", "payment_request"} and not _has_non_negated_request(text_without_urls, match):
                continue
            items.append({"code": code, "label": label, "detail": detail,
                          "evidence_kind": "text_signal", "confidence": 0.75})
    if any(item["code"] == "sensitive_data_request" for item in items):
        items = [item for item in items if item["code"] != "credential_request"]
    hosts = []
    for match in matches:
        try:
            host = (urlsplit(match.rstrip(".,!?;:")).hostname or "").lower()
            if host and host not in hosts:
                hosts.append(host)
        except ValueError:
            continue
    if hosts:
        host_list = ", ".join(hosts[:3])
        items.append({"code": "url_present", "label": "Link present", "detail": f"The message links to {host_list}. The link was not opened, and its owner was not verified.", "evidence_kind": "text_signal", "confidence": 0.99})
        action = next((match for match in LINK_ACTION.finditer(text_without_urls) if _not_negated(text_without_urls, match.start())), None)
        if action:
            items.append({"code": "link_action", "label": "Action requested through a link", "detail": "It pairs a link with an instruction to click, sign in, verify, pay, or claim.", "evidence_kind": "text_signal", "confidence": 0.78})
        unusual_host = False
        for host in hosts:
            if host.startswith("xn--") or ".xn--" in host:
                unusual_host = True
            try:
                ip_address(host)
                unusual_host = True
            except ValueError:
                pass
        if unusual_host:
            items.append({"code": "unusual_link_format", "label": "Unusual link format", "detail": "The link uses a raw IP address or internationalized hostname format. This can obscure who controls the destination.", "evidence_kind": "heuristic", "confidence": 0.72})
        host_action_terms = re.compile(r"(?:login|log-in|verify|account|secure|wallet|password|support)")
        if any(len(host_action_terms.findall(host)) >= 2 or ("-" in host.split(".")[0] and host_action_terms.search(host)) for host in hosts):
            items.append({"code": "host_uses_security_terms", "label": "Security wording in link address", "detail": "The hostname uses account or sign-in wording. This is a text pattern only; no domain reputation lookup was performed.", "evidence_kind": "heuristic", "confidence": 0.64})
    return items, hosts
