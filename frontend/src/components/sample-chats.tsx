"use client";

import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowRight, Check, ChevronLeft, Clock3, RefreshCw, ScanSearch, ShieldAlert, ShieldCheck, Users } from "lucide-react";

export type SampleMessage = { id: string; fromMe?: boolean; time: string; text: string };
type SampleChat = { id: string; name: string; initials: string; tint: string; updated: string; preview: string; unread?: number; messages: SampleMessage[] };
const samples: SampleChat[] = [
  { id: "courier", name: "Parcel support", initials: "PS", tint: "amber", updated: "09:42", preview: "Your parcel is on hold…", unread: 2, messages: [
    { id: "c1", time: "09:38", text: "Hello, we have a delivery scheduled for today." },
    { id: "c2", time: "09:41", text: "Your parcel is on hold. Pay the small fee now to release it: bit.ly/parcel-release" },
    { id: "c3", time: "09:42", text: "This link expires in 10 minutes. Reply with your card details if it fails." },
  ] },
  { id: "bank", name: "Account notice", initials: "AN", tint: "blue", updated: "08:17", preview: "Was this login yours?", messages: [
    { id: "b1", time: "08:14", text: "A new sign-in was detected on your account." },
    { id: "b2", time: "08:16", text: "If this was not you, open your bank app directly or call the number on your card." },
    { id: "b3", time: "08:17", text: "Never share a one-time code with anyone, including bank staff." },
  ] },
  { id: "reward", name: "Rewards desk", initials: "RD", tint: "rose", updated: "Yesterday", preview: "You were selected to receive…", unread: 1, messages: [
    { id: "r1", time: "Yesterday · 18:06", text: "Congratulations! You were selected for a complimentary gift." },
    { id: "r2", time: "Yesterday · 18:07", text: "Pay a processing fee today and claim your prize. Confirm your account password to continue." },
  ] },
  { id: "family", name: "Cousin Ayesha", initials: "CA", tint: "sage", updated: "Mon", preview: "Thanks for checking in!", messages: [
    { id: "f1", time: "Monday · 14:12", text: "Hey! I changed my phone, this is my new number." },
    { id: "f2", time: "Monday · 14:16", text: "Can you send me the 6-digit code you just received? I need it to restore my account." },
  ] },
];

export function SampleChats({ onAnalyze }: { onAnalyze: (text: string) => void }) {
  const [activeId, setActiveId] = useState(samples[0].id); const [checked, setChecked] = useState<string[]>([]); const [order, setOrder] = useState(samples.map((item) => item.id));
  const chat = useMemo(() => samples.find((item) => item.id === activeId) ?? samples[0], [activeId]);
  function shuffle() { const next = [...samples].sort(() => Math.random() - .5); setOrder(next.map((item) => item.id)); setActiveId(next[0].id); setChecked([]); }
  const list = order.map((id) => samples.find((item) => item.id === id)!).filter(Boolean);
  return <section className="sample-lab"><div className="sample-intro"><div><span className="panel-index">04 / PRACTICE CONVERSATIONS</span><h2>Learn to read the red flags.</h2><p>Four preloaded scenarios. Open a conversation, choose a message, then watch the specialists explain their verdict.</p></div><button className="secondary-action" onClick={shuffle}><RefreshCw size={14}/> Shuffle conversations</button></div>
    <div className="sample-chat-app"><aside className="sample-list"><div className="sample-list-head"><span><Users size={15}/> Sample inbox</span><b>4 THREADS</b></div>{list.map((item) => <button className={activeId === item.id ? "sample-thread active" : "sample-thread"} key={item.id} onClick={() => { setActiveId(item.id); setChecked([]); }}><span className={`sample-avatar ${item.tint}`}>{item.initials}</span><span className="sample-thread-copy"><span><b>{item.name}</b><time>{item.updated}</time></span><small>{item.preview}</small></span>{item.unread && <i>{item.unread}</i>}</button>)}<div className="sample-disclaimer"><ShieldCheck size={14}/> Made-up examples for classroom practice. No real people or messages.</div></aside>
      <div className="sample-conversation"><header className="sample-conversation-head"><button className="sample-back" onClick={() => setActiveId(list[(list.findIndex((item) => item.id === activeId) + list.length - 1) % list.length].id)} aria-label="Previous conversation"><ChevronLeft size={16}/></button><span className={`sample-avatar ${chat.tint}`}>{chat.initials}</span><span><b>{chat.name}</b><small><i/> Example conversation</small></span><span className="conversation-date"><Clock3 size={13}/> {chat.updated}</span></header><div className="sample-bubbles"><div className="day-divider"><span>CONVERSATION EXCERPT</span></div>{chat.messages.map((message) => <article className={message.fromMe ? "sample-bubble outgoing" : "sample-bubble"} key={message.id}><p>{message.text}</p><time>{message.time}</time><label className="message-check"><input type="checkbox" checked={checked.includes(message.id)} onChange={() => setChecked((current) => current.includes(message.id) ? current.filter((id) => id !== message.id) : [...current, message.id])}/><span>{checked.includes(message.id) ? <Check size={12}/> : <ScanSearch size={12}/>} Check this message</span></label></article>)}</div><footer className="sample-chat-foot"><span><ArrowDownLeft size={14}/> Click any message to select it for review</span><button className="primary-action" disabled={!checked.length} onClick={() => { const target = chat.messages.find((item) => checked.includes(item.id)); if (target) onAnalyze(target.text); }}><ScanSearch size={14}/> Analyze selected <ArrowRight size={14}/></button></footer></div>
    </div><div className="sample-method-note"><ShieldAlert size={15}/><span>These examples are for learning, not a test set. A real message can still be unsafe even if it gets a low score.</span><span><ShieldCheck size={14}/> No live chats connected</span></div></section>;
}
