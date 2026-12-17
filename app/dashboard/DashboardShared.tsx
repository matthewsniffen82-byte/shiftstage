"use client";

import { showDashboardMessage, confirmDashboardAction } from "../components/dashboard-dialog";
import { formatWeeklyVenueHours } from "@/src/lib/dancr/venue-weekly-hours";
import { createContext, useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode, type SyntheticEvent } from "react";
import Link from "next/link";
import { DashboardHelpShortcut } from "../components/DashboardHelp";
import { DashboardHelpArea } from "../components/dashboard-help-scope";
import { helpContextForSection, type HelpContext } from "../../src/lib/dancr/dashboard-help-context";
import NotificationIcon from "@/app/components/NotificationIcon";
import { pickupNotificationHref } from "@/src/lib/dancr/pickup-links";
import { dancerVisibilityAlertPath } from "@/src/lib/dancr/dancer-visibility-alert-link";
import { homeDiscoveryHref } from "@/src/lib/dancr/navigation";
import { isCurrentBrowserSession } from "@/src/lib/dancr/browser-session";
import { fictionalVenueTravelAddress } from "@/src/lib/dancr/venue-branding";
import { disableCustomerPush } from "@/src/lib/dancr/customer-push";
import { openDashboardHelp } from "../components/dashboard-help-events";
import { clearDashboardSession, readSession, requestAccountJson, requestDashboardJson, revokeDashboardSession } from "./dashboard-session";
import type { LoadState, DashboardRole, SavedDancerSummary, SavedVenueSummary, CustomerSavedState, CustomerGoingSignal, SavedShiftSummary, DancerProfileEditorSectionId, DancerProfileEditorSaveRequest } from "./dashboard-types";
export const PUBLIC_DISCOVERY_REFRESH_KEY = "mydancrPublicDiscoveryRefreshV1";


export function openDashboardSection(event: MouseEvent<HTMLAnchorElement>, id: string) {
  event.preventDefault();
  const section = document.getElementById(id);
  if (section instanceof HTMLDetailsElement) section.open = true;
  window.history.replaceState(null, "", `#${id}`);
  section?.scrollIntoView({ behavior: "smooth", block: "start" });
  section?.focus({ preventScroll: true });
}


export function AccountSummaryPanel({
  accountState,
  email,
  role,
}: {
  accountState: string;
  email: string;
  role: string;
}) {
  const statusLabel = accountState.replaceAll("_", " ");
  const roleLabel = role === "venue" ? "Club" : role ? `${role.charAt(0).toUpperCase()}${role.slice(1)}` : "Dancer";

  return (
    <article className="info-panel account-summary-panel">
      <div className="account-summary-heading">
        <h2>Account</h2>
        <span className={accountState === "active" ? "account-status-pill is-active" : "account-status-pill"}>
          {statusLabel}
        </span>
      </div>
      <dl className="account-summary-list">
        <div>
          <dt>Email</dt>
          <dd>{email}</dd>
        </div>
        <div>
          <dt>Role</dt>
          <dd>{roleLabel}</dd>
        </div>
      </dl>
    </article>
  );
}


