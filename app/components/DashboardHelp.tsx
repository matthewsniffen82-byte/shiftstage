"use client";

import { dashboardBadge } from "./dashboard-ui";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { HELP_ROLE_LABELS, helpSupportRole, helpTopicsFor, matchHelpQuestion, type HelpContext, type HelpRole } from "../../src/lib/dancr/dashboard-help";
import { readSession } from "../dashboard/dashboard-session";
import DashboardHelpMessages from "./DashboardHelpMessages";
import { DASHBOARD_HELP_UPDATED, OPEN_DASHBOARD_HELP, openDashboardHelp, type HelpView } from "./dashboard-help-events";
import { lockHelpPageScroll } from "./dashboard-help-scroll";
import { useSupportUnreadCount } from "./dashboard-message-unread";
import styles from "./dashboard-help.module.css";
import { helpSection } from "../../src/lib/dancr/dashboard-help-context";
import { useDashboardHelpContext } from "./dashboard-help-scope";

type Entry = { who: "you" | "help"; text: string; href?: string; topics?: ReturnType<typeof helpTopicsFor> };

function isSupportHash(role: HelpRole, hash: string) {
  const prefix = helpSupportRole(role);
  return Boolean((prefix && [`#${prefix}-support`, `#${prefix}-support-section`].includes(hash)) || (role === "vip" && hash === "#vip-support") || ((role === "admin" || role === "support") && hash === "#admin-support"));
}

export function DashboardHelpShortcut({ panelId, conversationCount = 0, onCountChange }: { panelId?: string; conversationCount?: number; onCountChange?: (count: number) => void }) {
  const [count, setCount] = useState(conversationCount);
  useEffect(() => { setCount(conversationCount); }, [conversationCount]);
  useEffect(() => { onCountChange?.(count); }, [count, onCountChange]);
  useEffect(() => {
    const updated = (event: Event) => {
      const detail = (event as CustomEvent<{ accountId: string; count: number }>).detail;
      if (detail && detail.accountId === readSession()?.account?.id && Number.isInteger(detail.count) && detail.count >= 0) setCount(detail.count);
    };
    window.addEventListener(DASHBOARD_HELP_UPDATED, updated);
    return () => window.removeEventListener(DASHBOARD_HELP_UPDATED, updated);
  }, []);
  return <article className={`info-panel support-panel ${styles.compactShortcut}`} id={panelId} tabIndex={panelId ? -1 : undefined}>
    <div className={styles.shortcutCopy}><h2>Help &amp; Messages</h2>{count > 0 ? <small>{count} {count === 1 ? "conversation" : "conversations"}</small> : <p>Quick answers &amp; team messages.</p>}</div>
    <button type="button" className={styles.launcher} aria-haspopup="dialog" onClick={() => openDashboardHelp(readSession()?.account?.id || "")}>Open support</button>
  </article>;
}

// Internal club links also serve signed-out guests. Only signed-in staff get dashboard help here.
export function InternalDashboardHelp() {
  const [account, setAccount] = useState<{ id: string; role: "venue" | "admin" } | null>(null);
  useEffect(() => {
    const update = () => {
      const session = readSession();
      const current = session?.account;
      setAccount(session?.accessToken && current?.id && (current.role === "venue" || current.role === "admin") ? { id: current.id, role: current.role } : null);
    };
    update();
    window.addEventListener("storage", update); window.addEventListener("focus", update);
    return () => { window.removeEventListener("storage", update); window.removeEventListener("focus", update); };
  }, []);
  return account ? <DashboardHelp key={account.id} role={account.role === "admin" ? "admin" : "staff"} context="venue-internal" accountId={account.id} /> : null;
}

export function DancerStudioHelp() {
  const [accountId, setAccountId] = useState<string | null>(null);
  useEffect(() => {
    const update = () => {
      const session = readSession();
      setAccountId(session?.accessToken && session.account?.role === "dancer" ? session.account.id || null : null);
    };
    update();
    window.addEventListener("storage", update); window.addEventListener("focus", update);
    return () => { window.removeEventListener("storage", update); window.removeEventListener("focus", update); };
  }, []);
  return accountId ? <DashboardHelp key={accountId} role="dancer" context="dancer-videos" accountId={accountId} /> : null;
}

