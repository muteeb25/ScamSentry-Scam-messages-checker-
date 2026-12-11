"use client";

import { BookOpenCheck, CheckCircle2, ChevronDown, CircleHelp, Copy, Download, Fingerprint, Info, RefreshCw, ShieldAlert, Trash2, Waypoints } from "lucide-react";
import type { Analysis, Verdict } from "@/lib/contracts";

const verdictTitle: Record<Verdict, string> = { suspicious: "Suspicious", needs_review: "Needs review", safe_signals_found: "No strong warning signs" };
const verdictIcon = { suspicious: ShieldAlert, needs_review: CircleHelp, safe_signals_found: CheckCircle2 };
const evidenceTitle: Record<string, string> = { text_signal: "Message evidence", classifier: "Classifier feature", heuristic: "Local heuristic", url_reputation: "Domain reputation" };
const agents = [
  { id: "ml_risk_agent", name: "Risk Signal Agent", sub: "Local pattern rules", icon: Fingerprint },
  { id: "evidence_explanation_agent", name: "Evidence Agent", sub: "Text indicators", icon: BookOpenCheck },
  { id: "supervisor", name: "Supervisor", sub: "Result reconciliation", icon: Waypoints },
];

function downloadReport(analysis: Analysis) {
  const verdict = verdictTitle[analysis.verdict];
  const score = Math.round(analysis.risk_score * 100);
  const lines = [
    "# ScamSentry Message Safety Report",
    "",
    `- **Result:** ${verdict}`,
    `- **Risk score:** ${score}/100`,
    `- **Created:** ${new Date(analysis.created_at).toLocaleString()}`,
    `- **Message type:** ${analysis.source}`,
    "",
    "## Summary",
    analysis.summary,
    "",
    "## Signals observed",
    ...(analysis.reasons.length ? analysis.reasons.map((reason) => `- **${reason.label}** (${Math.round(reason.confidence * 100)}% heuristic signal strength): ${reason.detail}`) : ["- No specific high-risk phrases were matched."]),
    "",
    "## Safer next steps",
    ...analysis.recommended_actions.map((action, index) => `${index + 1}. ${action}`),
    "",
    "## Limits of this check",
    ...analysis.limitations.map((limitation) => `- ${limitation}`),
    "",
    "The risk score is a heuristic estimate, not a calibrated probability or a guarantee of safety.",
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `scamsentry-report-${new Date(analysis.created_at).toISOString().replace(/[:.]/g, "-")}.md`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function AnalysisReport({ analysis, ordinal, onDelete, onCopy, onFeedback, onAnother }: { analysis: Analysis; ordinal?: number; onDelete: () => void; onCopy: () => void; onFeedback: (rating: string) => void; onAnother: () => void }) {
  const Icon = verdictIcon[analysis.verdict];
  const score = Math.round(analysis.risk_score * 100);
  const mlCheck = analysis.checks.find((check) => check.agent === "ml_risk_agent");
  const evidenceCheck = analysis.checks.find((check) => check.agent === "evidence_explanation_agent");
  const supervisorOk = mlCheck?.status === "completed" && evidenceCheck?.status === "completed";
  return <article className={`analysis-report ${analysis.verdict}`}>
    <div className="report-head"><div><span className="panel-index">{ordinal ? `CHAT MESSAGE ${String(ordinal).padStart(2, "0")}` : "STRUCTURED ANALYSIS REPORT"} · {new Date(analysis.created_at).toLocaleString()}</span><span className={`verdict-badge ${analysis.verdict}`}><Icon size={15}/>{verdictTitle[analysis.verdict]}</span></div><button className="icon-action" onClick={onDelete} aria-label="Delete this report"><Trash2 size={15}/></button></div>
    <div className="report-agent-steps" role="list" aria-label="Analysis steps completed">{agents.map((agent, index) => { const done = agent.id === "supervisor" ? supervisorOk : analysis.checks.some((check) => check.agent === agent.id && check.status === "completed"); return <div className={`report-agent-step ${index < agents.length - 1 ? "with-separator" : ""}`} role="listitem" key={agent.id}><span>{done ? <CheckCircle2 size={13}/> : <CircleHelp size={13}/>}</span>{agent.name}</div>; })}</div>
    <div className="report-overview"><div><span className="panel-index">SUPERVISOR SUMMARY</span><h2>{analysis.summary}</h2><p className="score-disclaimer">{analysis.score_kind === "heuristic_risk_estimate" ? "Heuristic risk estimate" : analysis.score_kind} · not a calibrated probability</p></div><div className={`score-orb ${analysis.verdict}`} style={{ "--score": `${score}%` } as React.CSSProperties}><div><b>{score}</b><small>/ 100</small></div><span>RISK</span></div></div>
    <div className="report-columns"><section className="report-section"><h3><span className="section-heading-icon"><Fingerprint size={15}/></span> Signals observed <span className="section-count">{analysis.reasons.length}</span></h3>{analysis.reasons.length ? <div className="signal-list">{analysis.reasons.map((reason) => <div className="signal-card" key={reason.code}><div className="signal-card-head"><b>{reason.label}</b><span className={`evidence-kind ${reason.evidence_kind}`}>{evidenceTitle[reason.evidence_kind] ?? reason.evidence_kind}</span></div><p>{reason.detail}</p><div className="signal-confidence"><span>Detection confidence</span><span>{Math.round(reason.confidence * 100)}%</span><div><span style={{ width: `${Math.round(reason.confidence * 100)}%` }}/></div></div></div>)}</div> : <p className="no-evidence">No specific high-risk phrases were matched. This is not proof the message is legitimate.</p>}</section>
      <section className="report-section"><h3><span className="section-heading-icon green"><BookOpenCheck size={15}/></span> Safer next steps</h3><ol className="action-list">{analysis.recommended_actions.map((action, index) => <li key={action}><span>{String(index + 1).padStart(2, "0")}</span>{action}</li>)}</ol><div className="limitations-box"><Info size={14}/><div><b>What this check cannot tell you</b>{analysis.limitations.map((limitation) => <p key={limitation}>{limitation}</p>)}</div></div></section></div>
    <details className="agent-trace"><summary><span><Waypoints size={15}/> Agent run &amp; provenance</span><span className="trace-ok"><CheckCircle2 size={13}/>{supervisorOk ? "2 agents completed" : "Partial result"}<ChevronDown size={14}/></span></summary><div className="trace-grid">{agents.map((agent) => { const AgentIcon = agent.icon; const check = analysis.checks.find((item) => item.agent === agent.id); const passed = agent.id === "supervisor" ? supervisorOk : check?.status === "completed"; return <div className="trace-card" key={agent.id}><div className="trace-card-head"><span className={passed ? "trace-state good" : "trace-state"}>{passed ? <CheckCircle2 size={15}/> : <CircleHelp size={15}/>}</span><span><b>{agent.name}</b><small>{agent.sub}</small></span><AgentIcon className="trace-agent-icon" size={16}/></div><p>{agent.id === "ml_risk_agent" ? `${check?.model ?? "Local classifier"} · ${check?.model_version ?? "unknown version"} · ${analysis.score_kind}` : agent.id === "evidence_explanation_agent" ? `${check?.tools?.join(", ") ?? "Local text indicators"} · domain reputation ${check?.external_lookup === "not_configured" ? "not configured" : check?.external_lookup ?? "not run"}` : "Typed results reconciled. Missing or conflicting evidence leads to needs review."}</p></div>; })}</div></details>
    <div className="report-actions"><button className="secondary-action" onClick={onAnother}><RefreshCw size={14}/> Check another</button><div><button className="secondary-action" onClick={() => downloadReport(analysis)}><Download size={14}/> Download report</button><button className="secondary-action" onClick={onCopy}><Copy size={14}/> Copy report</button><button className="secondary-action" onClick={() => onFeedback("helpful")}>Helpful?</button><button className="secondary-action" onClick={() => onFeedback("incorrect")}>Report an issue</button></div></div>
  </article>;
}