export function NotificationPanel({
  saved,
  customerMode = false,
  vipMode = false,
  dancerMode = false,
  panelId,
  refreshKey = 0,
  preferencesHref,
  onVenueReview,
  onCountChange,
}: {
  saved?: LoadState["saved"];
  customerMode?: boolean;
  vipMode?: boolean;
  dancerMode?: boolean;
  panelId?: string;
  refreshKey?: number | string;
  preferencesHref?: string;
  onVenueReview?: (event: MouseEvent<HTMLAnchorElement>) => void;
  onCountChange?: (count: number) => void;
} = {}) {
  const [confirmedNotifications, setNotifications] = useState<Array<Record<string, unknown>>>([]);
  const [optimisticNotifications, setOptimisticNotifications] = useState<((items: Array<Record<string, unknown>>) => Array<Record<string, unknown>>) | null>(null);
  const notifications = optimisticNotifications ? optimisticNotifications(confirmedNotifications) : confirmedNotifications;
  const [totalUnread, setTotalUnread] = useState<number | undefined>();
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const loadedPages = useRef(1);
  const unreadCount = optimisticNotifications || totalUnread === undefined
    ? notifications.filter(item => !item.readAt).length : totalUnread;
  const notificationCount = customerMode || dancerMode ? unreadCount : notifications.length;
  useEffect(() => { onCountChange?.(notificationCount); }, [notificationCount, onCountChange]);
  const [visibleAlerts, setVisibleAlerts] = useState(customerMode ? 10 : 6);
  const [notificationLoadState, setNotificationLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [notificationLoadError, setNotificationLoadError] = useState("");
  const [linkedAlert, setLinkedAlert] = useState("");
  const [status, setStatus] = useState("");
  const mountedRef = useRef(false);
  const loadSequenceRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const actionSequenceRef = useRef(0);
  const actionInFlightRef = useRef(false);
  const loadQueuedRef = useRef(false);

  const loadNotifications = useCallback(async (background = false, older?: string) => {
    if (!mountedRef.current) return;
    if (actionInFlightRef.current) {
      loadQueuedRef.current = true;
      return;
    }
    loadQueuedRef.current = false;
    const requestId = ++loadSequenceRef.current;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    if (!background) setNotificationLoadState("loading");
    setNotificationLoadError("");
    try {
      const alert = (dancerMode || customerMode)
        ? new URLSearchParams(window.location.search).get("alert") || "" : "";
      const target = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(alert) ? alert : "";
      setLinkedAlert(target);
      const rows: Array<Record<string, unknown>> = [];
      let cursor = older || null;
      let count: number | undefined;
      // Rebuild the loaded window on refresh. New alerts can shift every boundary.
      for (let index = 0; index < (older ? 1 : loadedPages.current); index++) {
        const path: string = cursor ? "/api/notifications?cursor=" + encodeURIComponent(cursor)
          : target ? `/api/notifications?alert=${target}` : "/api/notifications";
        const data = await requestDashboardJson(path, {
          fallbackMessage: "Unable to load notifications.",
          signal: controller.signal,
        });
        if (!mountedRef.current || controller.signal.aborted || requestId !== loadSequenceRef.current) return;
        rows.push(...(data.notifications || []));
        if (!cursor) count = data.unreadCount;
        cursor = data.nextCursor || null;
        if (!cursor) break;
      }
      if (older) {
        loadedPages.current++;
        setVisibleAlerts(current => current + (customerMode ? 10 : 6));
      } else setTotalUnread(count);
      setNextCursor(cursor);
      setNotifications(current => [...new Map([...(older ? current : []), ...rows].map(row => [row.id, row])).values()]);
      setNotificationLoadState("ready");
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || requestId !== loadSequenceRef.current) return;
      setNotificationLoadState("error");
      setNotificationLoadError(error instanceof Error ? error.message : "Unable to load notifications.");
    } finally {
      if (requestId === loadSequenceRef.current && loadAbortRef.current === controller) loadAbortRef.current = null;
    }
  }, [customerMode, dancerMode]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSequenceRef.current += 1;
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      actionSequenceRef.current += 1;
      actionInFlightRef.current = false;
      loadQueuedRef.current = false;
    };
  }, []);

  useEffect(() => { void loadNotifications(); }, [loadNotifications, refreshKey]);

  useEffect(() => {
    if (!dancerMode && !customerMode) return;
    const refresh = () => {
      if (document.visibilityState === "visible" && !loadAbortRef.current) void loadNotifications(true);
    };
    const timer = window.setInterval(refresh, dancerMode ? 15_000 : 30_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [dancerMode, customerMode, loadNotifications]);

  function beginNotificationAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = ++actionSequenceRef.current;
    loadSequenceRef.current += 1;
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    loadQueuedRef.current = true;
    return requestId;
  }

  function isCurrentNotificationAction(requestId: number) {
    return mountedRef.current && requestId === actionSequenceRef.current;
  }

  function finishNotificationAction(requestId: number) {
    if (requestId !== actionSequenceRef.current) return;
    actionInFlightRef.current = false;
    if (mountedRef.current) setOptimisticNotifications(null);
    if (mountedRef.current && loadQueuedRef.current) void loadNotifications();
  }

  async function markAllRead() {
    const requestId = beginNotificationAction();
    if (requestId === null) return;
    const readAt = new Date().toISOString();
    setOptimisticNotifications(() => (items: Array<Record<string, unknown>>) => items.map(item => ({ ...item, readAt: item.readAt || readAt })));
    try {
      const data = await requestDashboardJson("/api/notifications", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ all: true }),
        fallbackMessage: "Unable to update notifications.",
      });
      if (!isCurrentNotificationAction(requestId)) return;
      setTotalUnread(0);
      setNotifications((current) => current.map((item) => ({ ...item, readAt: data.readAt })));
      setStatus(`${data.count || 0} marked read.`);
    } catch (error) {
      if (isCurrentNotificationAction(requestId)) setStatus(error instanceof Error ? error.message : "Unable to update notifications.");
    } finally {
      finishNotificationAction(requestId);
    }
  }

  async function markRead(notificationId: string) {
    const requestId = beginNotificationAction();
    if (requestId === null) return;
    const readAt = new Date().toISOString();
    setOptimisticNotifications(() => (items: Array<Record<string, unknown>>) => items.map(item => String(item.id) === notificationId ? { ...item, readAt: item.readAt || readAt } : item));
    try {
      const data = await requestDashboardJson("/api/notifications", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notificationId }),
        fallbackMessage: "Unable to update notification.",
      });
      if (!isCurrentNotificationAction(requestId)) return;
      setNotifications((current) =>
        current.map((item) => (String(item.id) === notificationId ? { ...item, readAt: data.notification.readAt } : item)),
      );
    } catch (error) {
      if (isCurrentNotificationAction(requestId)) setStatus(error instanceof Error ? error.message : "Unable to update notification.");
    } finally {
      finishNotificationAction(requestId);
    }
  }

  async function clearNotifications() {
    const requestId = beginNotificationAction();
    if (requestId === null) return;
    setOptimisticNotifications(() => () => []);
    try {
      const data = await requestDashboardJson("/api/notifications", {
        method: "DELETE",
        fallbackMessage: "Unable to clear notifications.",
      });
      if (!isCurrentNotificationAction(requestId)) return;
      loadedPages.current = 1;
      setTotalUnread(0);
      setNextCursor(null);
      setNotifications([]);
      setStatus(`${data.count || 0} notifications cleared.`);
    } catch (error) {
      if (isCurrentNotificationAction(requestId)) setStatus(error instanceof Error ? error.message : "Unable to clear notifications.");
    } finally {
      finishNotificationAction(requestId);
    }
  }


  const focusedVipAlert = useRef("");
  useEffect(() => {
    if (!vipMode || !linkedAlert || notificationLoadState !== "ready" || focusedVipAlert.current === linkedAlert
      || window.location.hash !== "#vip-updates") return;
    focusedVipAlert.current = linkedAlert;
    document.getElementById("vip-updates")?.focus();
  }, [vipMode, linkedAlert, notificationLoadState]);
  const unreadBadge = useRef<HTMLSpanElement>(null);
  const previousAlerts = useRef<Set<unknown> | null>(null);
  useEffect(() => {
    if (notificationLoadState !== "ready") return;
    const previous = previousAlerts.current;
    previousAlerts.current = new Set(confirmedNotifications.map(item => item.id));
    if (!previous || !confirmedNotifications.some(item => item.id && !item.readAt && !previous.has(item.id))) return;
    const badge = unreadBadge.current;
    if (!badge?.animate || document.hidden || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const effect = badge.animate([
      { scale: ".8" }, { scale: "1.16", offset: .45 }, { scale: "1" }
    ], { duration: 220, easing: "ease-out" });
    return () => effect.cancel();
  }, [confirmedNotifications, notificationLoadState]);

  return (
    <article className="info-panel notification-panel" id={panelId ?? (customerMode ? "customer-alerts" : dancerMode ? "dancer-notifications" : undefined)} tabIndex={customerMode || dancerMode ? -1 : undefined}>
      <div className="notification-title-row">
        <div>
          <h2>
            {vipMode ? <NotificationIcon notification={{ icon: "bell" }} /> : null}
            {customerMode ? "Alerts" : "Notifications"}
          </h2>
          {customerMode && !vipMode && <a className="notification-settings-button" href="#customer-notification-preferences" onClick={event => openDashboardSection(event, "customer-notification-preferences")}>Manage alerts</a>}
          {!customerMode && !dancerMode && (preferencesHref ? <a className="notification-settings-button" href={preferencesHref} onClick={event => openDashboardSection(event, preferencesHref.slice(1))}>Notification preferences</a> : <button type="button" data-push-settings>Notification settings</button>)}
        </div>
        {!dancerMode && unreadCount > 0 ? <div className="notification-toolbar">
          <span ref={unreadBadge} className="notification-unread-pill">{unreadCount} unread</span>
          <button className="notification-mark-read-button" type="button" onClick={markAllRead} disabled={!unreadCount}>
            Mark all read
          </button>
        </div> : null}
      </div>
      {dancerMode && notifications.length > 0 ? (
        <div className="notification-toolbar">
          <span ref={unreadBadge} className="notification-unread-pill">{unreadCount} unread</span>
          <button className="notification-mark-read-button" type="button" onClick={markAllRead} disabled={!unreadCount}>
            Mark all read
          </button>
          {notifications.length ? <button className="notification-clear-button" type="button" onClick={clearNotifications}>Clear all</button> : null}
        </div>
      ) : null}
      {linkedAlert && notificationLoadState === "ready" && !notifications.some(item => item.id === linkedAlert)
        ? <p role="status">This alert is no longer available for this account.</p> : null}
      <div className="notification-list">
        {notifications.slice(0, visibleAlerts).map((notification) => {
          const notificationId = String(notification.id);
          const payload = notification.payload && typeof notification.payload === "object" ? notification.payload as Record<string, unknown> : {};
          const vipDestination = payload.kind === "vip_dancer_working_now" ? `/vip?venueId=${encodeURIComponent(String(payload.venueId || ""))}#vip-plan` : (payload.kind === "vip_request" || payload.kind === "vip_nickname_changed") ? "/dashboard/venue#venue-vip" : payload.kind === "vip_request_status" ? "/vip" : "";
          const venueReview = payload.event === "venue_page_review";
          const visibilityAlert = dancerMode && payload.kind === "dancer_visibility_blocked";
          const mediaReview = dancerMode && (payload.kind === "dancer_media_rejected" || visibilityAlert);
          const mediaDestination = visibilityAlert ? dancerVisibilityAlertPath(payload) : mediaReview ? (/^\/dashboard\/dancer#dancer-(?:main-photo|photos-title|videos-title)$/.test(String(payload.emailPath)) ? String(payload.emailPath) : "/dashboard/dancer#dancer-photos-title") : "";
          const dancer = customerMode && payload.dancerId ? notificationDancer(String(payload.dancerId), saved) : null;
          const destination = mediaDestination || (venueReview ? "/dashboard/venue#venue-publication" : "") || vipDestination || pickupNotificationHref(notification.payload) || (customerMode ? customerNotificationHref(notification, saved, dancer, vipMode) : "");
          // Reload club-specific alerts so the destination initializes the correct workspace.
          const DestinationLink = visibilityAlert || destination === "#vip-support" || payload.kind === "vip_dancer_working_now" ? "a" : Link;
          const profile = dancer?.slug && destination === customerDancerHref(dancer) ? dancer : null;
          const dancerPortrait = dancer?.imageUrl;
          const clubLogo = customerMode && payload.venueId ? (saved?.venueFollows || []).find(item => item.venue?.id === payload.venueId)?.venue?.logoImageUrl : null;
          const portrait = dancerPortrait || clubLogo;
          if (payload.kind === "club_offer") return <article className={notification.readAt ? "notification-row read" : "notification-row"} key={notificationId}>
            <span className="notification-row-meta"><b>Club offer</b><time dateTime={String(notification.createdAt || "")}>{formatNotificationTimestamp(notification.createdAt)}</time></span>
            <strong>{String(notification.title || "Club offer")}</strong>
            <details onToggle={event => { if (event.currentTarget.open && !notification.readAt) void markRead(notificationId); }}>
              <summary style={{ minHeight: 44, alignContent: "center", cursor: "pointer" }}>View offer</summary>
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: "8px 0" }}>{String(notification.body || "")}</p>
              {destination && <Link href={destination}>View club →</Link>}
            </details>
          </article>;
          const content = (
            <>
              <span className="notification-row-meta">
                <b>{notificationId === linkedAlert ? "Selected · " : ""}{notificationCategory(notification)}</b>
                <time dateTime={String(notification.createdAt || "")}>{formatNotificationTimestamp(notification.createdAt)}</time>
              </span>
              <strong style={{ display: "flex", alignItems: "center", gap: 8 }}>{portrait ? <img className="customer-notification-image" data-club-logo={!dancerPortrait ? "" : undefined} src={portrait} alt="" loading="lazy" /> : <NotificationIcon notification={notification} />}<span>{String(notification.title || "Notification")}</span></strong>
              <span>{String(notification.body || "")}</span>
              {destination ? <em>{mediaReview ? "Update your media →" : venueReview ? "Review club page →" : "Open details →"}</em> : null}
            </>
          );
          return destination ? (
            <DestinationLink
              className={notification.readAt ? "notification-row read" : "notification-row"}
              href={destination}
              {...(profile ? { prefetch: false } : {})}
              data-profile-id={profile?.id} data-profile-name={profile?.stageName} data-profile-city={profile?.city}
              key={notificationId}
              onClick={event => {
                if (destination === "#vip-support" && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                  const accountId = readSession()?.account?.id;
                  if (accountId) {
                    event.preventDefault();
                    openDashboardHelp(accountId, "messages", typeof payload.threadId === "string" ? payload.threadId : undefined);
                  }
                }
                if (venueReview) onVenueReview?.(event);
                void markRead(notificationId);
              }}
            >
              {content}
            </DestinationLink>
          ) : (
            <button
              className={notification.readAt ? "notification-row read" : "notification-row"}
              key={notificationId}
              type="button"
              onClick={() => void markRead(notificationId)}
            >
              {content}
            </button>
          );
        })}
        {!notifications.length && notificationLoadState === "loading" ? <p className="dashboard-loading" role="status">Loading notifications…</p> : null}
        {!notifications.length && notificationLoadState === "ready" ? (
          <div className="customer-empty-state compact">
            {vipMode ? <p>You’re all caught up.</p> : customerMode && (saved?.follows?.length || saved?.venueFollows?.length) ? <p>You’re all caught up. Updates from the dancers and clubs you follow will appear here.</p> : (
              <>
                <strong>{customerMode ? "No alerts yet" : "No notifications yet"}</strong>
                <p>{customerMode ? "Follow dancers and clubs to see who’s working and discover new deals." : "Account and profile updates will appear here."}</p>
                {customerMode ? <Link href={homeDiscoveryHref("dancers")}>Browse dancers</Link> : null}
              </>
            )}
          </div>
        ) : null}
      </div>
      {(notifications.length > visibleAlerts || nextCursor) ? <button type="button" disabled={notificationLoadState === "loading"} onClick={() => {
        if (nextCursor && visibleAlerts >= notifications.length) void loadNotifications(false, nextCursor);
        else setVisibleAlerts(count => count + (customerMode ? 10 : 6));
      }}>{customerMode ? "Show more alerts" : "Show more notifications"}</button> : null}
      {notificationLoadError ? <div role="alert"><p>{notificationLoadError}</p><button type="button" onClick={() => void loadNotifications()}>Retry notifications</button></div> : null}
      {notifications.length && !dancerMode ? (
        <button className="notification-clear-button" type="button" onClick={clearNotifications}>
          Clear all
        </button>
      ) : null}
      {status ? <p role="status">{status}</p> : null}
    </article>
  );
}


