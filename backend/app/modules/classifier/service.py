import re
from dataclasses import dataclass
from ipaddress import ip_address
from urllib.parse import urlsplit

from app.core.config import get_settings


@dataclass
class ClassifierResult:
    label: str
    risk_score: float
    score_kind: str
    model_name: str
    model_version: str
    feature_signals: list[str]
    inference_ms: int


SIGNALS = {
    "sensitive_data_request": (r"\b(?:send(?:\s+(?:me|us))?|share|provide|enter|submit|reply with|give|tell|confirm|verify|darj|bhej(?:o|e(?:in)?|ain|na|\s+(?:do|dein|dijiye|dijye))?|btao|batao|likh(?:\s+kar)?\s+bhej(?:o|e(?:in)?|ain)?|(?:send|share)\s+(?:kro|karo|do|dain)|(?:confirm|update)\s+karein)\b.{0,75}\b(?:your\s+|apna\s+|apni\s+|apne\s+)?(?:credit\s+card|debit\s+card|(?:payment\s+)?card(?:\s+(?:details?|number|no\.?|info))?|wallet\s+pin|cvv|cvc|pin|password|passcode|login details|account details|cnic(?:\s*(?:no\.?|number))?|national\s+id(?:entity)?(?:\s*(?:no\.?|number))?|account\s*(?:no\.?|number)|bank\s+details|personal\s+details|email\s+(?:address|and password))\b|\b(?:credit\s+card|debit\s+card|(?:payment\s+)?card(?:\s+(?:details?|number|no\.?|info))?|wallet\s+pin|cvv|cvc|pin|password|passcode|login details|account details|cnic(?:\s*(?:no\.?|number))?|national\s+id(?:entity)?(?:\s*(?:no\.?|number))?|account\s*(?:no\.?|number)|bank\s+details|personal\s+details)\b.{0,75}\b(?:send|share|provide|enter|submit|reply|give|tell|confirm|darj|bhej(?:o|e(?:in)?|ain|na|\s+(?:do|dein|dijiye|dijye))?|btao|batao|kro|karo|do|dain|karein)\b", 0.42),
    "credential_request": (r"\b(?:send|share|provide|enter|submit|reply with|confirm)\b.{0,30}\b(?:your\s+)?(?:password|passcode|login details|account details)\b|\b(?:password|passcode|login details|account details)\b.{0,30}\b(?:send|share|provide|enter|submit|reply)\b|\b(?:verify|confirm|update|validate)\s+(?:your\s+)?(?:account(?: access)?|identity|details|information)\b", 0.22),
    "otp_request": (r"\b(?:send|share|tell|give|forward|reply with|provide|enter|bhej(?:o|e(?:in)?|ain|na|\s+(?:do|dein|dijiye|dijye))?|kro|karo)\b.{0,65}\b(?:otp|one[- ]time (?:code|password)|verification code|security code|\d[- ]?digit code|\d+\s+hindse)\b|\b(?:otp|one[- ]time (?:code|password)|verification code|security code|\d[- ]?digit code|\d+\s+hindse|code)\b.{0,100}\b(?:send|share|reply|provide|bhej(?:o|e(?:in)?|ain|na|\s+(?:do|dein|dijiye|dijye))?|kro|karo)\b", 0.35),
    "account_threat": (r"\b(?:account|a[c]?count)\b.{0,45}\b(?:is\s+)?(?:temporarily\s+)?(?:block(?:ed)?|band|locked|restricted|suspended|disabled|unblock(?:ed)?|unlock(?:ed)?)\b|\b(?:block(?:ed)?|band|locked|restricted|suspended|disabled|unblock(?:ed)?|unlock(?:ed)?)\b.{0,45}\b(?:account|a[c]?count)\b", 0.25),
    "urgent_threat": (r"\b(?:urg(?:e)?nt(?:ly)?|immediately|foran|abhi|jaldi|bohat zaroori|aaj hi|aaj raat|aaj|today|tonight|by tonight|before\s+\d{1,2}(?:\s*[ap]m)?|within\s+\d+\s+(?:minutes?|mins?|hours?|days?)|expir(?:e|es|ing)\s+(?:in|within)\s+\d+\s+(?:minutes?|mins?|hours?)|link\s+(?:will\s+)?expir(?:e|es)\s+in\s+\d+\s+(?:minutes?|mins?|hours?)|account\s+(?:access\s+)?(?:is\s+)?(?:temporarily\s+)?(?:limited|restricted|locked|suspended|closed|disabled|blocked)|final notice|final warning|last chance|warna\s+block)\b", 0.15),
    "payment_request": (r"\b(?:pay\s+(?:now|immediately|today)|gift card|crypto(?:currency)?|wire transfer|payment required|send\s+(?:the\s+)?money|claim fee|advance fee|joining deposit|security deposit|processing fee|registration fee|shipping (?:fee|charge)|handling fee|file charges|merchant upgrade fee|personal (?:wallet|account)|(?:fee|deposit|charges).{0,45}(?:pay|send|transfer|jama|ada|bhej)|(?:pay|send|transfer|jama|ada|bhej).{0,45}(?:fee|deposit|charges)|(?:paisa|paise|raqam|amount).{0,40}(?:bhej|send|transfer|ada|jama)|(?:bhej|send|transfer|ada|jama).{0,40}(?:paisa|paise|raqam|amount)|(?:advance|token).{0,35}(?:bhej|send|transfer|pay)|(?:bhej|send|transfer|pay).{0,35}(?:advance|token)|(?:rs\.?\s*[\d,]+|pkr\s*[\d,]+).{0,55}(?:ada|jama|bhej)|(?:ada|jama|bhej)(?:o|e|ain|ein|\s+(?:do|dein|karein|karwayen)))\b", 0.26),
    "prize_bait": (r"\b(?:you(?:'ve| have) won|claim your (?:prize|reward)|free gift|selected to receive|lucky draw|giveaway winner|mubarak ho|inaam hasil|motorcycle jeet|laptop.{0,35}winner)\b", 0.24),
    "qr_code_lure": (r"\b(?:qr\s*(?:code|sticker|scan)|scan\s+(?:this|the|attached)\s+(?:new\s+)?qr|qr.{0,45}(?:expire|payment|fine|pin|wallet)|(?:expire|expired).{0,45}qr)\b", 0.22),
    "high_return_claim": (r"\b(?:returns? are guaranteed|guaranteed returns?|no chance of (?:loss|losing)|paisa.{0,25}(?:das guna|10 guna|double)|(?:double|triple|10x|ten times).{0,30}(?:return|profit|investment|paisa)|(?:turn|make|earn).{0,25}(?:into|in).{0,20}(?:profit|returns?|\d+\s*(?:k|thousand|lakh)))\b", 0.28),
    "scarcity_pressure": (r"\b(?:only\s+\d+\s+(?:seats?|spots?|places?)\s+(?:remain|left)|limited\s+(?:seats?|spots?|time|offer)|offer closes? in|last chance|bohat log interested|warna.{0,20}(?:kisi aur|another))\b", 0.10),
    "remote_access_request": (r"\b(?:install|download).{0,45}\b(?:screen[- ]?sharing|remote access|remote support|anydesk|teamviewer)\b|\b(?:connect|access|control).{0,30}\b(?:remotely|your computer|your device|banking app)\b|\b(?:screen[- ]?sharing|remote access|anydesk|teamviewer).{0,35}\b(?:install|open|connect)\b", 0.30),
    "false_transfer_claim": (r"\b(?:sent|transferred|paid|bhej).{0,35}(?:by mistake|accidentally|ghalti se)|\b(?:by mistake|accidentally|ghalti se).{0,70}\b(?:wallet|money|paisa|raqam|transfer).{0,50}\b(?:return|send back|wapas|bhej)\b", 0.28),
    "extortion": (r"\b(?:private photos?|intimate photos?|your photos?).{0,80}\b(?:send|pay|forward|contacts?|family)|\b(?:send|pay).{0,40}\b(?:or else|otherwise).{0,45}\b(?:contacts?|family|photos?|public)|\b(?:photos?|videos?).{0,45}\b(?:forward|share|contacts?).{0,45}\b(?:unless|if you don't|if you do not)\b", 0.45),
    "secrecy_request": (r"\b(?:kisi ko|kisi se).{0,30}\b(?:mat batao|na batana|batana mat)|\b(?:keep this|keep it|keep this between us).{0,25}\b(?:secret|private|between us)|\b(?:don't|do not) tell anyone.{0,45}\b(?:payment|transfer|money|family|bank)\b", 0.14),
    "emergency_payment_request": (r"\b(?:accident|hospital|doctor|abbu|abu|ammi|jaan|customs|phans gaya|stuck at customs).{0,85}\b(?:advance|fee|paise|paisa|money|clearance|bhej|send|transfer)|\b(?:advance|clearance|hospital|doctor).{0,60}\b(?:paise|paisa|money|bhej|send|transfer)\b", 0.18),
    "fake_payment_proof": (r"\b(?:sent|paid|transferred|payment).{0,65}\b(?:screenshot|rider|courier|not show|show up|release|goods|phone)|\b(?:screenshot|payment proof).{0,55}\b(?:rider|release|goods|item|phone|not received)\b", 0.26),
    "data_loss_threat": (r"\b(?:photos?|files?|data|storage).{0,45}\b(?:erased|deleted|lost|removed)\b|\b(?:erased|deleted|lost|removed).{0,40}\b(?:photos?|files?|data)\b", 0.18),
    "unrealistic_job_offer": (r"\b(?:earn|make).{0,35}\b(?:daily|per day|per task|every day).{0,45}\b(?:no interview|no experience|reply yes|from your phone)|\bno interview needed\b|\b(?:vip task|task unlock).{0,35}\b(?:deposit|fee|pay)\b", 0.18),
    "unverified_charity_payment": (r"\b(?:donate|donation|relief|charity).{0,80}\b(?:personal wallet|personal account|volunteer.{0,20}wallet|receipt later|receipt baad mein)\b|\b(?:personal wallet|personal account).{0,55}\b(?:donate|donation|send|transfer)\b", 0.28),
    "advance_payment_before_viewing": (r"\b(?:viewing|visit|inspection).{0,60}\b(?:not possible|before|prior|deposit|transfer)|\b(?:abroad|out of the country).{0,60}\b(?:viewing|visit|courier the keys)|\b(?:deposit|token).{0,50}\b(?:before|prior to|visit|viewing)\b", 0.18),
    "overpayment_fee": (r"\b(?:pay|offer|send).{0,25}\b(?:double|twice|extra).{0,80}\b(?:upgrade fee|merchant fee|refund|payment stuck)|\b(?:upgrade fee|merchant fee).{0,50}\b(?:refund|double|payment stuck)\b", 0.25),
    "shortened_url": (r"https?://(?:bit\.ly|tinyurl\.com|t\.co|cutt\.ly|goo\.gl|ow\.ly|is\.gd)/\S+", 0.18),
    "organization_impersonation": (r"\b(?:bank|tax office|government|delivery|parcel|support team|security team)\b.{0,70}\b(?:verify|suspend(?:ed)?|fee|payment|restricted|restrict(?:ed|ion)|locked|block(?:ed)?|limited|limit(?:ed|ation)|transaction|otp|security code|se\s+bol\s+raha|se\s+baat|calling|speaking)\b", 0.12),
}

