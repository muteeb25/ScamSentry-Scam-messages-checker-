"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Bot, LoaderCircle, LockKeyhole, MessageCircle, RotateCcw, ShieldCheck, Sparkles, X } from "lucide-react";
import { askAssistant } from "@/lib/api";

type Turn = { role: "user" | "assistant"; content: string };
const welcome: Turn = { role: "assistant", content: "Hi, I’m the safety guide. Ask about an unfamiliar message, a suspicious request, or what to do next. I’ll help you think it through—without pretending to verify a sender or link." };
const starters = ["What should I do if I shared a one-time code?", "How can I check if a payment request is real?", "Why can a message look safe but still be a scam?"];

export function AssistantDrawer({ open, onClose, configured }: { open: boolean; onClose: () => void; configured: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([welcome]); const [draft, setDraft] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null); const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (open) { window.setTimeout(() => field.current?.focus(), 80); end.current?.scrollIntoView({ behavior: "smooth" }); } }, [open, turns]);
  async function send(value = draft) {
    const text = value.trim(); if (!text || busy) return;
    const next: Turn[] = [...turns, { role: "user", content: text }]; setTurns(next); setDraft(""); setError(""); setBusy(true);
    try { const response = await askAssistant(next.slice(-12)); setTurns([...next, { role: "assistant", content: response.reply }]); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The assistant could not reply."); }
    finally { setBusy(false); }
  }
  return <>
    {open && <button className="assistant-scrim" aria-label="Close safety guide" onClick={onClose}/>}
    <aside className={open ? "assistant-drawer open" : "assistant-drawer"} aria-label="Safety guide" aria-hidden={!open}>
      <header className="assistant-head"><span className="assistant-avatar"><Bot size={18}/></span><span><b>The safety guide</b><small><i className={configured ? "" : "needs-setup"}/>{configured ? "Ready when you are" : "Groq setup needed"}</small></span><button className="icon-action" onClick={onClose} aria-label="Close assistant"><X size={17}/></button></header>
      <div className="assistant-context"><ShieldCheck size={15}/><span>Plain-language help for scam messages and online safety.</span></div>
      <div className="assistant-transcript" aria-live="polite">{turns.map((turn, index) => <div className={`assistant-turn ${turn.role}`} key={index}>{turn.role === "assistant" && <span className="assistant-mini-mark"><Sparkles size={12}/></span>}<p>{turn.content}</p>{turn.role === "user" && <span className="user-mark">YOU</span>}</div>)}{busy && <div className="assistant-thinking"><LoaderCircle className="spin" size={15}/> Thinking through it…</div>}{error && <p className="assistant-error" role="alert">{error}</p>}{!configured && <div className="assistant-setup-note"><LockKeyhole size={16}/><span><b>Connect the AI guide</b>Add your Groq key as <code>LLM_API_KEY</code> in <code>backend/.env</code>, then restart the backend.</span></div>}{configured && turns.length === 1 && <div className="assistant-starters">{starters.map((item) => <button key={item} onClick={() => void send(item)}>{item}<ArrowUp size={12}/></button>)}</div>}<div ref={end}/></div>
      <form className="assistant-compose" onSubmit={(event) => { event.preventDefault(); void send(); }}><textarea ref={field} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Ask about a message or next step…" rows={2} maxLength={1500} disabled={busy || !configured}/><div><span>Don’t share passwords or verification codes.</span><button disabled={busy || !draft.trim() || !configured} aria-label="Send question">{busy ? <LoaderCircle className="spin" size={15}/> : <ArrowUp size={16}/>}</button></div></form>
      <footer className="assistant-foot"><span><MessageCircle size={12}/> Replies are not saved to reports</span><button onClick={() => { setTurns([welcome]); setError(""); }}><RotateCcw size={12}/> Start over</button></footer>
    </aside>
  </>;
}