export function SupportInboxPanel({
  initialThreads,
  panelId,
  onCountChange,
}: {
  initialThreads: Array<Record<string, unknown>>;
  panelId?: string;
  onCountChange?: (count: number) => void;
}) {
  return <DashboardHelpShortcut panelId={panelId} conversationCount={initialThreads.length} onCountChange={onCountChange} />;
}


export function AccountControlsPanel({
  accountRole,
  accountState,
  venueAccessRole,
  venueName,
  venueParticipation,
}: {
  accountRole?: DashboardRole;
  accountState: string;
  venueAccessRole?: string;
  venueName?: string;
  venueParticipation?: ReactNode;
}) {
  const [state, setState] = useState(accountState);
  const [status, setStatus] = useState("");
  const [isWorking, setIsWorking] = useState(false);
  const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);
  const isVenueAccount = accountRole === "venue";
  const isVenueOwner = isVenueAccount && venueAccessRole === "owner";
  const ownsVenueWorkspace = isVenueOwner;
  const isVenueTeamMember = isVenueAccount && (venueAccessRole === "manager" || venueAccessRole === "staff");
  const accountHeading = ownsVenueWorkspace ? "Club account & security" : "Account & security";
  const accountDescription = ownsVenueWorkspace
    ? "Pause or permanently close this club account."
    : isVenueTeamMember
      ? "Manage your personal club-team login."
      : "Manage access to your account.";

  useEffect(() => {
    setState(accountState);
  }, [accountState]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      actionAbortRef.current = null;
      actionInFlightRef.current = false;
    };
  }, []);

  function beginAccountAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = ++actionSequenceRef.current;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    setIsWorking(true);
    setStatus("");
    return { requestId, controller };
  }

  function isCurrentAccountAction(requestId: number, controller: AbortController) {
    return mountedRef.current && !controller.signal.aborted && requestId === actionSequenceRef.current;
  }

  function finishAccountAction(requestId: number) {
    if (requestId !== actionSequenceRef.current) return;
    actionAbortRef.current = null;
    actionInFlightRef.current = false;
    if (mountedRef.current) setIsWorking(false);
  }

  async function updateAccount(nextState: "active" | "disabled") {
    const action = beginAccountAction();
    if (!action) return;
    const { requestId, controller } = action;
    try {
      const data = await requestAccountJson({
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accountState: nextState }),
        fallbackMessage: "Unable to update account.",
        signal: controller.signal,
      });
      if (!isCurrentAccountAction(requestId, controller)) return;
      setState(data.account?.accountState || nextState);
      setStatus(nextState === "disabled"
        ? ownsVenueWorkspace ? "Club account disabled. The club is now private and team access is paused." : "Account disabled."
        : ownsVenueWorkspace ? "Club account reactivated." : "Account reactivated.");
      if (isVenueAccount) {
        // A fragment-only navigation leaves the previous account's tools mounted.
        window.history.replaceState(window.history.state, "", nextState === "disabled" ? "/dashboard/venue#venue-account" : "/dashboard/venue");
        window.location.reload();
      } else if (accountRole === "dancer") {
        // A fragment-only navigation leaves the previous account's tools mounted.
        window.history.replaceState(window.history.state, "", nextState === "disabled" ? "/dashboard/dancer#dancer-account" : "/dashboard/dancer");
        window.location.reload();
      }
    } catch (error) {
      if (isCurrentAccountAction(requestId, controller)) setStatus(error instanceof Error ? error.message : "Unable to update account.");
    } finally {
      finishAccountAction(requestId);
    }
  }

  async function deleteAccount() {
    if (deleteConfirmation !== "DELETE") {
      setStatus("Type DELETE exactly to confirm permanent deletion.");
      return;
    }
    const session = readSession();
    if (!session?.accessToken) {
      setStatus("Sign in required.");
      return;
    }

    const action = beginAccountAction();
    if (!action) return;
    const { requestId, controller } = action;
    let accountDeleted = false;
    try {
      await requestAccountJson({
        method: "DELETE",
        fallbackMessage: "Unable to delete account.",
        signal: controller.signal,
      });
      accountDeleted = true;
    } catch (error) {
      if (isCurrentAccountAction(requestId, controller) && isCurrentBrowserSession(session)) {
        const message = error instanceof Error ? error.message : "Unable to delete account.";
        await showDashboardMessage(`${message} Sign in again to check your account before retrying.`);
      }
    } finally {
      finishAccountAction(requestId);
      if (accountDeleted) {
        try {
          window.sessionStorage.setItem(PUBLIC_DISCOVERY_REFRESH_KEY, String(Date.now()));
        } catch {
          // A cache-busting foreground refresh still removes stale public results.
        }
      }
      // A confirmed deletion invalidates that whole account, including refreshed
      // credentials. A late failure must only clear the exact requesting session.
      if (isCurrentBrowserSession(session)
        || (accountDeleted && session.account?.id && readSession()?.account?.id === session.account.id)) {
        clearDashboardSession();
      }
      window.location.replace("/");
    }
  }

  async function signOut() {
    actionSequenceRef.current += 1;
    actionAbortRef.current?.abort();
    actionAbortRef.current = null;
    actionInFlightRef.current = false;
    const pushCleanup = disableCustomerPush();
    void revokeDashboardSession();
    await pushCleanup;
    window.location.href = "/";
  }

  return (
    <article className="info-panel account-controls-panel account-form-surface">
      <div className="account-controls-heading">
        <span className="account-security-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3 4.5 6v5.2c0 4.5 3.2 7.8 7.5 9.8 4.3-2 7.5-5.3 7.5-9.8V6L12 3Z" /><path d="m8.5 12 2.3 2.3 4.7-4.6" /></svg></span>
        {accountRole && <h2>{accountHeading}</h2>}
        <p>{accountDescription}</p>
      </div>
      <div className="account-actions">
        <div className="account-action-row">
          <span className="account-action-details">
            <span className="account-action-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M10 4H5v16h5m4-12 4 4-4 4m-5-4h11" /></svg></span>
            <span><strong>Sign out</strong><small>End your session on this device.</small></span>
          </span>
          <button className="account-action-button" type="button" onClick={signOut} disabled={isWorking}>Sign out</button>
        </div>
        {isVenueAccount ? <h3 className="venue-account-controls-heading">{ownsVenueWorkspace ? "Club access & closure" : "Account controls"}</h3> : null}
        <div className="account-action-row">
          <span className="account-action-details">
            <span className="account-action-icon is-pause" aria-hidden="true"><svg viewBox="0 0 24 24">{state === "disabled" ? <path d="m9 5 10 7-10 7V5Z" /> : <path d="M8 5v14M16 5v14" />}</svg></span>
            <span>
            <strong>{state === "disabled" ? ownsVenueWorkspace ? "Reactivate club account" : "Reactivate account" : ownsVenueWorkspace ? "Disable club account" : "Disable account"}</strong>
            <small>{state === "disabled"
              ? ownsVenueWorkspace ? "Restore the club and team access to the state they had before the pause." : "Restore access to your account."
              : ownsVenueWorkspace ? "Immediately make the club private and pause access for the entire club team without deleting saved data." : isVenueAccount ? "Pause your login without deleting the shared club." : "Pause access and keep your saved data."}</small>
            </span>
          </span>
          <button className="account-action-button" type="button" onClick={async () => { if (!isVenueAccount || state === "disabled" || await confirmDashboardAction(ownsVenueWorkspace ? "Disable this club account? The club will become private and team access will pause. Saved data is kept." : "Disable your team login? The shared club will stay intact.", "Disable account", true)) void updateAccount(state === "disabled" ? "active" : "disabled"); }} disabled={isWorking}>
            {state === "disabled" ? "Reactivate" : "Disable"}
          </button>
        </div>
        {venueParticipation}
        <div className="account-action-row account-danger-row">
          <span className="account-action-details">
            <span className="account-action-icon is-delete" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7" /></svg></span>
            <span>
            <strong>{ownsVenueWorkspace ? "Delete club account" : isVenueTeamMember ? "Delete my team account" : "Delete account"}</strong>
            <small>{ownsVenueWorkspace
              ? `Permanently remove this login and archive ${venueName || "the club"}. MyDancr retains records required for accounting, security, and legal compliance.`
              : isVenueTeamMember ? "Permanently remove your login and team membership without deleting the shared club."
              : isVenueAccount ? "Permanently remove this login. If you own a club, it will be archived and team access will end." : "Permanently delete this account."}</small>
            </span>
          </span>
          <button
            className="account-action-button danger-button"
            type="button"
            onClick={() => {
              setDeleteConfirmationOpen(true);
              setDeleteConfirmation("");
              setStatus("");
            }}
            disabled={isWorking}
          >Delete</button>
        </div>
        {deleteConfirmationOpen ? (
          <div className="account-delete-confirmation">
            <label htmlFor="account-delete-confirmation">
              Type <strong>DELETE</strong> to confirm. This cannot be undone and you will be signed out immediately.
            </label>
            <input
              autoCapitalize="characters"
              autoComplete="off"
              id="account-delete-confirmation"
              onChange={(event) => setDeleteConfirmation(event.target.value)}
              spellCheck={false}
              value={deleteConfirmation}
            />
            <div>
              <button data-dancr-action="tertiary"
                className="account-action-button"
                type="button"
                onClick={() => {
                  setDeleteConfirmationOpen(false);
                  setDeleteConfirmation("");
                  setStatus("");
                }}
                disabled={isWorking}
              >Cancel</button>
              <button
                className="account-action-button danger-button"
                type="button"
                onClick={deleteAccount}
                disabled={isWorking || deleteConfirmation !== "DELETE"}
              >{isWorking ? "Deleting…" : "Permanently delete"}</button>
            </div>
          </div>
        ) : null}
        {status ? <p role="status" aria-live="polite">{status}</p> : null}
      </div>
    </article>
  );
}