export default function DashboardHelp({ role, context: fallbackContext = "support-only", accountId, renderMessages, onOpenChange }: {
  role: HelpRole; context?: HelpContext; accountId?: string | null; renderMessages?: (active: boolean, close: () => void) => ReactNode; onOpenChange?: (opened: boolean) => void;
}) {
  const areaContext = useDashboardHelpContext(fallbackContext);
  const context = fallbackContext === "account-paused" || fallbackContext === "venue-approval" ? fallbackContext : areaContext;
  const [opened, setOpened] = useState(false);
  const [identity, setIdentity] = useState("");
  const [initialView, setInitialView] = useState<HelpView>("assistant");
  const [initialThreadId, setInitialThreadId] = useState("");
  const [openRevision, setOpenRevision] = useState(0);
  const launcher = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const unreadCount = useSupportUnreadCount(accountId, Boolean(helpSupportRole(role) || role === "admin" || role === "support"));
  useEffect(() => {
    onOpenChange?.(opened);
    return () => onOpenChange?.(false);
  }, [opened, onOpenChange]);
  useEffect(() => {
    const open = (view: HelpView, threadId = "") => {
      const session = readSession();
      const id = accountId || session?.account?.id;
      if (!id || !session?.accessToken || session.account?.id !== id || session.account.role !== (helpSupportRole(role) || "admin")) return;
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : launcher.current;
      setInitialThreadId(threadId);
      setIdentity(id); setInitialView(view); setOpenRevision(current => current + 1); setOpened(true);
    };
    const requested = (event: Event) => {
      const detail = (event as CustomEvent<{ accountId: string; view: HelpView; threadId?: string }>).detail;
      if (detail && detail.accountId === (accountId || readSession()?.account?.id)) open(detail.view === "assistant" ? "assistant" : "messages", detail.threadId);
    };
    const fromHash = () => {
      if (isSupportHash(role, window.location.hash)) open("messages");
    };
    fromHash();
    window.addEventListener(OPEN_DASHBOARD_HELP, requested); window.addEventListener("hashchange", fromHash);
    return () => { window.removeEventListener(OPEN_DASHBOARD_HELP, requested); window.removeEventListener("hashchange", fromHash); };
  }, [accountId, role]);
  useEffect(() => {
    if (!opened) return;
    const checkIdentity = () => {
      const session = readSession();
      if (!session?.accessToken || session.account?.id !== identity || session.account.role !== (helpSupportRole(role) || "admin")) setOpened(false);
    };
    window.addEventListener("storage", checkIdentity);
    window.addEventListener("focus", checkIdentity);
    return () => { window.removeEventListener("storage", checkIdentity); window.removeEventListener("focus", checkIdentity); };
  }, [opened, identity, role]);
  function close() {
    // A dismissed support link must not reopen the dialog when the dashboard reloads.
    if (isSupportHash(role, window.location.hash)) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    setOpened(false);
    (opener.current || launcher.current)?.focus({ preventScroll: true });
  }
  return <>
    <button ref={launcher} data-dancr-action="secondary" className={`${styles.launcher} ${styles.compactLauncher}`} type="button" aria-haspopup={role === "admin" && !renderMessages ? undefined : "dialog"}
      aria-label={unreadCount ? `Help & Messages, ${unreadCount} unread` : "Help & Messages"}
      onClick={() => {
        if (role === "admin" && !renderMessages) window.location.assign("/admin#admin-support");
        else openDashboardHelp(accountId || readSession()?.account?.id || "", unreadCount ? "messages" : "assistant");
      }}>
      <svg className={styles.messageIcon} viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H7l-5 3V11.5a9.5 9.5 0 0 1 19 0Z" /><path d="M7 10h10M7 14h6" /></svg>
      Help &amp; Messages {Boolean(unreadCount) && <span className={styles.unreadBadge} data-dashboard-help-unread="" aria-hidden="true">{dashboardBadge(unreadCount)}</span>}
    </button>
    {opened && createPortal(<HelpDialog key={`${role}:${identity}`} role={role} context={context} accountId={identity} initialView={initialView} initialThreadId={initialThreadId} openRevision={openRevision} renderMessages={renderMessages} onClose={close} />, document.body)}
  </>;
}