LINK_ACTION = re.compile(r"\b(?:click|open|follow|verify|confirm|update|sign\s*in|log\s*in|claim|pay|download|unlock|restore)\b")
NEGATION = re.compile(r"\b(?:never|don't|do not|dont|avoid|without)\b(?:\W+\w+){0,2}\W*$")
REQUEST_VERB = re.compile(r"\b(?:send|share|provide|enter|submit|reply|give|tell|confirm|verify|pay|transfer|jama|ada|bhej(?:o|e(?:in)?|ain|na|\s+(?:do|dein|dijiye|dijye))?|btao|batao|kro|karo|dain|karein)\b")


def _not_negated(text: str, start: int) -> bool:
    return not NEGATION.search(text[max(0, start - 48):start])


def _has_non_negated_request(text: str, match: re.Match[str]) -> bool:
    actions = [action for action in REQUEST_VERB.finditer(text, match.start(), match.end())]
    return not actions or any(_not_negated(text, action.start()) for action in actions)


def _urls(text: str) -> list[str]:
    normalized = re.sub(r"\\(?=://)", "", text)
    return re.findall(r"https?://[^\s<>\]\[(){}\"']+", normalized, re.IGNORECASE)


def predict(text: str, version: str = "rules-v4-dataset-informed") -> ClassifierResult:
    import time
    start = time.perf_counter()
    lowered = text.lower()
    normalized = re.sub(r"\\(?=://)", "", lowered)
    urls = _urls(text)
    text_without_urls = re.sub(r"https?://[^\s<>\]\[(){}\"']+", " ", normalized, flags=re.IGNORECASE)
    found = []
    for key, (pattern, _) in SIGNALS.items():
        searchable = normalized if key == "shortened_url" else text_without_urls
        match = re.search(pattern, searchable)
        if match and _not_negated(searchable, match.start()):
            if key in {"sensitive_data_request", "credential_request", "otp_request", "payment_request"} and not _has_non_negated_request(searchable, match):
                continue
            found.append(key)
    if "sensitive_data_request" in found and "credential_request" in found:
        found.remove("credential_request")

    hosts: list[str] = []
    for raw_url in urls:
        try:
            host = (urlsplit(raw_url.rstrip(".,!?;:")).hostname or "").lower()
            if host and host not in hosts:
                hosts.append(host)
        except ValueError:
            continue

    # A link alone is a weak, unverified signal. Context such as an instruction,
    # urgency, impersonation, or a sensitive request adds risk independently.
    score = sum(SIGNALS[key][1] for key in found)
    if hosts:
        score += min(0.11, 0.05 + 0.02 * (len(hosts) - 1))
        action = next((match for match in LINK_ACTION.finditer(text_without_urls) if _not_negated(text_without_urls, match.start())), None)
        if action:
            found.append("link_action")
            score += 0.10
        suspicious_host = any(host.startswith("xn--") or ".xn--" in host or "@" in host for host in hosts)
        for raw_url in urls:
            try:
                host = urlsplit(raw_url.rstrip(".,!?;:")).hostname
                if host:
                    ip_address(host)
                    suspicious_host = True
            except ValueError:
                pass
        if suspicious_host:
            found.append("unusual_link_format")
            score += 0.12
        host_action_terms = re.compile(r"(?:login|log-in|verify|account|secure|wallet|password|support)")
        if any(len(host_action_terms.findall(host)) >= 2 or ("-" in host.split(".")[0] and host_action_terms.search(host)) for host in hosts):
            found.append("host_uses_security_terms")
            score += 0.10

    # Independent cues reinforce one another; repeated phrases do not inflate score.
    if "urgent_threat" in found and "credential_request" in found:
        score += 0.08
    if "sensitive_data_request" in found and "account_threat" in found:
        score += 0.10
    if "account_threat" in found and "urgent_threat" in found:
        score += 0.12
        if re.search(r"\b\d+(?:[,.]\d+)?\s*(?:k|thousand|lakh|lac)\b", text_without_urls):
            found.append("urgent_financial_context")
            score += 0.08
    elif "sensitive_data_request" in found and "urgent_threat" in found:
        score += 0.10
    if "organization_impersonation" in found and ("credential_request" in found or "payment_request" in found):
        score += 0.08
    if "organization_impersonation" in found and "otp_request" in found:
        score += 0.10
    if "payment_request" in found and "urgent_threat" in found:
        score += 0.06
    if "high_return_claim" in found and ("payment_request" in found or "scarcity_pressure" in found):
        score += 0.12
    if "qr_code_lure" in found and ("sensitive_data_request" in found or "payment_request" in found or "account_threat" in found):
        score += 0.10
    if "remote_access_request" in found and "organization_impersonation" in found:
        score += 0.12
    if "extortion" in found and ("payment_request" in found or "urgent_threat" in found):
        score += 0.12
    if "false_transfer_claim" in found and ("urgent_threat" in found or "payment_request" in found):
        score += 0.10
    if "data_loss_threat" in found and ("sensitive_data_request" in found or "urgent_threat" in found):
        score += 0.10
    if "unrealistic_job_offer" in found and "payment_request" in found:
        score += 0.10
    if "unrealistic_job_offer" in found and re.search(r"\b(?:no interview|no screening|reply yes|first task)\b", text_without_urls):
        score += 0.10
    if "unverified_charity_payment" in found and "urgent_threat" in found:
        score += 0.10
    if "advance_payment_before_viewing" in found and ("payment_request" in found or "scarcity_pressure" in found):
        score += 0.10
    if "overpayment_fee" in found and "payment_request" in found:
        score += 0.10
    if "emergency_payment_request" in found and ("payment_request" in found or "urgent_threat" in found):
        score += 0.10
    if "secrecy_request" in found and ("payment_request" in found or "urgent_threat" in found):
        score += 0.10
    score = min(0.98, score)
    settings = get_settings()
    label = "suspicious" if score >= settings.risk_suspicious_threshold else "safe_signals_found" if score < settings.risk_review_threshold else "needs_review"
    return ClassifierResult(label, score, "heuristic_risk_estimate", "transparent-rules", version, found,
                            round((time.perf_counter() - start) * 1000))