export function customerDancerHref(dancer: SavedDancerSummary) {
  const city = String(dancer.city || "Las Vegas");
  const slug = String(dancer.slug || "");
  return `/?city=${encodeURIComponent(city)}&profile=${encodeURIComponent(slug)}`;
}


export function customerVenueHref(venue: SavedVenueSummary) {
  const city = String(venue.city || "Las Vegas");
  const slug = String(venue.slug || "");
  return `/?city=${encodeURIComponent(city)}&venue=${encodeURIComponent(slug)}`;
}


export function customerDirectionsHref(venue: SavedVenueSummary) {
  const fictionalAddress = fictionalVenueTravelAddress(venue);
  const { latitude, longitude } = venue;
  const query = fictionalAddress || (Number.isFinite(latitude) && Number.isFinite(longitude)
    ? `${latitude},${longitude}`
    : [venue.name, venue.address, venue.city, venue.state].filter(Boolean).join(", "));
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}


export function customerInitials(value: string) {
  return value
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "M";
}


function notificationDancer(dancerId: string, saved?: LoadState["saved"]) {
  return saved?.follows?.find(item => item.dancer?.id === dancerId)?.dancer
    || saved?.favorites?.find(item => item.dancer?.id === dancerId)?.dancer
    || saved?.goingSignals?.find(item => item.shift?.dancer?.id === dancerId)?.shift?.dancer;
}

