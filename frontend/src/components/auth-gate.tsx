"use client";

import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, Eye, EyeOff, Fingerprint, LockKeyhole, ShieldCheck } from "lucide-react";

type Account = { id: string; name: string; email: string; passwordHash: string; salt: string };
type SignedInUser = Pick<Account, "id" | "name" | "email">;
const AuthContext = createContext<{ user: SignedInUser | null; signOut: () => void }>({ user: null, signOut: () => undefined });
const ACCOUNTS_KEY = "signal-check.accounts.v1";
const SESSION_KEY = "signal-check.user.v1";

async function digest(value: string, salt: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(value), "PBKDF2", false, ["deriveBits"]);
  const bytes = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: encoder.encode(salt), iterations: 210_000, hash: "SHA-256" }, key, 256);
  return [...new Uint8Array(bytes)].map((part) => part.toString(16).padStart(2, "0")).join("");
}

export function useLocalAccount() { return useContext(AuthContext); }

export function AuthGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SignedInUser | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try { const saved = sessionStorage.getItem(SESSION_KEY); if (saved) setUser(JSON.parse(saved) as SignedInUser); }
      catch { sessionStorage.removeItem(SESSION_KEY); }
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  function signOut() { sessionStorage.removeItem(SESSION_KEY); localStorage.removeItem("signal-check.active-account"); setUser(null); }
  if (!ready) return <div className="auth-loading" aria-label="Loading sign in screen"><span/></div>;
  return <AuthContext.Provider value={{ user, signOut }}>{user ? children : <AuthScreen onSuccess={(account) => { sessionStorage.setItem(SESSION_KEY, JSON.stringify(account)); localStorage.setItem("signal-check.active-account", account.id); setUser(account); }}/>}</AuthContext.Provider>;
}

function AuthScreen({ onSuccess }: { onSuccess: (account: SignedInUser) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const accounts = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || "[]") as Account[];
      const existing = accounts.find((account) => account.email === normalizedEmail);
      if (mode === "signup") {
        if (name.trim().length < 2) throw new Error("Enter your name to create a profile.");
        if (password.length < 8) throw new Error("Use at least 8 characters for your password.");
        if (existing) throw new Error("An account with this email already exists on this browser. Sign in instead.");
        const salt = crypto.randomUUID();
        const account: Account = { id: crypto.randomUUID(), name: name.trim(), email: normalizedEmail, salt, passwordHash: await digest(password, salt) };
        localStorage.setItem(ACCOUNTS_KEY, JSON.stringify([...accounts, account]));
        onSuccess({ id: account.id, name: account.name, email: account.email });
      } else {
        if (!existing || existing.passwordHash !== await digest(password, existing.salt)) throw new Error("That email and password combination wasn’t found on this browser.");
        onSuccess({ id: existing.id, name: existing.name, email: existing.email });
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The account could not be saved in this browser."); }
    finally { setBusy(false); }
  }
  return <main className="auth-page"><section className="auth-story" data-enter>
    <a className="auth-wordmark" href="#signin"><span className="auth-mark"><ShieldCheck size={18}/></span> ScamSentry</a>
    <div className="auth-story-copy"><span className="auth-eyebrow"><i/> Scam message checker</span><h1>Check a message<br/><em>before you act.</em></h1><p>Paste a suspicious SMS or WhatsApp message. Two specialist agents look for risk signals, then a supervisor combines their findings.</p>
      <div className="auth-art" aria-label="A message passing through an analysis lens"><div className="auth-message-card"><small>NEW MESSAGE · 09:42</small><span>“Your parcel is on hold. Pay the small fee now to release it.”</span><b><i/> Needs a closer look</b></div><div className="auth-lens"><div className="lens-ring"><Fingerprint size={27}/></div><span className="lens-line"/><span className="lens-dot"/></div><div className="auth-agent-stack"><span><i/> Pattern agent <b>urgency</b></span><span><i/> Evidence agent <b>payment link</b></span><span><i/> Supervisor <b>review</b></span></div></div>
    </div><div className="auth-story-foot"><span>TWO SPECIALISTS. ONE SUPERVISOR.</span><span>NO LINKS OPENED AUTOMATICALLY <LockKeyhole size={12}/></span></div>
  </section><section className="auth-form-side" id="signin"><div className="auth-form-wrap"><div className="auth-mobile-brand"><span className="auth-mark"><ShieldCheck size={17}/></span> ScamSentry</div><span className="auth-form-kicker">YOUR MESSAGE SAFETY DESK</span><h2>{mode === "login" ? "Welcome back." : "Make room for a pause."}</h2><p className="auth-form-intro">{mode === "login" ? "Sign in to pick up where you left off." : "Create a local profile to start checking messages."}</p>
    <div className="auth-tabs"><button className={mode === "login" ? "selected" : ""} onClick={() => { setMode("login"); setError(""); }}>Sign in</button><button className={mode === "signup" ? "selected" : ""} onClick={() => { setMode("signup"); setError(""); }}>Create account</button></div>
    <form className="auth-form" onSubmit={submit}>
      {mode === "signup" && <label>Your name<input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" placeholder="How should we address you?" required/></label>}
      <label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" required/></label>
      <label>Password<span className="auth-password"><input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder={mode === "signup" ? "At least 8 characters" : "Your password"} required/><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={16}/> : <Eye size={16}/>}</button></span></label>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button className="auth-submit" disabled={busy}>{busy ? "Opening your desk…" : mode === "login" ? "Sign in" : "Create my account"}<ArrowRight size={16}/></button>
    </form><div className="auth-local-note"><LockKeyhole size={14}/><span><b>Semester-project demo account</b><br/>Profiles are saved only in this browser. This is not production authentication.</span></div><div className="auth-security-line"><span><Fingerprint size={14}/> Your messages stay under your control</span><span>v1.0 · Multi-agent review</span></div>
  </div></section></main>;
}
