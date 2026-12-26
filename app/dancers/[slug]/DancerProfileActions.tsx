"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import profileActionFeedback from "@/public/profile-action-feedback";
import { PublicReportReasonDialog, type PublicReportReason } from "@/app/components/PublicReportReasonDialog";
import { customerNotificationPreferencesHref, readBrowserAccessToken, readBrowserAuthSession } from "@/src/lib/dancr/browser-session";
import { customerWorkingNowAlertsEnabled } from "@/src/lib/dancr/customer-push";
import { currentDashboardAuthHeaders, persistResponseSession } from "@/app/dashboard/dashboard-session";

type ShiftAction = {
  id: string;
  label: string;
  isActive?: boolean;
};

type SavedState = {
  following: boolean;
  notificationsEnabled: boolean;
  goingShiftIds: string[];
};

type AccountAction = "follow";
type MediaFollowState = { following: boolean; disabled: boolean; busy?: boolean; status: string };

type DancerFollowState = {
  profileFollowButton: RefObject<HTMLButtonElement | null>;
  mediaFollowAction: RefObject<((button: HTMLButtonElement) => void) | null>;
  mediaFollowState: MediaFollowState;
  setMediaFollowState: (state: MediaFollowState) => void;
  followedBy: string;
  setFollowedBy: (userId: string) => void;
  followerCount: number | null;
  setFollowerCount: (count: number) => void;
  notificationCount: number | null;
  setNotificationCount: (count: number) => void;
  goingCount: number | null;
  setGoingCount: (count: number) => void;
};

const DancerFollowStateContext = createContext<DancerFollowState | null>(null);

export function DancerFollowStateProvider({
  initialFollowerCount,
  initialNotificationCount,
  initialGoingCount,
  metricsUnavailable = false,
  children,
}: PropsWithChildren<{
  initialFollowerCount: number;
  initialNotificationCount: number;
  initialGoingCount: number;
  metricsUnavailable?: boolean;
}>) {
  const [followedBy, setFollowedBy] = useState("");
  const profileFollowButton = useRef<HTMLButtonElement>(null);
  const mediaFollowAction = useRef<((button: HTMLButtonElement) => void) | null>(null);
  const [mediaFollowState, setMediaFollowState] = useState<MediaFollowState>({ following: false, disabled: true, status: "" });
  const [followerCount, setFollowerCount] = useState<number | null>(metricsUnavailable ? null : Math.max(0, initialFollowerCount));
  const [notificationCount, setNotificationCount] = useState<number | null>(
    metricsUnavailable ? null : Math.max(0, initialNotificationCount),
  );
  const [goingCount, setGoingCount] = useState<number | null>(metricsUnavailable ? null : Math.max(0, initialGoingCount));
  const setConfirmedFollowerCount = useCallback((count: number) => {
    setFollowerCount(Math.max(0, count));
  }, []);
  const setConfirmedGoingCount = useCallback((count: number) => {
    setGoingCount(Math.max(0, count));
  }, []);
  const setConfirmedNotificationCount = useCallback((count: number) => {
    setNotificationCount(Math.max(0, count));
  }, []);
  const value = useMemo(
    () => ({
      profileFollowButton,
      mediaFollowAction,
      mediaFollowState,
      setMediaFollowState,
      followedBy,
      setFollowedBy,
      followerCount,
      setFollowerCount: setConfirmedFollowerCount,
      notificationCount,
      setNotificationCount: setConfirmedNotificationCount,
      goingCount,
      setGoingCount: setConfirmedGoingCount,
    }),
    [
      mediaFollowState,
      followedBy,
      followerCount,
      setConfirmedFollowerCount,
      notificationCount,
      setConfirmedNotificationCount,
      goingCount,
      setConfirmedGoingCount,
    ],
  );

  return <DancerFollowStateContext.Provider value={value}>{children}</DancerFollowStateContext.Provider>;
}

