"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle, ArrowDownLeft, ArrowRight, Bot, Check,
  CircleHelp, Clock3, FileText, Fingerprint, FolderUp, Info, LoaderCircle,
  LayoutDashboard, LockKeyhole, LogOut, MessageCircle, MessageSquareText, Moon, Plus, ScanSearch, Search,
  ShieldAlert, ShieldCheck, Sun, Trash2, Upload, Waypoints, X,
} from "lucide-react";
import type { Analysis, StreamEvent, Verdict } from "@/lib/contracts";
import { analyzeStream, clearHistory, deleteAnalysis, getAnalysis, getHistory, getPrivacy, sendFeedback } from "@/lib/api";
import { parseWhatsAppExport, type ExportedMessage } from "@/lib/whatsapp-export";
import { AnalysisReport } from "@/components/analysis-report";
import { WhatsAppInbox } from "@/components/whatsapp-inbox";
import { SampleChats } from "@/components/sample-chats";
import { AssistantDrawer } from "@/components/assistant-drawer";
import { useLocalAccount } from "@/components/auth-gate";

type View = "overview" | "single" | "export" | "samples" | "whatsapp";
type Source = "sms" | "whatsapp" | "other";
const verdictTitle: Record<Verdict, string> = { suspicious: "Suspicious", needs_review: "Needs review", safe_signals_found: "No strong warning signs" };
const verdictIcon = { suspicious: ShieldAlert, needs_review: CircleHelp, safe_signals_found: ShieldCheck };
const agents = [
  { id: "ml_risk_agent", name: "Risk Signal Agent", sub: "Local pattern rules", icon: ScanSearch },
  { id: "evidence_explanation_agent", name: "Evidence Agent", sub: "Text indicators", icon: Fingerprint },
  { id: "supervisor", name: "Supervisor", sub: "Result reconciliation", icon: Waypoints },
];