function HelpDialog({ role, context, accountId, initialView, initialThreadId, openRevision, renderMessages, onClose }: {
  role: HelpRole; context: HelpContext; accountId: string; initialView: HelpView; initialThreadId: string; openRevision: number; renderMessages?: (active: boolean, close: () => void) => ReactNode; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [question, setQuestion] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [mode, setMode] = useState<HelpView>(initialView);
  const [draft, setDraft] = useState<{ text: string; subject?: string }>({ text: "" });
  const [messagesOpened, setMessagesOpened] = useState(initialView === "messages");
  const [draftRevision, setDraftRevision] = useState(0);
  const [showTopics, setShowTopics] = useState(false);
  const topics = helpTopicsFor(role, context).filter(topic => topic.id !== "human" && topic.id !== "club-application-support");
  const topicList = useRef<HTMLDivElement>(null);
  const latestAnswer = useRef<HTMLDivElement>(null);
  const onboarding = role === "dancer" && context === "dancer-onboarding";
  const clubApproval = role === "venue" && context === "venue-approval";
  const section = helpSection(context);
  const area = section?.label || (onboarding ? "Dancer setup" : clubApproval ? "Club application" : `${HELP_ROLE_LABELS[role]} dashboard`);
  const subject = context === "support-only" || context === "dashboard" ? undefined
    : area.startsWith(HELP_ROLE_LABELS[role]) ? area : `${HELP_ROLE_LABELS[role]} · ${area}`;
  useEffect(() => {
    // Approval can change the visible workspace while help is open. Reset only
    // local Quick Help, preserving the support conversation and handoff draft.
    setEntries([]); setQuestion(""); setShowTopics(false);
  }, [context]);
  useEffect(() => {
    const unlock = lockHelpPageScroll();
    dialog.current?.showModal();
    return unlock;
  }, []);
  useEffect(() => { setMode(initialView); if (initialView === "messages") setMessagesOpened(true); }, [initialView, openRevision]);
  useEffect(() => {
    if (!log.current) return;
    const target = showTopics ? topicList.current : latestAnswer.current;
    if (entries.length && target && (showTopics || target.offsetHeight > log.current.clientHeight)) {
      // Keep the first instruction visible even when a long answer fills the panel.
      target.scrollIntoView({ block: "start" });
    } else {
      log.current.scrollTop = entries.length ? log.current.scrollHeight : 0;
    }
  }, [entries, showTopics]);

  function ask(text: string) {
    const trimmed = text.trim().slice(0, 600);
    if (!trimmed) return;
    const result = matchHelpQuestion(role, trimmed, context);
    const response: Entry = result.kind === "answer"
      ? { who: "help", text: result.topic.answer, href: result.topic.href }
      : result.kind === "suggestions"
        ? { who: "help", text: "Which of these did you mean?", topics: result.topics }
        : { who: "help", text: renderMessages ? "I couldn’t find an answer here. Try another question about this screen." : "I couldn’t find an answer here. You can send your question to the MyDancr team." };
    setEntries(current => [...current, { who: "you" as const, text: trimmed }, response].slice(-30));
    setQuestion(""); setShowTopics(false);
  }
  function choose(topic: typeof topics[number]) {
    setEntries(current => [...current, { who: "you" as const, text: topic.title }, { who: "help" as const, text: topic.answer, href: topic.href }].slice(-30));
    setShowTopics(false);
  }
  function editDraft(text: string) {
    // Keep the original section on the draft and on retries if approval changes mid-conversation.
    setDraft(current => ({ text, subject: current.text ? current.subject : subject }));
  }
  function handoff() {
    if (renderMessages) { setMessagesOpened(true); setMode("messages"); return; }
    // Keep the user's own question editable. Never send a help transcript automatically.
    if (!draft.text) editDraft(question.trim() || entries.findLast(entry => entry.who === "you")?.text || "");
    setDraftRevision(current => current + 1); setMessagesOpened(true); setMode("messages");
  }

  return <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }} onClose={onClose} data-global-navigation-swipe="ignore">
    <header className={styles.header}>
      <div><span className={styles.eyebrow}>{area}</span><h2 id={titleId}>Help &amp; Messages</h2></div>
      <button type="button" className={styles.close} data-close-control="" aria-label={mode === "messages" ? "Close messages" : "Close help"} onClick={onClose}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </header>
    <nav className={styles.tabs} aria-label="Help and messages sections">
      <button type="button" aria-pressed={mode === "assistant"} onClick={() => setMode("assistant")}>Quick Help</button>
      <button type="button" aria-pressed={mode === "messages"} onClick={() => { setMessagesOpened(true); setMode("messages"); }}>Messages</button>
    </nav>
    <section className={styles.assistantPane} hidden={mode !== "assistant"} aria-label="Quick Help">
      <div className={styles.log} ref={log} role="log" aria-label="Help conversation" aria-live="polite" aria-relevant="additions">
        {!entries.length && <h3 className={styles.intro}>How can we help?</h3>}
        {entries.map((entry, index) => <div ref={index === entries.length - 1 ? latestAnswer : undefined} className={`${styles.message} ${entry.who === "you" ? styles.mine : ""}`} key={index}>
          <strong>{entry.who === "you" ? "You" : "MyDancr help"}</strong><p>{entry.text}</p>
          {entry.href && <a href={entry.href} onClick={event => {
            onClose();
            // Reopen a collapsed disclosure even if the URL already points to it.
            if (event.currentTarget.hash && event.currentTarget.href === window.location.href) {
              window.dispatchEvent(new HashChangeEvent("hashchange"));
            }
          }}>Open this section →</a>}
          {entry.topics && <div className={styles.topics}>{entry.topics.map(topic => <button type="button" key={topic.id} onClick={() => choose(topic)}>{topic.title}</button>)}</div>}
        </div>)}
        {(!entries.length || showTopics) && topics.length > 0 && (
          <div className={styles.topics} ref={topicList} aria-label="Help topics">
            {(showTopics ? topics : topics.slice(0, 4)).map(topic => (
              <button type="button" key={topic.id} onClick={() => choose(topic)}>
                {topic.title}
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7.5 5 5 5-5 5" /></svg>
              </button>
            ))}
          </div>
        )}
        {!entries.length && !topics.length && <p className={styles.introHint}>{renderMessages ? "Open Messages to read and reply to conversations." : "For help with your account, send a message to the MyDancr team."}</p>}
        {(topics.length > 4 || (entries.length > 0 && topics.length > 0)) && (
          <button type="button" className={styles.browse} aria-expanded={showTopics} onClick={() => setShowTopics(value => !value)}>
            {showTopics ? "Hide topics" : "Browse topics"}
          </button>
        )}
      </div>
      <form className={styles.composer} onSubmit={event => { event.preventDefault(); ask(question); }}>
        <div className={styles.inputRow}>
          <input aria-label="Ask a question" value={question} onChange={event => setQuestion(event.target.value)} maxLength={600} placeholder="Ask a question…" autoComplete="off" />
          <button type="submit" data-dashboard-ask="" disabled={!question.trim()}>Ask</button>
        </div>
      </form>
      <footer className={styles.actions}>
        {!renderMessages && <span>Still need help?</span>}
        <button type="button" onClick={handoff}>{renderMessages ? "Open messages" : "Message our team"}</button>
      </footer>
    </section>
    <section className={styles.messagesPane} data-dashboard-messages="" hidden={mode !== "messages"} aria-label="Messages">
      {messagesOpened && (renderMessages
        ? <div className={styles.adminMessages}>{renderMessages(mode === "messages", onClose)}</div>
        : <DashboardHelpMessages initialThreadId={initialThreadId} subject={draft.text ? draft.subject : subject} role={role} accountId={accountId} draft={draft.text} onDraftChange={editDraft} draftRevision={draftRevision} active={mode === "messages"} />)}
    </section>
  </dialog>;
}
