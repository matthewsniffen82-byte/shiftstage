"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readAdminSession, requestAdminJson } from "./admin-session";
import AdminInboxActions from "./AdminInboxActions";
import { ADMIN_DATA_CHANGED } from "./admin-data-events";
import SupportMessageReadTracker from "../components/SupportMessageReadTracker";
import RefreshButton from "../components/RefreshButton";
import { AdminAccountLink, type OpenAccount } from "./AdminAccountLink";

function asRecordArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.filter(item => item && typeof item === "object") : [];
}

export default function AdminSupportInbox({
  threads,
  onThreadsChange,
  accountId,
  visible = true, target, onAccount,
}: {
  threads: Array<Record<string, unknown>>;
  onThreadsChange: (threads: Array<Record<string, unknown>>) => void;
  accountId: string;
  visible?: boolean;
  target?: { status: string } | null;
  onAccount?: OpenAccount;
}) {
  const [filter, setFilter] = useState(target?.status || "all");
  const [confirmation, setConfirmation] = useState("");
  const [filteredPage, setFilteredPage] = useState<Array<Record<string, unknown>> | null>(null);
  useEffect(() => { if (target) setFilter(target.status); }, [target]);
  const currentThreads = useMemo(() => filter === "all" ? threads : (filteredPage || threads).filter(thread => thread.status === filter), [filter, filteredPage, threads]);
  const unread = currentThreads.reduce((total, thread) => total + asRecordArray(thread.messages).filter(message => message.senderRole !== "admin" && !message.readAt).length, 0);
  const messageContainer = useRef<HTMLDivElement>(null);
  const visibleRef = useRef(visible);
  useEffect(() => { visibleRef.current = visible; }, [visible]);
  const [replyByThread, setReplyByThread] = useState<Record<string, string>>({});
  const [statusByThread, setStatusByThread] = useState<Record<string, string>>({});
  const pendingReplyAttempt = useRef<{ key: string; id?: string } | null>(null);
  const [busyThreadId, setBusyThreadId] = useState("");
  const [archiving, setArchiving] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(threads.length === 100);
  const pageRef = useRef(0);
  const readAbortRef = useRef<AbortController | null>(null);
  const threadsRef = useRef(currentThreads);
  const onThreadsChangeRef = useRef(onThreadsChange);
  useEffect(() => { threadsRef.current = currentThreads; onThreadsChangeRef.current = onThreadsChange; }, [currentThreads, onThreadsChange]);
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      readAbortRef.current?.abort();
      readAbortRef.current = null;
      actionInFlightRef.current = false;
    };
  }, []);

  const refreshMessages = useCallback(async (more = false, background = false) => {
    if (!visibleRef.current || readAbortRef.current || actionInFlightRef.current || document.visibilityState !== "visible") return;
    const controller = new AbortController(); readAbortRef.current = controller;
    const page = more ? pageRef.current + 1 : 0;
    if (!background) setIsRefreshing(true);
    try {
      const data = await requestAdminJson("/api/admin/support?page=" + page + "&status=" + filter, { cache: "no-store", signal: controller.signal, fallbackMessage: "Unable to refresh messages." });
      if (!mountedRef.current || controller.signal.aborted) return;
      if (!Array.isArray(data.threads)) throw new Error("Messages could not be confirmed.");
      const fresh = data.threads as Array<Record<string, unknown>>;
      const ids = new Set(fresh.map(thread => String(thread.id)));
      const retained = more ? threadsRef.current : fresh.length < 100 ? [] : threadsRef.current.slice(100);
      const merged = more ? [...retained.filter(thread => !ids.has(String(thread.id))), ...fresh] : [...fresh, ...retained.filter(thread => !ids.has(String(thread.id)))];
      if (filter === "all") onThreadsChangeRef.current(merged);
      else setFilteredPage(merged);
      if (more || pageRef.current === 0) setHasMore(data.hasMore === true);
      if (more) pageRef.current = page;
      setRefreshError("");
    } catch (error) {
      if (mountedRef.current && !controller.signal.aborted) setRefreshError(error instanceof Error ? error.message : "Unable to refresh messages.");
    } finally {
      if (readAbortRef.current === controller) readAbortRef.current = null;
      if (mountedRef.current && !controller.signal.aborted) setIsRefreshing(false);
    }
  }, [filter]);

  useEffect(() => {
    pageRef.current = 0;
    setHasMore(false);
    setFilteredPage(null);
    setConfirmation("");
  }, [filter]);

  useEffect(() => {
    if (!visible) { setIsRefreshing(false); return; }
    const load = () => void refreshMessages(false, true);
    void refreshMessages();
    const interval = window.setInterval(load, 60_000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener(ADMIN_DATA_CHANGED, load);
    window.addEventListener("dancr:messages-read", load);
    return () => {
      window.removeEventListener("dancr:messages-read", load);
      window.clearInterval(interval); document.removeEventListener("visibilitychange", load); window.removeEventListener(ADMIN_DATA_CHANGED, load);
      readAbortRef.current?.abort(); readAbortRef.current = null;
    };
  }, [visible, refreshMessages]);

  function beginSupportAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    readAbortRef.current?.abort(); readAbortRef.current = null; setIsRefreshing(false);
    const requestId = actionSequenceRef.current + 1;
    actionSequenceRef.current = requestId;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { controller, requestId };
  }

  function isCurrentSupportAction(request: { controller: AbortController; requestId: number }) {
    return mountedRef.current && !request.controller.signal.aborted && request.requestId === actionSequenceRef.current;
  }

  function finishSupportAction(request: { controller: AbortController; requestId: number }) {
    if (actionAbortRef.current === request.controller) actionAbortRef.current = null;
    if (request.requestId === actionSequenceRef.current) actionInFlightRef.current = false;
    if (mountedRef.current && request.requestId === actionSequenceRef.current) setBusyThreadId("");
  }

  async function reply(threadId: string) {
    const message = (replyByThread[threadId] || "").trim();
    if (!message) {
      setStatusByThread((current) => ({ ...current, [threadId]: "Enter a reply first." }));
      return;
    }
    const request = beginSupportAction();
    if (!request) return;

    setBusyThreadId(threadId);
    setStatusByThread((current) => ({ ...current, [threadId]: "" }));
    try {
      const session = readAdminSession();
      const key = JSON.stringify([session?.account?.id || session?.accessToken, threadId, message]);
      if (pendingReplyAttempt.current?.key !== key) pendingReplyAttempt.current = { key, id: globalThis.crypto?.randomUUID?.() };
      const data = await requestAdminJson("/api/admin/support", {
        method: "POST",
        signal: request.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ threadId, message, requestId: pendingReplyAttempt.current?.id }),
        fallbackMessage: "Unable to send reply.",
      });
      if (!isCurrentSupportAction(request)) return;
      pendingReplyAttempt.current = null;
      setConfirmation("Reply sent. The conversation is now waiting for a response.");
      if (filter !== "all") {
        setFilteredPage(currentThreads.filter(thread => thread.id !== threadId).concat(data.thread.status === filter ? [data.thread] : []));
        pageRef.current = 0;
      }
      onThreadsChange([data.thread, ...threads.filter((thread) => String(thread.id) !== threadId)]);
      setReplyByThread((current) => ({ ...current, [threadId]: "" }));
      setStatusByThread((current) => ({ ...current, [threadId]: "Reply sent." }));
    } catch (error) {
      if (!isCurrentSupportAction(request)) return;
      setStatusByThread((current) => ({
        ...current,
        [threadId]: error instanceof Error ? error.message : "Unable to send reply. Check your connection and try again.",
      }));
    } finally {
      finishSupportAction(request);
    }
  }

  function messageTime(value: unknown) {
    const date = new Date(String(value || ""));
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString(undefined, {
      month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
      ...(date.getFullYear() !== new Date().getFullYear() ? { year: "numeric" as const } : {}),
    });
  }

  return (
    <div className="support-inbox-list" ref={messageContainer}>
      <SupportMessageReadTracker container={messageContainer} revision={currentThreads} active={visible} accountId={accountId} />
      <div className="admin-inbox-filter">
        <label className="admin-filter">Conversations
          <select value={filter} disabled={Boolean(busyThreadId) || archiving} onChange={event => setFilter(event.target.value)}>
            <option value="all">All conversations</option>
            <option value="open">Needs reply</option>
            <option value="answered">Waiting for response</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <strong className="admin-unread">{isRefreshing && !currentThreads.length ? "Checking…" : refreshError && !currentThreads.length ? "Unread unavailable" : unread + " unread" + (hasMore ? " loaded" : "")}</strong>
      </div>
      {confirmation && filter === "open" && <p role="status">{confirmation}</p>}
      <div className="support-inbox-toolbar">
        <RefreshButton label="Refresh messages" busy={isRefreshing} disabled={Boolean(busyThreadId) || archiving} onClick={() => void refreshMessages()} />
      <AdminInboxActions disabled={Boolean(busyThreadId) || archiving} items={currentThreads.map(thread => ({ kind: "support", id: String(thread.id), version: String(thread.lastMessageAt || ""), title: String(thread.subject || "Support message") }))}
        onStart={() => { actionInFlightRef.current = true; readAbortRef.current?.abort(); readAbortRef.current = null; setIsRefreshing(false); setArchiving(true); }}
        onSettled={() => { actionInFlightRef.current = false; setArchiving(false); void refreshMessages(); }}
        onComplete={archived => { const remaining = threadsRef.current.filter(thread => !archived.some(item => item.id === String(thread.id))); threadsRef.current = remaining; pageRef.current = 0; if (filter !== "all") setFilteredPage(remaining);
            onThreadsChangeRef.current(threads.filter(thread => !archived.some(item => item.id === String(thread.id)))); }} />
      </div>
      {refreshError ? <p role="alert">{refreshError} Your current messages and draft replies are kept.</p> : null}
      {!currentThreads.length ? <p className="empty">{isRefreshing ? "Checking messages…" : refreshError ? "Messages are unavailable." : "No conversations in this view."}</p> : null}
      {[...currentThreads].sort((a, b) => Number(b.status === "open") - Number(a.status === "open")).map((thread) => {
        const threadId = String(thread.id || "");
        const messages = asRecordArray(thread.messages);
        const userLabel = String(thread.userName || thread.userEmail || thread.userRole || "User");
        const accountRole = ({ venue: "Club", customer: "Guest", dancer: "Dancer" } as Record<string, string>)[String(thread.userRole)] || "Account";
        const subject = String(thread.subject || "Support message");
        const needsReply = thread.status === "open";
        return (
          <article className="support-inbox-thread" key={threadId} aria-label={`${userLabel}: ${subject}`}>
            <header className="support-thread-heading">
              <div><h3>{userLabel}</h3><p>{accountRole} · {subject}</p>
                {onAccount && <AdminAccountLink userId={String(thread.userId || "")} role={String(thread.userRole)} onOpen={onAccount} />}
              </div>
              <span className={needsReply ? "support-thread-status needs-reply" : "support-thread-status"}>{needsReply ? "Needs reply" : thread.status === "closed" ? "Closed" : "Waiting for response"}</span>
            </header>
            <div className="support-inbox-messages" role="log" aria-label={`Conversation with ${userLabel}`} aria-live="polite" aria-relevant="additions">
              {messages.map((message) => {
                const senderLabel = String(message.senderRole) === "admin" ? "MyDancr" : userLabel;
                return (
                <div data-support-message-id={String(message.senderRole) !== "admin" && !message.readAt ? String(message.id) : undefined} className={String(message.senderRole) === "admin" ? "support-inbox-message from-admin" : "support-inbox-message"} key={String(message.id)}>
                  <div className="support-message-meta"><strong>{senderLabel}</strong><span>{messageTime(message.createdAt)}</span></div>
                  <p>{String(message.body || "")}</p>
                </div>
                );
              })}
            </div>
            <form className="support-reply-composer" onSubmit={event => { event.preventDefault(); void reply(threadId); }}>
            <label className="support-reply-label">Your reply
            <textarea
              aria-label={`Reply to ${userLabel}`}
              rows={4}
              maxLength={4000}
              value={replyByThread[threadId] || ""}
              disabled={Boolean(busyThreadId) || archiving}
              onChange={(event) => setReplyByThread((current) => ({ ...current, [threadId]: event.target.value }))}
              placeholder="Type your reply here…"
            />
            </label>
            <div className="support-reply-actions">
              {statusByThread[threadId] ? <p role="status">{statusByThread[threadId]}</p> : null}
              <button type="submit" aria-busy={busyThreadId === threadId} disabled={Boolean(busyThreadId) || archiving}>{busyThreadId === threadId ? "Sending…" : "Send reply"}</button>
            </div>
            </form>
          </article>
        );
      })}
      {hasMore ? <button type="button" disabled={isRefreshing || Boolean(busyThreadId) || archiving} onClick={() => void refreshMessages(true)}>Load more messages</button> : null}
    </div>
  );
}