export function DancerMediaFollowButton({ stageName }: { stageName: string }) {
  const { mediaFollowAction, mediaFollowState } = useDancerFollowState();
  const { following, disabled, busy, status } = mediaFollowState;
  const label = busy ? "Saving follow preference…" : `${following ? "Following" : "Follow"} ${stageName}`;
  return <>
    <button className="profile-media-control-follow" data-follow-control="icon" type="button" aria-label={label} title={label}
      aria-pressed={following} aria-busy={busy || undefined} disabled={disabled} onClick={(event) => mediaFollowAction.current?.(event.currentTarget)}>
      <DancerProfileActionPreviewIcon type={following ? "check" : "personPlus"} />
    </button>
    <span className="profile-media-control-follow-status" role="status">{status}</span>
  </>;
}

export function DancerFollowerCount() {
  const { followerCount } = useDancerFollowState();
  return <>{followerCount === null ? "—" : new Intl.NumberFormat("en-US").format(followerCount)}</>;
}

export function DancerFollowerMetric() {
  const { followerCount } = useDancerFollowState();
  return (
    <>
      <dd>{followerCount === null ? "—" : new Intl.NumberFormat("en-US").format(followerCount)}</dd>
      <dt>{followerCount === 1 ? "Follower" : "Followers"}</dt>
    </>
  );
}

export function DancerGoingCount() {
  const { goingCount } = useDancerFollowState();
  return <>{goingCount === null ? "—" : new Intl.NumberFormat("en-US").format(goingCount)}</>;
}

