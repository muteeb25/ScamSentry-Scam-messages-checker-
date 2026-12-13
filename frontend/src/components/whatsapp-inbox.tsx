"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle, ArrowRight, Check, Clock3, Info, LoaderCircle, LockKeyhole,
  MessageCircle, RefreshCw, ShieldAlert, Trash2, Unplug, X,
} from "lucide-react";
import {
  clearWhatsAppSession, connectWhatsApp, disconnectWhatsApp, getWhatsAppChats,
  getWhatsAppMessages, getWhatsAppQr, getWhatsAppStatus,
} from "@/lib/api";
import type { WhatsAppChat, WhatsAppMessage, WhatsAppStatus } from "@/lib/contracts";

type Props = { onAnalyzeMessage: (text: string) => void; onNotice: (message: string) => void };
type ConfirmAction = "disconnect" | "clear";

export function WhatsAppInbox({ onAnalyzeMessage, onNotice }: Props) {
  const [status, setStatus] = useState<WhatsAppStatus | null>(null);
  const [chats, setChats] = useState<WhatsAppChat[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [qrUrl, setQrUrl] = useState<{ url: string; revision: number } | null>(null);
  const [qrRefreshKey, setQrRefreshKey] = useState(0);
  const [connectionError, setConnectionError] = useState("");
  const [working, setWorking] = useState("");
  const [showConnect, setShowConnect] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const qrUrlRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [nextStatus, nextChats] = await Promise.all([getWhatsAppStatus(), getWhatsAppChats()]);
      setStatus(nextStatus);
      if (nextStatus.connected) setShowConnect(false);
      if (!nextStatus.qr_available && qrUrlRef.current) {
        URL.revokeObjectURL(qrUrlRef.current);
        qrUrlRef.current = null;
        setQrUrl(null);
      }
      setChats(nextChats.items);
      if (selectedChatId && nextChats.items.some((chat) => chat.chat_id === selectedChatId)) {
        const nextMessages = await getWhatsAppMessages(selectedChatId);
        setMessages(nextMessages.items);
      } else if (selectedChatId) {
        setSelectedChatId(null);
        setMessages([]);
      }
      setConnectionError("");
    } catch (cause) {
      setConnectionError(cause instanceof Error ? cause.message : "WhatsApp inbox could not be refreshed.");
    }
  }, [selectedChatId]);

  useEffect(() => {
    const initial = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => void refresh(), 5_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    if (!status?.qr_available || !showConnect) return () => { cancelled = true; };
    void getWhatsAppQr().then((url) => {
      if (cancelled) {
        URL.revokeObjectURL(url);
        return;
      }
      if (qrUrlRef.current) URL.revokeObjectURL(qrUrlRef.current);
      qrUrlRef.current = url;
      setQrUrl({ url, revision: status.qr_revision });
      setShowConnect(true);
    }).catch((cause) => {
      if (!cancelled) setConnectionError(cause instanceof Error ? cause.message : "The QR code could not be displayed.");
    });
    return () => {
      cancelled = true;
      if (qrUrlRef.current) URL.revokeObjectURL(qrUrlRef.current);
      qrUrlRef.current = null;
    };
  }, [status?.qr_available, status?.qr_revision, showConnect, qrRefreshKey]);

  async function beginConnection() {
    setWorking("connect");
    setConnectionError("");
    setQrUrl(null);
    setQrRefreshKey((key) => key + 1);
    try {
      setShowConnect(true);
      await connectWhatsApp();
      await refresh();
    } catch (cause) {
      setShowConnect(false);
      setConnectionError(cause instanceof Error ? cause.message : "The WhatsApp connection could not be started.");
    } finally {
      setWorking("");
    }
  }

  async function finishAction() {
    if (!confirmAction) return;
    const action = confirmAction;
    setWorking(action);
    setConnectionError("");
    try {
      if (action === "disconnect") {
        await disconnectWhatsApp();
        onNotice("WhatsApp disconnected. Saved chats remain until you clear them.");
      } else {
        await clearWhatsAppSession();
        setChats([]);
        setMessages([]);
        setSelectedChatId(null);
        onNotice("WhatsApp session and saved chat messages cleared.");
      }
      setConfirmAction(null);
      setShowConnect(false);
      await refresh();
    } catch (cause) {
      setConnectionError(cause instanceof Error ? cause.message : "The WhatsApp session could not be updated.");
    } finally {
      setWorking("");
    }
  }

  const selectedChat = chats.find((chat) => chat.chat_id === selectedChatId) ?? null;

  return <section className="wa-inbox">
    <div className="wa-hero panel">
      <div className="wa-hero-copy">
        <span className="panel-index">03 / PERSONAL WHATSAPP CONNECTION</span>
        <div className="wa-title-line"><span className="wa-icon"><MessageCircle size={21}/></span><h2>WhatsApp inbox</h2></div>
        <p>Pair your own account by scanning a QR code. Review the ten most recent chats, then choose a message to run through the same analysis agents.</p>
        <div className="wa-connection-status">
          <span className={`status-led ${status?.connected ? "connected" : ""}`}/>
          <b>{status?.connected ? "Connected" : status?.status === "pairing" ? "Waiting for QR scan" : status?.stored_credentials ? "Linked device saved" : status?.service_available ? "Not connected" : "QR service unavailable"}</b>
          {status?.connected_at && <small>Connected {new Date(status.connected_at).toLocaleString()}</small>}
        </div>
        <div className="wa-actions">
          {!status?.connected && <button className="primary-action" onClick={() => void beginConnection()} disabled={!status?.service_available || Boolean(working)}>
            {working === "connect" ? <><LoaderCircle className="spin" size={15}/> Starting</> : <>{status?.stored_credentials ? "Reconnect device" : "Connect with QR"} <ArrowRight size={15}/></>}
          </button>}
          {status?.connected && <button className="secondary-action" onClick={() => setConfirmAction("disconnect")} disabled={Boolean(working)}><Unplug size={15}/> Disconnect</button>}
          {(status?.stored_credentials || status?.connected || chats.length > 0) && <button className="wa-clear-action" onClick={() => setConfirmAction("clear")} disabled={Boolean(working)}><Trash2 size={14}/> Clear session &amp; messages</button>}
          <button className="wa-refresh-action" onClick={() => void refresh()} disabled={Boolean(working)} aria-label="Refresh chats"><RefreshCw size={14}/> Refresh</button>
        </div>
      </div>
      <div className="wa-agent-flow" aria-label="Selected messages are reviewed by the scam analysis agents">
        <span><ShieldAlert size={18}/><b>Message selected</b></span><i/><span><Check size={18}/><b>Risk + evidence agents</b></span><i/><span><Check size={18}/><b>Supervisor review</b></span>
      </div>
    </div>

    {status?.sync_unavailable && <p className="wa-inline-note"><Info size={14}/> WhatsApp is connected, but chat updates could not sync to the backend. Check the WhatsApp service URL and shared internal token in Railway.</p>}
    {connectionError && <p className="inline-error" role="alert"><AlertTriangle size={14}/>{connectionError}</p>}

    <div className="wa-content-grid">
      <section className="wa-chat-list panel" aria-label="Recent WhatsApp chats">
        <div className="panel-title-row"><div><span className="panel-index">LATEST CHATS</span><h2>{chats.length} of 10 chats</h2></div><span className="live-label"><span className={status?.connected ? "" : "offline"}/>{status?.connected ? "LIVE Â· 5 SEC REFRESH" : "NOT SYNCING"}</span></div>
        {chats.length === 0 ? <div className="wa-empty"><MessageCircle size={24}/><b>{status?.connected ? "Waiting for recent chats" : "No chats available"}</b><span>{status?.connected ? "Recent text conversations will appear here as they sync." : "Connect WhatsApp with a QR code to load recent chats."}</span></div> : <div className="wa-chat-items">{chats.map((chat) => <button key={chat.chat_id} className={selectedChatId === chat.chat_id ? "wa-chat-item selected" : "wa-chat-item"} onClick={() => { setSelectedChatId(chat.chat_id); setMessages([]); }}>
          <span className="wa-chat-avatar"><MessageCircle size={16}/></span><span className="wa-chat-copy"><b>{chat.title}</b><small>{chat.preview || "No text preview available"}</small></span><time>{new Date(chat.last_message_at).toLocaleDateString()}</time>
        </button>)}</div>}
      </section>

      <section className="wa-message-panel panel" aria-label="Selected chat messages">
        <div className="panel-title-row"><div><span className="panel-index">CHAT MESSAGES</span><h2>{selectedChat?.title ?? "Choose a chat"}</h2></div>{selectedChat && <span className="wa-message-count">{messages.length} recent messages</span>}</div>
        {!selectedChat ? <div className="wa-empty"><ArrowRight size={22}/><b>Select a chat</b><span>Choose one of the ten recent chats to review its messages.</span></div> : messages.length === 0 ? <div className="wa-empty"><Clock3 size={22}/><b>Loading messages</b><span>Recent text messages for this chat will appear here.</span></div> : <div className="wa-messages">
          {messages.map((message) => <button key={message.message_id} className={message.from_me ? "wa-message own" : "wa-message"} onClick={() => onAnalyzeMessage(message.text)} title="Analyze this message">
            <span className="wa-message-text">{message.text}</span><span className="wa-message-meta">{message.from_me ? "Sent by you" : "Received"} Â· {new Date(message.sent_at).toLocaleString()} Â· Analyze with agents <ArrowRight size={11}/></span>
          </button>)}
        </div>}
        <p className="wa-readonly-note"><LockKeyhole size={13}/> Messages are displayed as plain text; links are not clickable or fetched.</p>
      </section>
    </div>

    {showConnect && <div className="modal-shade" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowConnect(false); }}>
      <section className="wa-qr-modal" role="dialog" aria-modal="true" aria-labelledby="wa-qr-title">
        <div className="modal-heading"><div><span className="panel-index">LINKED DEVICE QR</span><h2 id="wa-qr-title">Connect WhatsApp</h2></div><button className="icon-action" onClick={() => setShowConnect(false)} aria-label="Close"><X size={18}/></button></div>
        <p>On your phone, open WhatsApp â†’ <b>Settings</b> â†’ <b>Linked devices</b> â†’ <b>Link a device</b>, then scan this code.</p>
        <details className="wa-connection-details"><summary>About this connection</summary><p>This local demo uses an unofficial linked-device connection and is not a Meta integration. Only pair an account you own and trust this app to access. It displays recent messages but does not send messages or open links.</p></details>
        {qrUrl && qrUrl.revision === status?.qr_revision ? <Image className="wa-qr-image" src={qrUrl.url} alt="Temporary WhatsApp linked-device QR code" width={280} height={280} unoptimized/> : <div className="wa-qr-pending">{connectionError ? <><AlertTriangle size={22}/><span>{connectionError}</span><button className="secondary-action" onClick={() => { setConnectionError(""); setQrRefreshKey((key) => key + 1); void refresh(); }}>Try again</button></> : <><LoaderCircle className="spin" size={24}/><span>{status?.service_available ? "Preparing a secure pairing QR..." : "WhatsApp QR service is unavailable."}</span></>}</div>}
        <p className="wa-qr-expiry"><Info size={14}/> The QR expires and may refresh. Never share a screenshot of it.</p>
        <div className="modal-actions"><button className="secondary-action" onClick={() => void beginConnection()} disabled={!status?.service_available || Boolean(working)}><RefreshCw size={14}/> Refresh QR</button><button className="primary-action" onClick={() => setShowConnect(false)}>Done</button></div>
      </section>
    </div>}

    {confirmAction && <div className="modal-shade" onMouseDown={(event) => { if (event.target === event.currentTarget) setConfirmAction(null); }}>
      <section className="wa-qr-modal wa-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="wa-confirm-title">
        <div className="modal-heading"><div><span className="panel-index">{confirmAction === "disconnect" ? "DISCONNECT DEVICE" : "DELETE LOCAL DATA"}</span><h2 id="wa-confirm-title">{confirmAction === "disconnect" ? "Disconnect WhatsApp?" : "Clear session and messages?"}</h2></div><button className="icon-action" onClick={() => setConfirmAction(null)} aria-label="Close"><X size={18}/></button></div>
        <p>{confirmAction === "disconnect" ? "This logs out the linked device and stops syncing. The saved ten-chat snapshot stays here until you clear it." : "This removes the linked-device credentials on this server and deletes the saved chat list and messages for this browser session."}</p>
        <div className="modal-actions"><button className="secondary-action" onClick={() => setConfirmAction(null)}>Cancel</button><button className="danger-action" onClick={() => void finishAction()} disabled={Boolean(working)}>{working ? <LoaderCircle className="spin" size={14}/> : <Trash2 size={14}/>} {confirmAction === "disconnect" ? "Disconnect" : "Clear session & messages"}</button></div>
      </section>
    </div>}
  </section>;
}