function customerNotificationHref(notification: Record<string, unknown>, saved?: LoadState["saved"], dancer?: SavedDancerSummary | null, vipMode = false) {
  const payload = notification.payload && typeof notification.payload === "object" && !Array.isArray(notification.payload)
    ? notification.payload as Record<string, unknown>
    : {};
  const pickupHref = pickupNotificationHref(payload);
  if (pickupHref) return pickupHref;
  if (payload.threadId || notification.type === "support_message") return vipMode ? "#vip-support" : "/dashboard/customer#customer-support";

  if (dancer?.slug) return customerDancerHref(dancer);

  const venueId = String(payload.venueId || "");
  if (venueId) {
    const venue = [
      ...(saved?.venueFollows || []).map((item) => item.venue),
      ...(saved?.goingSignals || []).map((item) => item.shift?.venue),
    ].find((item) => String(item?.id || "") === venueId);
    if (venue?.slug) return customerVenueHref(venue);
  }
  return "";
}


function notificationCategory(notification: Record<string, unknown>) {
  const type = String(notification.type || "");
  const payload = notification.payload && typeof notification.payload === "object" && !Array.isArray(notification.payload)
    ? notification.payload as Record<string, unknown>
    : {};
  if (payload.kind === "followed_club_deal_published") return "Club Deal";
  if (payload.kind === "dancer_table_request") return "Table request";
  if (payload.kind === "vip_request" || payload.kind === "vip_request_status" || payload.kind === "vip_nickname_changed" || payload.kind === "vip_dancer_request") return "VIP";
  if (payload.kind === "followed_club_roster_addition") return "Club";
  if (type.includes("shift")) return "Schedule";
  if (type.includes("support")) return "Support";
  if (type.includes("venue") || type.includes("club")) return "Club";
  if (type.includes("deal")) return "Club Deal";
  if (type.includes("engagement")) return "Engagement";
  return "MyDancr";
}