export function DancerWorkingAlertHint({ stageName, preview = false }: { stageName: string; preview?: boolean }) {
  const { followedBy, profileFollowButton, mediaFollowState } = useDancerFollowState();
  const [state, setState] = useState({ following: false, enabled: false, href: "" });
  useEffect(() => {
    if (preview) return;
    let currentRequest: AbortController | null = null;
    async function refresh() {
      currentRequest?.abort();
      const controller = new AbortController();
      currentRequest = controller;
      const session = readBrowserAuthSession();
      const userId = String(session?.account?.id || "");
      const following = Boolean(session?.accessToken && session.account?.role === "customer" && userId && followedBy === userId);
      const href = customerNotificationPreferencesHref(session);
      setState({ following, enabled: false, href });
      if (!following) return;
      try {
        const headers = currentDashboardAuthHeaders("customer");
        const response = await fetch("/api/customer/profile", {
          headers: headers || {}, cache: "no-store", signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok || !data.ok || controller.signal.aborted) return;
        const enabled = await customerWorkingNowAlertsEnabled(data.profile, userId);
        if (controller.signal.aborted || readBrowserAuthSession()?.account?.id !== userId) return;
        persistResponseSession(data, headers);
        setState({ following: true, enabled, href });
      } catch { /* Keep the settings link when delivery cannot be confirmed. */ }
    }
    void refresh();
    window.addEventListener("mydancr:push-changed", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      currentRequest?.abort();
      window.removeEventListener("mydancr:push-changed", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [followedBy, preview]);
  const prompt = "Follow for shift alerts";
  return (
    <span className="profile-empty-copy profile-working-alert" aria-live="polite">
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 7h18s-3 0-3-7Z" />
        <path d="M10 20a2 2 0 0 0 4 0" />
      </svg>
      <span data-shift-alert-following={state.following}>
        {state.following ? (
          state.enabled ? `You’ll be notified when ${stageName} is working.` : <Link href={state.href}>Enable notifications</Link>
        ) : preview ? prompt : (
          <button
            type="button"
            className="shift-alert-follow"
            aria-label={`${prompt} from ${stageName}`}
            aria-busy={mediaFollowState.busy || undefined}
            disabled={mediaFollowState.disabled || mediaFollowState.following}
            onClick={() => {
              const follow = profileFollowButton.current;
              if (follow?.getAttribute("aria-pressed") === "false") follow.click();
            }}
          >{prompt}</button>
        )}
      </span>
    </span>
  );
}

function DancerProfileActionPreviewIcon({
  type,
}: {
  type: "check" | "clock" | "personPlus" | "share" | "calendar";
}) {
  return (
    <span aria-hidden="true" className="profile-action-icon-frame" data-profile-action-icon={type}>
      <svg className={`profile-action-preview-icon profile-action-preview-icon-${type}`} viewBox="0 0 24 24">
        {type === "personPlus" ? <><circle cx="8.5" cy="7.5" r="3.5" /><path d="M3 20a5.5 5.5 0 0 1 11 0M18 8.5v6M15 11.5h6" /></> : null}
        {type === "check" ? <path d="m5 12 4 4L19 6" /> : null}
        {type === "clock" ? <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v5l3.2 2" /></> : null}
        {type === "calendar" ? <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 11h18" /></> : null}
        {type === "share" ? <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 10.7 6.8-4.4M8.6 13.3l6.8 4.4" /></> : null}
      </svg>
    </span>
  );
}

function ReportFlagIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M5 21V4" />
      <path d="M5 5h11l-1.8 3L16 11H5" />
    </svg>
  );
}

export function DancerProfileActionsPreview({ onShare }: { onShare?: () => void }) {
  return (
    <div className="live-actions profile-actions-compact is-no-live-shift dancer-profile-preview-actions" aria-label="Guest actions">
      <button className="profile-action-secondary profile-action-icon-control profile-action-preview-static" data-follow-control="text" disabled type="button">
        <span className="profile-action-main"><DancerProfileActionPreviewIcon type="personPlus" /><span>Follow</span></span>
      </button>
      <button aria-disabled="true" className="profile-action-secondary profile-action-going profile-action-icon-control profile-action-unavailable profile-action-preview-static" disabled type="button">
        <span className="profile-action-main"><DancerProfileActionPreviewIcon type="calendar" /><span>I’m Going</span></span>
      </button>
      <div className="profile-action-share-slot">
        <span className="profile-share">
          <button aria-label="Share" className="profile-action-preview-share profile-action-icon-control" disabled={!onShare} onClick={onShare} type="button">
            <span className="profile-action-main"><DancerProfileActionPreviewIcon type="share" /><span>Share</span></span>
          </button>
        </span>
      </div>
    </div>
  );
}

export function DancerNotificationCount() {
  const { notificationCount } = useDancerFollowState();
  return <>{notificationCount === null ? "—" : new Intl.NumberFormat("en-US").format(notificationCount)}</>;
}

export function DancerReportControl({
  dancerId,
  profileName,
  preview = false,
}: {
  dancerId: string;
  profileName: string;
  preview?: boolean;
}) {
  const [reportSaving, setReportSaving] = useState(false);
  const [reportSubmitted, setReportSubmitted] = useState(false);
  const [reportReceipt, setReportReceipt] = useState<{ id: string; createdAt: string } | null>(null);
  const [reportDialogOpen, setReportDialogOpen] = useState(false);
  const [reportError, setReportError] = useState("");
  const reportToggleRef = useRef<HTMLButtonElement | null>(null);
  const mountedRef = useRef(false);
  const reportAbortRef = useRef<AbortController | null>(null);
  const reportInFlightRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      reportAbortRef.current?.abort();
      reportInFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!reportDialogOpen) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !reportSaving) setReportDialogOpen(false);
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [reportDialogOpen, reportSaving]);

  function openReport() {
    if (preview || reportSaving || reportSubmitted) return;
    setReportError("");
    setReportDialogOpen(true);
  }

  async function submitReport(reason: PublicReportReason) {
    if (preview || reportInFlightRef.current || reportSubmitted) return;
    const controller = new AbortController();
    reportAbortRef.current?.abort();
    reportAbortRef.current = controller;
    reportInFlightRef.current = true;
    setReportSaving(true);
    setReportError("");
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      const accessToken = readBrowserAccessToken("customer");
      if (accessToken) headers.authorization = `Bearer ${accessToken}`;
      const response = await fetch("/api/reports", {
        method: "POST",
        headers,
        credentials: "same-origin",
        body: JSON.stringify({
          targetType: "dancer_profile",
          targetId: dancerId,
          targetLabel: profileName,
          ...reason,
          caseKind: "safety",
        }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!mountedRef.current || controller.signal.aborted) return;
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Unable to submit report.");
      }
      if (!data.report?.id) throw new Error("The report could not be confirmed.");
      setReportReceipt(data.report);
      setReportSubmitted(true);
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted) return;
      setReportError(
        error instanceof Error ? error.message : "Unable to submit report.",
      );
    } finally {
      if (reportAbortRef.current === controller) {
        reportAbortRef.current = null;
        reportInFlightRef.current = false;
        if (mountedRef.current) setReportSaving(false);
      }
    }
  }

  return (
    <>
      <button
        aria-label={reportSubmitted ? "Profile reported" : "Report profile"}
        aria-haspopup="dialog"
        className="profile-header-report-action"
        disabled={reportSaving || reportSubmitted}
        onClick={openReport}
        ref={reportToggleRef}
        title={reportSubmitted ? "Profile reported" : "Report profile"}
        type="button"
      >
        <ReportFlagIcon />
        <span>{reportSubmitted ? "Profile reported" : "Report profile"}</span>
      </button>
      {reportSubmitted ? (
        <span className="profile-report-confirmation" role="status">Report received for review. Case reference: {reportReceipt?.id}</span>
      ) : null}
      {reportDialogOpen && typeof document !== "undefined"
        ? createPortal(
            <PublicReportReasonDialog
              receipt={reportReceipt}
              error={reportError}
              onClose={() => setReportDialogOpen(false)}
              onReason={(reason) => void submitReport(reason)}
              saving={reportSaving}
              title="Report profile"
              titleId="profile-report-title"
            />,
            document.body,
          )
        : null}
    </>
  );
}

export function DancerProfileActionStatus() {
  const { mediaFollowState } = useDancerFollowState();
  return mediaFollowState.status ? <span className="profile-action-status" role="status">{mediaFollowState.status}</span> : null;
}

export function DancerProfileActions({
  dancerId,
  shifts,
  shareControl,
  children,
  hasClubDeal = false,
  preview = false,
  showSocialActions = true,
  showInlineStatus = true,
  goingEndpoint = "/api/customer/going",
  vipRequest = false,
}: {
  dancerId: string;
  shifts: ShiftAction[];
  shareControl?: ReactNode;
  children?: ReactNode;
  hasClubDeal?: boolean;
  preview?: boolean;
  showSocialActions?: boolean;
  showInlineStatus?: boolean;
  goingEndpoint?: string;
  vipRequest?: boolean;
}) {
  const {
    profileFollowButton,
    mediaFollowAction,
    setMediaFollowState,
    setFollowedBy,
    followerCount,
    setFollowerCount,
    setNotificationCount,
    goingCount,
    setGoingCount,
  } = useDancerFollowState();
  const [token, setToken] = useState("");
  const [saved, setSaved] = useState<SavedState>({
    following: false,
    notificationsEnabled: false,
    goingShiftIds: [],
  });
  const [savedLoaded, setSavedLoaded] = useState(false);
  const [followSaving, setFollowSaving] = useState(false);
  const [goingSaving, setGoingSaving] = useState(false);
  const [accountRequiredAction, setAccountRequiredAction] = useState<AccountAction | null>(null);
  const accountTrigger = useRef<HTMLButtonElement | null>(null);
  const accountClose = useRef<HTMLButtonElement | null>(null);
  const [status, setStatus] = useState("");
  const mountedRef = useRef(false);
  const followAbortRef = useRef<AbortController | null>(null);
  const followInFlightRef = useRef(false);
  const goingAbortRef = useRef<AbortController | null>(null);
  const goingInFlightRef = useRef(false);
  const actionShift = useMemo(
    () => shifts.find((shift) => shift.isActive) || shifts[0] || null,
    [shifts],
  );
  const actionShiftId = actionShift?.id || "";
  const hasLiveActions = Boolean(actionShift?.isActive);
  const hasScheduledActions = Boolean(actionShift);
  const isGoing = Boolean(actionShift && saved.goingShiftIds.includes(actionShift.id));

  // Both profile follow buttons use the existing account gate and save handler.
  useEffect(() => {
    mediaFollowAction.current = (button) => {
      accountTrigger.current = token ? null : button;
      if (!preview && requireCustomerAccount("follow")) void updateFollow(button);
    };
    return () => { mediaFollowAction.current = null; };
  });
  useEffect(() => {
    setMediaFollowState({ following: saved.following, disabled: preview || !savedLoaded || followSaving, busy: followSaving, status });
  }, [preview, followSaving, saved.following, savedLoaded, setMediaFollowState, status]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      profileActionFeedback.dismiss();
      followAbortRef.current?.abort();
      followInFlightRef.current = false;
      goingAbortRef.current?.abort();
      goingInFlightRef.current = false;
    };
  }, [actionShiftId, dancerId]);

  useEffect(() => {
    const controller = new AbortController();
    if (preview) { setSavedLoaded(true); return () => controller.abort(); }
    setSavedLoaded(false);
    setStatus("");
    const accessToken = readBrowserAccessToken("customer");
    setToken(accessToken);
    if (!accessToken || !showSocialActions) {
      if (!actionShiftId) {
        setSavedLoaded(true);
        return () => controller.abort();
      }
      fetch(`${goingEndpoint}?shiftId=${encodeURIComponent(actionShiftId)}`, {
        headers: accessToken ? { authorization: `Bearer ${accessToken}` } : undefined,
        cache: "no-store",
        credentials: "same-origin",
        signal: controller.signal,
      })
        .then((response) => response.json())
        .then((data) => {
          if (controller.signal.aborted) return;
          if (!data.ok) throw new Error(data.error || "Unable to load going status.");
          setSaved((current) => ({
            ...current,
            goingShiftIds: data.going === true ? [actionShiftId] : [],
          }));
          setGoingCount(readConfirmedGoingCount(data));
        })
        .catch(() => {
          if (!controller.signal.aborted) setStatus("Unable to load going status.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setSavedLoaded(true);
        });
      return () => controller.abort();
    }

    const savedRequestHeaders = currentDashboardAuthHeaders("customer") || {};
    const followedAccountId = String(readBrowserAuthSession()?.account?.id || "");
    fetch("/api/customer/saved", {
      headers: savedRequestHeaders,
      cache: "no-store",
      signal: controller.signal,
    })
      .then((response) => response.json())
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data.ok) throw new Error(data.error || "Unable to load saved profile actions.");
        persistResponseSession(data, savedRequestHeaders);
        const follows = data.saved?.follows || [];
        const goingSignals = data.saved?.goingSignals || [];
        const follow = follows.find((item: any) => item.dancerId === dancerId);

        if (readBrowserAuthSession()?.account?.id !== followedAccountId) return;
        setFollowedBy(follow ? followedAccountId : "");

        setSaved({
          following: Boolean(follow),
          notificationsEnabled: Boolean(follow?.notificationsEnabled),
          goingShiftIds: goingSignals.map((item: any) => item.shiftId).filter(Boolean),
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("Unable to load saved profile actions.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setSavedLoaded(true);
      });

    return () => controller.abort();
  }, [preview, actionShiftId, dancerId, goingEndpoint, showSocialActions, setGoingCount, setFollowedBy]);

  useEffect(() => {
    if (!accountRequiredAction) return;
    const trigger = accountTrigger.current;
    const restorePosition = profileActionFeedback.captureMediaPosition(trigger);
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setAccountRequiredAction(null);
    };
    document.body.style.overflow = "hidden";
    accountClose.current?.focus({ preventScroll: true });
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
      restorePosition?.();
      accountTrigger.current = null;
    };
  }, [accountRequiredAction]);

  function requireCustomerAccount(action: AccountAction) {
    if (token) return true;
    setAccountRequiredAction(action);
    return false;
  }

  async function updateFollow(actionButton?: HTMLButtonElement, restoreAlerts?: boolean) {
    if (!mountedRef.current || !savedLoaded || followInFlightRef.current) return;
    const controller = new AbortController();
    followAbortRef.current?.abort();
    followAbortRef.current = controller;
    followInFlightRef.current = true;
    const previousFollowing = saved.following;
    const previousNotificationsEnabled = saved.notificationsEnabled;
    const followedAccountId = String(readBrowserAuthSession()?.account?.id || "");
    const requestedFollowing = restoreAlerts !== undefined || !previousFollowing;
    profileActionFeedback.dismiss(`dancer-${dancerId}`);
    setFollowSaving(true);
    setSaved(current => ({ ...current, following: requestedFollowing, notificationsEnabled: requestedFollowing && (restoreAlerts ?? true) }));
    const confirmSelection = profileActionFeedback.selectionTap(actionButton, requestedFollowing);

    try {
      const data = await postAction("/api/customer/follows", {
        dancerId,
        following: requestedFollowing,
        notificationsEnabled: requestedFollowing && (restoreAlerts ?? true),
      }, "follow", controller.signal, actionButton);
      if (!mountedRef.current || controller.signal.aborted) return;
      if (typeof data.following !== "boolean") throw new Error("Could not confirm follow status.");
      const following = data.following;
      const savedNotificationsEnabled = following && data.notificationsEnabled === true;
      const confirmedFollowerCount = readConfirmedFollowerCount(data);
      const confirmedNotificationCount = readConfirmedNotificationCount(data);

      setSaved((current) => ({
        ...current,
        following,
        notificationsEnabled: savedNotificationsEnabled,
      }));
      setFollowerCount(confirmedFollowerCount);
      setNotificationCount(confirmedNotificationCount);
      if (readBrowserAuthSession()?.account?.id !== followedAccountId) return;
      setFollowedBy(following ? followedAccountId : "");
      if (following) confirmSelection?.(followerCount !== null && confirmedFollowerCount > followerCount ? "followers" : undefined);
      profileActionFeedback.show(actionButton, following ? "Following" : "Unfollowed", true, {
        key: `dancer-${dancerId}`,
        undo: previousFollowing && !following ? () => {
          if (!mountedRef.current || !followedAccountId || readBrowserAuthSession()?.account?.id !== followedAccountId) throw new Error();
          return updateFollow(actionButton, previousNotificationsEnabled);
        } : undefined,
      });
    } catch (error) {
      if (mountedRef.current && !controller.signal.aborted) {
        setSaved(current => ({ ...current, following: previousFollowing, notificationsEnabled: previousNotificationsEnabled }));
        setStatus(error instanceof Error ? error.message : "Unable to update follow status.");
      }
    } finally {
      if (followAbortRef.current === controller) {
        followAbortRef.current = null;
        followInFlightRef.current = false;
        if (mountedRef.current) setFollowSaving(false);
      }
    }
  }

  async function updateGoing(shiftId: string, actionButton?: HTMLButtonElement) {
    if (!mountedRef.current || !savedLoaded || goingInFlightRef.current) return;
    const controller = new AbortController();
    goingAbortRef.current?.abort();
    goingAbortRef.current = controller;
    goingInFlightRef.current = true;
    const going = !saved.goingShiftIds.includes(shiftId);
    profileActionFeedback.dismiss(`going-${dancerId}`);
    setGoingSaving(true);
    setSaved(current => ({ ...current, goingShiftIds: going
      ? Array.from(new Set([...current.goingShiftIds, shiftId]))
      : current.goingShiftIds.filter(id => id !== shiftId) }));
    const confirmSelection = profileActionFeedback.selectionTap(actionButton, going);
    try {
      const data = await postGoingAction(shiftId, going, controller.signal);
      if (!mountedRef.current || controller.signal.aborted) return;
      if (typeof data.going !== "boolean") throw new Error("Could not confirm going status.");
      setSaved((current) => ({
        ...current,
        goingShiftIds: data.going === true
          ? Array.from(new Set([...current.goingShiftIds, shiftId]))
          : current.goingShiftIds.filter((id) => id !== shiftId),
      }));
      const confirmedCount = readConfirmedGoingCount(data);
      setGoingCount(confirmedCount);
      if (data.going) confirmSelection?.(goingCount !== null && confirmedCount > goingCount ? "going" : undefined);
      profileActionFeedback.show(actionButton, data.going === true ? "I’m Going" : "Removed", false, { key: `going-${dancerId}` });
    } catch (error) {
      if (mountedRef.current && !controller.signal.aborted) {
        setSaved(current => ({ ...current, goingShiftIds: going
          ? current.goingShiftIds.filter(id => id !== shiftId)
          : Array.from(new Set([...current.goingShiftIds, shiftId])) }));
        setStatus(error instanceof Error ? error.message : "Unable to update going status.");
      }
    } finally {
      if (goingAbortRef.current === controller) {
        goingAbortRef.current = null;
        goingInFlightRef.current = false;
        if (mountedRef.current) setGoingSaving(false);
      }
    }
  }

  async function postGoingAction(shiftId: string, going: boolean, signal: AbortSignal) {
    setStatus("");
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    const response = await fetch(goingEndpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ shiftId, going }),
      credentials: "same-origin",
      signal,
    });
    const data = await response.json();
    if (!mountedRef.current || signal.aborted) throw new DOMException("Aborted", "AbortError");
    if (!response.ok || !data.ok) {
      const message = data.error || "Unable to update going status.";
      setStatus(message);
      throw new Error(message);
    }
    return data;
  }

  async function postAction(
    path: string,
    body: Record<string, unknown>,
    action: AccountAction,
    signal: AbortSignal,
    trigger?: HTMLButtonElement,
  ) {
    setStatus("");
    const requestHeaders = currentDashboardAuthHeaders("customer");
    const response = await fetch(path, {
      method: "POST",
      headers: { ...requestHeaders, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    const data = await response.json();
    if (!mountedRef.current || signal.aborted) throw new DOMException("Aborted", "AbortError");
    if (!response.ok || !data.ok) {
      if (response.status === 401) {
        accountTrigger.current = trigger || null;
        setToken("");
        setAccountRequiredAction(action);
      }
      const message = data.error || "Unable to update this profile.";
      setStatus(message);
      throw new Error(message);
    }
    persistResponseSession(data, requestHeaders);
    return data;
  }

  return (
    <>
      {showSocialActions ? <div className={`live-actions profile-actions-compact${hasLiveActions ? " has-live-shift" : hasScheduledActions ? " has-upcoming-shift" : " is-no-live-shift"}`} aria-label="Guest actions" aria-busy={followSaving || goingSaving}>
        <button
          ref={profileFollowButton}
          data-follow-control="text"
          aria-pressed={saved.following}
          aria-busy={followSaving || undefined}
          className={`profile-action-secondary profile-action-icon-control${saved.following ? " is-selected" : ""}`}
          type="button"
          onClick={(event) => {
            accountTrigger.current = token ? null : event.currentTarget;
            if (!preview && requireCustomerAccount("follow")) updateFollow(event.currentTarget);
          }}
          disabled={!savedLoaded || followSaving}
        >
          <span className="profile-action-main">
            <DancerProfileActionPreviewIcon type={saved.following ? "check" : "personPlus"} />
            <span>{saved.following ? "Following" : "Follow"}</span>
          </span>
        </button>
        {shareControl ? (
          <div className="profile-action-share-slot">{shareControl}</div>
        ) : (
          <button aria-label="Share" className="profile-action-secondary profile-action-unavailable profile-action-icon-control profile-share-action" disabled type="button">
            <span className="profile-action-main"><DancerProfileActionPreviewIcon type="share" /><span>Share</span></span>
          </button>
        )}
        {showInlineStatus && status ? <span className="profile-action-status" role="status">{status}</span> : null}
      </div> : null}
      <section
        aria-label="Tonight"
        className={`profile-tonight-card${vipRequest ? " is-vip-profile" : ""}${hasLiveActions ? " is-now" : " is-no-schedule"}${hasClubDeal ? " has-club-deal" : ""}`}
        data-profile-deal-state={hasClubDeal ? "available" : "none"}
        data-profile-shift-state={hasLiveActions ? "now" : "no-schedule"}
      >
        {children}
        {!vipRequest ? <div className="live-actions profile-actions-compact profile-venue-actions" aria-label="Plan your visit" aria-busy={goingSaving}>
          <button
            aria-disabled={!actionShift ? "true" : undefined}
            aria-label={actionShift ? (isGoing ? "Remove this shift from your plans" : "Add this shift to your plans") : "I’m Going unavailable until a shift is posted"}
            aria-pressed={actionShift ? isGoing : undefined}
            aria-busy={goingSaving || undefined}
            className={`${actionShift ? "profile-action-available" : "profile-action-secondary"} profile-action-going profile-action-icon-control${isGoing ? " is-going" : ""}${!actionShift ? " profile-action-unavailable" : ""}`}
            disabled={actionShift ? !savedLoaded || goingSaving : true}
            onClick={(event) => !preview && actionShift && updateGoing(actionShift.id, event.currentTarget)}
            type="button"
          >
            <span className="profile-action-main">
              <DancerProfileActionPreviewIcon type={isGoing ? "check" : "calendar"} />
              <span>{isGoing ? "Going" : "I’m Going"}</span>
            </span>
          </button>
        </div> : null}
        {showInlineStatus && !showSocialActions && status ? <span className="profile-action-status" role="status">{status}</span> : null}
      </section>
      {accountRequiredAction ? (
        <div
          className="profile-account-gate"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setAccountRequiredAction(null);
          }}
        >
          <section
            className="profile-account-gate-dialog guest-account-prompt"
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-account-gate-title"
            aria-describedby="profile-account-gate-message"
          >
            <button
              className="profile-account-gate-close guest-account-close"
              type="button"
              data-close-control="" aria-label="Close account prompt"
              ref={accountClose}
              onClick={() => setAccountRequiredAction(null)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
            <span className="guest-account-eyebrow">FREE GUEST ACCOUNT</span>
            <h2 id="profile-account-gate-title">Follow dancers</h2>
            <p className="guest-account-message" id="profile-account-gate-message">{accountActionMessage()}</p>
            <div className="guest-account-actions">
              <Link className="guest-account-primary" href="/account?role=customer&mode=signup">Create free account</Link>
              <Link className="guest-account-signin" href="/account?role=customer">Already have an account? <span>Sign in</span></Link>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}

function useDancerFollowState() {
  const context = useContext(DancerFollowStateContext);
  if (!context) {
    throw new Error("Dancer follow controls must be rendered inside DancerFollowStateProvider.");
  }
  return context;
}

function readConfirmedFollowerCount(data: { followerCount?: unknown }) {
  const count = Number(data.followerCount);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error("The follow was saved, but the follower count could not be confirmed.");
  }
  return count;
}

function readConfirmedGoingCount(data: { goingCount?: unknown }) {
  const count = Number(data.goingCount);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error("The going status was saved, but the count could not be confirmed.");
  }
  return count;
}

function readConfirmedNotificationCount(data: { notificationCount?: unknown }) {
  const count = Number(data.notificationCount);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(
      "The notification preference was saved, but its count could not be confirmed.",
    );
  }
  return count;
}

function accountActionMessage() {
  return "Create a free account to follow dancers and get updates.";
}