export function ScamChecker() {
  const { user, signOut } = useLocalAccount();
  const [view, setView] = useState<View>("overview");
  const [message, setMessage] = useState("");
  const [source, setSource] = useState<Source>("whatsapp");
  const [active, setActive] = useState<Analysis | null>(null);
  const [batchReports, setBatchReports] = useState<Analysis[]>([]);
  const [history, setHistory] = useState<Analysis[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Record<string, string>>({});
  const [batchPosition, setBatchPosition] = useState({ current: 0, total: 0 });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [privacy, setPrivacy] = useState<{ llm_configured: boolean; retention_days: number; max_message_chars: number } | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [fileName, setFileName] = useState("");
  const [exportMessages, setExportMessages] = useState<ExportedMessage[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [assistantOpen, setAssistantOpen] = useState(false);

  const maxChars = privacy?.max_message_chars ?? 10_000;
  const refreshHistory = useCallback(async () => {
    try { setHistory((await getHistory()).items); } catch { /* Leave the current page usable while the API is offline. */ }
  }, []);

  useEffect(() => {
    let mounted = true;
    void getHistory().then((data) => { if (mounted) setHistory(data.items); }).catch(() => undefined);
    void getPrivacy().then((data) => { if (mounted) setPrivacy(data); }).catch(() => undefined);
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    const savedTheme = localStorage.getItem("signal-check.theme");
    document.documentElement.dataset.theme = savedTheme === "dark" || savedTheme === "light"
      ? savedTheme
      : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }, []);

  async function runOne(text: string, messageSource: Source, onProgress?: (event: StreamEvent) => void) {
    let result: Analysis | null = null;
    await analyzeStream(text, messageSource, (event) => {
      if (event.type === "agent") setProgress((current) => ({ ...current, [event.agent]: event.status }));
      if (event.type === "done") result = event.analysis;
      onProgress?.(event);
    });
    return result;
  }

  async function submitSingle(event: React.FormEvent) {
    event.preventDefault(); setError(""); setNotice(""); setActive(null); setBatchReports([]); setProgress({});
    if (!message.trim()) { setError("Add a message first."); return; }
    if (message.length > maxChars) { setError(`This message is longer than the ${maxChars.toLocaleString()} character limit.`); return; }
    setBusy(true); setBatchPosition({ current: 1, total: 1 });
    try { setActive(await runOne(message.trim(), source)); await refreshHistory(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The analysis could not be completed."); }
    finally { setBusy(false); }
  }

  async function analyzeSample(text: string) {
    setView("single"); setSource("whatsapp"); setMessage(text); setActive(null); setBatchReports([]); setError(""); setProgress({});
    setBusy(true); setBatchPosition({ current: 1, total: 1 });
    try { setActive(await runOne(text, "whatsapp")); await refreshHistory(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The sample could not be analyzed."); }
    finally { setBusy(false); }
  }

  async function analyzeWhatsAppMessage(text: string) {
    setView("single"); setSource("whatsapp"); setMessage(text); setActive(null); setBatchReports([]); setError(""); setProgress({});
    setBusy(true); setBatchPosition({ current: 1, total: 1 });
    try { setActive(await runOne(text, "whatsapp")); await refreshHistory(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The WhatsApp message could not be analyzed."); }
    finally { setBusy(false); }
  }

  async function openExport(file?: File) {
    if (!file) return;
    setError(""); setActive(null); setBatchReports([]); setFileName(""); setExportMessages([]); setSelected([]);
    if (file.size > 2_000_000) { setError("Choose a text export under 2 MB."); return; }
    try {
      const parsed = parseWhatsAppExport(await file.text());
      if (!parsed.length) { setError("We couldn’t find WhatsApp text messages in that file. Choose a .txt chat export."); return; }
      setFileName(file.name); setExportMessages(parsed); setSelected(parsed.slice(0, 10).map((item) => item.id));
    } catch { setError("That chat export could not be read. Try a UTF-8 .txt file."); }
  }

  function toggleMessage(id: number) {
    if (id === -1) { setSelected([]); return; }
    setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : current.length < 10 ? [...current, id] : current);
    if (!selected.includes(id) && selected.length >= 10) setNotice("Choose up to 10 messages for one batch.");
  }

  async function scanExport() {
    const targets = exportMessages.filter((item) => selected.includes(item.id));
    if (!targets.length) { setError("Select at least one message to analyze."); return; }
    setBusy(true); setError(""); setNotice(""); setActive(null); setBatchPosition({ current: 0, total: targets.length });
    try {
      for (let index = 0; index < targets.length; index += 1) {
        setBatchPosition({ current: index + 1, total: targets.length }); setProgress({});
        const result = await runOne(targets[index].text, "whatsapp");
        if (result) setBatchReports((current) => [...current, result]);
      }
      setSelected([]);
      await refreshHistory();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The selected chat messages could not be analyzed."); }
    finally { setBusy(false); }
  }

  async function remove(id: string) {
    try { await deleteAnalysis(id); setActive((current) => current?.analysis_id === id ? null : current); setBatchReports((current) => current.filter((item) => item.analysis_id !== id)); setNotice("Report deleted."); await refreshHistory(); }
    catch { setError("That report could not be deleted. Try again."); }
  }

  async function clearAll() {
    try { await clearHistory(); setHistory([]); setActive(null); setBatchReports([]); setConfirmClear(false); setNotice("Your recent reports were cleared."); }
    catch { setError("History could not be cleared."); }
  }

  async function loadReport(id: string) {
    try { setActive(await getAnalysis(id)); setBatchReports([]); setShowHistory(false); setView("single"); setError(""); }
    catch { setError("That report could not be loaded."); }
  }

  async function copyReport(analysis: Analysis) {
    await navigator.clipboard.writeText(`${verdictTitle[analysis.verdict]} — ${Math.round(analysis.risk_score * 100)}/100\n\n${analysis.summary}\n\nSignals:\n${analysis.reasons.map((reason) => `• ${reason.label}: ${reason.detail}`).join("\n")}\n\nRecommended next steps:\n${analysis.recommended_actions.map((action) => `• ${action}`).join("\n")}`);
    setNotice("Report copied to clipboard.");
  }

  async function feedback(analysisId: string, rating: string) {
    try { await sendFeedback({ analysis_id: analysisId, rating }); setNotice("Thanks. Your feedback was saved without the message text."); }
    catch { setNotice("Feedback could not be sent right now."); }
  }

  function resetChecker() { setActive(null); setBatchReports([]); setMessage(""); setError(""); setNotice(""); setView("single"); }

  function startNewCheck() { setActive(null); setBatchReports([]); setMessage(""); setError(""); setProgress({}); setView("single"); }

  function toggleTheme() {
    const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = nextTheme;
    localStorage.setItem("signal-check.theme", nextTheme);
  }

  return <div className="app-shell">
    <aside className="app-sidebar">
      <a className="sidebar-brand" href="#top"><span className="studio-brand-icon"><ShieldCheck size={19}/></span><span>ScamSentry<small>MESSAGE SAFETY</small></span></a>
      <button className="sidebar-new-check" onClick={startNewCheck}><Plus size={16}/> New check</button>
      <span className="sidebar-section-label">WORKSPACE</span>
      <nav className="sidebar-nav" aria-label="Workspace">
        <button className={view === "overview" ? "selected" : ""} onClick={() => setView("overview")}><LayoutDashboard size={17}/> Overview</button>
        <button className={view === "single" ? "selected" : ""} onClick={startNewCheck}><ScanSearch size={17}/> Check a message</button>
        <button className={view === "whatsapp" ? "selected" : ""} onClick={() => setView("whatsapp")}><MessageCircle size={17}/> WhatsApp inbox</button>
        <button className={view === "export" ? "selected" : ""} onClick={() => setView("export")}><FileText size={17}/> Import a chat</button>
        <button className={view === "samples" ? "selected" : ""} onClick={() => setView("samples")}><MessageSquareText size={17}/> Sample chats</button>
        <button onClick={() => setShowHistory(true)}><Clock3 size={17}/> Reports{history.length > 0 && <span className="sidebar-count">{history.length}</span>}</button>
      </nav>
      <section className="sidebar-recent" aria-label="Recent checks">
        <span className="sidebar-section-label">RECENT CHECKS</span>
        {history.length === 0 ? <p className="sidebar-empty">Your recent checks will appear here.</p> : history.slice(0, 5).map((item) => { const Icon = verdictIcon[item.verdict]; return <button className="sidebar-history-item" key={item.analysis_id} onClick={() => void loadReport(item.analysis_id)}><span className={`history-verdict-icon ${item.verdict}`}><Icon size={14}/></span><span><b>{verdictTitle[item.verdict]}</b><small>{new Date(item.created_at).toLocaleDateString()}</small></span></button>; })}
      </section>
      <div className="sidebar-bottom">
        <button className="theme-toggle" onClick={toggleTheme} aria-label="Toggle light or dark theme"><Sun className="theme-light-icon" size={16}/><Moon className="theme-dark-icon" size={16}/><span>Appearance</span></button>
        <div className="sidebar-account"><span className="account-avatar">{user?.name.slice(0, 1).toUpperCase() ?? "S"}</span><span className="sidebar-account-name"><b>{user?.name.split(" ")[0] ?? "Student"}</b><small>Personal workspace</small></span><button className="icon-action" onClick={signOut} aria-label="Sign out"><LogOut size={16}/></button></div>
      </div>
    </aside>

    <div className="app-main-column">
      <header className="app-topbar"><div className="app-breadcrumb"><span>Workspace</span><i>/</i><b>{view === "overview" ? "Overview" : view === "single" ? "Check a message" : view === "whatsapp" ? "WhatsApp inbox" : view === "export" ? "Import a chat" : "Sample chats"}</b></div><span className="workspace-status"><span/> Private workspace</span></header>
      <main className="app-content" id="top">
        {view === "overview" && <DashboardOverview name={user?.name.split(" ")[0] ?? "there"} history={history} onCheck={startNewCheck} onWhatsApp={() => setView("whatsapp")} onImport={() => setView("export")} onSamples={() => setView("samples")} onOpenReport={(id) => void loadReport(id)} onSeeReports={() => setShowHistory(true)}/>}

        {view === "single" && <>
          <div className="simple-check-heading"><span className="simple-check-kicker"><span/> MESSAGE SAFETY</span><h1>Check a message</h1><p>Paste a suspicious text to see clear warning signs and what to do next.</p></div>
          <section className="simple-check-layout"><div className="primary-column">
            {!active && batchReports.length === 0 && <form className="input-panel simple-input-panel" onSubmit={submitSingle}>
              <div className="panel-title-row"><div><span className="panel-index">MESSAGE</span><h2>Paste the full message</h2></div></div>
              <label className="field-label" htmlFor="message-text">Message text <span>Include links and punctuation</span></label>
              <textarea id="message-text" className="message-input" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={maxChars} placeholder="Paste a suspicious SMS or WhatsApp message here..." aria-describedby="message-meta" disabled={busy}/>
              <div className="input-foot" id="message-meta"><span><LockKeyhole size={13}/> Message text is analyzed locally. Links are never opened.</span><span className={message.length > maxChars * 0.95 ? "char-count warning" : "char-count"}>{message.length.toLocaleString()} / {maxChars.toLocaleString()}</span></div>
              <div className="input-controls"><fieldset className="source-select"><legend>Message type</legend><div><button type="button" aria-pressed={source === "sms"} className={source === "sms" ? "source-choice selected" : "source-choice"} onClick={() => setSource("sms")}><MessageSquareText size={15}/> SMS</button><button type="button" aria-pressed={source === "whatsapp"} className={source === "whatsapp" ? "source-choice selected" : "source-choice"} onClick={() => setSource("whatsapp")}><MessageCircle size={15}/> WhatsApp</button><button type="button" aria-pressed={source === "other"} className={source === "other" ? "source-choice selected" : "source-choice"} onClick={() => setSource("other")}><ArrowDownLeft size={15}/> Other</button></div></fieldset><button className="primary-action" type="submit" disabled={busy || !message.trim()}>{busy ? <><LoaderCircle className="spin" size={16}/> Checking</> : <>Check message <ArrowRight size={16}/></>}</button></div>
              {error && <p className="inline-error" role="alert"><AlertTriangle size={15}/>{error}</p>}
            </form>}
            {(busy || active || batchReports.length > 0) && <div className="report-column">
              {busy && <ProgressPanel progress={progress} current={batchPosition.current} total={batchPosition.total}/>}
              {error && <p className="inline-error" role="alert"><AlertTriangle size={15}/>{error}</p>}
              {active && <AnalysisReport analysis={active} onDelete={() => void remove(active.analysis_id)} onCopy={() => void copyReport(active)} onFeedback={(rating) => void feedback(active.analysis_id, rating)} onAnother={resetChecker}/>}
              {batchReports.length > 0 && <><div className="batch-summary"><div><span className="panel-index">BATCH REPORT</span><h2>{batchReports.length} of {batchPosition.total} message reports</h2><p>Each selected message gets a separate check.</p></div><button className="text-action" onClick={resetChecker}>New check <ArrowRight size={14}/></button></div>{batchReports.map((report, index) => <AnalysisReport key={report.analysis_id} analysis={report} ordinal={index + 1} onDelete={() => void remove(report.analysis_id)} onCopy={() => void copyReport(report)} onFeedback={(rating) => void feedback(report.analysis_id, rating)} onAnother={resetChecker}/>)}</>}
            </div>}
          </div></section>
        </>}

        {view === "export" && <><div className="tool-page-heading"><h1>Import a chat</h1><p>Select messages from a WhatsApp text export to analyze.</p></div><ExportPanel fileName={fileName} messages={exportMessages} selected={selected} busy={busy} progress={progress} current={batchPosition.current} total={batchPosition.total} reports={batchReports} maxChars={maxChars} error={error} onFile={openExport} onToggle={toggleMessage} onScan={() => void scanExport()} onDelete={(id) => void remove(id)} onCopy={(analysis) => void copyReport(analysis)} onFeedback={(id, rating) => void feedback(id, rating)} onNew={() => { setFileName(""); setExportMessages([]); setSelected([]); setBatchReports([]); setError(""); }}/></>}
        {view === "samples" && <><div className="tool-page-heading"><h1>Sample chats</h1><p>Practice spotting suspicious requests in example conversations.</p></div><SampleChats onAnalyze={(text) => void analyzeSample(text)}/></>}
        {view === "whatsapp" && <><div className="tool-page-heading"><h1>WhatsApp inbox</h1><p>Connect your account or analyze a message from your recent chats.</p></div><WhatsAppInbox onAnalyzeMessage={(text) => void analyzeWhatsAppMessage(text)} onNotice={setNotice}/></>}
      </main>
    </div>

    {notice && <div className="notice-toast" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15}/></button></div>}
    <AssistantDrawer open={assistantOpen} onClose={() => setAssistantOpen(false)} configured={privacy?.llm_configured ?? false}/>
    <button className={`assistant-fab ${assistantOpen ? "is-hidden" : ""}`} onClick={() => setAssistantOpen(true)} aria-label="Ask the safety guide"><Bot size={18}/><span>Ask Agent</span></button>
    {showHistory && <div className="drawer-shade" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowHistory(false); }}><aside className="reports-drawer" aria-label="Recent reports"><div className="drawer-heading"><div><span className="panel-index">ANALYSIS ARCHIVE</span><h2>Recent reports</h2><p>Message text is not shown in this list.</p></div><button className="icon-action" onClick={() => setShowHistory(false)} aria-label="Close"><X size={18}/></button></div>{history.length ? <div className="history-items">{history.map((item) => { const Icon = verdictIcon[item.verdict]; return <div className="history-card" key={item.analysis_id}><button onClick={() => void loadReport(item.analysis_id)}><span className={`history-verdict-icon ${item.verdict}`}><Icon size={17}/></span><span><b>{verdictTitle[item.verdict]}</b><small>{item.source.toUpperCase()} ? {new Date(item.created_at).toLocaleDateString()}</small></span><ArrowRight size={14}/></button><button className="icon-action delete-mini" onClick={() => void remove(item.analysis_id)} aria-label="Delete report"><Trash2 size={14}/></button></div>; })}</div> : <div className="empty-state"><FileText size={27}/><b>No reports yet</b><span>Completed analyses will appear here.</span></div>}{confirmClear && <div className="confirm-panel"><b>Clear all recent reports?</b><span>This also removes their graph memory and feedback.</span><div><button className="secondary-action" onClick={() => setConfirmClear(false)}>Cancel</button><button className="danger-action" onClick={() => void clearAll()}>Clear reports</button></div></div>}{history.length > 0 && !confirmClear && <button className="clear-reports" onClick={() => setConfirmClear(true)}><Trash2 size={14}/> Clear all reports</button>}<div className="drawer-privacy"><LockKeyhole size={14}/> Stored for {privacy?.retention_days ?? 7} days. You can delete reports now.</div></aside></div>}
  </div>;
}

function DashboardOverview({ name, history, onCheck, onWhatsApp, onImport, onSamples, onOpenReport, onSeeReports }: { name: string; history: Analysis[]; onCheck: () => void; onWhatsApp: () => void; onImport: () => void; onSamples: () => void; onOpenReport: (id: string) => void; onSeeReports: () => void }) {
  const counts = {
    suspicious: history.filter((item) => item.verdict === "suspicious").length,
    review: history.filter((item) => item.verdict === "needs_review").length,
    clear: history.filter((item) => item.verdict === "safe_signals_found").length,
  };
  const total = Math.max(history.length, 1);
  const recent = history.slice(0, 5);
  return <section className="dashboard-page">
    <div className="dashboard-welcome"><div><span className="dashboard-eyebrow">YOUR MESSAGE SAFETY WORKSPACE</span><h1>Good morning, {name}.</h1><p>A clear view of your recent checks and a quicker way to check the next message.</p></div><span className="dashboard-live"><i/> Your checks stay private</span></div>
    <div className="dashboard-stat-grid">
      <article className="dashboard-stat"><span className="stat-icon neutral"><LayoutDashboard size={17}/></span><span className="stat-label">Recent checks</span><b>{history.length}</b><small>Last 30 reports</small></article>
      <article className="dashboard-stat"><span className="stat-icon danger"><ShieldAlert size={17}/></span><span className="stat-label">Suspicious</span><b>{counts.suspicious}</b><small>Flagged for caution</small></article>
      <article className="dashboard-stat"><span className="stat-icon warning"><CircleHelp size={17}/></span><span className="stat-label">Needs review</span><b>{counts.review}</b><small>Signals were inconclusive</small></article>
      <article className="dashboard-stat"><span className="stat-icon success"><ShieldCheck size={17}/></span><span className="stat-label">No strong warnings</span><b>{counts.clear}</b><small>Not a safety guarantee</small></article>
    </div>
    <div className="dashboard-section-heading"><div><span className="dashboard-eyebrow">GET STARTED</span><h2>What would you like to do?</h2></div></div>
    <div className="dashboard-quick-actions">
      <button onClick={onCheck}><span className="quick-icon green"><ScanSearch size={19}/></span><span><b>Check a message</b><small>Paste a text and review its warning signs.</small></span><ArrowRight size={16}/></button>
      <button onClick={onWhatsApp}><span className="quick-icon whatsapp"><MessageCircle size={19}/></span><span><b>Connect WhatsApp</b><small>Choose a recent message to analyze.</small></span><ArrowRight size={16}/></button>
      <button onClick={onImport}><span className="quick-icon blue"><FileText size={19}/></span><span><b>Import a chat</b><small>Pick messages from a .txt export.</small></span><ArrowRight size={16}/></button>
    </div>
    <div className="dashboard-lower-grid">
      <section className="dashboard-panel recent-panel"><div className="dashboard-panel-head"><div><span className="dashboard-eyebrow">YOUR ACTIVITY</span><h2>Recent checks</h2></div><button onClick={onSeeReports}>See all <ArrowRight size={14}/></button></div>
        {recent.length ? <div className="dashboard-report-list">{recent.map((item) => { const Icon = verdictIcon[item.verdict]; return <button className="dashboard-report-row" key={item.analysis_id} onClick={() => onOpenReport(item.analysis_id)}><span className={`history-verdict-icon ${item.verdict}`}><Icon size={16}/></span><span className="dashboard-report-copy"><b>{verdictTitle[item.verdict]}</b><small>{item.summary}</small></span><time>{new Date(item.created_at).toLocaleDateString()}</time><ArrowRight size={14}/></button>; })}</div> : <div className="dashboard-empty"><span className="quick-icon green"><ScanSearch size={19}/></span><b>Your recent checks will show up here.</b><span>Start by pasting a message you want to inspect.</span><button className="primary-action" onClick={onCheck}>Check your first message <ArrowRight size={14}/></button></div>}
      </section>
      <section className="dashboard-panel breakdown-panel"><div className="dashboard-panel-head"><div><span className="dashboard-eyebrow">LAST 30 REPORTS</span><h2>Outcome overview</h2></div></div><p className="breakdown-intro">A quick count of the results from your recent message checks.</p>
        {[{ name: "Suspicious", value: counts.suspicious, tone: "danger" }, { name: "Needs review", value: counts.review, tone: "warning" }, { name: "No strong warnings", value: counts.clear, tone: "success" }].map((item) => <div className="breakdown-row" key={item.name}><span>{item.name}</span><b>{item.value}</b><div className="breakdown-track"><span className={item.tone} style={{ width: `${(item.value / total) * 100}%` }}/></div></div>)}
        <button className="dashboard-sample-link" onClick={onSamples}><MessageSquareText size={14}/> Practice with sample chats <ArrowRight size={14}/></button>
      </section>
    </div>
  </section>;
}

function ProgressPanel({ progress, current, total }: { progress: Record<string, string>; current: number; total: number }) {
  const failed = Object.values(progress).includes("failed");
  return <section className="progress-panel" aria-live="polite"><div className="progress-title"><span className="progress-spinner"><LoaderCircle className="spin" size={20}/></span><div><span className="panel-index">{failed ? "FALLBACK REVIEW" : "AGENT GRAPH RUNNING"} {total > 1 ? `· ${current} / ${total}` : ""}</span><h3>{failed ? "Showing a cautious fallback" : total > 1 ? `Analyzing message ${current}` : "Reviewing the message"}</h3><p>{failed ? "A specialist did not finish. The report explains that limitation." : "Risk, Evidence, then Supervisor. Each step checks off when it finishes."}</p></div></div><div className="agent-progress">{agents.map((agent) => { const Icon = agent.icon; const status = progress[agent.id]; return <div className={`agent-progress-card ${status === "done" ? "done" : status === "start" ? "running" : status === "failed" ? "failed" : ""}`} key={agent.id}><span className="agent-progress-icon"><Icon size={17}/></span><b>{agent.name}</b><small>{agent.sub}</small><span className="agent-progress-state">{status === "done" ? <><Check size={12}/> Done</> : status === "failed" ? <><AlertTriangle size={12}/> Failed</> : status === "start" ? "Working" : "Queued"}</span></div>; })}</div></section>;
}

function ExportPanel({ fileName, messages, selected, busy, progress, current, total, reports, maxChars, error, onFile, onToggle, onScan, onDelete, onCopy, onFeedback, onNew }: { fileName: string; messages: ExportedMessage[]; selected: number[]; busy: boolean; progress: Record<string, string>; current: number; total: number; reports: Analysis[]; maxChars: number; error: string; onFile: (file?: File) => void; onToggle: (id: number) => void; onScan: () => void; onDelete: (id: string) => void; onCopy: (analysis: Analysis) => void; onFeedback: (id: string, rating: string) => void; onNew: () => void }) {
  const [filter, setFilter] = useState("");
  return <section className="export-workspace"><div className="export-layout"><div className="export-main panel"><div className="panel-title-row"><div><span className="panel-index">02 / CONVERSATION INPUT</span><h2>Import a WhatsApp text export</h2></div><span className="local-tag"><LockKeyhole size={13}/> Parsed in your browser</span></div><p className="panel-description">Choose a chat export .txt file. The file is never uploaded. Pick individual messages; only those selected messages go through the analysis graph.</p>{messages.length === 0 ? <label className="upload-drop"><input type="file" accept=".txt,text/plain" onChange={(event) => onFile(event.target.files?.[0])}/><span className="upload-icon"><FolderUp size={23}/></span><b>{fileName || "Choose exported chat"}</b><span>Drop a .txt file here or browse · 2 MB limit</span><span className="upload-button"><Upload size={14}/> Browse files</span></label> : <><div className="file-summary"><span className="file-icon"><FileText size={17}/></span><span><b>{fileName}</b><small>{messages.length} text messages parsed · file stays on your device</small></span><button className="text-action" onClick={onNew}>Choose another</button></div><div className="selection-toolbar"><span><b>{selected.length}</b> selected <span>· up to 10 per batch</span></span><button className="text-action" onClick={() => onToggle(-1)}>Clear selection</button></div><label className="export-search"><Search size={14}/><input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Search sender or message text"/><span>{messages.filter((item) => `${item.sender} ${item.timestamp} ${item.text}`.toLowerCase().includes(filter.toLowerCase())).length} matches · first 80 shown</span></label><div className="export-message-list">{messages.filter((item) => `${item.sender} ${item.timestamp} ${item.text}`.toLowerCase().includes(filter.toLowerCase())).slice(0, 80).map((item) => <label className={selected.includes(item.id) ? "export-message selected" : "export-message"} key={item.id}><input type="checkbox" checked={selected.includes(item.id)} onChange={() => onToggle(item.id)} disabled={busy || (!selected.includes(item.id) && selected.length >= 10)}/><span className="export-message-body"><span><b>{item.sender}</b><time>{item.timestamp}</time></span><p>{item.text.length > maxChars ? `${item.text.slice(0, maxChars)}… (over the configured limit)` : item.text}</p></span></label>)}</div><div className="export-submit"><span><LockKeyhole size={13}/> Message text is discarded from this device after you leave this page.</span><button className="primary-action" disabled={busy || selected.length === 0 || messages.some((item) => selected.includes(item.id) && item.text.length > maxChars)} onClick={onScan}>{busy ? <><LoaderCircle className="spin" size={15}/> Analyzing {current} of {total}</> : <>Analyze {selected.length} selected <ArrowRight size={15}/></>}</button></div></>}{error && <p className="inline-error" role="alert"><AlertTriangle size={14}/>{error}</p>}</div><aside className="export-help"><span className="panel-index">PRIVACY &amp; FORMAT</span><h3>Your export stays local</h3><p>The browser reads the text file and builds a preview on this device. The server receives only messages you choose to analyze, one at a time.</p><div className="export-steps"><div><span>1</span> Export a chat from WhatsApp settings</div><div><span>2</span> Choose the .txt file here</div><div><span>3</span> Select messages and review each report</div></div><div className="export-warning"><Info size={14}/> Attachments and media-only messages aren’t analyzed. Names and timestamps are not sent with a selected message.</div></aside></div>{busy && <ProgressPanel progress={progress} current={current} total={total}/ >}{reports.length > 0 && <div className="export-results"><div className="batch-summary"><div><span className="panel-index">MULTI-MESSAGE RESULTS</span><h2>{reports.length} reports generated</h2><p>Separate evidence, verdict, and next steps for each selected text.</p></div></div>{reports.map((report, index) => <AnalysisReport key={report.analysis_id} analysis={report} ordinal={index + 1} onDelete={() => onDelete(report.analysis_id)} onCopy={() => onCopy(report)} onFeedback={(rating) => onFeedback(report.analysis_id, rating)} onAnother={onNew}/>)}</div>}</section>;
}