function formatNotificationTimestamp(value: unknown) {
  const date = new Date(String(value || ""));
  if (Number.isNaN(date.getTime())) return "Recent";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}


export function DashboardSection({
  helpContext,
  accordionGroup,
  badge,
  badgeLabel,
  children,
  count,
  description,
  emphasis = "standard",
  eyebrow,
  hidden = false,
  id,
  icon,
  onOpenChange,
  title,
  toggleAffordance = "chevron",
}: {
  helpContext?: HelpContext;
  accordionGroup?: string;
  badge?: string;
  badgeLabel?: string;
  children: ReactNode;
  count?: number;
  description: string;
  emphasis?: "standard" | "summary" | "primary" | "secondary" | "utility" | "account";
  eyebrow?: string;
  hidden?: boolean;
  id: string;
  icon?: ReactNode;
  onOpenChange?: (open: boolean) => void;
  title: string;
  toggleAffordance?: "add" | "chevron";
}) {
  const [helpOpened, setHelpOpened] = useState(false);
  const displayedBadge = count === undefined ? badge : count > 0 ? String(count) : undefined;
  const accountRow = emphasis === "account";
  return (
    <details name={accordionGroup} className={accountRow ? "dashboard-account-controls" : `dashboard-section venue-dashboard-section dashboard-section-${emphasis}`} data-section-icon={icon ? true : undefined} hidden={hidden} id={id} tabIndex={-1}
      onToggle={event => {
        if (event.target !== event.currentTarget) return;
        setHelpOpened(event.currentTarget.open);
        onOpenChange?.(event.currentTarget.open);
        alignOpenedDashboardSection(event);
      }}>
      {accountRow ? <summary>{title}</summary> : <summary>
        {icon ? <span className="dancer-dashboard-section-icon" aria-hidden="true">{icon}</span> : null}
        <span className="venue-dashboard-section-copy">
          {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
          <strong>{title}</strong>
          <span>{description}</span>
        </span>
        {displayedBadge ? <span className="venue-dashboard-section-badge" aria-label={badgeLabel} title={badgeLabel}>{displayedBadge}</span> : null}
        <span className={`venue-dashboard-section-toggle is-${toggleAffordance}`} aria-hidden="true">
          {toggleAffordance === "chevron" ? (
            <svg viewBox="0 0 24 24">
              <path d="m7 9 5 5 5-5" />
            </svg>
          ) : "+"}
        </span>
      </summary>}
      <div className="venue-dashboard-section-body">
        {accountRow ? <span>{description}</span> : null}
        <DashboardHelpArea context={helpContext || helpContextForSection(id)} active={helpOpened && !hidden}>{children}</DashboardHelpArea>
      </div>
    </details>
  );
}


function alignOpenedDashboardSection(event: SyntheticEvent<HTMLDetailsElement>) {
  if (event.target !== event.currentTarget || !event.currentTarget.open) return;
  const section = event.currentTarget;
  window.requestAnimationFrame(() => {
    // Keep a deep-linked panel in view when its collapsed parent opens.
    const focused = document.activeElement;
    if (focused && focused !== section && focused !== section.querySelector(":scope > summary") && section.contains(focused)) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    section.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  });
}


export function DashboardLoadingState({ role }: { role: DashboardRole }) {
  return (
    <section className="venue-dashboard-loading" role="status" aria-label={`Loading ${role} dashboard`}>
      <span className="venue-dashboard-loading-spinner" aria-hidden="true" />
      <p>Opening your dashboard…</p>
    </section>
  );
}



export const DANCER_PROFILE_EDITOR_SAVE_EVENT = "mydancr:dancer-profile-editor-save";


export const DANCER_PROFILE_EDITOR_SECTION_LABELS: Record<DancerProfileEditorSectionId, string> = {
  identity: "Stage name & city",
  stageName: "Stage name",
  city: "City",
  avatar: "Upload avatar",
  photos: "Add photos",
  videos: "Add videos",
};


export async function saveDancerProfileEditor() {
  const detail: DancerProfileEditorSaveRequest = { tasks: [] };
  window.dispatchEvent(new CustomEvent<DancerProfileEditorSaveRequest>(DANCER_PROFILE_EDITOR_SAVE_EVENT, { detail }));
  // Compact editors persist when their own Save/Done action completes and then
  // unmount. No registered task therefore means there is nothing left to save,
  // not that the profile save failed.
  if (!detail.tasks.length) return true;
  for (const task of detail.tasks) {
    if (!await task()) return false;
  }
  return true;
}


export const AvatarUploadBusyContext = createContext<(busy: boolean) => void>(() => {});


export function persistedDancerStageName(profile?: LoadState["profile"]) {
  const identitySavedAt = String(profile?.identity_saved_at || profile?.identitySavedAt || "").trim();
  if (!identitySavedAt) return "";
  return String(profile?.stage_name || profile?.stageName || "").trim();
}


export async function downloadDashboardBlob(file: Blob, filename: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}


export function formatFinanceDate(value: unknown) {
  if (!value) return "Not set";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "Not set";
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}


export function formatCents(value: number) {
  return `$${(value / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}


export const DANCER_PHOTOS_KEEP_OPEN_EVENT = "mydancr:dancer-photos-keep-open";


export function InfoPanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <article className="info-panel">
      <h2>{title}</h2>
      <div>{children}</div>
    </article>
  );
}


export function Metric({ label, value, href, onClick }: {
  label: string;
  value: string;
  href?: string;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const content = (
    <>
      <span>{label}</span>
      <strong>{value}</strong>
    </>
  );
  return href
    ? <a className="metric metric-link" href={href} onClick={onClick}>{content}</a>
    : <div className="metric">{content}</div>;
}


export function formatVenueReviewHours(opensAt: unknown, closesAt: unknown, openDays?: unknown, weeklyHours?: unknown) {
  if (weeklyHours) return formatWeeklyVenueHours(weeklyHours) || "Hours unavailable";
  const formatTime = (value: unknown) => {
    const match = String(value || "").match(/^(\d{1,2}):(\d{2})/);
    if (!match) return "";
    const hour = Number(match[1]);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return "";
    if (Number(match[2]) > 59) return "";
    const suffix = hour >= 12 ? "PM" : "AM";
    const displayHour = hour % 12 || 12;
    return `${displayHour}:${match[2]} ${suffix}`;
  };
  const opens = formatTime(opensAt);
  const closes = formatTime(closesAt);
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const days = Array.isArray(openDays) && openDays.length < 7
    ? `${[1, 2, 3, 4, 5, 6, 0].filter(day => openDays.includes(day)).map(day => names[day]).join(", ")} · ` : "";
  if (opens && opens === closes) return `${days}24 hours`;
  return opens && closes ? `${days}${opens} – ${closes}` : "";
}


export function formatDashboardDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "date unavailable";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}


export function dashboardName(profile: Record<string, unknown> | null | undefined, role: DashboardRole) {
  if (!profile) return "";
  if (role === "dancer") return persistedDancerStageName(profile);
  return "";
}


function formatDate(value: unknown) {
  if (typeof value !== "string" || !value) return "recently";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}
