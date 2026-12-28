"use client";
import { useNotificationEmailArrival } from "./useNotificationEmailArrival";
import AccountTermsNotice from "../components/AccountTermsNotice";
import { DANCER_PROFILE_VIDEOS_CHANGED_EVENT } from "./dancer-profile-media-sync";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import DashboardHelp from "../components/DashboardHelp";
import RefreshButton from "../components/RefreshButton";
import { DashboardHelpProvider } from "../components/dashboard-help-scope";
import { DashboardCloseButton } from "@/app/components/DashboardCloseButton";
import EmailNotificationGuidance from "@/app/components/EmailNotificationGuidance";
import { PasswordField } from "@/app/components/PasswordField";
import DancerAgreementLink from "@/app/components/DancerAgreementLink";
import { homeDiscoveryHref } from "@/src/lib/dancr/navigation";
import { captureBrowserAuthSessionGuard } from "@/src/lib/dancr/browser-session";
import { effectiveDancerProfileStatus } from "@/src/lib/dancr/profile-approval";
import { DancerDashboardAvatar } from "./DancerDashboardIdentity";
import { dancerAvatarPreview } from "./dancer-avatar-preview";
import { CustomerDashboardAvatar } from "./CustomerDashboardIdentity";
import { VenueDashboardIcon } from "./VenueDashboardIdentity";
import { isAffiliatedDancerWorkingNow } from "@/src/lib/dancr/venue-roster";
import { notifyVenueOperationsChanged } from "@/src/lib/dancr/venue-operations";
import CustomerAccountPanel from "./CustomerAccountPanel";
import { loadCustomerDashboard } from "./customer-dashboard-loader";
import { loadDancerDashboard } from "./dancer-dashboard-loader";
import { DEVICE_SAVED_DEALS_KEY, DEVICE_SAVED_DEALS_CHANGED_EVENT, mergeCustomerSavedClubDeals, readDeviceSavedClubDeals, type DeviceSavedClubDeal } from "@/src/lib/dancr/customer-device-deals";
import { DASHBOARD_SESSION_KEY as SESSION_KEY, DashboardDataRequestError, dashboardLoadErrorMessage, persistDashboardSession, readSession, redirectVipFromGuestDashboard, requestAccountJson, requestDashboardJson, requestOptionalDashboardJson, requestVenueDashboardJson, storedSessionAccount, storedSessionIsFresh, type DashboardSessionAccount } from "./dashboard-session";
import type { CustomerView } from "./customer-dashboard-view";
import type { DashboardRole, CustomerDashboardSection, LoadState, CustomerSavedState } from "./dashboard-types";
import { dashboardName, SupportInboxPanel, DashboardLoadingState, InfoPanel, DashboardSection, NotificationPanel, AccountControlsPanel, AccountSummaryPanel } from "./DashboardShared";
import { DashboardStyles } from "./DashboardStyles";

import dynamic from "next/dynamic";
const VenueAdminUtilities = dynamic(() => import("./VenueAdminUtilities"));
const CustomerEmailPreferencesPanel = dynamic(() => import("./CustomerEmailPreferencesPanel"));
const CustomerClubPrivacyPanel = dynamic(() => import("./CustomerClubPrivacyPanel"));
const DancerNotificationSettings = dynamic(() => import("./DancerNotificationSettings"));
const VenueApprovalPanel = dynamic(() => import("./VenueApprovalPanel"));
const CustomerPanel = dynamic(() => import("./CustomerDashboardPanels").then(module => module.CustomerPanel));
const CustomerPreferencesPanel = dynamic(() => import("./CustomerDashboardPanels").then(module => module.CustomerPreferencesPanel));
const VenuePanel = dynamic(() => import("./VenueDashboardPanels").then(module => module.VenuePanel));

const DancerPanel = dynamic(() => import("./DancerDashboardPanels").then(module => module.DancerPanel));


function warmDashboardRoleTools(role: DashboardRole) {
  const tools = role === "dancer"
    ? [import("./DancerNfcPanel"), import("./DancerShiftManager")]
    : role === "venue"
      ? [import("./VenueDashboardPanels")]
      : [];
  // Warming must never block authentication or private data loading. React's
  // dynamic component still owns rendering and normal chunk error handling.
  void Promise.allSettled(tools);
}


