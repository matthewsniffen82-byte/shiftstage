"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { HELP_ROLE_LABELS, helpEmailHref, helpSupportRole, type HelpRole } from "../../src/lib/dancr/dashboard-help";
import { readSession, requestDashboardJson } from "../dashboard/dashboard-session";
import { loadHelpThreads, sendHelpMessage, type HelpThread } from "./dashboard-help-support";
import { DASHBOARD_HELP_UPDATED } from "./dashboard-help-events";
import RefreshButton from "./RefreshButton";
import SupportMessageReadTracker from "./SupportMessageReadTracker";
import { MESSAGES_READ } from "./dashboard-message-unread";
import styles from "./dashboard-help.module.css";

const dependencies = { readSession, request: requestDashboardJson };
function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
}

export default function DashboardHelpMessages({ role, accountId, initialThreadId, draft, onDraftChange, draftRevision, subject = `${HELP_ROLE_LABELS[role]} dashboard help`, active = true }: {
  role: HelpRole; accountId: string; initialThreadId?: string; subject?: string; draft: string; onDraftChange: (value: string) => void; draftRevision: number; active?: boolean;
}) {
  const id = useId();
  const [threads, setThreads] = useState<HelpThread[]>([]);
  const [selected, setSelected] = useState("");
  const requestedThread = useRef(initialThreadId);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [sendError, setSendError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const alive = useRef(false);
  const locked = useRef(false);
  const loadSequence = useRef(0);
  const loadAbort = useRef<AbortController | null>(null);
  const sendAbort = useRef<AbortController | null>(null);
  const attempts = useRef(new Map<string, string>());
  const supportRole = helpSupportRole(role);
  const unread = (thread: HelpThread) => thread.messages.some(item => item.senderRole === "admin" && !item.readAt);
  const conversation = threads.find(thread => thread.id === selected);
  const message = selected ? replies[selected] || "" : draft;
  const history = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async (background = false) => {
    if (!supportRole || !alive.current || locked.current) return;
    const sequence = ++loadSequence.current;
    loadAbort.current?.abort();
    const controller = new AbortController(); loadAbort.current = controller;
    if (!background) { setLoading(true); setLoadError(""); }
    try {
      const next = await loadHelpThreads({ role, accountId, signal: controller.signal }, dependencies);
      if (!alive.current || controller.signal.aborted || sequence !== loadSequence.current) return;
      setThreads(next); setLoadError("");
      // Open a notification target only once, from this account's own conversations.
      const target = requestedThread.current;
      requestedThread.current = undefined;
      if (target && next.some(thread => thread.id === target)) setSelected(target);
      window.dispatchEvent(new CustomEvent(DASHBOARD_HELP_UPDATED, { detail: { accountId, count: next.length } }));
    } catch (error) {
      if (alive.current && !controller.signal.aborted && sequence === loadSequence.current) setLoadError(error instanceof Error ? error.message : "Unable to load conversations.");
    } finally {
      if (alive.current && sequence === loadSequence.current) setLoading(false);
    }
  }, [role, accountId, supportRole]);
  useEffect(() => {
    alive.current = true;
    void refresh();
    const focus = () => { if (document.visibilityState === "visible") void refresh(true); };
    window.addEventListener("focus", focus);
    return () => { alive.current = false; loadAbort.current?.abort(); sendAbort.current?.abort(); window.removeEventListener("focus", focus); };
  }, [refresh]);
  useEffect(() => {
    if (!active) return;
    const load = () => { if (document.visibilityState === "visible") void refresh(true); };
    const read = (event: Event) => { if ((event as CustomEvent<{ accountId: string }>).detail?.accountId === accountId) load(); };
    const timer = window.setInterval(load, 60_000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener(MESSAGES_READ, read);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", load); window.removeEventListener(MESSAGES_READ, read); };
  }, [active, accountId, refresh]);
  useEffect(() => { if (draftRevision) { setSelected(""); setSendError(""); setConfirmation(""); } }, [draftRevision]);
  useEffect(() => {
    if (active && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [active, conversation?.id, conversation?.messages.length]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current || !supportRole) return;
    locked.current = true; setBusy(true); setSendError(""); setConfirmation("");
    loadSequence.current++; loadAbort.current?.abort(); setLoading(false);
    const controller = new AbortController(); sendAbort.current = controller;
    const threadId = selected;
    try {
      const key = JSON.stringify([accountId, threadId, threadId ? "" : subject.trim(), message.trim()]);
      const requestId = attempts.current.get(key) || crypto.randomUUID();
      attempts.current.set(key, requestId);
      const thread = await sendHelpMessage({ role, accountId, message, subject, threadId: threadId || undefined, requestId, signal: controller.signal }, dependencies);
      if (!alive.current || controller.signal.aborted) return;
      attempts.current.delete(key);
      const next = [thread, ...threads.filter(item => item.id !== thread.id)];
      setThreads(next); setLoadError(""); setSelected(thread.id);
      if (threadId) setReplies(current => ({ ...current, [threadId]: "" })); else onDraftChange("");
      setConfirmation(threadId ? "Reply sent to the team." : "Message sent to the team. Replies will appear in this conversation.");
      window.dispatchEvent(new CustomEvent(DASHBOARD_HELP_UPDATED, { detail: { accountId, count: next.length } }));
    } catch (error) {
      if (alive.current && !controller.signal.aborted) setSendError(error instanceof Error ? error.message : "Unable to send. Your draft is still here.");
    } finally {
      locked.current = false;
      if (alive.current && !controller.signal.aborted) setBusy(false);
    }
  }

  return <div className={styles.handoff}>
    <SupportMessageReadTracker container={history} revision={conversation} active={active} accountId={accountId} />
    <div className={styles.messageTools}>
      {selected ? <button data-step-back="" type="button" disabled={busy} onClick={() => { setSelected(""); setConfirmation(""); setSendError(""); }}>
        Conversations
      </button> : <h3>MyDancr team</h3>}
      {supportRole && loadError && <RefreshButton label="Refresh messages" busy={loading} disabled={busy} onClick={() => void refresh()} />}
    </div>
    {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
    {selected && conversation && <div className={styles.threadHeading}>
      <strong>{conversation.subject}</strong>
      <span className={styles.meta}>{conversation.status}</span>
    </div>}
    {selected ? <div ref={history} className={styles.threadHistory} role="log" aria-label="Conversation with the team" aria-live="polite" aria-relevant="additions">
      {conversation ? <>
        {conversation.messages.map(item => <div key={item.id} data-support-message-id={item.senderRole === "admin" && !item.readAt ? item.id : undefined} className={`${styles.message} ${item.senderRole === "admin" ? "" : styles.mine}`}>
          <strong>{item.senderRole === "admin" ? "MyDancr team" : "You"}</strong>
          <p>{item.body}</p>
          <small>{dateLabel(item.createdAt)}</small>
        </div>)}
        {!conversation.messages.length && <p>Your message was saved. Refresh messages to load the conversation.</p>}
      </> : <p>This conversation is unavailable. Refresh messages or choose another conversation.</p>}
    </div> : <div className={styles.threadList} aria-label="Previous conversations">
      {!supportRole ? <p className={styles.introHint}>Write your question below, then choose Open email and send it from your email app. Replies will arrive in your email inbox.</p>
        : loading && !threads.length ? <p role="status">Loading conversations…</p>
        : !loadError && !threads.length && <div className={styles.welcome}>
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="M5 22V8a4 4 0 0 1 4-4h14a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H12l-7 5z" />
            <path d="M11 11h10m-10 5h6" />
          </svg>
          <p>Send us a message and we’ll reply here.</p>
        </div>}
      {[...threads].sort((a, b) => Number(unread(b)) - Number(unread(a))).map(thread => (
        <button type="button" key={thread.id} disabled={busy} onClick={() => { setSelected(thread.id); setConfirmation(""); setSendError(""); }}>
          <span className={styles.threadHeading}>
            <strong>{thread.subject}</strong>
            {unread(thread) && <span className={styles.newMessage}>New message</span>}
          </span>
          <span className={styles.preview}>{thread.messages.at(-1)?.body}</span>
          <small>{thread.status} · {dateLabel(thread.lastMessageAt)}</small>
        </button>
      ))}
    </div>}
    {confirmation && <p role="status" className={styles.srOnly}>{confirmation}</p>}
    {sendError && <p role="alert" className={styles.error}>{sendError}</p>}
    <form className={styles.composer} onSubmit={send}>
      <div className={styles.inputRow}>
        <textarea aria-label={selected ? "Your reply" : "Your message to MyDancr"} aria-describedby={id}
          placeholder={selected ? "Write a reply…" : threads.length ? "Start a new conversation…" : "Type a message…"}
          value={message} onChange={event => { if (selected) setReplies(current => ({ ...current, [selected]: event.target.value })); else onDraftChange(event.target.value); }}
          maxLength={4000} rows={2} required disabled={busy || Boolean(selected && !conversation)} />
        {supportRole ? <button className={styles.primary} data-dancr-action="primary" aria-busy={busy} type="submit" aria-label={busy ? "Sending…" : selected ? "Send reply" : "Send message"}
          disabled={busy || !message.trim() || Boolean(selected && !conversation)}>{busy ? "Sending…" : "Send"}</button>
          : draft.trim() && <a className={styles.primary} data-dancr-action="primary" href={helpEmailHref(role, draft)}>Open email</a>}
      </div>
      <div className={styles.safety}>
        <small id={id}>No passwords, codes or sign-in links.</small>
        {message.length >= 3500 && <small>{message.length.toLocaleString()} / 4,000</small>}
      </div>
    </form>
  </div>;
}