export default function DashboardClient({
  role,
  initialSection,
}: {
  role: DashboardRole;
  initialSection?: CustomerDashboardSection;
}) {
  const [state, setState] = useState<LoadState>({});
  const [isLoading, setIsLoading] = useState(true);
  const [customerSavedLoading, setCustomerSavedLoading] = useState(true);
  const savedChanges = useRef(0);
  const [deviceSavedDeals, setDeviceSavedDeals] = useState<DeviceSavedClubDeal[]>([]);
  const [loadAttempt, setLoadAttempt] = useState({ revision: 0, refresh: false });
  const [analyticsPeriod, setAnalyticsPeriod] = useState<"tonight" | "7d" | "30d" | "all">("30d");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [venueRefreshStatus, setVenueRefreshStatus] = useState("");
  const [customerAlertCount, setCustomerAlertCount] = useState(0);
  const [dancerUnread, setDancerUnread] = useState(0);
  const [dancerWorkingNow, setDancerWorkingNow] = useState(false);
  const venueRefreshAbortRef = useRef<AbortController | null>(null);
  const venueRefreshRequestRef = useRef(0);
  const initialSectionTargetRef = useRef("");
  const [customerView, setCustomerView] = useState<CustomerView>("night");
  const supportReady = state.supportThreads !== undefined;
  useNotificationEmailArrival(!isLoading && !state.error && !state.accountError && !state.signInRequired &&
    (role !== "venue" || state.venueAccess) ? state.account?.id : undefined);

  useEffect(() => {
    if (role !== "customer") return;
    const refreshDeviceDeals = () => {
      try {
        setDeviceSavedDeals(readDeviceSavedClubDeals(window.localStorage));
      } catch {
        // Account saves remain available when the browser blocks device storage.
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key?.startsWith(`${DEVICE_SAVED_DEALS_KEY}:`) || event.key === SESSION_KEY || event.key === null) refreshDeviceDeals();
    };
    refreshDeviceDeals();
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", refreshDeviceDeals);
    window.addEventListener("focus", refreshDeviceDeals);
    window.addEventListener(DEVICE_SAVED_DEALS_CHANGED_EVENT, refreshDeviceDeals);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", refreshDeviceDeals);
      window.removeEventListener("focus", refreshDeviceDeals);
      window.removeEventListener(DEVICE_SAVED_DEALS_CHANGED_EVENT, refreshDeviceDeals);
    };
  }, [role, state.account?.id]);

  useEffect(() => {
    if (role !== "customer" || isLoading || state.signInRequired || state.error || !readSession()?.accessToken) return;
    if (customerView !== "account" && customerView !== "alerts") return;
    const controller = new AbortController();
    const load = async (path: string, key: "profile" | "threads") => {
      const data = await requestOptionalDashboardJson(path, {}, { expectedRole: "customer", timeoutMs: 8000, signal: controller.signal }).catch(() => ({}));
      if (!controller.signal.aborted) setState(current => key === "threads"
        ? { ...current, supportThreads: data.threads || [] } : { ...current, profile: data.profile || null });
    };
    void load("/api/customer/profile", "profile");
    if (customerView === "account") void load("/api/support", "threads");
    return () => controller.abort();
  }, [role, isLoading, state.signInRequired, state.error, state.account?.id, customerView, loadAttempt]);

  const customerSaved = useMemo<CustomerSavedState>(() => ({
    ...state.saved,
    dealSaves: mergeCustomerSavedClubDeals(state.saved?.dealSaves || [], deviceSavedDeals),
  }), [state.saved, deviceSavedDeals]);

  const retryDashboard = useCallback(() => {
    setState((current) => role === "customer"
      ? { ...current, error: undefined, signInRequired: false, accountError: undefined, savedError: undefined }
      : { account: current.account });
    setIsLoading(true);
    setCustomerSavedLoading(true);
    setIsRefreshing(false);
    setLoadAttempt(({ revision }) => ({ revision: revision + 1, refresh: false }));
  }, [role]);

  useEffect(() => {
    if (role !== "dancer") return;
    window.addEventListener("mydancr:dancer-agreement-saved", retryDashboard);
    return () => window.removeEventListener("mydancr:dancer-agreement-saved", retryDashboard);
  }, [role, retryDashboard]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    function requestOptionalPanel<T>(path: string, fallback: T) {
      return requestOptionalDashboardJson(path, fallback, {
        signal: controller.signal,
        timeoutMs: 8000,
      });
    }

    async function load() {
      const session = readSession();
      if (!session?.accessToken) {
        setState({ error: "Sign in to open this dashboard.", signInRequired: true });
        setIsLoading(false);
        return;
      }

      if (role === "customer" && redirectVipFromGuestDashboard()) return;
      const cachedAccount = storedSessionAccount(session);
      warmDashboardRoleTools(role);
      if (cachedAccount && role !== "customer" && !loadAttempt.refresh) {
        setState((current) => ({ ...current, account: cachedAccount }));
      }

      if (role === "customer") {
        const savedVersion = savedChanges.current;
        try {
          await loadCustomerDashboard(controller.signal, (panel, data) => {
            if (cancelled) return;
            if (panel === "redirect") {
              window.location.replace(data);
            } else if (panel === "account") {
              const current = readSession();
              if (redirectVipFromGuestDashboard()) { controller.abort(); return; }
              if (!current?.accessToken || data?.role !== "customer" || !data.id || current.account?.id !== data.id) {
                controller.abort();
                setState({ error: "Sign in to open this dashboard.", signInRequired: true });
                setIsLoading(false);
                return;
              }
              setState((current) => ({ ...current, account: data, accountError: undefined }));
              setIsLoading(false);
            } else if (panel === "accountError") {
              setState({ error: data });
              setIsLoading(false);
            } else if (panel === "saved" || panel === "savedError") {
              // A follow or save made during a refresh wins over the earlier read.
              if (!loadAttempt.refresh || savedVersion === savedChanges.current) {
                setState((current) => ({ ...current, ...(panel === "saved" ? { savedError: undefined } : {}), [panel]: data }));
              }
              setCustomerSavedLoading(false);
            } else {
              const key = panel === "support" ? "supportThreads" : panel;
              setState((current) => ({ ...current, [key]: data }));
            }
          }, true);
        } catch (error) {
          if (!cancelled) {
            controller.abort();
            setState((current) => ({ ...current, error: dashboardLoadErrorMessage(error), signInRequired: error instanceof DashboardDataRequestError && error.status === 401 }));
            setIsLoading(false);
          }
        } finally {
          if (!cancelled) setIsRefreshing(false);
        }
        return;
      }

      if (role === "dancer") {
        try {
          await loadDancerDashboard(controller.signal, (panel, data) => {
            if (cancelled) return;
            setState((current) => panel === "ready"
              ? { ...current, ...data, accountError: undefined }
              : { ...current, [panel]: data });
            if (panel === "ready") setIsLoading(false);
          });
        } catch (error) {
          if (!cancelled) {
            controller.abort();
            const signInRequired = error instanceof DashboardDataRequestError && (error.status === 401 || error.status === 403);
            setState((current) => loadAttempt.refresh && !signInRequired
              ? { ...current, accountError: dashboardLoadErrorMessage(error) }
              : { account: current.account, error: dashboardLoadErrorMessage(error), signInRequired });
            setIsLoading(false);
          }
        } finally {
          if (!cancelled) setIsRefreshing(false);
        }
        return;
      }

      const loadDashboardPanels = async () => {
        return requestDashboardJson("/api/venue/dashboard?view=summary", {
          cache: "no-store", expectedRole: "venue", signal: controller.signal, timeoutMs: 15000,
          fallbackMessage: "Unable to load your club.",
        });
      };

      try {
        const accountRequest = requestAccountJson({
          cache: "no-store", fallbackMessage: "Unable to load account.", signal: controller.signal, timeoutMs: 15000,
        });
        // Refresh expiring credentials once before starting concurrent reads.
        if (!storedSessionIsFresh(session)) await accountRequest;
        if (cancelled) return;
        const requestStatusResult = requestDashboardJson("/api/venue/signup-requests", {
          method: "GET", expectedRole: "venue", signal: controller.signal, timeoutMs: 12000,
          fallbackMessage: "Unable to check your club request.",
        }).then(data => ({ ok: true as const, data }), error => ({ ok: false as const, error }));
        const account = await accountRequest;
        if (cancelled) return;
        // Paused accounts can manage their login even though venue APIs reject
        // them. Do not let those failures or slow support hide recovery controls.
        if (account.account?.role === "venue" && account.account.accountState === "disabled") {
          setState({ account: account.account });
          setIsLoading(false);
          const support = await requestOptionalPanel("/api/support", { threads: [] });
          if (!cancelled) setState((current) => ({ ...current, supportThreads: support.threads || [] }));
          return;
        }
        const requestResult = await requestStatusResult;
        if (!requestResult.ok) throw requestResult.error;
        if (cancelled) return;
        const requestStatus = requestResult.data;
        if (requestStatus.request && requestStatus.request.status !== "approved") {
          setState({ account: account.account, venueRequest: requestStatus.request });
          setIsLoading(false);
          const support = await requestOptionalPanel("/api/support", { threads: [] });
          if (cancelled) return;
          setState((current) => ({ ...current, supportThreads: support.threads || [] }));
          return;
        }
        await Promise.all([
          loadDashboardPanels().then((summary) => {
            if (cancelled) return;
            setState((current) => ({
              ...current, account: account.account, profile: summary.profile,
              deal: summary.deal || null,
              venueDeals: Array.isArray(summary.deals) ? summary.deals : [],
              venueAccess: summary.venueAccess || null,
              publication: summary.publication || null,
            }));
            // Opening the controls starts the existing live refresh. Support
            // can finish independently of this summary.
            setIsLoading(false);
          }),
          requestOptionalPanel("/api/support", { threads: [] }).then((support) => {
            if (!cancelled) setState((current) => ({ ...current, supportThreads: support.threads || [] }));
          }),
        ]);
      } catch (error) {
        if (!cancelled) {
          controller.abort();
          setState((current) => ({ account: current.account, error: dashboardLoadErrorMessage(error), signInRequired: error instanceof DashboardDataRequestError && (error.status === 401 || error.status === 403) }));
          setIsLoading(false);
        }
      }
    }

    load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [loadAttempt, role]);

  useEffect(() => {
    const initialSession = readSession();
    const initialAccountId = initialSession?.account?.id;
    // Keep the entry URL for inline sign-in. Still leave when a signed-in session ends.
    const signedOutEntry = !initialSession?.accessToken;
    const leaveDeletedSessionDashboard = () => {
      const currentSession = readSession();
      if (!currentSession?.accessToken) {
        if (signedOutEntry) return;
        if (role === "customer") setIsLoading(true);
        window.location.replace("/");
      } else if (signedOutEntry || currentSession.account?.id !== initialAccountId || currentSession.account?.role !== initialSession?.account?.role) {
        if (role === "customer") setIsLoading(true);
        window.location.reload();
      } else if (role === "customer" && currentSession.vipNavigation !== undefined && !initialSession?.vipNavigation && redirectVipFromGuestDashboard()) {
        setIsLoading(true);
      }
    };
    const handleSessionStorage = (event: StorageEvent) => {
      if (event.key === SESSION_KEY || event.key === null) leaveDeletedSessionDashboard();
    };
    leaveDeletedSessionDashboard();
    window.addEventListener("pageshow", leaveDeletedSessionDashboard);
    window.addEventListener("storage", handleSessionStorage);
    return () => {
      window.removeEventListener("pageshow", leaveDeletedSessionDashboard);
      window.removeEventListener("storage", handleSessionStorage);
    };
  }, [loadAttempt, role]);

  const refreshVenueDashboard = useCallback(async (showStatus = false) => {
    if (role !== "venue") return;
    if (!readSession()?.accessToken || (!showStatus && venueRefreshAbortRef.current && !venueRefreshAbortRef.current.signal.aborted)) return;
    venueRefreshAbortRef.current?.abort();
    const controller = new AbortController();
    const requestId = venueRefreshRequestRef.current + 1;
    venueRefreshAbortRef.current = controller;
    venueRefreshRequestRef.current = requestId;
    const isCurrentRequest = () => (
      venueRefreshAbortRef.current === controller
      && venueRefreshRequestRef.current === requestId
      && !controller.signal.aborted
    );
    setIsRefreshing(showStatus);
    if (showStatus) {
      setVenueRefreshStatus("Refreshing live club data…");
    }
    try {
      const secondary = await requestVenueDashboardJson("30d", {
        view: "operations",
        cache: "no-store",
        fallbackMessage: "Unable to refresh live club data.",
        signal: controller.signal,
        timeoutMs: 15000,
      });
      if (!isCurrentRequest()) return;
      setState((current) => ({
        ...current,
        profile: secondary.profile || current.profile,
        workingNow: Array.isArray(secondary.workingNow) ? secondary.workingNow : current.workingNow,
        deal: secondary.deal === undefined ? current.deal : secondary.deal,
        venueDeals: Array.isArray(secondary.deals) ? secondary.deals : current.venueDeals || [],
        dealRequests: Array.isArray(secondary.dealRequests) ? secondary.dealRequests : current.dealRequests || [],
        dealRevenue: secondary.dealRevenue || current.dealRevenue,
        finance: secondary.finance === null ? null : secondary.finance || current.finance,
        affiliations: Array.isArray(secondary.affiliations) ? secondary.affiliations : current.affiliations,
        venueAccess: secondary.venueAccess || current.venueAccess,
        referralFee: secondary.referralFee || current.referralFee,
        publication: secondary.publication || current.publication,
        refreshedAt: secondary.refreshedAt || new Date().toISOString(),
      }));
      setVenueRefreshStatus(showStatus ? "Live club data is up to date." : "");
    } catch (error) {
      if (isCurrentRequest()) {
        setVenueRefreshStatus(error instanceof Error ? error.message : "Unable to refresh live club data.");
      }
    } finally {
      if (isCurrentRequest()) {
        venueRefreshAbortRef.current = null;
        if (showStatus) setIsRefreshing(false);
      }
    }
  }, [role]);

  useEffect(() => {
    if (role !== "venue" || isLoading || state.error || state.venueRequest || state.account?.accountState === "disabled") return;
    const refreshWhenVisible = () => { if (document.visibilityState === "visible") void refreshVenueDashboard(false); };
    refreshWhenVisible();
    const timer = window.setInterval(refreshWhenVisible, 45_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      venueRefreshAbortRef.current?.abort();
      venueRefreshAbortRef.current = null;
      venueRefreshRequestRef.current += 1;
    };
  }, [isLoading, refreshVenueDashboard, role, state.error, state.venueRequest, state.account?.accountState]);

  function refreshDashboard() {
    if (isRefreshing) return;
    if (role === "venue") {
      notifyVenueOperationsChanged();
      void refreshVenueDashboard(true);
      return;
    }
    // Reuse the authenticated loaders without unmounting tabs and editors.
    setIsRefreshing(true);
    setLoadAttempt(({ revision }) => ({ revision: revision + 1, refresh: true }));
  }

  useEffect(() => {
    if (isLoading || state.error || role === "customer") return;
    const hashSectionId = decodeURIComponent(window.location.hash.replace(/^#/, ""));
    const sectionId = role === "venue" && hashSectionId === "venue-working-now"
      ? "venue-dancer-roster"
      : hashSectionId;
    if (!sectionId || initialSectionTargetRef.current === sectionId) return;
    const frame = window.requestAnimationFrame(() => {
      const section = document.getElementById(sectionId);
      // Paused venues show account recovery before their messaging panel loads.
      if (!section) return;
      if (section instanceof HTMLDetailsElement) section.open = true;
      let parent = section.parentElement;
      while (parent) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
        parent = parent.parentElement;
      }
      section.scrollIntoView({ behavior: "smooth", block: "start" });
      section.focus({ preventScroll: true });
      initialSectionTargetRef.current = sectionId;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialSection, isLoading, role, state.error, supportReady]);

  const updateProfile = useCallback((profile: Record<string, unknown> | null | undefined, agreement?: LoadState["agreement"]) => {
    if (!profile) return;
    setState((current) => ({ ...current, profile, ...(agreement && { agreement }) }));
  }, []);

  const updateAccountDetails = useCallback((account: DashboardSessionAccount) => {
    const session = readSession();
    if (!account.id || account.id !== session?.account?.id) return;
    persistDashboardSession({ ...session, account: { ...session.account, ...account } });
    setState((current) => ({ ...current, account: { ...current.account, ...account } }));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const refreshDeletedMedia = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (role !== "dancer" || (event.type !== DANCER_PROFILE_VIDEOS_CHANGED_EVENT && detail?.dancerId !== state.profile?.id)) return;
      void requestOptionalDashboardJson("/api/dancer/profile", { profile: null }, { signal: controller.signal })
        .then((data) => { if (!controller.signal.aborted) updateProfile(data.profile); })
        .catch(() => {});
    };
    window.addEventListener("dancr:profile-media-deleted", refreshDeletedMedia);
    window.addEventListener(DANCER_PROFILE_VIDEOS_CHANGED_EVENT, refreshDeletedMedia);
    return () => {
      controller.abort();
      window.removeEventListener("dancr:profile-media-deleted", refreshDeletedMedia);
      window.removeEventListener(DANCER_PROFILE_VIDEOS_CHANGED_EVENT, refreshDeletedMedia);
    };
  }, [role, state.profile?.id, updateProfile]);

  const updateSaved = useCallback((update: (saved: CustomerSavedState) => CustomerSavedState) => {
    savedChanges.current += 1;
    setState((current) => ({ ...current, saved: update(current.saved || {}) }));
  }, []);

  const title = useMemo(() => {
    if (role === "dancer") return "Dancer dashboard";
    if (role === "venue") return "Club dashboard";
    return "My Night";
  }, [role]);

  // Don't render the Guest identity, tabs or saved activity from a cached session.
  if (role === "customer" && (isLoading || state.error || state.signInRequired || state.account?.role !== "customer" || !state.account.id)) {
    return <main className="dashboard-shell" aria-busy={isLoading}>
      <DashboardStyles />
      {isLoading ? <p role="status">Checking your account…</p> : <section className="dashboard-identity-header">
        <DashboardCloseButton label="Back to MyDancr" fallbackHref={homeDiscoveryHref("tonight")} />
        <p role="alert">{state.error || "Sign in to open this dashboard."}</p>
        {state.signInRequired ? <DashboardSignInRecovery role={role} onSignedIn={retryDashboard} />
          : <button className="dashboard-retry" type="button" onClick={retryDashboard}>Try again</button>}
      </section>}
    </main>;
  }

  const accountDisplayName = String(state.account?.displayName || "").trim();
  const profileDisplayName = String((role === "venue" ? state.profile?.name : dashboardName(state.profile, role)) || "").trim();
  const resolvedDisplayName = role === "dancer" || role === "venue"
    ? profileDisplayName
    : accountDisplayName || profileDisplayName;
  const displayName = resolvedDisplayName || (role === "dancer" ? "Complete your profile" : role === "venue" ? "Your club" : "Guest");
  const dashboardCloseHref = homeDiscoveryHref(
    role === "venue" ? "venues" : role === "dancer" ? "dancers" : "tonight",
  );
  const dashboardEyebrow =
    role === "customer" ? "Guest" : role === "venue" ? "Club" : "Dancer";
  const dancerAccountPaused = role === "dancer" && state.account?.accountState === "disabled";
  const venueAccountPaused = role === "venue" && state.account?.accountState === "disabled";
  const dashboardHeading = role === "customer" ? accountDisplayName || "Guest dashboard" : isLoading
    ? resolvedDisplayName || title
    : role === "dancer" && (state.error || dancerAccountPaused) ? profileDisplayName || title : displayName;
  const dashboardDescription = state.error || state.accountError || "";
  const dashboardSubtitle = role === "venue" ? String(state.profile?.city || "").trim() : "";
  const dancerProfileStatus = role === "dancer"
    ? effectiveDancerProfileStatus(state.profile, state.account?.accountState)
    : "";
  const dancerOnboarding = dancerProfileStatus !== "approved" || (state.agreement?.required === true && !state.agreement.accepted);
  const dancerProfileIsLive = !isLoading && !state.error && Boolean(state.profile)
    && dancerProfileStatus === "approved" && !dancerAccountPaused && state.profile?.is_incognito !== true
    && state.profile?.is_public !== false
    && state.profile?.isPublic !== false;
  const dancerAvatar = dancerAvatarPreview(role === "dancer" ? state.profile : undefined);

  const dancerControls = <AccountControlsPanel accountRole="dancer" accountState={String(state.account?.accountState || "active")} />;
  const dancerSettings = (
    <>
      <CustomerAccountPanel account={state.account || {}} accountRole="dancer" onAccountChange={updateAccountDetails} />
      {dancerOnboarding ? dancerControls : <>
        <NotificationPanel dancerMode onCountChange={setDancerUnread} refreshKey={loadAttempt.revision} />
        <details className="dancer-account-disclosure" id="dancer-notification-settings" tabIndex={-1}>
          <summary>Notification preferences</summary>
          <DancerNotificationSettings showPhoneDelivery={false} />
        </details>
        <details className="dancer-account-disclosure">
          <summary>Help & resources</summary>
          <SupportInboxPanel initialThreads={state.supportThreads || []} panelId="dancer-support" />
          <nav className="dancer-resource-links" aria-label="Dancer resources">
            <a className="secondary-action" href="/guides">Onboarding guides</a>
            <DancerAgreementLink className="secondary-action">Dancer Agreement</DancerAgreementLink>
          </nav>
        </details>
        <details className="dashboard-account-controls"><summary>Account controls</summary>{dancerControls}</details>
      </>}
    </>
  );
  const dancerAccountContent = dancerOnboarding ? (
    <DashboardSection id="dancer-account" title="Account settings" description="Sign-in details and account controls."
      emphasis="account" helpContext="setup-account">
      {dancerSettings}
    </DashboardSection>
  ) : (
    <section id="dancer-account" className="dashboard-account-stack" tabIndex={-1} aria-label="Account">
      <div className="venue-dashboard-inner-grid venue-dashboard-account-grid">{dancerSettings}</div>
    </section>
  );

  if (role === "dancer" && isLoading && !state.error) {
    return <main className="dashboard-shell dashboard-shell-dancer" aria-busy="true">
      <DashboardStyles />
      <span className="venue-dashboard-loading-spinner" aria-hidden="true" />
      <span className="dashboard-sr-only" role="status">Loading dancer dashboard</span>
    </main>;
  }

  if (role === "venue" && state.venueRequest && !isLoading) {
    return <main className="dashboard-shell dashboard-shell-venue">
      <DashboardStyles />
      <section className="dashboard-identity-header" data-account-kind="venue">
        <div className="dashboard-identity-back-row">
          <DashboardCloseButton fallbackHref={dashboardCloseHref} label="Back to MyDancr" />
          {state.account?.id && <DashboardHelp key={state.account.id} role="venue" context="venue-approval" accountId={state.account.id} />}
        </div>
        <div className="dashboard-identity-copy"><span className="dashboard-identity-label">Club request</span><h1>{state.venueRequest.venueName}</h1></div>
      </section>
      <EmailNotificationGuidance accountId={String(state.account?.id || "")} accountRole="venue" clubApplication />
      <VenueApprovalPanel key={state.venueRequest.id} request={state.venueRequest} onApproved={retryDashboard} />
      {state.supportThreads ? <SupportInboxPanel initialThreads={state.supportThreads} panelId="venue-support" /> : <p className="dashboard-loading" role="status">Loading support…</p>}
    </main>;
  }

  return (
    <DashboardHelpProvider>
    <main className={`dashboard-shell dashboard-shell-${role}`} id={role === "venue" ? "venue-dashboard" : role === "dancer" ? "dancer-dashboard" : "customer-dashboard"}>
      {role === "venue" ? <VenueAdminUtilities /> : null}
      <DashboardStyles />
      <section className="dashboard-identity-header" data-account-kind={role} aria-busy={isLoading || undefined}>
        <div className="dashboard-identity-back-row">
          <DashboardCloseButton
            fallbackHref={dashboardCloseHref}
            label="Back to MyDancr"
          />
          {state.account?.id && !state.signInRequired && <DashboardHelp key={state.account.id} role={role === "venue" ? state.venueAccess?.role === "owner" ? "venue" : state.venueAccess?.role === "manager" ? "manager" : "staff" : role} accountId={state.account.id}
            context={dancerAccountPaused || venueAccountPaused ? "account-paused" : isLoading || state.error ? "support-only" : role === "dancer" && dancerOnboarding ? "dancer-onboarding" : "support-only"} />}
        </div>
        <div className="dashboard-identity-row">
          <div className="dashboard-identity-avatar">
            {role === "dancer" ? <DancerDashboardAvatar avatarUrl={dancerAvatar.avatarUrl} objectPosition={dancerAvatar.objectPosition} name={profileDisplayName} workingNow={dancerWorkingNow && dancerProfileStatus === "approved" && !state.error && !dancerAccountPaused} /> : null}
            {role === "customer" ? <CustomerDashboardAvatar name={accountDisplayName} /> : null}
            {role === "venue" ? <span className="venue-dashboard-logo" aria-hidden="true">
              {profileDisplayName ? <span>{profileDisplayName.split(/\s+/).filter(Boolean).slice(0, 2).map(part => Array.from(part)[0]).join("").toLocaleUpperCase()}</span> : <VenueDashboardIcon section="venue" />}
              {state.profile?.logoImageUrl ? <img key={String(state.profile.logoImageUrl)} src={String(state.profile.logoImageUrl)} srcSet={state.profile.logoImageSrcSet ? String(state.profile.logoImageSrcSet) : undefined} sizes="240px" alt="" onError={event => { event.currentTarget.style.display = "none"; }} /> : null}
            </span> : null}
          </div>
          <div className="dashboard-identity-copy">
            <span className="dashboard-identity-label">{dashboardEyebrow}</span>
            <div className="dashboard-identity-title-row">
              <h1>{dashboardHeading}</h1>
              {dancerProfileIsLive ? <span className="dashboard-identity-status"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>Public profile</span> : null}
              {!dancerProfileIsLive && !dancerAccountPaused && !isLoading && !state.error && dancerProfileStatus === "approved" && (
                <span className="dashboard-identity-status">{state.profile?.is_incognito ? "Incognito" : "Club roster only"}</span>
              )}
              {!isLoading && !state.error && (dancerAccountPaused || venueAccountPaused) ? <span className="dashboard-identity-status">Paused</span> : null}
            </div>
            {dashboardSubtitle ? <p className="dashboard-identity-subtitle">{dashboardSubtitle}</p> : null}
          </div>
          {state.account?.id && !isLoading && !state.error && !state.signInRequired
            && !dancerAccountPaused && !venueAccountPaused && (role !== "dancer" || !dancerOnboarding) && (
            <RefreshButton label={`Refresh ${dashboardEyebrow.toLowerCase()} dashboard`} busy={isRefreshing} onClick={refreshDashboard} />
          )}
        </div>
        {dashboardDescription ? <p className="dashboard-identity-error dashboard-error" role="alert">{dashboardDescription}</p> : null}
        {state.error && state.signInRequired ? (
          <DashboardSignInRecovery role={role} onSignedIn={retryDashboard} />
        ) : state.error || state.accountError ? (
          <div className="action-row">
            <button className="dashboard-retry" type="button" onClick={state.error ? retryDashboard : refreshDashboard}>Try again</button>
          </div>
        ) : null}
      </section>

      {state.account?.id && !state.signInRequired ? <EmailNotificationGuidance accountId={state.account.id} accountRole={role} /> : null}
      {role === "customer" && state.account?.id && !state.signInRequired ? <AccountTermsNotice key={state.account.id} accountId={state.account.id} /> : null}

      {isLoading && !state.error && role !== "customer" ? (
        <DashboardLoadingState role={role} />
      ) : !state.error && (role === "customer" || !isLoading) ? (
        <section className={`dashboard-grid ${role}-dashboard-grid`}>
          {role === "customer" ? (
            <>
              {state.savedError ? (
                <InfoPanel title="Saved activity">
                  <p role="alert">{state.savedError}</p>
                  <button className="dashboard-retry primary-link" type="button" onClick={retryDashboard}>Try again</button>
                </InfoPanel>
              ) : null}
              <CustomerPanel
                key={String(state.account?.id || state.account?.email || "guest")}
                onViewChange={setCustomerView}
                saved={customerSaved}
                onSavedChange={updateSaved}
                isLoading={customerSavedLoading && !state.saved}
                accountSavedUnavailable={Boolean(state.savedError && !state.saved)}
                initialSection={initialSection}
                alertCount={customerAlertCount}
                alertsContent={<div id="customer-alerts" tabIndex={-1}>
                  {isLoading ? <p className="dashboard-loading" role="status">Loading your alerts…</p> : <NotificationPanel saved={state.saved} customerMode panelId="customer-alerts-panel" onCountChange={setCustomerAlertCount} refreshKey={loadAttempt.revision} />}
                  <details className="customer-manage-alerts" id="customer-notification-preferences" tabIndex={-1}>
                    <summary>Notification preferences <span>Alerts & delivery</span></summary>
                    {state.profile ? <CustomerPreferencesPanel profile={state.profile} onProfileChange={updateProfile} /> : <p role="status">{state.profile === null ? "Notification preferences are unavailable right now." : "Loading your notification preferences…"}</p>}
                  </details>

                </div>}
                accountContent={<div id="customer-account" tabIndex={-1}>
                  <div className="customer-view-heading"><h2>Account</h2><p>Your account and activity stay private.</p></div>
                  {isLoading ? <p className="dashboard-loading" role="status">Loading your account…</p> : <div className="customer-account-stack">
                    <CustomerAccountPanel account={state.account || {}} onAccountChange={updateAccountDetails} />

                    {state.profile ? <CustomerEmailPreferencesPanel key={String(state.account?.id || "")} profile={state.profile} onProfileChange={updateProfile} /> : <p role="status">{state.profile === null ? "Email preferences are unavailable right now." : "Loading your email preferences…"}</p>}
                    <CustomerClubPrivacyPanel key={String(state.account?.id || "")} accountId={String(state.account?.id || "")} />
                    <div id="customer-support-section">
                      <SupportInboxPanel initialThreads={state.supportThreads || []} panelId="customer-support" />
                    </div>
                    <details className="customer-account-disclosure dashboard-account-controls"><summary>Account controls</summary><AccountControlsPanel accountState={String(state.account?.accountState || "active")} /></details>
                  </div>}
                </div>}
              />
            </>
          ) : null}
          {role === "dancer" ? (
            <>
              {dancerAccountPaused ? (<>
                <InfoPanel title="Account paused">
                  <p>Your dancer tools are unavailable while your account is paused. Manage your account below or use Help &amp; Messages above.</p>
                </InfoPanel>
                {dancerAccountContent}
              </>) : <DancerPanel unreadCount={dancerUnread}
                agreement={state.agreement}
                accountContent={dancerAccountContent}
                accountState={state.account?.accountState}
                analytics={state.analytics}
                refreshKey={loadAttempt.revision}
                affiliations={state.affiliations || []}
                nfc={state.nfc}
                profile={state.profile}
                onProfileChange={updateProfile}
                onWorkingNowChange={setDancerWorkingNow}
              />}

            </>
          ) : null}
          {role === "venue" ? (
            <>
              {venueAccountPaused ? <>
                <InfoPanel title="Account paused">
                  <p>Your club tools are unavailable while your account is paused. Manage your account or contact support below.</p>
                </InfoPanel>
                <DashboardSection id="venue-account" title="Account & support" description="Account status, recovery, and help from MyDancr." icon={<VenueDashboardIcon section="account" />} toggleAffordance="chevron">
                  <div className="venue-dashboard-inner-grid venue-dashboard-account-grid">
                    <AccountSummaryPanel accountState={String(state.account?.accountState)} email={String(state.account?.email || "Private")} role="venue" />
                    {state.supportThreads ? <SupportInboxPanel initialThreads={state.supportThreads} panelId="venue-support" /> : <p className="dashboard-loading" role="status">Loading support…</p>}
                    <AccountControlsPanel accountRole="venue" accountState={String(state.account?.accountState)} />
                  </div>
                </DashboardSection>
              </> : <VenuePanel key={String(state.profile?.id || "")}
                  account={state.account || null}
                  onAccountChange={updateAccountDetails}
                  analytics={state.analytics}
                  deal={state.deal}
                   venueDeals={state.venueDeals || []}
                   dealRequests={state.dealRequests || []}
                  profile={state.profile}
                  workingNow={state.workingNow || []}
                  initialAffiliations={state.affiliations || []}
                  venueAccess={state.venueAccess || null}
                  refreshedAt={state.refreshedAt || null}
                  supportThreads={state.supportThreads}
                  analyticsPeriod={analyticsPeriod}
                  refreshStatus={venueRefreshStatus}
                  onAnalyticsPeriodChange={setAnalyticsPeriod}
                  onRefresh={() => void refreshVenueDashboard(true)}
                  onAccessRemoved={(affiliation) => {
                    venueRefreshAbortRef.current?.abort();
                    venueRefreshRequestRef.current += 1;
                    setIsRefreshing(false);
                    setState((current) => ({
                      ...current,
                      affiliations: (current.affiliations || []).map((item) => item.id === affiliation.id ? { ...item, status: "revoked" } : item),
                      workingNow: (current.workingNow || []).filter((shift) => !isAffiliatedDancerWorkingNow(affiliation, [shift])),
                    }));
                    void refreshVenueDashboard(false);
                  }}
                  onProfileChange={updateProfile}
                   onPublicationChange={(publication) => setState((current) => ({ ...current, publication }))}
                   onDealRequestsChange={(dealRequests) => setState((current) => ({ ...current, dealRequests }))}
                />}
            </>
          ) : null}
        </section>
      ) : null}
    </main>
    </DashboardHelpProvider>
  );
}


function DashboardSignInRecovery({
  onSignedIn,
  role,
}: {
  onSignedIn: () => void;
  role: DashboardRole;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [email, setEmail] = useState(() => {
    const account = storedSessionAccount(readSession());
    return account?.role === role ? account.email || "" : "";
  });
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const mountedRef = useRef(false);
  const signInSequenceRef = useRef(0);
  const signInAbortRef = useRef<AbortController | null>(null);
  const signInInFlightRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      signInSequenceRef.current += 1;
      signInAbortRef.current?.abort();
      signInAbortRef.current = null;
      signInInFlightRef.current = false;
    };
  }, []);

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mountedRef.current || signInInFlightRef.current) return;
    const isSessionUnchanged = captureBrowserAuthSessionGuard();

    signInInFlightRef.current = true;
    const requestId = ++signInSequenceRef.current;
    signInAbortRef.current?.abort();
    const controller = new AbortController();
    signInAbortRef.current = controller;
    setIsSubmitting(true);
    setStatus("");
    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "login", role, email: email.trim(), password }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (!mountedRef.current || controller.signal.aborted || requestId !== signInSequenceRef.current) return;
      if (!response.ok || !data.ok) throw new Error(data.error || "Unable to sign in.");
      if (data.account?.role !== role || !data.session?.accessToken || !data.session?.refreshToken) {
        throw new Error(`Use a ${role} account to open this dashboard.`);
      }

      if (!isSessionUnchanged()) throw new Error("Your sign-in changed in another window. Please try again if you still want to switch accounts.");
      if (!persistDashboardSession({ ...data.session, account: data.account })) {
        throw new Error("Unable to save your dashboard session in this browser.");
      }
      setStatus(`Signed in. Opening your ${role} dashboard...`);
      onSignedIn();
    } catch (error) {
      if (mountedRef.current && !controller.signal.aborted && requestId === signInSequenceRef.current) {
        setStatus(error instanceof Error ? error.message : "Unable to sign in.");
      }
    } finally {
      if (requestId === signInSequenceRef.current) {
        signInAbortRef.current = null;
        signInInFlightRef.current = false;
        if (mountedRef.current) setIsSubmitting(false);
      }
    }
  }

  const roleLabel = role === "venue" ? "club" : role === "customer" ? "guest" : "dancer";
  if (!isOpen) {
    return (
      <button className="primary-link" data-sign-in-action type="button" onClick={() => setIsOpen(true)}>
        Sign in
      </button>
    );
  }

  return (
    <form className="venue-sign-in-recovery dashboard-sign-in-recovery" onSubmit={signIn}>
      <p>Sign in with your registered {roleLabel} account email.</p>
      <label>
        {roleLabel[0].toUpperCase() + roleLabel.slice(1)} account email
        <input
          autoComplete="email"
          autoCapitalize="none"
          disabled={isSubmitting}
          inputMode="email"
          onChange={(event) => setEmail(event.target.value)}
          required
          type="email"
          value={email}
        />
      </label>
      <PasswordField
        label="Password"
        autoComplete="current-password"
        disabled={isSubmitting}
        onChange={(event) => setPassword(event.target.value)}
        required
        value={password}
      />
      {status ? <p className="venue-sign-in-status" role="status">{status}</p> : null}
      <p>VIP member? <Link href="/vip">Use VIP sign in</Link>.</p>
      <button className="primary-link" data-sign-in-action disabled={isSubmitting} type="submit">
        {isSubmitting ? "Signing in..." : `Sign in to ${roleLabel} dashboard`}
      </button>
    </form>
  );
}
