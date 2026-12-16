"use client";
import { dashboardBadge } from "../components/dashboard-ui";
import { confirmDashboardAction, promptDashboardAction } from "../components/dashboard-dialog";
import dynamic from "next/dynamic";
import { useVisibleAutoRefresh } from "../components/useVisibleAutoRefresh";
import { mergeLiveRows } from "@/src/lib/merge-live-rows";
import { AdminGlobalSearch, AdminStaffPermissions, AdminUrgentWork, type WorkspaceAccess } from "./AdminWorkspaceTools";
import AdminClubChangeRequests, { type ClubChangeRequest } from "./AdminClubChangeRequests";
import AdminInboxActions from "./AdminInboxActions";
import AdminInboxArchive from "./AdminInboxArchive";
import AdminAccountSettings from "./AdminAccountSettings";
import AdminSectionNav from "./AdminSectionNav";
import { ADMIN_REVIEW_SECTIONS, ADMIN_CLUB_SECTIONS, ADMIN_TOOL_SECTIONS, adminSectionForPanel, savedAdminSection, clearAdminSettingsHash } from "./admin-section-navigation";
import AdminClubDealRequests, { type ClubDealRequest } from "./AdminClubDealRequests";
const AdminMediaWorkbench = dynamic(() => import("./AdminMediaWorkbench"));
const AdminCompliance = dynamic(() => import("./AdminCompliance"));
import RefreshButton from "../components/RefreshButton";

import { FormEvent, MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import profileActionFeedback from "@/public/profile-action-feedback";
import VenueGridImage from "../dashboard/VenueGridImage";
import Link from "next/link";
import DashboardHelp from "../components/DashboardHelp";
import { DashboardHelpProvider, useDashboardHelpArea } from "../components/dashboard-help-scope";
import { adminHelpContext } from "../../src/lib/dancr/dashboard-help-context";
import AdminSupportInbox from "./AdminSupportInbox";
import { AdminAccountLink, type OpenAccount } from "./AdminAccountLink";
import { PasswordField } from "@/app/components/PasswordField";
import { PasswordRequirements } from "@/app/components/PasswordRequirements";
import { DashboardCloseButton } from "@/app/components/DashboardCloseButton";
import EmailNotificationGuidance from "@/app/components/EmailNotificationGuidance";
import { homeDiscoveryHref } from "@/src/lib/dancr/navigation";
import { adminReviewEmailDestination } from "@/src/lib/dancr/admin-review-email-links";
import { BROWSER_AUTH_SESSION_KEY, captureBrowserAuthSessionGuard, readBrowserAuthSession } from "@/src/lib/dancr/browser-session";
import { safeSocialProfileUrl } from "@/src/lib/dancr/social-profile-url";
import { isContentReviewVersion, type ContentReviewVersion } from "@/src/lib/dancr/content-review-version";
import { isProfileReviewVersion } from "@/src/lib/dancr/profile-review-version";
import { phoneTapCopy } from "@/src/lib/dancr/phone-tap-copy";
import { payoutCopy } from "@/src/lib/dancr/payout-copy";
import { CLUB_MARKET_STATES, findAvailableMyDancrCity, MYDANCR_AVAILABLE_CITIES } from "@/src/lib/dancr/markets";
import {
  CLUB_DEAL_OFFER_PRESETS,
  defaultClubDealOfferPreset,
} from "@/src/lib/dancr/club-deal-presets";
import type { AdminOperationsCenter } from "@/src/lib/dancr/admin-operations";
import type { AdminDancerRosterItem, AdminDancerRosterResult } from "@/src/lib/dancr/admin-dancers";
const AdminDmcaPanel = dynamic(() => import("./AdminDmcaPanel"));
const AdminNfcInventoryPanel = dynamic(() => import("./AdminNfcInventoryPanel"));
const AdminPilotAnalytics = dynamic(() => import("./AdminPilotAnalytics"));
const AdminSalesAgentPanel = dynamic(() => import("./AdminSalesAgentPanel"));
const AdminVenueSubscriptions = dynamic(() => import("./AdminVenueSubscriptions"));
const AdminGuestOperations = dynamic(() => import("./AdminGuestOperations"));
const AdminVenueColors = dynamic(() => import("./AdminVenueColors"));
import AdminInternalNfcTables from "./AdminInternalNfcTables";
import AdminClubSetupChecklist, { clubPreviewVersion } from "./AdminClubSetupChecklist";
import AdminClubApprovalHistory from "./AdminClubApprovalHistory";
import AdminClubHoursFields from "./AdminClubHoursFields";
import { clearAdminFormDrafts, loadAdminFormDraft, saveAdminFormDraft, type ClubPageDraft } from "./admin-form-drafts";
import { AdminDashboardIcon } from "./AdminDashboardIcon";
import "../components/dashboard-surfaces.css";
import "./admin-dashboard.css";
import "./admin-appearance.css";
import "./admin-operations-workspace.css";
import "../components/dashboard-header.css";
import "./admin-dashboard-consistency.css";
import "./admin-daily.css";
import AdminStalledMedia from "./AdminStalledMedia";
import AdminHomeSummary from "./AdminHomeSummary";
import { clubStages, clubStage, clubNextStep, clubAccountStatus, clubAccountSections, clubStepSection, type ClubStage } from "./admin-club-stage";
import AdminClubIdentity from "./AdminClubIdentity";
import AdminClubLogo, { approveClubLogo, LogoReviewError, type LogoReview } from "./AdminClubLogo";
import AdminClubAgreement from "./AdminClubAgreement";
import "./admin-club-accounts.css";
import { adminWorkspaceCounts, adminCountLabel } from "./admin-workspace-counts";
import { adminAttentionItems } from "./admin-attention";
import { ADMIN_DATA_CHANGED, ADMIN_INBOX_ARCHIVE_CHANGED } from "./admin-data-events";
import type { AdminGuestSection } from "@/src/lib/dancr/admin-guest-operations-types";
import { NFC_WORKING_WINDOW_HOURS, NFC_COOLDOWN_HOURS } from "@/src/lib/dancr/shift-presence";
import {
  clearAdminSession,
  isAdminAuthenticationError,
  persistAdminSession,
  revokeAdminSession,
  requestAdminJson,
  readAdminSession,
} from "./admin-session";

type AdminState = {
  monitoring?: Record<string, unknown> | null;
  venues?: Array<Record<string, unknown>>;
  venueClaimCodes?: Array<Record<string, unknown>>;
  venueSignupRequests?: Array<Record<string, unknown>>;
  subscriptions?: unknown[];
  reports?: Array<Record<string, unknown>>;
  deals?: Array<Record<string, unknown>>;
  clubDeals?: Array<Record<string, unknown>>;
  dealRequests?: Array<Record<string, unknown>>;
  supportThreads?: Array<Record<string, unknown>>;
  operations?: AdminOperationsCenter | null;
  authRequired?: boolean;
  warnings?: string[];
  error?: string;
};

type AdminActionNotice = {
  id: number;
  message: string;
};

type AdminWorkspace = "home" | "approvals" | "people" | "clubs" | "money" | "more";
type AdminClientRequest = { controller: AbortController; requestId: number };
type AdminWorkspaceRequest = AdminClientRequest & { generation: number; workspace: AdminWorkspace };


// A UI lifecycle key only; API access still requires server-verified credentials.
function readBrowserAccountIdentity() {
  const session = readBrowserAuthSession();
  if (!session?.accessToken) return "";
  const accountId = typeof session.account?.id === "string" ? session.account.id : session.accessToken;
  return JSON.stringify([session.account?.role || "", accountId]);
}

const ADMIN_WORKSPACES: Array<{ id: AdminWorkspace; label: string }> = [
  { id: "home", label: "Home" },
  { id: "approvals", label: "Approvals" },
  { id: "people", label: "People" },
  { id: "clubs", label: "Clubs" },
  { id: "money", label: "Club subscriptions" },
  { id: "more", label: "Tools" },
];

type AdminDataSection = {
  label: string;
  path: string;
  apply: (data: any) => Partial<AdminState>;
};

function adminSectionsForWorkspace(workspace: AdminWorkspace): AdminDataSection[] {
  if (workspace === "home") {
    return [
      { label: "Monitoring", path: "/api/admin/monitoring", apply: (data) => ({ monitoring: data.monitoring }) },
      { label: "Live operations", path: "/api/admin/operations", apply: (data) => ({ operations: data.operations }) },
    ];
  }
  if (workspace === "approvals") {
    return [
      { label: "Reports", path: "/api/admin/reports", apply: (data) => ({ reports: data.reports || [] }) },
    ];
  }
  if (workspace === "people") {
    return [
      {
        label: "Subscriptions",
        path: "/api/admin/subscriptions",
        apply: (data) => ({ subscriptions: data.subscriptions || [] }),
      },
    ];
  }
  if (workspace === "clubs") {
    return [
      {
        label: "Clubs",
        path: "/api/admin/venues",
        apply: (data) => ({ venues: data.venues || [], venueClaimCodes: data.claimCodes || [] }),
      },
      {
        label: "Club signup requests",
        path: "/api/admin/venue-signup-requests",
        apply: (data) => ({ venueSignupRequests: data.requests || [] }),
      },
      {
        label: "Club Deals",
        path: "/api/admin/deals",
        apply: (data) => ({ deals: data.activity || [], clubDeals: data.clubDeals || [], dealRequests: data.dealRequests || [] }),
      },
    ];
  }
  if (workspace === "money") {
    return [
      {
        label: "Clubs",
        path: "/api/admin/venues",
        apply: (data) => ({ venues: data.venues || [], venueClaimCodes: data.claimCodes || [] }),
      },
    ];
  }
  return [
    { label: "Support inbox", path: "/api/admin/support", apply: (data) => ({ supportThreads: data.threads || [] }) },
  ];
}

export default function AdminClient() {
  return <DashboardHelpProvider><AdminClientContent /></DashboardHelpProvider>;
}

function AdminClientContent() {
  const [access, setAccess] = useState<WorkspaceAccess | null>(null);
  const [helpOpened, setHelpOpened] = useState(false);
  const scrollPositions = useRef<Partial<Record<AdminWorkspace, number>>>({});
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [adminCode, setAdminCode] = useState("");
  const [state, setState] = useState<AdminState>({});
  const [isLoading, setIsLoading] = useState(true);
  const [overviewRefreshing, setOverviewRefreshing] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [actionNotice, setActionNotice] = useState<AdminActionNotice | null>(null);
  const [workspace, setWorkspace] = useState<AdminWorkspace>("home");
  const [requestedPanel, setRequestedPanel] = useState("");
  const [mediaQueue, setMediaQueue] = useState({ revision: 0, hours: "0", kind: "all", stalled: false });
  const [clubFilter, setClubFilter] = useState<ClubStage>("all");
  const [clubFilterRevision, setClubFilterRevision] = useState(0);
  const [rosterTarget, setRosterTarget] = useState<{ mode: string } | null>(null);
  const [resumeClub, setResumeClub] = useState("");
  const [overviewRevision, setOverviewRevision] = useState(0);
  const [recentOnly, setRecentOnly] = useState(false);
  const [reportFilter, setReportFilter] = useState("all");
  const [inboxTarget, setInboxTarget] = useState<{ status: string } | null>(null);
  const [loadedWorkspaces, setLoadedWorkspaces] = useState<Partial<Record<AdminWorkspace, boolean>>>({});
  const completedWorkspaces = useRef<Partial<Record<AdminWorkspace, boolean>>>({});
  const [loadingWorkspace, setLoadingWorkspace] = useState<AdminWorkspace | null>(null);
  const [requestedDancerId, setRequestedDancerId] = useState("");
  const [guestDestination, setGuestDestination] = useState<{ venueId: string; section: AdminGuestSection; revision: number } | null>(null);
  const [countRefreshError, setCountRefreshError] = useState("");
  const [refreshingCounts, setRefreshingCounts] = useState(false);
  const [stalledFiles, setStalledFiles] = useState<number | null>(null);
  const [clubPageChangeCount, setClubPageChangeCount] = useState<number | null>(null);
  const [clubDealRequestCount, setClubDealRequestCount] = useState<number | null>(null);
  const [dealOpenError, setDealOpenError] = useState("");
  const dealOpenSequenceRef = useRef(0);
  const [requestedTableTarget, setRequestedTableTarget] = useState<{ id: string; venueId: string } | null>(null);
  const [requestedDealTarget, setRequestedDealTarget] = useState<{ id: string; venueId: string; revision: number } | null>(null);
  const [requestedClubId, setRequestedClubId] = useState("");
  const mountedRef = useRef(false);
  const dataGenerationRef = useRef(0);
  const adminLoadAbortRef = useRef<AbortController | null>(null);
  const workspaceLoadSequenceRef = useRef(0);
  const workspaceLoadRef = useRef<AdminWorkspaceRequest | null>(null);
  const authActionSequenceRef = useRef(0);
  const authActionAbortRef = useRef<AbortController | null>(null);
  const authActionInFlightRef = useRef(false);
  const browserAccountRef = useRef("");
  const authBusy = isSigningIn || isResettingPassword;
  const [reviewSection, setReviewSection] = useState("media");
  const [clubSection, setClubSection] = useState("directory");
  const [toolSection, setToolSection] = useState("support");
  useDashboardHelpArea(adminHelpContext(access?.role || "owner", workspace, reviewSection, clubSection, toolSection), Boolean(access));

  useEffect(() => {
    mountedRef.current = true;
    browserAccountRef.current = readBrowserAccountIdentity();
    void loadAdmin();
    const synchronizeAccount = () => {
      const identity = readBrowserAccountIdentity();
      if (identity === browserAccountRef.current) return;
      browserAccountRef.current = identity;
      clearAdminFormDrafts();
      invalidateAdminDataRequests();
      cancelAuthAction();
      setState({ authRequired: true });
      // Remount every private child panel after clearing the shell's cached data.
      window.location.reload();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === BROWSER_AUTH_SESSION_KEY || event.key === null) synchronizeAccount();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", synchronizeAccount);
    window.addEventListener("focus", synchronizeAccount);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", synchronizeAccount);
      window.removeEventListener("focus", synchronizeAccount);
      mountedRef.current = false;
      invalidateAdminDataRequests();
      cancelAuthAction();
    };
    // This one-time lifecycle boundary reads stable refs and state setters; rerunning it would restart the admin session load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!actionNotice) return;
    const timeout = window.setTimeout(() => {
      setActionNotice((current) => (current?.id === actionNotice.id ? null : current));
    }, 6000);
    return () => window.clearTimeout(timeout);
  }, [actionNotice]);

  function confirmAdminAction(message: string) {
    setActionNotice({ id: Date.now(), message });
  }

  useEffect(() => {
    if (access?.role !== "owner") return;
    let timer: number | undefined;
    let request: AbortController | null = null;
    const refreshCounts = () => {
      if (document.visibilityState !== "visible") return;
      request?.abort();
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        if (!readAdminSession()) return;
        const controller = new AbortController(); request = controller;
        setRefreshingCounts(true);
        const generation = dataGenerationRef.current, identity = readBrowserAccountIdentity();
        try {
          const data = await requestAdminJson("/api/admin/operations", { cache: "no-store", signal: controller.signal });
          if (!mountedRef.current || controller.signal.aborted || generation !== dataGenerationRef.current || identity !== readBrowserAccountIdentity()) return;
          if (!data.operations?.attention) throw new Error("Counts could not be confirmed.");
          setState(current => ({ ...current, operations: data.operations }));
          setCountRefreshError("");
        } catch {
          if (mountedRef.current && !controller.signal.aborted && generation === dataGenerationRef.current && identity === readBrowserAccountIdentity()) {
            setCountRefreshError("Counts could not refresh. Your saved changes are still recorded.");
          }
        } finally {
          if (mountedRef.current && request === controller) setRefreshingCounts(false);
        }
      }, 250);
    };
    window.addEventListener(ADMIN_DATA_CHANGED, refreshCounts);
    document.addEventListener("visibilitychange", refreshCounts);
    const interval = window.setInterval(refreshCounts, 60_000);
    return () => { window.removeEventListener(ADMIN_DATA_CHANGED, refreshCounts); document.removeEventListener("visibilitychange", refreshCounts); window.clearInterval(interval); window.clearTimeout(timer); request?.abort(); };
  }, [access?.role]);

  useEffect(() => {
    if (access?.role !== "owner") return;
    let controller: AbortController | null = null;
    const syncArchive = async (event: Event) => {
      const { action, items } = (event as CustomEvent<{ action: string; items: Array<{ kind: string; id: string }> }>).detail;
      if (!Array.isArray(items)) return;
      const applications = items.filter(item => item.kind === "club_application"), deals = items.filter(item => item.kind === "deal_request");
      if (!applications.length && !deals.length) return;
      if (action === "archive") {
        setState(current => ({ ...current,
          venueSignupRequests: (current.venueSignupRequests || []).filter(item => !applications.some(value => value.id === item.id)),
          dealRequests: (current.dealRequests || []).filter(item => !deals.some(value => value.id === item.id)),
        }));
      }
      controller?.abort(); const request = new AbortController(); controller = request;
      const generation = dataGenerationRef.current, identity = readBrowserAccountIdentity();
      const results = await Promise.allSettled([
        requestAdminJson("/api/admin/venue-signup-requests", { cache: "no-store", signal: request.signal }),
        requestAdminJson("/api/admin/deals", { cache: "no-store", signal: request.signal }),
      ]);
      if (!mountedRef.current || request.signal.aborted || generation !== dataGenerationRef.current || identity !== readBrowserAccountIdentity()) return;
      setState(current => ({ ...current,
        venueSignupRequests: results[0].status === "fulfilled" && Array.isArray(results[0].value?.requests) ? results[0].value.requests : current.venueSignupRequests,
        dealRequests: results[1].status === "fulfilled" && Array.isArray(results[1].value?.dealRequests) ? results[1].value.dealRequests : current.dealRequests,
      }));
      if (results.some(result => result.status === "rejected")) setCountRefreshError("Inbox updated. Refresh the dashboard to reload its queues.");
    };
    window.addEventListener(ADMIN_INBOX_ARCHIVE_CHANGED, syncArchive);
    return () => { controller?.abort(); window.removeEventListener(ADMIN_INBOX_ARCHIVE_CHANGED, syncArchive); };
  }, [access?.role]);

  function openDancerManagement(dancerId: string) {
    setRequestedDancerId(dancerId);
    openWorkspace("people", "admin-dancer-management");
  }

  const openLinkedAccount: OpenAccount = target => {
    if (access?.role !== "owner") return;
    if (target.kind === "dancer") openDancerManagement(target.id);
    else { setClubFilter("all"); setRequestedClubId(target.id); openWorkspace("clubs", "admin-club-" + target.id); }
  };

  function openClubOperations(venueId: string, section: AdminGuestSection) {
    setRequestedClubId(venueId);
    setGuestDestination(current => ({ venueId, section, revision: (current?.revision || 0) + 1 }));
    openWorkspace("clubs", "admin-guest-operations");
  }

  function cancelWorkspaceLoad() {
    workspaceLoadSequenceRef.current += 1;
    const active = workspaceLoadRef.current;
    active?.controller.abort();
    workspaceLoadRef.current = null;
    if (mountedRef.current) setLoadingWorkspace(null);
  }

  function invalidateAdminDataRequests() {
    dataGenerationRef.current += 1;
    adminLoadAbortRef.current?.abort();
    adminLoadAbortRef.current = null;
    if (mountedRef.current) setOverviewRefreshing(false);
    cancelWorkspaceLoad();
    return dataGenerationRef.current;
  }

  function beginAuthAction(): AdminClientRequest | null {
    if (!mountedRef.current || authActionInFlightRef.current) return null;
    authActionInFlightRef.current = true;
    const requestId = authActionSequenceRef.current + 1;
    authActionSequenceRef.current = requestId;
    authActionAbortRef.current?.abort();
    const controller = new AbortController();
    authActionAbortRef.current = controller;
    return { controller, requestId };
  }

  function isCurrentAuthAction(action: AdminClientRequest) {
    return mountedRef.current && !action.controller.signal.aborted && action.requestId === authActionSequenceRef.current;
  }

  function finishAuthAction(action: AdminClientRequest) {
    if (authActionAbortRef.current === action.controller) authActionAbortRef.current = null;
    if (action.requestId === authActionSequenceRef.current) authActionInFlightRef.current = false;
  }

  function cancelAuthAction() {
    authActionSequenceRef.current += 1;
    authActionAbortRef.current?.abort();
    authActionAbortRef.current = null;
    authActionInFlightRef.current = false;
  }

  const workspaceReady = Boolean(loadedWorkspaces[workspace]);
  useEffect(() => {
    if (!requestedPanel || !workspaceReady || isLoading || state.authRequired) return;
    const frame = window.requestAnimationFrame(() => {
      // Club deep links may land before the selected account has loaded.
      const panel = document.getElementById(requestedPanel)
        || (workspace === "clubs" && requestedPanel.startsWith("admin-club-") ? document.getElementById("admin-club-accounts") : null);
      if (!(panel instanceof HTMLElement)) return;
      if (panel instanceof HTMLDetailsElement) panel.open = true;
      for (let parent = panel.parentElement; parent; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
      }
      (panel.closest("#admin-club-accounts") ? panel : panel.querySelector<HTMLElement>("summary") || panel).focus({ preventScroll: true });
      panel.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [requestedPanel, workspace, workspaceReady, isLoading, state.authRequired]);

  function openWorkspace(nextWorkspace: AdminWorkspace, panel = "") {
    clearAdminSettingsHash();
    setRequestedTableTarget(null);
    if (panel === "admin-recent-accounts") setRecentOnly(true);
    const overdueMedia = panel === "admin-overdue-media";
    const stalled = panel === "admin-stalled-media";
    const kind = panel === "admin-tv-review" ? "video" : panel === "admin-photo-review" ? "photo" : "all";
    if (overdueMedia || stalled) panel = "admin-media-workbench";
    if (panel === "admin-urgent-reports" || panel === "admin-reports") {
      setReportFilter(panel === "admin-urgent-reports" ? "urgent" : "normal");
      panel = "admin-reports";
    }
    if (panel === "admin-support" || panel === "admin-answered") {
      setInboxTarget({ status: panel === "admin-answered" ? "answered" : "open" });
      panel = "admin-support";
    }
    if (["admin-setup-required", "admin-waiting-clubs", "admin-live-clubs"].includes(panel)) {
      setRequestedClubId("");
      setClubFilter(panel === "admin-setup-required" ? "setup" : panel === "admin-live-clubs" ? "live" : "waiting");
      setClubFilterRevision(n => n + 1);
      panel = "admin-club-accounts";
    }
    if (panel === "admin-corrections" || panel === "admin-working-now") {
      setRequestedClubId("");
      setRequestedDancerId("");
      setRosterTarget({ mode: panel });
      panel = "admin-dancer-management";
    }
    if (panel === "admin-billing-roster") setRequestedClubId("");
    if (["admin-club-requests", "admin-club-approval-history"].includes(panel)) nextWorkspace = "clubs";
    const section = adminSectionForPanel(nextWorkspace, panel);
    if (section && nextWorkspace === "approvals") setReviewSection(section);
    if (section && nextWorkspace === "clubs") setClubSection(section);
    if (section && nextWorkspace === "more") setToolSection(section);
    if (nextWorkspace === "approvals" && ["admin-review-queue", "admin-dancer-approvals", "admin-photo-review", "admin-tv-review"].includes(panel)) {
      panel = "admin-media-workbench";
    }
    if (workspace === "home" && nextWorkspace === "approvals" && panel === "admin-media-workbench") {
      setRequestedClubId("");
      setMediaQueue(previous => ({ revision: previous.revision + 1, hours: overdueMedia ? "24" : "0", kind, stalled }));
    }
    scrollPositions.current[workspace] = window.scrollY;
    setRequestedPanel(panel);
    setWorkspace(nextWorkspace);
    try { sessionStorage.setItem(`admin-workspace:${access?.userId}`, nextWorkspace); } catch {}
    void loadWorkspaceData(nextWorkspace, workspace === "home" && Boolean(panel) && nextWorkspace === "clubs");
    window.requestAnimationFrame(() => {
      if (!panel && workspace !== nextWorkspace && scrollPositions.current[nextWorkspace] != null) window.scrollTo({ top: scrollPositions.current[nextWorkspace]!, behavior: "instant" });
      else if (!panel) window.scrollTo({ top: 0, behavior: "instant" });
    });
  }

  async function openClubDealRequest(request: ClubDealRequest) {
    const identity = readBrowserAccountIdentity();
    const sequence = ++dealOpenSequenceRef.current;
    setDealOpenError("");
    try {
      const data = await requestAdminJson(`/api/admin/deals?venueId=${encodeURIComponent(request.venue_id)}`, { cache: "no-store", fallbackMessage: "Unable to open this deal request." });
      if (!mountedRef.current || identity !== readBrowserAccountIdentity() || sequence !== dealOpenSequenceRef.current) return;
      if (!Array.isArray(data.dealRequests) || !data.dealRequests.some((item: Record<string, unknown>) => item.id === request.id)) {
        setDealOpenError("This request is no longer pending. Refresh the request list.");
        window.dispatchEvent(new Event(ADMIN_DATA_CHANGED));
        return;
      }
      if (!(state.venues || []).some(venue => asText(venue.id) === request.venue_id)) completedWorkspaces.current.clubs = false;
      await loadWorkspaceData("clubs");
      if (!mountedRef.current || identity !== readBrowserAccountIdentity() || sequence !== dealOpenSequenceRef.current) return;
      setState(current => ({ ...current, clubDeals: data.clubDeals || current.clubDeals, dealRequests: [...(current.dealRequests || []).filter(item => item.venueId !== request.venue_id), ...data.dealRequests] }));
      setRequestedClubId(request.venue_id);
      setRequestedDealTarget(current => ({ id: request.id, venueId: request.venue_id, revision: (current?.revision || 0) + 1 }));
      openWorkspace("clubs", `admin-club-${request.venue_id}`);
    } catch (error) {
      if (mountedRef.current && identity === readBrowserAccountIdentity() && sequence === dealOpenSequenceRef.current) setDealOpenError(error instanceof Error ? error.message : "Unable to open this deal request.");
    }
  }

  function openClubChangeRequest(request: ClubChangeRequest) {
    // Refresh only review metadata; keep any unsaved club form values intact.
    setState(current => ({ ...current, venues: current.venues?.map(venue => asText(venue.id) === request.id ? {
      ...venue, page_review_status: request.page_review_status, page_review_notes: request.page_review_notes, page_reviewed_at: request.page_reviewed_at,
    } : venue) }));
    if (!(state.venues || []).some(venue => asText(venue.id) === request.id)) completedWorkspaces.current.clubs = false;
    setRequestedClubId(request.id);
    setOverviewRevision(value => value + 1);
    openWorkspace("clubs", `admin-club-${request.id}`);
  }

  function selectAuthMode(next: "login" | "signup") {
    if (next === mode) return;
    setAdminCode("");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setMode(next);
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "signup" && password !== confirmPassword) {
      setState({ authRequired: true, error: "Passwords do not match." });
      return;
    }
    const action = beginAuthAction();
    if (!action) return;
    const isSessionUnchanged = captureBrowserAuthSessionGuard();
    setIsSigningIn(true);
    setState({ authRequired: true });

    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        signal: action.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode, role: "admin", username, password, adminCode }),
      });
      const data = await response.json();
      if (!isCurrentAuthAction(action)) return;
      if (!response.ok || !data.ok) throw new Error(data.error || "Unable to sign in.");
      if (!data.session?.accessToken) throw new Error("Admin sign in requires a live session.");
      if (!isSessionUnchanged()) throw new Error("Your sign-in changed in another window. Please try again if you still want to switch accounts.");

      persistAdminSession(data.session, data.account);
      browserAccountRef.current = readBrowserAccountIdentity();
      await loadAdmin();
    } catch (error) {
      if (!isCurrentAuthAction(action)) return;
      setState({
        authRequired: true,
        error: error instanceof Error ? error.message : "Unable to sign in.",
      });
    } finally {
      if (isCurrentAuthAction(action)) setIsSigningIn(false);
      finishAuthAction(action);
    }
  }

  async function sendPasswordReset() {
    if (!username.trim()) {
      setState({ authRequired: true, error: "Enter your admin username first, then tap Forgot password." });
      return;
    }

    const action = beginAuthAction();
    if (!action) return;
    setIsResettingPassword(true);
    setState({ authRequired: true });

    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        signal: action.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "reset_password",
          role: "admin",
          username,
          emailRedirectTo:
            typeof window === "undefined"
              ? undefined
              : `${window.location.origin}/auth/callback?dancr_reset=1&role=admin&return_to=${encodeURIComponent("/admin")}`,
        }),
      });
      const data = await response.json();
      if (!isCurrentAuthAction(action)) return;
      if (!response.ok || !data.ok) throw new Error(data.error || "Unable to send reset email.");
      setState({
        authRequired: true,
        error: "Password reset email sent. Open the newest Mydancr email to continue.",
      });
    } catch (error) {
      if (!isCurrentAuthAction(action)) return;
      setState({
        authRequired: true,
        error: error instanceof Error ? error.message : "Unable to send reset email.",
      });
    } finally {
      if (isCurrentAuthAction(action)) setIsResettingPassword(false);
      finishAuthAction(action);
    }
  }

  function signOut() {
    clearAdminFormDrafts();
    setIsSigningOut(true);
    invalidateAdminDataRequests();
    cancelAuthAction();
    void revokeAdminSession();
    browserAccountRef.current = readBrowserAccountIdentity();
    setUsername("");
    setPassword("");
    setConfirmPassword("");
    setAdminCode("");
    setShowPassword(false);
    setWorkspace("home");
    setReviewSection("media");
    setClubSection("directory");
    setToolSection("support");
    setLoadedWorkspaces({});
    completedWorkspaces.current = {};
    setAccess(null);
    setLoadingWorkspace(null);
    setActionNotice(null);
    setCountRefreshError("");
    setRefreshingCounts(false);
    setStalledFiles(null);
    setClubPageChangeCount(null);
    setRequestedDancerId("");
    setRequestedClubId("");
    setRequestedTableTarget(null);
    setGuestDestination(null);
    setClubFilter("all");
    setRosterTarget(null);
    setInboxTarget(null);
    setReportFilter("all");
    setState({ authRequired: true, error: "Admin session ended. Sign in to continue." });
    setIsSigningIn(false);
    setIsResettingPassword(false);
    setIsSigningOut(false);
  }

  async function loadWorkspaceData(nextWorkspace: AdminWorkspace, refresh = false) {
    const dirtyClub = refresh && nextWorkspace === "clubs" && document.querySelector('#admin-clubs-directory-panel [data-admin-unsaved="true"]');
    if (nextWorkspace === "home" || (completedWorkspaces.current[nextWorkspace] && !refresh) || dirtyClub) {
      cancelWorkspaceLoad();
      return;
    }
    if (workspaceLoadRef.current?.workspace === nextWorkspace) return;

    cancelWorkspaceLoad();
    const sections = adminSectionsForWorkspace(nextWorkspace);
    const requestId = workspaceLoadSequenceRef.current + 1;
    workspaceLoadSequenceRef.current = requestId;
    const controller = new AbortController();
    const request: AdminWorkspaceRequest = {
      controller,
      generation: dataGenerationRef.current,
      requestId,
      workspace: nextWorkspace,
    };
    workspaceLoadRef.current = request;
    setLoadingWorkspace(nextWorkspace);
    setLoadedWorkspaces(current => ({ ...current, [nextWorkspace]: true }));
    const requestSession = readAdminSession();

    const isCurrentRequest = () => mountedRef.current
      && !controller.signal.aborted
      && workspaceLoadRef.current === request
      && request.generation === dataGenerationRef.current;

    try {
      const results = await Promise.allSettled(
        sections.map((section) => requestAdminJson(section.path, {
          signal: controller.signal,
          fallbackMessage: `${section.label} could not be loaded.`,
        }).then(data => { if (isCurrentRequest()) setState(current => ({ ...current, ...section.apply(data) })); return data; })),
      );
      if (!isCurrentRequest()) return;
      const authenticationFailure = results.find(
        (result) => result.status === "rejected" && isAdminAuthenticationError(result.reason),
      );
      if (authenticationFailure?.status === "rejected") {
        const message = authenticationFailure.reason instanceof Error
          ? authenticationFailure.reason.message
          : "Admin sign in required.";
        invalidateAdminDataRequests();
        if (clearAdminSession(requestSession)) browserAccountRef.current = readBrowserAccountIdentity();
        setState({
          authRequired: true,
          error: message,
        });
        return;
      }

      const update: Partial<AdminState> = { authRequired: false };
      const warnings: string[] = [];
      results.forEach((result, index) => {
        const section = sections[index];
        if (result.status === "fulfilled") {
          Object.assign(update, section.apply(result.value));
          return;
        }
        warnings.push(`${section.label}: ${result.reason instanceof Error ? result.reason.message : "This section could not be loaded."}`);
      });

      setState((current) => ({
        ...current,
        ...update,
        warnings: [
          ...(current.warnings || []).filter((warning) => !sections.some((section) => warning.startsWith(`${section.label}:`))),
          ...warnings,
        ],
      }));
      setLoadedWorkspaces((current) => ({ ...current, [nextWorkspace]: true }));
      completedWorkspaces.current[nextWorkspace] = warnings.length === 0;
    } catch (error) {
      if (!isCurrentRequest()) return;
      setState((current) => ({
        ...current,
        warnings: [
          ...(current.warnings || []).filter((warning) => !warning.startsWith(`${labelize(nextWorkspace)}:`)),
          `${labelize(nextWorkspace)}: ${error instanceof Error ? error.message : "Unable to load this workspace."}`,
        ],
      }));
      setLoadedWorkspaces((current) => ({ ...current, [nextWorkspace]: true }));
    } finally {
      if (workspaceLoadRef.current === request) {
        workspaceLoadRef.current = null;
        if (mountedRef.current) setLoadingWorkspace((current) => (current === nextWorkspace ? null : current));
      }
    }
  }

  async function loadAdmin() {
    const requestSession = readAdminSession();
    const generation = invalidateAdminDataRequests();
    const controller = new AbortController();
    adminLoadAbortRef.current = controller;
    // The workspace shell can be ready while its overview sections are still loading.
    setOverviewRefreshing(true);
    const isCurrentRequest = () => mountedRef.current
      && !controller.signal.aborted
      && adminLoadAbortRef.current === controller
      && generation === dataGenerationRef.current;

    if (!access) setIsLoading(true);
    setLoadingWorkspace(null);

    try {
      const workspaceAccess: WorkspaceAccess = await requestAdminJson("/api/admin/workspace", { signal: controller.signal });
      if (!isCurrentRequest()) return;
      setAccess(workspaceAccess);
      setState(current => ({ ...current, authRequired: false, venues: current.venues?.length ? current.venues : workspaceAccess.venues }));
      setIsLoading(false);
      if (!access) {
        try {
          const club = sessionStorage.getItem(`admin-club:${workspaceAccess.userId}`) || "";
          if (workspaceAccess.venues.some(venue => venue.id === club)) setRequestedClubId(club);
        } catch {}
      }
      if (workspaceAccess.role !== "owner") {
        if (workspaceAccess.role === "support") {
          const support = await requestAdminJson("/api/admin/support", { signal: controller.signal });
          if (isCurrentRequest()) setState(current => ({ ...current, supportThreads: support.threads || [] }));
        }
        return;
      }
      const sections = adminSectionsForWorkspace("home");
      const results = await Promise.allSettled(
        sections.map((section) => requestAdminJson(section.path, {
          signal: controller.signal,
          fallbackMessage: `${section.label} could not be loaded.`,
        }).then(data => { if (isCurrentRequest()) setState(current => ({ ...current, ...section.apply(data) })); return data; })),
      );
      if (!isCurrentRequest()) return;
      const authenticationFailure = results.find(
        (result) => result.status === "rejected" && isAdminAuthenticationError(result.reason),
      );

      if (authenticationFailure?.status === "rejected") {
        if (clearAdminSession(requestSession)) browserAccountRef.current = readBrowserAccountIdentity();
        setState({
          authRequired: true,
          error: authenticationFailure.reason instanceof Error
            ? authenticationFailure.reason.message
            : "Admin sign in required.",
        });
        return;
      }

      const nextState: AdminState = { authRequired: false };
      const warnings: string[] = [];

      results.forEach((result, index) => {
        const section = sections[index];
        if (result.status === "fulfilled") {
          Object.assign(nextState, section.apply(result.value));
          return;
        }

        const message = result.reason instanceof Error
          ? result.reason.message
          : "This section could not be loaded.";
        warnings.push(`${section.label}: ${message}`);
      });

      nextState.warnings = warnings;
      setState(current => ({ ...current, ...nextState }));
      setLoadedWorkspaces(current => ({ ...current, home: true }));
      if (access && workspace !== "home") await loadWorkspaceData(workspace, true);
      if (!access) {
        try {
          const emailDestination = adminReviewEmailDestination(new URLSearchParams(window.location.search).get("alert"));
          if (emailDestination && workspaceAccess.workspaces.includes(emailDestination.workspace)) {
            const section = adminSectionForPanel(emailDestination.workspace, emailDestination.panel);
            if (section && emailDestination.workspace === "clubs") setClubSection(section);
            if (section && emailDestination.workspace === "approvals") setReviewSection(section);
            if (section && emailDestination.workspace === "more") setToolSection(section);
            setRequestedPanel(emailDestination.panel); setWorkspace(emailDestination.workspace);
            void loadWorkspaceData(emailDestination.workspace);
          } else {
            const saved = sessionStorage.getItem(`admin-workspace:${workspaceAccess.userId}`) as AdminWorkspace;
            if (workspaceAccess.workspaces.includes(saved) && saved !== "home") {
              const section = savedAdminSection(saved, sessionStorage.getItem(`admin-section:${workspaceAccess.userId}:${saved}`));
              if (section && saved === "approvals") setReviewSection(section);
              if (section && saved === "clubs") setClubSection(section);
              if (section && saved === "more") setToolSection(section);
              setWorkspace(saved);
              void loadWorkspaceData(saved);
            }
          }
        } catch {}
      }
    } catch (error) {
      if (!isCurrentRequest()) return;
      const message = error instanceof Error ? error.message : "Unable to load admin dashboard.";
      if (!access || isAdminAuthenticationError(error)) {
        setState({ authRequired: true, error: message });
      } else {
        setState(current => ({ ...current, warnings: [message] }));
      }
    } finally {
      const isCurrent = isCurrentRequest();
      if (adminLoadAbortRef.current === controller) adminLoadAbortRef.current = null;
      if (isCurrent) {
        setOverviewRefreshing(false);
        setIsLoading(false);
      }
    }
  }

  useEffect(() => {
    if (!access) return;
    try { sessionStorage.setItem(`admin-club:${access.userId}`, requestedClubId); } catch {}
  }, [requestedClubId, access]);
  useEffect(() => {
    if (access?.role !== "owner") return;
    const section = workspace === "approvals" ? reviewSection : workspace === "clubs" ? clubSection : workspace === "more" ? toolSection : null;
    if (section) {
      try { sessionStorage.setItem(`admin-section:${access.userId}:${workspace}`, section); } catch {}
    }
  }, [access, workspace, reviewSection, clubSection, toolSection]);
  const needsSignIn = state.authRequired === true;
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (document.querySelector('[data-admin-unsaved="true"]')) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const showClubScope = access?.role === "reviewer" || access?.role === "billing"
    || access?.role === "owner" && (workspace === "approvals" && reviewSection === "media"
      || ["people", "money"].includes(workspace) || workspace === "clubs" && (clubSection === "guests" || clubSection === "tools"));
  const reportError = state.warnings?.find(warning => warning.startsWith("Reports:"));
  const reportsLocked = /authenticator|verification|verify|two.factor/i.test(reportError || "");
  // The Reports panel already shows the verification step and a link to staff security.
  const dashboardWarnings = (state.warnings || []).filter(warning => !reportsLocked || warning !== reportError);
  const workspaceCounts = adminWorkspaceCounts(state.operations);
  const setupCount = state.operations?.warnings.some(w => w.section === "Club setup") ? null : state.operations?.attention.venues;
  const pendingClubCount = state.operations?.warnings.some(warning => warning.section === "Club signup requests")
    ? null : state.operations?.attention.clubRequests;
  function updateClubRequests(venueSignupRequests: Array<Record<string, unknown>>) {
    setState(current => {
      const removed = (current.venueSignupRequests || []).filter(item => item.status === "pending").length
        - venueSignupRequests.filter(item => item.status === "pending").length;
      return { ...current, venueSignupRequests, operations: current.operations ? {
        ...current.operations, attention: { ...current.operations.attention,
          clubRequests: Math.max(0, current.operations.attention.clubRequests - removed),
          total: Math.max(0, current.operations.attention.total - removed),
        },
      } : current.operations };
    });
  }
  const clubRequestPanel = <><Panel id="admin-club-requests" title="Pending club requests" badge={
    (state.warnings || []).some(warning => warning.startsWith("Club signup requests:"))
      ? "Unavailable" : `${adminCountLabel(pendingClubCount)} awaiting approval`
  }>
    {(state.warnings || []).some(warning => warning.startsWith("Club signup requests:"))
      ? <p className="dashboard-error" role="alert">Club requests could not be loaded. <button className="dashboard-retry" type="button" onClick={() => loadAdmin()}>Try again</button></p>
      : <VenueSignupRequestQueue
      requests={state.venueSignupRequests || []}
      venues={state.venues || []}
      onRequestsChange={updateClubRequests}
      onVenuesChange={(venues) => setState(current => ({ ...current, venues,
        operations: current.operations ? { ...current.operations, counts: { ...current.operations.counts,
          clubs: current.operations.counts.clubs == null ? null : current.operations.counts.clubs + venues.length - (current.venues || []).length,
        } } : current.operations,
      }))}
      onClaimCodesChange={(venueClaimCodes) => setState(current => ({ ...current, venueClaimCodes }))}
      claimCodes={state.venueClaimCodes || []}
      onActionConfirmed={confirmAdminAction}
      onContinueSetup={venueId => { setResumeClub(venueId); setClubFilter("all"); setRequestedClubId(venueId); openWorkspace("clubs", "admin-club-" + venueId); }}
    />}
  </Panel><Panel id="admin-club-approval-history" title="Club approval history & resend links">
    <AdminClubApprovalHistory onActionConfirmed={confirmAdminAction} />
  </Panel></>;
  const dashboardDescription = isLoading
    ? "Loading live operations..."
    : needsSignIn
      ? state.error || "Admin sign in required."
      : dashboardWarnings.length
        ? `${dashboardWarnings.length} dashboard ${dashboardWarnings.length === 1 ? "section is" : "sections are"} temporarily unavailable. All other admin tools are ready.`
        : "Review requests, manage people and clubs, and check platform health.";

  return (
    <main className="admin-shell dashboard-shell-admin">
      <AdminStyles />
      {actionNotice ? (
        <div className="admin-action-toast" role="status" aria-live="polite" aria-atomic="true">
          <span aria-hidden="true">✓</span>
          <strong>{actionNotice.message}</strong>
          <button type="button" data-close-control="" aria-label="Dismiss confirmation" onClick={() => setActionNotice(null)}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
        </div>
      ) : null}
      <section className="dashboard-head admin-dashboard-head dashboard-identity-header" data-account-kind="admin" data-ready={Boolean(access && !isLoading && !needsSignIn)} aria-busy={isLoading || undefined}>
        <div className="dashboard-identity-back-row">
          <DashboardCloseButton
            fallbackHref={homeDiscoveryHref("tonight")}
            label="Back to MyDancr"
          />
          {!isLoading && !needsSignIn && access && <DashboardHelp key={access.userId} role={access.role === "owner" ? "admin" : access.role} accountId={access.userId}
            context={adminHelpContext(access.role, workspace, reviewSection, clubSection, toolSection)}
            onOpenChange={setHelpOpened}
            renderMessages={access.role === "owner" || access.role === "support" ? (active, close) => <AdminSupportInbox
              onAccount={access.role === "owner" ? link => { close(); openLinkedAccount(link); } : undefined}
              threads={state.supportThreads || []} accountId={access.userId} visible={active}
              onThreadsChange={supportThreads => setState(current => ({ ...current, supportThreads }))} /> : undefined} />}
        </div>
        <div className="dashboard-identity-row">
          <div className="dashboard-identity-avatar"><span className="admin-dashboard-identity" aria-hidden="true"><AdminDashboardIcon section="shield" /></span></div>
          <div className="dashboard-identity-copy">
            <span className="dashboard-identity-label">Platform operations</span>
            <h1>Admin dashboard</h1>
            <p className="dashboard-identity-subtitle">{dashboardDescription}</p>
          </div>
          {!isLoading && !needsSignIn && access && <>
            <div className="admin-dashboard-session" style={{ flexWrap: "wrap" }}>
              <a href="#admin-account-settings" onClick={() => { if (location.hash === "#admin-account-settings") window.dispatchEvent(new HashChangeEvent("hashchange")); }}>Account settings</a>
              <button className="admin-logout" type="button" onClick={signOut} disabled={isSigningOut}>
                {isSigningOut ? "Signing out…" : "Sign out"}
              </button>
            </div>
            <RefreshButton label="Refresh admin dashboard" busy={overviewRefreshing} disabled={isSigningOut} onClick={() => void loadAdmin()} />
          </>}
        </div>
      </section>

      {isLoading ? (
        <AdminDashboardLoadingState />
      ) : needsSignIn ? (
        <form className="admin-panel sign-in" data-registration={mode} onSubmit={signIn}>
          <div className="segmented" aria-label="Admin auth mode">
            <button className={mode === "login" ? "active" : ""} type="button" disabled={authBusy} onClick={() => selectAuthMode("login")}>
              Sign in
            </button>
            <button className={mode === "signup" ? "active" : ""} type="button" disabled={authBusy} onClick={() => selectAuthMode("signup")}>
              Create account
            </button>
          </div>
          {mode === "signup" ? (
            <label>
              Admin code (required)
              <input
                type="password"
                maxLength={256}
                aria-describedby="admin-code-note"
                value={adminCode}
                disabled={authBusy}
                onChange={(event) => setAdminCode(event.target.value)}
                autoComplete="one-time-code"
                required
              />
              <small id="admin-code-note">You need a private platform code to create an admin account.</small>
            </label>
          ) : null}
          <label>
            Admin username or email
            <input value={username} disabled={authBusy} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required />
          </label>
          <label>
            Password
            <span className="password-control">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                disabled={authBusy}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                minLength={mode === "signup" ? 6 : undefined}
                required
              />
              <button
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                type="button"
                disabled={authBusy}
                onClick={() => setShowPassword((value) => !value)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
            </span>
          </label>
          {mode === "signup" && (
            <>
              <PasswordRequirements password={password} />
              <PasswordField label="Confirm password" autoComplete="new-password" minLength={6} required
                value={confirmPassword} matchPassword={password} disabled={authBusy}
                onChange={event => setConfirmPassword(event.target.value)} />
            </>
          )}
          {mode === "login" ? (
            <button className="forgot-password" type="button" onClick={sendPasswordReset} disabled={authBusy}>
              {isResettingPassword ? "Sending reset email..." : "Forgot password?"}
            </button>
          ) : null}
          <button data-sign-in-action={mode === "login" || undefined} type="submit" aria-busy={authBusy} disabled={authBusy}>
            {isSigningIn ? "Working..." : mode === "signup" ? "Create admin account" : "Sign in"}
          </button>
        </form>
      ) : (
        <>
          <EmailNotificationGuidance accountId={String(readBrowserAuthSession()?.account?.id || "")} accountRole="admin" />
          {dashboardWarnings.length ? (
            <aside className="admin-warning" role="status" aria-live="polite">
              <div>
                <strong>Some admin data needs attention.</strong>
                <ul>
                  {dashboardWarnings.map((warning) => <li key={warning}>{warning}</li>)}
                </ul>
              </div>
              <button type="button" onClick={() => loadAdmin()} className="dashboard-retry" aria-label="Try again to load unavailable sections">Try again</button>
            </aside>
          ) : null}
          {access && <div className={`admin-context-bar${showClubScope ? "" : " is-search-only"}`}>
            {showClubScope && <label>Club<select id="admin-club-scope" value={requestedClubId} onChange={async event => { const nextClub = event.currentTarget.value;
              if (document.querySelector(".admin-guest-operations[data-saving=true]")) return;
              if (document.querySelector(".admin-guest-operations[data-unsaved=true]") && !await confirmDashboardAction("Discard the unsaved guest changes and switch clubs?", "Switch clubs", true)) return;
              if (!document.querySelector('.admin-review-detail[data-admin-unsaved="true"]') || await confirmDashboardAction("Discard unsaved review notes and change clubs?", "Discard notes", true)) setRequestedClubId(nextClub); }}><option value="">{workspace === "clubs" && clubSection === "guests" ? "Choose a club" : "All clubs"}</option>{access.venues.map(venue => <option key={String(venue.id)} value={String(venue.id)}>{String(venue.name)}</option>)}</select></label>}
            {(access.role === "owner" || access.role === "support") && <AdminGlobalSearch onAccount={access.role === "owner" ? openLinkedAccount : undefined} onOpen={result => {
              if (access.role !== "owner") return;
              if (result.type === "dancer") openDancerManagement(result.id);
              if (result.type === "table" && result.venueId) {
                setClubFilter("all");
                setRequestedClubId(result.venueId);
                setClubSection("directory");
                openWorkspace("clubs");
                setRequestedTableTarget({ id: result.id, venueId: result.venueId });
              } else if (result.venueId) openLinkedAccount({ kind: "club", id: result.venueId, label: result.label });
            }} />}
          </div>}
          {access?.role === "reviewer" && <AdminMediaWorkbench venueId={requestedClubId} userId={access.userId} onSaved={confirmAdminAction} />}
          {access?.role === "support" && <section id="admin-support" tabIndex={-1} aria-label="Messages"><AdminSupportInbox threads={state.supportThreads || []} accountId={access.userId} visible={!helpOpened} onThreadsChange={supportThreads => setState(current => ({ ...current, supportThreads }))} /></section>}
          {access?.role === "support" && <AdminInboxArchive supportOnly />}
          {access?.role === "billing" && <AdminVenueSubscriptions venues={access.venues.filter(venue => !requestedClubId || venue.id === requestedClubId)} />}
          {access?.role === "compliance" && <Panel id="admin-compliance" title="Safety & privacy cases" collapsible={false}><AdminCompliance visible={!helpOpened} /></Panel>}
          {access?.role === "owner" && <>
          <nav className="admin-workspace-nav" aria-label="Admin workspaces">
            {ADMIN_WORKSPACES.map((item) => {
              const count = item.id === "clubs"
                ? pendingClubCount == null || clubPageChangeCount == null || clubDealRequestCount == null || setupCount == null
                  ? null : pendingClubCount + clubPageChangeCount + clubDealRequestCount + setupCount
                : item.id === "home"
                  ? workspaceCounts.home.value == null || stalledFiles == null ? null : workspaceCounts.home.value + stalledFiles
                  : workspaceCounts[item.id].value;
              const showCount = ["home", "approvals", "clubs", "more"].includes(item.id) && (count == null || count > 0);
              return (
              <button
                key={item.id}
                type="button"
                className={workspace === item.id ? "active" : ""}
                aria-current={workspace === item.id ? "page" : undefined}
                onClick={() => openWorkspace(item.id)}
              >
                <AdminDashboardIcon section={item.id} />
                {item.label}
                {showCount ? <span className="admin-workspace-count" aria-label={count == null ? "Count unavailable" : `${adminCountLabel(count)} ${item.id === "clubs" ? "club tasks need attention" : workspaceCounts[item.id].label}`}>
                  {dashboardBadge(count)}
                </span> : null}
              </button>
            ); })}
          </nav>
          {countRefreshError ? <p className="dashboard-error" role="alert">{countRefreshError} <button type="button" onClick={() => window.dispatchEvent(new Event(ADMIN_DATA_CHANGED))} className="dashboard-retry" aria-label="Try again to load counts">Try again</button></p> : null}
          {loadedWorkspaces.home || workspace === "home" ? (
            <section hidden={workspace !== "home"} className="admin-retained-workspace">
              <AdminAttentionInbox operations={state.operations || null} refreshing={refreshingCounts} stalledFiles={stalledFiles} onOpenWorkspace={openWorkspace} onRefresh={() => window.dispatchEvent(new Event(ADMIN_DATA_CHANGED))}>
                <AdminUrgentWork onStalled={setStalledFiles} onOpen={openWorkspace} />
              </AdminAttentionInbox>
              <AdminHomeSummary operations={state.operations || undefined} onOpen={openWorkspace} />
              <details className="admin-secondary"><summary>Activity &amp; system overview</summary>
              <OperationsOverview
                operations={state.operations || null}
                monitoring={state.monitoring || null}
                onOpenWorkspace={openWorkspace}
              />
              <ActivityTimeline operations={state.operations || null} />
              </details>
            </section>
          ) : null}

          {workspace !== "home" && loadingWorkspace === workspace && !loadedWorkspaces[workspace]
            ? <AdminWorkspaceLoadingState workspace={workspace} />
            : null}

          {loadedWorkspaces.approvals ? (
            <section hidden={workspace !== "approvals"} className="admin-retained-workspace">
              <WorkspaceHeader
                title="Approvals"
                description="Media & reports. Find club applications, page changes and deals under Clubs."
              />
              <AdminSectionNav id="admin-review" label="Approval queues" items={ADMIN_REVIEW_SECTIONS} selected={reviewSection} onSelect={setReviewSection} />
              <section className="admin-grid">
                <section id="admin-review-media-panel" role="tabpanel" aria-labelledby="admin-review-media-tab" hidden={reviewSection !== "media"}>
                <div id="admin-media-workbench" tabIndex={-1}>
                  {mediaQueue.stalled ? <AdminStalledMedia key={requestedClubId} venueId={requestedClubId}
                    active={workspace === "approvals" && reviewSection === "media"}
                    onBack={() => setMediaQueue(previous => ({ ...previous, stalled: false }))} /> :
                  <AdminMediaWorkbench key={mediaQueue.revision} initialHours={mediaQueue.hours} initialKind={mediaQueue.kind} venueId={requestedClubId} userId={access.userId} active={workspace === "approvals" && reviewSection === "media"} onSaved={confirmAdminAction} />}
                </div>
                </section>
                <section id="admin-review-reports-panel" role="tabpanel" aria-labelledby="admin-review-reports-tab" hidden={reviewSection !== "reports"}>
                <Panel id="admin-reports" title="Reports" collapsible={false} badge={reportError ? reportsLocked ? "Locked" : "Unavailable" : state.reports ? state.reports.length + " open" : "Loading"}>
                  {reportError ? <div role="status">{reportsLocked ? <>Verify your authenticator to view reports. <a href="#admin-staff-security" onClick={() => { if (location.hash === "#admin-staff-security") window.dispatchEvent(new HashChangeEvent("hashchange")); }}>Staff security</a></> : "Reports could not be loaded."} <button type="button" onClick={() => void loadWorkspaceData("approvals", true)}>Retry reports</button></div> : !state.reports ? <p role="status">Loading reports…</p> : <>
                  <label className="admin-filter">Priority
                    <select value={reportFilter} onChange={event => setReportFilter(event.target.value)}>
                      <option value="all">All open reports</option><option value="urgent">Urgent</option><option value="normal">Other reports</option>
                    </select>
                  </label>
                  <ReportManager
                    priority={reportFilter}
                    active={workspace === "approvals" && reviewSection === "reports"}
                    reports={state.reports || []}
                    onReportsChange={(reports) => setState((current) => ({ ...current, reports }))}
                  />
                  </>}
                </Panel>
                </section>
              </section>
            </section>
          ) : null}

          {loadedWorkspaces.people ? (
            <section hidden={workspace !== "people"} className="admin-retained-workspace">
              <WorkspaceHeader
                title="People"
                description="Find a dancer, review their profile, or manage other accounts."
              />
              <section className="admin-grid">
                <Panel id="admin-dancer-management" title="Dancer management" badge={`${adminCountLabel(state.operations?.counts?.dancers)} profiles`}>
                  <DancerDirectory
                    rosterTarget={rosterTarget}
                    onProfileClose={() => setRequestedDancerId("")}
                    requestedDancerId={requestedDancerId}
                    requestedClubId={requestedClubId}
                    onClubChange={setRequestedClubId}
                    onActionConfirmed={confirmAdminAction}
                  />
                </Panel>
                <Panel id="admin-recent-accounts" title="Recent accounts">
                  <AccountOverview recentOnly={recentOnly} onRecentChange={setRecentOnly} onAccount={openLinkedAccount} operations={state.operations || null} />
                </Panel>
                <Panel title="Customer subscriptions" badge={state.subscriptions ? state.subscriptions.length + " tracked" : "—"}>
                  <ListPreview items={state.subscriptions} empty="No customer subscriptions returned." />
                </Panel>
                <Panel title="Sales agents">
                  <AdminSalesAgentPanel onActionConfirmed={confirmAdminAction} />
                </Panel>
              </section>
            </section>
          ) : null}

            <section hidden={workspace !== "clubs"} className="admin-retained-workspace">
              {loadedWorkspaces.clubs && <>
              <WorkspaceHeader
                title="Clubs"
                description="Manage a club or open its requests and tools."
              />
              <AdminSectionNav id="admin-clubs" label="Club management" items={ADMIN_CLUB_SECTIONS} selected={clubSection} onSelect={setClubSection} />
              </>}
              <section id="admin-clubs-requests-panel" role="tabpanel" aria-labelledby="admin-clubs-requests-tab" hidden={clubSection !== "requests"}>
                <AdminClubDealRequests key={`deals:${access.userId}`} visible={workspace === "clubs" && clubSection === "requests"} onOpen={openClubDealRequest} onCountChange={setClubDealRequestCount} />
                {dealOpenError && (workspace === "clubs" && clubSection === "requests") ? <p role="alert">{dealOpenError}</p> : null}
                <AdminClubChangeRequests key={access.userId} visible={workspace === "clubs" && clubSection === "requests"} onOpen={openClubChangeRequest} onCountChange={setClubPageChangeCount} />

                {loadedWorkspaces.clubs && clubRequestPanel}
              </section>
              {loadedWorkspaces.clubs && <section className="admin-grid">
                <section id="admin-clubs-directory-panel" role="tabpanel" aria-labelledby="admin-clubs-directory-tab" hidden={clubSection !== "directory"}>
                <div id="admin-club-accounts" tabIndex={-1} className="admin-panel club-accounts-panel">
                  {loadingWorkspace === "clubs" && (!state.venues || !state.clubDeals)
                    ? <AdminWorkspaceLoadingState workspace="clubs" />
                    : <VenueManager
                    overviewRevision={overviewRevision}
                    resumeClub={resumeClub} onResume={() => setResumeClub("")} stage={clubFilter} setStage={setClubFilter} filterRevision={clubFilterRevision}
                    onApplications={() => openWorkspace("clubs", "admin-club-requests")}
                    clubDeals={state.clubDeals || []}
                    dealRequests={state.dealRequests || []}
                    onClubDealsChange={(clubDeals) => setState(current => {
                      const updated = new Set(clubDeals.filter(deal => deal.isActive).map(deal => deal.venueId));
                      const previous = new Set(current.clubDeals?.filter(deal => deal.isActive).map(deal => deal.venueId));
                      return { ...current, clubDeals, venues: current.venues?.map(venue =>
                        previous.has(venue.id) === updated.has(venue.id) ? venue : { ...venue, has_active_club_deal: updated.has(venue.id) }) };
                    })}
                    onDealRequestsChange={(dealRequests) => setState(current => ({ ...current, dealRequests }))}
                    onActionConfirmed={confirmAdminAction}
                    venues={state.venues || []}
                    onOpenOperations={openClubOperations}
                    requestedClubId={requestedClubId}
                    requestedDealTarget={requestedDealTarget}
                    requestedTableTarget={requestedTableTarget}
                    onClubChange={id => { setRequestedPanel(""); setRequestedTableTarget(null); setRequestedClubId(id); }}
                    claimCodes={state.venueClaimCodes || []}
                    onVenuesChange={(venues) => setState((current) => ({ ...current, venues }))}
                    onVenueDeleted={venueId => {
                      setState(current => ({
                        ...current,
                        venues: current.venues?.filter(venue => venue.id !== venueId),
                        venueClaimCodes: current.venueClaimCodes?.filter(code => code.venueId !== venueId),
                        clubDeals: current.clubDeals?.filter(deal => deal.venueId !== venueId),
                        dealRequests: current.dealRequests?.filter(item => item.venueId !== venueId),
                      }));
                      setAccess(current => current && ({ ...current, venues: current.venues.filter(venue => venue.id !== venueId) }));
                      setRequestedClubId(current => current === venueId ? "" : current);
                      window.dispatchEvent(new Event(ADMIN_DATA_CHANGED));
                    }}
                    onClaimCodesChange={(venueClaimCodes) => setState((current) => ({ ...current, venueClaimCodes }))}
                  />}
                </div>
                </section>
                <section id="admin-clubs-guests-panel" role="tabpanel" aria-labelledby="admin-clubs-guests-tab" hidden={clubSection !== "guests"}>
                <div id="admin-guest-operations" className="admin-panel" tabIndex={-1}>
                  <AdminGuestOperations active={workspace === "clubs" && clubSection === "guests"} key={guestDestination?.revision || 0} initialVenueId={requestedClubId} initialSection={guestDestination?.section} venues={access.venues} onActionConfirmed={confirmAdminAction} />
                </div>
                </section>
                <section id="admin-clubs-tools-panel" role="tabpanel" aria-labelledby="admin-clubs-tools-tab" hidden={clubSection !== "tools"}>
                <Panel id="admin-deal-attribution" title="Deal attribution">
                  <DealActivityManager key={requestedClubId} venueId={requestedClubId} venueName={access.venues.find(v => v.id === requestedClubId)?.name as string | undefined} active={workspace === "clubs" && clubSection === "tools"} initialActivity={state.deals || []} deals={state.clubDeals || []} />
                </Panel>
                <Panel id="admin-tap-stickers" title="Dancer Check-In Tags" badge={`${adminCountLabel(state.operations?.counts?.tapStickers)} tags`}>
                  <p>Dancer check-in taps start Working Now for {NFC_WORKING_WINDOW_HOURS} hours, followed by a {NFC_COOLDOWN_HOURS}-hour cooldown at that club. Tapping again does not extend the session. After checkout, dancers can tap into another approved club if its own cooldown is clear. Manage customer roster NFC stickers in the club account.</p>
                  <AdminNfcInventoryPanel key={requestedClubId} scopedVenueId={requestedClubId || undefined} />
                </Panel>
                </section>
              </section>}
            </section>

          {loadedWorkspaces.money ? (
            <section id="admin-billing-roster" tabIndex={-1} hidden={workspace !== "money"} className="admin-retained-workspace">
              <WorkspaceHeader
                title="Club subscriptions"
                description="Find clubs by name or city and check their page status."
              />
              <AdminVenueSubscriptions venues={state.warnings?.some(warning => warning.startsWith("Clubs:")) ? undefined : state.venues?.filter(venue => !requestedClubId || venue.id === requestedClubId)} />
            </section>
          ) : null}

          {loadedWorkspaces.more ? (
            <section hidden={workspace !== "more"} className="admin-retained-workspace">
              <WorkspaceHeader
                title="Tools"
                description="Messages, platform tools, staff access and archived items."
              />
              <AdminSectionNav id="admin-tools" label="Admin tools" items={ADMIN_TOOL_SECTIONS} selected={toolSection} onSelect={setToolSection} />
              <section className="admin-grid">
                <section id="admin-tools-support-panel" role="tabpanel" aria-labelledby="admin-tools-support-tab" hidden={toolSection !== "support"}>
                <Panel id="admin-support" title="Support Inbox" collapsible={false} badge={`${adminCountLabel(state.operations?.warnings.some(w => w.section === "Support inbox") ? null : state.operations?.attention.support)} open`}>
                  <AdminSupportInbox
                    threads={state.supportThreads || []}
                    accountId={access.userId}
                    target={inboxTarget}
                    onAccount={openLinkedAccount}
                    visible={workspace === "more" && toolSection === "support" && !helpOpened}
                    onThreadsChange={(supportThreads) => setState((current) => ({ ...current, supportThreads }))}
                  />
                </Panel>
                <Panel title="Pickup requests" badge="Club contact forms">
                  <p>Review contact forms sent to club managers for pickup coordination.</p>
                  <Link className="primary-link" href="/pickups">Open pickup requests →</Link>
                </Panel>
                </section>
                <section id="admin-tools-compliance-panel" role="tabpanel" aria-labelledby="admin-tools-compliance-tab" hidden={toolSection !== "compliance"}>
                  <Panel id="admin-compliance" title="Safety & privacy operations" collapsible={false}>
                    <button type="button" onClick={() => openWorkspace("more", "admin-dmca")}>Copyright / DMCA →</button>
                <AdminCompliance visible={workspace === "more" && toolSection === "compliance"} />
                  </Panel>
                </section>
                <section id="admin-tools-platform-panel" role="tabpanel" aria-labelledby="admin-tools-platform-tab" hidden={toolSection !== "platform"}>
                <Panel id="admin-dmca" title="Copyright / DMCA" badge={`${adminCountLabel(state.operations?.attention.dmca)} open`}>
                  <AdminDmcaPanel active={workspace === "more" && toolSection === "platform"} />
                </Panel>
                <MonitoringPanel monitoring={state.monitoring || null} />
                <Panel id="admin-rankings" title="Rankings" badge={`${adminCountLabel(state.operations?.analytics.activeDancers)} approved dancers`}>
                  <RankingManager />
                </Panel>
                <Panel id="admin-pilot-analytics" title="Pilot analytics">
                  <AdminPilotAnalytics venues={state.venues || []} onActionConfirmed={confirmAdminAction} />
                </Panel>
                </section>
                <section id="admin-tools-team-panel" role="tabpanel" aria-labelledby="admin-tools-team-tab" hidden={toolSection !== "team"}>
                  <Panel id="admin-staff-access" title="Staff permissions"><AdminStaffPermissions access={access} onSaved={confirmAdminAction} /></Panel>
                </section>
                <section id="admin-tools-history-panel" role="tabpanel" aria-labelledby="admin-tools-history-tab" hidden={toolSection !== "history"}>
                  <Panel id="admin-inbox-archive" title="Archived items"><AdminInboxArchive /></Panel>
                </section>
              </section>
            </section>
          ) : null}
          </>}
          {access && <AdminAccountSettings key={access.userId} accountId={access.userId} />}
        </>
      )}
    </main>
  );
}

function AdminDashboardLoadingState() {
  return (
    <section className="admin-dashboard-loading" aria-busy="true" aria-label="Loading admin dashboard">
      <span className="dashboard-sr-only">Loading admin dashboard</span>
      <div className="admin-dashboard-loading-command">
        <span className="admin-dashboard-loading-pill" />
        <div className="admin-dashboard-loading-copy">
          <span />
          <span />
          <span />
        </div>
      </div>
      <div className="admin-dashboard-loading-actions">
        <span />
        <span />
      </div>
      <div className="admin-dashboard-loading-metrics">
        <span />
        <span />
        <span />
      </div>
    </section>
  );
}

function AdminWorkspaceLoadingState({ workspace }: { workspace: AdminWorkspace }) {
  return (
    <section className="admin-workspace-loading" aria-busy="true" aria-live="polite">
      <span className="dashboard-sr-only">Loading {labelize(workspace)} workspace</span>
      <header>
        <span className="admin-workspace-loading-line wide" />
        <span className="admin-workspace-loading-line" />
      </header>
      <div>
        <span />
        <span />
        <span />
      </div>
    </section>
  );
}

function useAdminCommercialEditorState(dirty: boolean, busy: boolean, onChange?: (state: { dirty: boolean; busy: boolean }) => void) {
  const callback = useRef(onChange);
  callback.current = onChange;
  useEffect(() => { callback.current?.({ dirty, busy }); }, [dirty, busy]);
}

function AdminClubDealManager({
  scopedVenueId,
  onEditorStateChange,
  venues,
  clubDeals,
  dealRequests,
  onClubDealsChange,
  onDealRequestsChange,
  onActionConfirmed,
}: {
  scopedVenueId?: string;
  onEditorStateChange?: (state: { dirty: boolean; busy: boolean }) => void;
  venues: Array<Record<string, unknown>>;
  clubDeals: Array<Record<string, unknown>>;
  dealRequests: Array<Record<string, unknown>>;
  onClubDealsChange: (clubDeals: Array<Record<string, unknown>>) => void;
  onDealRequestsChange: (dealRequests: Array<Record<string, unknown>>) => void;
  onActionConfirmed: (message: string) => void;
}) {
  const preset = defaultClubDealOfferPreset();
  const draftScope = scopedVenueId || "all";
  const [recoveredDraft] = useState(() => {
    const draft = loadAdminFormDraft("club-deal", draftScope);
    if (!draft || (scopedVenueId && draft.venueId !== scopedVenueId)
      || (draft.dealId && !clubDeals.some(deal => deal.id === draft.dealId && deal.venueId === draft.venueId))) return null;
    return draft;
  });
  const [initialSavedDeal] = useState(() => {
    const selection = loadAdminFormDraft("club-deal-selection", draftScope);
    const availableDeals = clubDeals.filter(deal => asText(deal.venueId) === scopedVenueId);
    return availableDeals.find(deal => deal.id === selection?.dealId) || (availableDeals.length === 1 ? availableDeals[0] : null);
  });
  const [venueId, setVenueId] = useState(recoveredDraft?.venueId || scopedVenueId || "");
  const [isDirty, setIsDirty] = useState(Boolean(recoveredDraft));
  const [dealId, setDealId] = useState(recoveredDraft?.dealId ?? asText(initialSavedDeal?.id));
  const [requestId, setRequestId] = useState(recoveredDraft?.requestId || "");
  const [dealTitle, setDealTitle] = useState<string>(recoveredDraft?.dealTitle ?? (asText(initialSavedDeal?.dealTitle) || preset.title));
  const [dealDescription, setDealDescription] = useState<string>(recoveredDraft?.dealDescription ?? (asText(initialSavedDeal?.dealDescription) || preset.description));
  const [dealTerms, setDealTerms] = useState<string>(recoveredDraft?.dealTerms ?? (initialSavedDeal ? asText(initialSavedDeal.dealTerms) : preset.terms));
  const [sortOrder, setSortOrder] = useState(recoveredDraft?.sortOrder ?? String(initialSavedDeal?.sortOrder ?? "0"));
  const [isActive, setIsActive] = useState(recoveredDraft?.isActive ?? initialSavedDeal?.isActive === true);
  const [status, setStatus] = useState(recoveredDraft ? "Your unfinished deal was restored. Review it before saving." : "");
  const [isSaving, setIsSaving] = useState(false);
  useAdminCommercialEditorState(isDirty, isSaving, onEditorStateChange);
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);
  const venueDeals = clubDeals
    .filter((deal) => asText(deal.venueId) === venueId)
    .sort((left, right) => Number(left.sortOrder || 0) - Number(right.sortOrder || 0));
  const openDealRequests = dealRequests.filter((request) => (!scopedVenueId || asText(request.venueId) === scopedVenueId) && (request.status === "pending" || request.status === "under_review"));

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      actionInFlightRef.current = false;
    };
  }, []);

  function beginDealAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = actionSequenceRef.current + 1;
    actionSequenceRef.current = requestId;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { controller, requestId };
  }

  function isCurrentDealAction(request: { controller: AbortController; requestId: number }) {
    return mountedRef.current && !request.controller.signal.aborted && request.requestId === actionSequenceRef.current;
  }

  function finishDealAction(request: { controller: AbortController; requestId: number }) {
    if (actionAbortRef.current === request.controller) actionAbortRef.current = null;
    if (request.requestId === actionSequenceRef.current) actionInFlightRef.current = false;
    if (mountedRef.current && request.requestId === actionSequenceRef.current) setIsSaving(false);
  }

  function resetEditor(nextVenueId = venueId) {
    saveAdminFormDraft("club-deal", draftScope, null);
    saveAdminFormDraft("club-deal-selection", draftScope, null);
    setVenueId(nextVenueId);
    setIsDirty(false);
    setDealId("");
    setRequestId("");
    setDealTitle(preset.title);
    setDealDescription(preset.description);
    setDealTerms(preset.terms);
    setSortOrder(String(clubDeals.filter((deal) => asText(deal.venueId) === nextVenueId).length * 10));
    setIsActive(false);
    setStatus("");
  }

  function editDeal(deal: Record<string, unknown>) {
    saveAdminFormDraft("club-deal", draftScope, null);
    saveAdminFormDraft("club-deal-selection", draftScope, { venueId: asText(deal.venueId), dealId: asText(deal.id) });
    setIsDirty(false);
    setRequestId("");
    setDealId(asText(deal.id));
    setDealTitle(asText(deal.dealTitle) || preset.title);
    setDealDescription(asText(deal.dealDescription) || (CLUB_DEAL_OFFER_PRESETS.find((offer) => offer.title === asText(deal.dealTitle)) || preset).description);
    setDealTerms(asText(deal.dealTerms) || preset.terms);
    setSortOrder(String(Number(deal.sortOrder || 0)));
    setIsActive(deal.isActive === true);
    setStatus("");
  }

  function prepareDealRequest(dealRequest: Record<string, unknown>) {
    setIsDirty(true);
    const nextVenueId = asText(dealRequest.venueId);
    const linkedDeal = clubDeals.find((deal) => asText(deal.id) === asText(dealRequest.linkedDealId));
    const requestedPreset = CLUB_DEAL_OFFER_PRESETS.find((offer) => offer.title === asText(dealRequest.offerTitle)) || preset;
    setVenueId(nextVenueId);
    setRequestId(asText(dealRequest.id));
    setDealId(linkedDeal ? asText(linkedDeal.id) : "");
    setDealTitle(linkedDeal ? asText(linkedDeal.dealTitle) || requestedPreset.title : requestedPreset.title);
    setDealDescription(linkedDeal ? asText(linkedDeal.dealDescription) || requestedPreset.description : requestedPreset.description);
    setDealTerms(linkedDeal ? asText(linkedDeal.dealTerms) || requestedPreset.terms : requestedPreset.terms);
    setSortOrder(linkedDeal ? String(Number(linkedDeal.sortOrder || 0)) : String(clubDeals.filter((deal) => asText(deal.venueId) === nextVenueId).length * 10));
    setIsActive(linkedDeal?.isActive === true);
    saveAdminFormDraft("club-deal", draftScope, {
      venueId: nextVenueId, requestId: asText(dealRequest.id), dealId: linkedDeal ? asText(linkedDeal.id) : "",
      dealTitle: linkedDeal ? asText(linkedDeal.dealTitle) || requestedPreset.title : requestedPreset.title,
      dealDescription: linkedDeal ? asText(linkedDeal.dealDescription) || requestedPreset.description : requestedPreset.description,
      dealTerms: linkedDeal ? asText(linkedDeal.dealTerms) || requestedPreset.terms : requestedPreset.terms,
      sortOrder: linkedDeal ? String(Number(linkedDeal.sortOrder || 0)) : String(clubDeals.filter(deal => asText(deal.venueId) === nextVenueId).length * 10),
      isActive: linkedDeal?.isActive === true,
    });
    setStatus("Request loaded. Review the guest offer before publishing.");
  }

  function keepDealDraft(form: HTMLFormElement) {
    const values = new FormData(form);
    const selectedTitle = String(values.get("dealTitle") || "");
    const selectedPreset = CLUB_DEAL_OFFER_PRESETS.find(offer => offer.title === selectedTitle) || preset;
    const changedOffer = selectedTitle !== dealTitle;
    const saved = saveAdminFormDraft("club-deal", draftScope, {
      venueId, dealId, requestId, dealTitle: selectedTitle,
      dealDescription: changedOffer ? selectedPreset.description : String(values.get("dealDescription") || ""),
      dealTerms: changedOffer ? selectedPreset.terms : String(values.get("dealTerms") || ""),
      sortOrder: String(values.get("sortOrder") || "0"), isActive: values.has("isActive"),
    });
    if (!saved) setStatus("Draft recovery is unavailable in this browser. Save before refreshing.");
  }

  function chooseOffer(nextTitle: string) {
    const offer = CLUB_DEAL_OFFER_PRESETS.find((candidate) => candidate.title === nextTitle) || preset;
    setDealTitle(offer.title);
    setDealDescription(offer.description);
    setDealTerms(offer.terms);
  }

  async function saveDeal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!venueId) return setStatus("Choose the contracted club first.");
    const request = beginDealAction();
    if (!request) return;
    setIsSaving(true);
    setStatus(isActive ? "Publishing the contract Club Deal…" : "Saving the contract Club Deal…");
    try {
      const data = await requestAdminJson("/api/admin/deals", {
        method: "POST",
        signal: request.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "upsert_contract_deal",
          venueId,
          dealId: dealId || null,
          requestId: requestId || null,
          dealTitle,
          dealDescription,
          dealTerms,
          isActive,
          sortOrder: Number(sortOrder || 0),
        }),
        fallbackMessage: "Unable to save the contract Club Deal.",
      });
      if (!isCurrentDealAction(request)) return;
      saveAdminFormDraft("club-deal", draftScope, null);
      saveAdminFormDraft("club-deal-selection", draftScope, { venueId, dealId: asText(data.deal?.id) });
      setIsDirty(false);
      onClubDealsChange(data.clubDeals || []);
      onDealRequestsChange(data.dealRequests || dealRequests);
      setDealId(asText(data.deal?.id));
      if (isActive) setRequestId("");
      const message = isActive ? "Contract Club Deal published by MyDancr." : "Contract Club Deal saved as an unpublished draft.";
      setStatus(message);
      onActionConfirmed(message);
    } catch (error) {
      if (!isCurrentDealAction(request)) return;
      setStatus(error instanceof Error ? error.message : "Unable to save the contract Club Deal.");
    } finally {
      finishDealAction(request);
    }
  }

  async function removeDeal(deal: Record<string, unknown>) {
    const targetVenueId = asText(deal.venueId);
    const targetDealId = asText(deal.id);
    if (!targetVenueId || !targetDealId) return setStatus("Choose a saved Club Deal first.");
    const removesLastLiveDeal = deal.isActive === true && !clubDeals.some((candidate) => candidate.venueId === targetVenueId && candidate.id !== targetDealId && candidate.isActive === true);
    const visibilityNote = removesLastLiveDeal ? " This is the last live deal, so the club will be hidden from public listings until another deal is published." : "";
    if (!await confirmDashboardAction(`Remove ${asText(deal.dealTitle) || "this Club Deal"}? Guests will no longer be able to claim it. Past redemptions and payment records will be kept.${visibilityNote}`, "Remove deal", true)) return;
    const request = beginDealAction();
    if (!request) return;
    setIsSaving(true);
    setStatus("Removing Club Deal…");
    try {
      const data = await requestAdminJson("/api/admin/deals", {
        method: "POST",
        signal: request.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "remove_contract_deal", venueId: targetVenueId, dealId: targetDealId }),
        fallbackMessage: "Unable to remove the Club Deal.",
      });
      if (!isCurrentDealAction(request)) return;
      onClubDealsChange(data.clubDeals || []);
      onDealRequestsChange(data.dealRequests || dealRequests);
      if (targetDealId === dealId) resetEditor(venueId);
      const message = "Club Deal removed. Past redemptions and payment records have been kept.";
      setStatus(message);
      onActionConfirmed(message);
    } catch (error) {
      if (!isCurrentDealAction(request)) return;
      setStatus(error instanceof Error ? error.message : "Unable to remove the Club Deal.");
    } finally {
      finishDealAction(request);
    }
  }

  async function rejectDealRequest(dealRequest: Record<string, unknown>) {
    const reason = (await promptDashboardAction("Why is this Club Deal request not approved? This note will be visible to the club.", { field: "Reason for the club", action: "Reject request", danger: true }))?.trim();
    if (!reason) return;
    const request = beginDealAction();
    if (!request) return;
    setIsSaving(true);
    setStatus("Rejecting Club Deal request…");
    try {
      const data = await requestAdminJson("/api/admin/deals", {
        method: "POST",
        signal: request.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "review_deal_request",
          requestId: asText(dealRequest.id),
          venueId: asText(dealRequest.venueId),
          status: "rejected",
          decisionNote: reason,
        }),
        fallbackMessage: "Unable to reject the Club Deal request.",
      });
      if (!isCurrentDealAction(request)) return;
      onDealRequestsChange(data.dealRequests || []);
      if (requestId === asText(dealRequest.id)) resetEditor();
      setStatus("Club Deal request rejected with an audit note.");
      onActionConfirmed("Club Deal request rejected.");
    } catch (error) {
      if (!isCurrentDealAction(request)) return;
      setStatus(error instanceof Error ? error.message : "Unable to reject the Club Deal request.");
    } finally {
      finishDealAction(request);
    }
  }

  async function approveDealRemoval(dealRequest: Record<string, unknown>) {
    const request = beginDealAction();
    if (!request) return;
    setIsSaving(true);
    setStatus("Approving Club Deal removal…");
    try {
      const data = await requestAdminJson("/api/admin/deals", {
        method: "POST", signal: request.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "approve_deal_removal", requestId: asText(dealRequest.id), venueId: asText(dealRequest.venueId) }),
        fallbackMessage: "Unable to approve this removal request.",
      });
      if (!isCurrentDealAction(request)) return;
      onClubDealsChange(data.clubDeals || []);
      onDealRequestsChange(data.dealRequests || []);
      if (dealId === asText(dealRequest.targetDealId)) resetEditor();
      setStatus("Removal approved. The Club Deal is no longer available to guests.");
      onActionConfirmed("Club Deal removal approved.");
    } catch (error) {
      if (isCurrentDealAction(request)) setStatus(error instanceof Error ? error.message : "Unable to approve this removal request.");
    } finally { finishDealAction(request); }
  }

  return (
    <section className="admin-club-deal-manager" aria-labelledby={`admin-club-deal-manager-heading-${scopedVenueId || "all"}`}>
      <div className="club-account-section-title">
        <h3 id={`admin-club-deal-manager-heading-${scopedVenueId || "all"}`}>Club deals</h3>
        <small>{venueDeals.filter(deal => deal.isActive === true).length} active</small>
      </div>
      <p>Use the admission offer authorized by the signed deal order. The club can view published offers and guest terms.</p>
        {!scopedVenueId || openDealRequests.length ? <section className="admin-deal-request-inbox" aria-labelledby={`admin-deal-request-inbox-heading-${scopedVenueId || "all"}`}>
          <div>
            <h3 id={`admin-deal-request-inbox-heading-${scopedVenueId || "all"}`}>Club deal requests</h3>
            <span>{openDealRequests.length} open</span>
          </div>
          {openDealRequests.map((dealRequest) => (
            <article key={asText(dealRequest.id)} id={`admin-deal-request-${asText(dealRequest.id)}`} tabIndex={-1}>
              <div>
                <strong>{asText((dealRequest.venue as Record<string, unknown> | null)?.name) || "Club"} · {dealRequest.requestType === "remove" ? "Remove: " : ""}{asText(dealRequest.offerTitle)}</strong>
                <small>{asText(dealRequest.requestNotes) || "No additional contract notes."}</small>
                {dealRequest.requestType === "remove" && clubDeals.some((deal) => deal.id === dealRequest.targetDealId && deal.isActive === true) && clubDeals.filter((deal) => deal.venueId === dealRequest.venueId && deal.isActive === true).length === 1 ? <small>Removing the last active deal hides this club. Dancer profiles, videos, and saved affiliations remain active.</small> : null}
              </div>
              <span>{dealRequest.status === "under_review" ? "Under review" : "New request"}</span>
              {dealRequest.requestType === "remove" ? <button data-dancr-action="danger" type="button" disabled={isSaving} onClick={() => void approveDealRemoval(dealRequest)}>Approve removal</button> : <button type="button" disabled={isSaving} onClick={() => prepareDealRequest(dealRequest)}>Prepare deal</button>}
              <button className="danger-action" type="button" disabled={isSaving} onClick={() => void rejectDealRequest(dealRequest)}>Reject</button>
            </article>
          ))}
          {!openDealRequests.length ? <p className="empty">No club Club Deal requests are waiting for review.</p> : null}
        </section> : null}
        <form className="admin-club-deal-form" data-admin-unsaved={isDirty} onSubmit={saveDeal} onChangeCapture={() => setIsDirty(true)} onChange={event => {
          if ((event.target as HTMLElement).getAttribute("name") !== "venueId") keepDealDraft(event.currentTarget);
        }}>
          <label hidden={Boolean(scopedVenueId)}>
            Contracted club
            <select name="venueId" value={venueId} disabled={isSaving || Boolean(scopedVenueId)} onChange={(event) => resetEditor(event.target.value)} required>
              <option value="">Choose club</option>
              {venues.map((venue) => <option key={asText(venue.id)} value={asText(venue.id)}>{asText(venue.name)}</option>)}
            </select>
          </label>
          <label>
            Deal offered
            <select name="dealTitle" value={dealTitle} disabled={isSaving} onChange={(event) => chooseOffer(event.target.value)}>
              {CLUB_DEAL_OFFER_PRESETS.map((offer) => <option key={offer.key} value={offer.title}>{offer.title}</option>)}
            </select>
          </label>
          <label className="wide">
            Public offer details
            <textarea name="dealDescription" required value={dealDescription} disabled={isSaving} onChange={(event) => setDealDescription(event.target.value)} maxLength={1200} rows={4} />
          </label>
          <label className="wide">
            Contract and guest terms
            <textarea name="dealTerms" value={dealTerms} disabled={isSaving} onChange={(event) => setDealTerms(event.target.value)} maxLength={1200} rows={4} />
          </label>
          <label>
            Display order
            <input name="sortOrder" type="number" min="0" max="1000" value={sortOrder} disabled={isSaving} onChange={(event) => setSortOrder(event.target.value)} />
          </label>
          <label className="admin-club-deal-publish-state">
            Publication state
            <span><input name="isActive" type="checkbox" checked={isActive} disabled={isSaving} onChange={(event) => setIsActive(event.target.checked)} /> Live on MyDancr</span>
          </label>
          {requestId ? <p className="admin-club-deal-request-link wide">This draft is linked to club request {requestId}. Publishing it will approve the request automatically.</p> : null}
          <div className="admin-club-deal-actions wide">
            <button aria-busy={isSaving} disabled={isSaving} type="submit">{isSaving ? "Saving…" : isActive ? "Publish contract deal" : "Save unpublished deal"}</button>
            {dealId ? <button className="secondary-action" disabled={isSaving} type="button" onClick={() => resetEditor(venueId)}>New deal</button> : null}
          </div>
        </form>
        {isDirty ? <small>Unsaved deal changes. Save the deal to apply them.</small> : null}
        {status ? <p role="status">{status}</p> : null}
        <div className="admin-club-deal-list">
          {venueDeals.map((deal) => (
            <div className={`admin-club-deal-item${asText(deal.id) === dealId ? " selected" : ""}`} key={asText(deal.id)}>
              <button className="admin-club-deal-edit" type="button" disabled={isSaving} onClick={() => editDeal(deal)} aria-label={`Edit ${asText(deal.dealTitle) || "Club Deal"}`}>
                <span><strong>{asText(deal.dealTitle) || "Club Deal"}</strong><small>{deal.isActive === true ? "Live" : "Unpublished"}</small></span>
                <em>Included with club subscription</em>
              </button>
              <button className="danger-action" type="button" disabled={isSaving} onClick={() => void removeDeal(deal)}>Remove deal</button>
            </div>
          ))}
          {venueId && !venueDeals.length ? <p className="empty">No contract Club Deals have been entered for this club.</p> : null}
        </div>
    </section>
  );
}

function AdminAttentionInbox({ operations, onOpenWorkspace, onRefresh, refreshing, stalledFiles = 0, children }: {
  children?: React.ReactNode;
  stalledFiles?: number | null;
  refreshing?: boolean; operations: AdminOperationsCenter | null; onOpenWorkspace: (workspace: AdminWorkspace, panel?: string) => void; onRefresh: () => void }) {
  const [showAllQueues, setShowAllQueues] = useState(false);
  const allItems = adminAttentionItems(operations);
  const primary = ["urgent", "reports", "support", "clubRequests", "clubPageChanges", "dealRequests", "venues"];
  const items = allItems.filter(item => showAllQueues || item.value == null || item.value > 0)
    .sort((a, b) => (primary.includes(a.key) ? primary.indexOf(a.key) : 99) - (primary.includes(b.key) ? primary.indexOf(b.key) : 99));
  const allClear = allItems.every(item => item.value === 0);
  const overdueUnknown = operations?.warnings.some(warning => warning.section.startsWith("Overdue "));
  return <section className="operations-center admin-attention-inbox" aria-label="Messages and requests" data-needs-attention={!allClear || undefined}>
    <header className="operations-status-line"><div><h2>Needs attention</h2><p>All clubs</p></div>
      <div className="admin-attention-controls">
        {overdueUnknown || operations?.attention.overdue ? <span className="health-pill warning">{overdueUnknown ? "Overdue status unavailable" : `${operations?.attention.overdue} overdue`}</span> : null}
        <RefreshButton label="Refresh counts" busy={refreshing} onClick={onRefresh} />
        <button type="button" aria-pressed={showAllQueues} onClick={() => setShowAllQueues(value => !value)}>{showAllQueues ? "Only pending" : "Show all queues"}</button></div></header>
    <div className="admin-attention-list">{items.map(item => <button key={item.key} data-urgent={item.key === "urgent" && Boolean(item.value) || undefined} type="button" onClick={() => onOpenWorkspace(item.workspace, item.panel)}>
      <span>{item.label}{item.key === "support" && Boolean(operations?.followUp?.unread) && <small className="admin-unread"> · {operations?.followUp.unread} unread</small>}</span><strong>{adminCountLabel(item.value)}</strong><small>{item.value == null ? "Unavailable" : "Open →"}</small>
    </button>)}{children}</div>
    {allClear && stalledFiles === 0 ? <p className="admin-queues-clear" role="status">All queues are clear.</p> : null}
  </section>;
}

function OperationsOverview({
  operations,
  monitoring,
  onOpenWorkspace,
}: {
  operations: AdminOperationsCenter | null;
  monitoring: Record<string, unknown> | null;
  onOpenWorkspace: (workspace: AdminWorkspace, panel?: string) => void;
}) {
  if (!operations) return <section className="operations-center"><p>Operational data is unavailable.</p></section>;
  return (
    <section className="operations-center">
      <nav className="admin-task-shortcuts" aria-label="Common admin tasks">
        <button type="button" onClick={() => onOpenWorkspace("clubs", "admin-club-accounts")}>Customer roster NFC stickers &amp; embeds <span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => onOpenWorkspace("clubs", "admin-tap-stickers")}>Dancer Check-In Tags <span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => onOpenWorkspace("approvals", "admin-tv-review")}>MyDancrTV <span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => onOpenWorkspace("more", "admin-rankings")}>Rankings <span aria-hidden="true">→</span></button>
      </nav>

      <div className="operations-layout">
        <Panel title="VIP & guest operations" badge="Club controls">
          <div className="operations-metric-grid">
            <Metric label="Pending VIP visits" value={adminCountLabel(operations.guests?.pendingVip ?? null)} />
            <Metric label="Active VIP access" value={adminCountLabel(operations.guests?.activeVip ?? null)} />
            <Metric label="Guest-list signups / 24h" value={adminCountLabel(operations.guests?.guestList24h ?? null)} />
            <Metric label="Ride requests / 24h" value={adminCountLabel(operations.guests?.rides24h ?? null)} />
            <Metric label="Email update opt-ins" value={adminCountLabel(operations.guests?.emailUpdates ?? null)} />
            <Metric label="Text update opt-ins" value={adminCountLabel(operations.guests?.textUpdates ?? null)} />
          </div>
          <p>Review visits, manage VIP access, see guest and ride details, withdraw update subscriptions, and compare club results.</p>
          <button type="button" onClick={() => onOpenWorkspace("clubs", "admin-guest-operations")}>Open guest operations →</button>
        </Panel>
        <Panel title="Live operations" badge={operations.live.checkedInCount == null ? "Count unavailable" : `${operations.live.checkedInCount} checked in`}>
          <div className="operations-metric-grid">
            <Metric label="Operating clubs" value={String(operations.live.activeVenueCount)} />
            <Metric label="QR generated / 24h" value={String(operations.live.qrGeneratedToday)} />
            <Metric label="QR redeemed / 24h" value={String(operations.live.qrRedeemedToday)} />
            <Metric label="Suspicious QR / 24h" value={String(operations.live.suspiciousQrToday)} />
          </div>
          <OperationsList
            items={operations.live.checkedInDancers}
            empty={operations.live.checkedInCount == null ? "Unable to load current check-ins." : "No dancers are currently checked in."}
            render={(item) => ({
              title: relationLabel(item.dancer_profiles, "stage_name", "Dancer"),
              detail: `${relationLabel(item.venues, "name", "Club")} · checked in ${relativeTime(item.checked_in_at)}`,
              status: asText(item.location_status) || "checked in",
            })}
          />
          {operations.live.missedCheckIns.length ? (
            <div className="exception-block">
              <strong>{operations.live.missedCheckIns.length} missed check-in{operations.live.missedCheckIns.length === 1 ? "" : "s"}</strong>
              <OperationsList
                items={operations.live.missedCheckIns}
                empty=""
                render={(item) => ({
                  title: relationLabel(item.dancer_profiles, "stage_name", "Dancer"),
                  detail: `${relationLabel(item.venues, "name", "Club")} · shift began ${relativeTime(item.starts_at)}`,
                  status: "needs review",
                })}
              />
            </div>
          ) : null}
          <div className="quick-links">
            <button type="button" onClick={() => onOpenWorkspace("clubs", "admin-deal-attribution")}>Review deal activity</button>
            <button type="button" onClick={() => onOpenWorkspace("people")}>Open people</button>
          </div>
        </Panel>

        <Panel title="Club subscriptions" badge="Subscription only">
          <p>Club subscriptions are the MyDancr billing model. Club Deals and verified admissions are included.</p>
          <p>The roster tracks club pages. Payments are not tracked here.</p>
          <button className="panel-link-button" type="button" onClick={() => onOpenWorkspace("money")}>View club roster</button>
        </Panel>

        <Panel title="Growth & engagement" badge={`${operations.analytics.totalAccounts} accounts`}>
          <div className="operations-metric-grid">
            <Metric label="Total accounts" value={operations.analytics.totalAccounts.toLocaleString()} />
            <Metric label="Approved dancers" value={operations.analytics.activeDancers.toLocaleString()} />
            <Metric label="New accounts / 7d" value={operations.analytics.newAccounts7d.toLocaleString()} />
            <Metric label="Profile views / 7d" value={operations.analytics.profileViews7d.toLocaleString()} />
            <Metric label="Profile views / 30d" value={operations.analytics.profileViews30d.toLocaleString()} />
            <Metric label="Directions / 7d" value={operations.analytics.directionRequests7d.toLocaleString()} />
            <Metric label="New follows / 7d" value={operations.analytics.newFollows7d.toLocaleString()} />
            <Metric label="Published TV / 30d" value={operations.analytics.publishedVideos30d.toLocaleString()} />
          </div>
        </Panel>

        <SystemHealthSummary monitoring={monitoring} warnings={operations.warnings} onOpenSystem={() => onOpenWorkspace("more", "admin-monitoring")} />
      </div>
      <div className="admin-overview-footer">
        <small className="data-freshness">Live data checked {relativeTime(operations.checkedAt)}.</small>
      </div>
    </section>
  );
}

function monitoringChecks(monitoring: Record<string, unknown> | null) {
  const integrations = asRecordArray(monitoring?.integrations);
  const database = asRecordArray(monitoring?.database);
  // These checks cover configuration and database counts, not provider connectivity.
  const problems = [
    ...integrations.filter(item => item.ok === false).map(item => ({
      section: asText(item.name) || "Integration", message: "Configuration incomplete",
    })),
    ...database.filter(item => item.ok === false || Boolean(item.error)).map(item => ({
      section: asText(item.name) || "Database", message: "Database count unavailable",
    })),
  ];
  const unavailable = !monitoring
    || !Array.isArray(monitoring.integrations) || !Array.isArray(monitoring.database)
    || !integrations.length || !database.length
    || integrations.length !== monitoring.integrations.length || database.length !== monitoring.database.length
    || integrations.some((item) => typeof item.ok !== "boolean")
    || database.some((item) => typeof item.ok !== "boolean"
      || (item.ok === true && (typeof item.count !== "number" || !Number.isSafeInteger(item.count) || item.count < 0)));
  const summary = `${integrations.length} integration ${integrations.length === 1 ? "setting" : "settings"} · ${database.length} database ${database.length === 1 ? "check" : "checks"}`;
  return { total: integrations.length + database.length, summary, problems, unavailable };
}

function MonitoringPanel({ monitoring }: { monitoring: Record<string, unknown> | null }) {
  const { total, summary, problems, unavailable } = monitoringChecks(monitoring);
  return <Panel id="admin-monitoring" title="Monitoring" badge={unavailable ? "Not confirmed" : `${total} checks`}>
    {monitoring?.checkedAt ? <p className="data-freshness">Last checked {formatDate(monitoring.checkedAt)}</p> : null}
    {unavailable ? <p role="status">Some checks are unavailable.</p> : null}
    {problems.map(({ section, message }) => <div className="health-warning" key={section + message}>
      <strong>{section}</strong><span>{message}</span>
    </div>)}
    {!unavailable && <p>{summary}</p>}
    {!unavailable && !problems.length && <p>Last checks passed.</p>}
  </Panel>;
}

function SystemHealthSummary({
  monitoring,
  warnings,
  onOpenSystem,
}: {
  monitoring: Record<string, unknown> | null;
  warnings: Array<{ section: string; message: string }>;
  onOpenSystem: () => void;
}) {
  const { summary, problems, unavailable } = monitoringChecks(monitoring);
  const issues = warnings.length + problems.length;
  const confirmed = !issues && !unavailable;
  return (
    <Panel title="Platform health" badge={issues ? `${issues} ${issues === 1 ? "issue" : "issues"}` : unavailable ? "Not confirmed" : "0 issues"}>
      <div className="health-row">
        <span className={confirmed ? "health-dot healthy" : "health-dot warning"} aria-hidden="true" />
        <div>
          <strong>{issues ? "Checks need attention" : unavailable ? "Status checks unavailable" : "Last checks passed"}</strong>
          <small>{summary}</small>
        </div>
      </div>
      {[...warnings, ...problems].slice(0, 4).map((warning) => (
        <div className="health-warning" key={`${warning.section}-${warning.message}`}>
          <strong>{warning.section}</strong>
          <span>{warning.message}</span>
        </div>
      ))}
      <button className="panel-link-button" type="button" onClick={onOpenSystem}>Inspect system status</button>
    </Panel>
  );
}

function ActivityTimeline({ operations }: { operations: AdminOperationsCenter | null }) {
  const activity = operations?.activity || [];
  return (
    <section className="workspace-lead admin-activity-panel">
      <Panel title="Recent admin activity" badge={`${activity.length} recent`}>
      <div className="activity-timeline">
        {activity.length ? activity.map((item) => (
          <article key={asText(item.id)}>
            <span className="timeline-marker" aria-hidden="true" />
            <div>
              <strong>{labelize(asText(item.action) || "admin action")}</strong>
              <span>{labelize(asText(item.target_type) || "record")} {shortId(item.target_id)}</span>
              {asText(item.notes) ? <p>{asText(item.notes)}</p> : null}
              <small>{formatDate(item.created_at)}</small>
            </div>
          </article>
        )) : <p className="empty">No admin actions have been recorded yet.</p>}
      </div>
      </Panel>
    </section>
  );
}

function AccountOverview({ operations, onAccount, recentOnly, onRecentChange }: { recentOnly: boolean; onRecentChange: (value: boolean) => void; onAccount: OpenAccount; operations: AdminOperationsCenter | null }) {
  const [query, setQuery] = useState("");
  const cutoff = Date.now() - 86400000;
  const accounts = (operations?.accounts || []).filter((item) => {
    if (recentOnly && (item.account_state === "deleted" || !(Date.parse(asText(item.created_at)) >= cutoff))) return false;
    const search = query.trim().toLowerCase();
    if (!search) return true;
    return [item.display_name, item.email, item.role, item.account_state, relationLabel(item.dancer_profiles, "stage_name", "")]
      .some((value) => asText(value).toLowerCase().includes(search));
  });
  return (
    <section className="workspace-lead">
      <header>
        <span className="eyebrow">Account directory</span>
        <h2>Dancers, guests, clubs & admins</h2>
        <p>Search recent accounts or open a linked dancer or club. Use Search MyDancr for older accounts.</p>
      </header>
      <label className="admin-search">
        <span>Search recent accounts</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, email, role, or status" type="search" />
      </label>
      <button type="button" aria-pressed={recentOnly} onClick={() => onRecentChange(!recentOnly)}>Last 24 hours {recentOnly ? "✓" : ""}</button>
      {recentOnly && Number(operations?.followUp.newAccounts24h) > (operations?.accounts.length || 0) && <p>Showing the latest accounts. Use Search MyDancr for more.</p>}
      <div className="account-table" role="table" aria-label="Recent accounts">
        {accounts.length ? accounts.map((item) => (
          <div role="row" key={asText(item.id)}>
            <div role="cell"><strong>{asText(item.display_name) || relationLabel(item.dancer_profiles, "stage_name", "Unnamed account")}</strong><small>{asText(item.email) || "No email displayed"}</small><AdminAccountLink userId={asText(item.id)} role={asText(item.role)} onOpen={onAccount} /></div>
            <span role="cell">{labelize(asText(item.role) || "account")}</span>
            <span role="cell" className={`account-state ${asText(item.account_state)}`}>{labelize(asText(item.account_state) || "unknown")}</span>
            <span role="cell"><small>{formatDate(item.created_at)}</small></span>
          </div>
        )) : <p className="empty">No accounts match this search.</p>}
      </div>
    </section>
  );
}

function WorkspaceHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <header className="admin-workspace-heading">
      <h2>{title}</h2>
      <p>{description}</p>
    </header>
  );
}

function OperationsList({
  items,
  empty,
  render,
}: {
  items: Array<Record<string, unknown>>;
  empty: string;
  render: (item: Record<string, unknown>) => { title: string; detail: string; status: string };
}) {
  if (!items.length) return empty ? <p className="empty">{empty}</p> : null;
  return (
    <div className="operations-list">
      {items.slice(0, 8).map((item, index) => {
        const row = render(item);
        return (
          <div key={asText(item.id) || index}>
            <span><strong>{row.title}</strong><small>{row.detail}</small></span>
            <em>{labelize(row.status)}</em>
          </div>
        );
      })}
    </div>
  );
}

function relationLabel(value: unknown, key: string, fallback: string) {
  const record = readFirst(value);
  return record ? asText(record[key]) || fallback : fallback;
}

function relativeTime(value: unknown) {
  const date = new Date(asText(value));
  if (Number.isNaN(date.getTime())) return "just now";
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (Math.abs(seconds) < 60) return formatter.format(seconds, "second");
  const minutes = Math.round(seconds / 60);
  if (Math.abs(minutes) < 60) return formatter.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return formatter.format(hours, "hour");
  return formatter.format(Math.round(hours / 24), "day");
}

function shortId(value: unknown) {
  const id = asText(value);
  return id ? `#${id.slice(0, 8)}` : "";
}

function DealActivityManager({ venueId, venueName, initialActivity, deals, active }: {
  venueId: string; venueName?: string; active: boolean;
  initialActivity: Array<Record<string, unknown>>; deals: Array<Record<string, unknown>>;
}) {
  const [activity, onActivityChange] = useState<Array<Record<string, unknown>>>([]);
  const [loaded, setLoaded] = useState(false);
  const [dancerId, setDancerId] = useState("");
  const [dealId, setDealId] = useState("");
  const [sourceType, setSourceType] = useState("");
  const [status, setStatus] = useState("");
  const [suspicious, setSuspicious] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [message, setMessage] = useState("");
  const mountedRef = useRef(false);
  const loadSequenceRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);
  const controlsBusy = isLoading || isMutating;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSequenceRef.current += 1;
      actionSequenceRef.current += 1;
      loadAbortRef.current?.abort();
      actionAbortRef.current?.abort();
      actionInFlightRef.current = false;
    };
  }, []);

  const dancerChoices = new Map<string, string>();
  const dealChoices = new Map<string, string>();
  for (const row of [...initialActivity, ...activity]) {
    if (venueId && readFirst(row.venues)?.id !== venueId) continue;
    const dancer = readFirst(row.dancer_profiles), deal = readFirst(row.club_deals);
    if (dancer?.id) dancerChoices.set(String(dancer.id), asText(dancer.stage_name) || "Dancer");
    if (deal?.id) dealChoices.set(String(deal.id), asText(deal.deal_title) || "Deal");
  }
  for (const deal of deals) if (deal.id && (!venueId || venueId === deal.venueId)) dealChoices.set(String(deal.id), asText(deal.dealTitle || deal.title || deal.deal_title) || "Club Deal");
  const refresh = useRef(loadFiltered);
  refresh.current = loadFiltered;
  useEffect(() => { if (active) void refresh.current(); }, [active]);

  function beginDealActivityAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = actionSequenceRef.current + 1;
    actionSequenceRef.current = requestId;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { controller, requestId };
  }

  function isCurrentDealActivityAction(request: { controller: AbortController; requestId: number }) {
    return mountedRef.current && !request.controller.signal.aborted && request.requestId === actionSequenceRef.current;
  }

  function finishDealActivityAction(request: { controller: AbortController; requestId: number }) {
    if (actionAbortRef.current === request.controller) actionAbortRef.current = null;
    if (request.requestId === actionSequenceRef.current) actionInFlightRef.current = false;
    if (mountedRef.current && request.requestId === actionSequenceRef.current) setIsMutating(false);
  }

  async function loadFiltered() {
    if (!mountedRef.current) return;
    const requestId = loadSequenceRef.current + 1;
    loadSequenceRef.current = requestId;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    setIsLoading(true);
    setMessage("");
    const params = new URLSearchParams();
    if (venueId) params.set("venueId", venueId);
    if (dancerId) params.set("dancerId", dancerId);
    if (dealId) params.set("dealId", dealId);
    if (sourceType) params.set("sourceType", sourceType);
    if (status) params.set("status", status);
    if (suspicious) params.set("suspicious", suspicious);

    try {
      const data = await requestAdminJson(`/api/admin/deals?${params.toString()}`, {
        signal: controller.signal,
        fallbackMessage: "Unable to load deal activity.",
      });
      if (!mountedRef.current || controller.signal.aborted || requestId !== loadSequenceRef.current) return;
      if (!Array.isArray(data.activity)) throw new Error("Deal activity is unavailable.");
      onActivityChange(data.activity); setLoaded(true);
      setMessage(`${data.activity?.length || 0} records loaded.`);
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || requestId !== loadSequenceRef.current) return;
      setLoaded(false); onActivityChange([]);
      setMessage(error instanceof Error ? error.message : "Unable to load deal activity.");
    } finally {
      if (loadAbortRef.current === controller) loadAbortRef.current = null;
      if (mountedRef.current && requestId === loadSequenceRef.current) setIsLoading(false);
    }
  }

  async function voidRedemption(redemptionId: string) {
    const request = beginDealActivityAction();
    if (!request) return;
    setIsMutating(true);
    setMessage("Voiding redemption...");
    try {
      await requestAdminJson("/api/admin/deals", {
        method: "PATCH",
        signal: request.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ redemptionId }),
        fallbackMessage: "Unable to void redemption.",
      });
      if (!isCurrentDealActivityAction(request)) return;
      await loadFiltered();
      if (!isCurrentDealActivityAction(request)) return;
      setMessage("Redemption voided.");
    } catch (error) {
      if (!isCurrentDealActivityAction(request)) return;
      setMessage(error instanceof Error ? error.message : "Unable to void redemption.");
    } finally {
      finishDealActivityAction(request);
    }
  }

  return (
    <div className="deal-activity-manager">
      <p>Club · {venueName || (venueId ? "Selected club" : "All clubs")}</p>
      <div className="deal-filters">
        <label>Dancer<select value={dancerId} disabled={controlsBusy} onChange={event => setDancerId(event.target.value)}><option value="">All dancers</option>{[...dancerChoices].map(([id, name]) => <option key={id} value={id}>{name}</option>)}{dancerId && !dancerChoices.has(dancerId) && <option value={dancerId}>Custom ID</option>}</select></label>
        <label>Deal<select value={dealId} disabled={controlsBusy} onChange={event => setDealId(event.target.value)}><option value="">All deals</option>{[...dealChoices].map(([id, name]) => <option key={id} value={id}>{name}</option>)}{dealId && !dealChoices.has(dealId) && <option value={dealId}>Custom ID</option>}</select></label>
        <details><summary>Advanced IDs</summary>
          <label>Dancer ID<input value={dancerId} disabled={controlsBusy} onChange={event => setDancerId(event.target.value.trim())} /></label>
          <label>Deal ID<input value={dealId} disabled={controlsBusy} onChange={event => setDealId(event.target.value.trim())} /></label>
        </details>
        <label>
          Source
          <select value={sourceType} disabled={controlsBusy} onChange={(event) => setSourceType(event.target.value)}>
            <option value="">All sources</option>
            <option value="club_page">Club page</option>
            <option value="dancer_profile">Dancer profile</option>
          </select>
        </label>
        <label>
          Status
          <select value={status} disabled={controlsBusy} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            <option value="generated">Generated</option>
            <option value="redeemed">Redeemed</option>
            <option value="expired">Expired</option>
            <option value="voided">Voided</option>
          </select>
        </label>
        <label>
          Suspicious
          <select value={suspicious} disabled={controlsBusy} onChange={(event) => setSuspicious(event.target.value)}>
            <option value="">All activity</option>
            <option value="true">Flagged only</option>
          </select>
        </label>
        <button type="button" onClick={loadFiltered} disabled={controlsBusy}>
          {isLoading ? "Loading..." : "Filter"}
        </button>
      </div>
      {message ? <p>{message}</p> : null}
      <div className="deal-activity-list">
        {activity.map((item) => {
          return (
            <div className="deal-activity-row" key={String(item.id)}>
              <strong>{previewDealName(item)}</strong>
              <span>{String(item.source_type || "source")} / {String(item.status || "status")}</span>
              {item.suspicious ? <span>Flagged suspicious</span> : null}
              {item.status === "generated" ? (
                <button type="button" disabled={isMutating} onClick={async () => { if (await confirmDashboardAction("Void the unused QR for " + previewDealName(item) + "?", "Void QR", true)) await voidRedemption(String(item.id)); }}>
                  Void unused QR
                </button>
              ) : null}
            </div>
          );
        })}
        {loaded && !isLoading && !activity.length ? <p className="empty">No matching deal activity. Try a different filter.</p> : null}
      </div>
    </div>
  );
}

function RankingManager() {
  const [city, setCity] = useState("Las Vegas");
  const [rankings, setRankings] = useState<Array<Record<string, unknown>>>([]);
  const [status, setStatus] = useState("");
  const [isWorking, setIsWorking] = useState(false);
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
      actionInFlightRef.current = false;
    };
  }, []);

  function beginRankingAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = actionSequenceRef.current + 1;
    actionSequenceRef.current = requestId;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { controller, requestId };
  }

  function isCurrentRankingAction(request: { controller: AbortController; requestId: number }) {
    return mountedRef.current && !request.controller.signal.aborted && request.requestId === actionSequenceRef.current;
  }

  function finishRankingAction(request: { controller: AbortController; requestId: number }) {
    if (actionAbortRef.current === request.controller) actionAbortRef.current = null;
    if (request.requestId === actionSequenceRef.current) actionInFlightRef.current = false;
    if (mountedRef.current && request.requestId === actionSequenceRef.current) setIsWorking(false);
  }

  async function recalculate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const request = beginRankingAction();
    if (!request) return;
    setIsWorking(true);
    setStatus("");
    try {
      const data = await requestAdminJson("/api/admin/rankings/recalculate", {
        method: "POST",
        signal: request.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ city }),
        fallbackMessage: "Unable to recalculate rankings.",
      });
      if (!isCurrentRankingAction(request)) return;
      const nextRankings = Array.isArray(data.rankings) ? data.rankings : [];
      setRankings(nextRankings);
      setStatus(`${nextRankings.length} rankings recalculated. ${Array.isArray(data.warnings) ? data.warnings.join(" ") : ""}`.trim());
    } catch (error) {
      if (!isCurrentRankingAction(request)) return;
      setStatus(error instanceof Error ? error.message : "Unable to recalculate rankings. Check your connection and try again.");
    } finally {
      finishRankingAction(request);
    }
  }

  return (
    <div className="ranking-manager">
      <div className="admin-feature-note">
        <strong>Current placement rules</strong>
        <p>Club rosters, public dancer listings and MyDancrTV use the rolling seven-day dancer score.</p>
        <p>Internal and public visibility still determine where a dancer can appear. Current scores update automatically.</p>
      </div>
      <details className="admin-record-section">
      <summary>Legacy city rankings</summary>
      <p>This recalculates the older city trending ranks and may send milestone notifications. It does not refresh the current performance score.</p>
      <form onSubmit={recalculate}>
        <label>
          City
          <input value={city} disabled={isWorking} onChange={(event) => setCity(event.target.value)} required />
        </label>
        <button type="submit" aria-busy={isWorking} disabled={isWorking}>
          {isWorking ? "Working..." : "Recalculate city ranks"}
        </button>
      </form>
      <div className="ranking-list">
        {rankings.slice(0, 6).map((ranking) => (
          <div className="ranking-row" key={String(ranking.dancerId || ranking.id || ranking.rank)}>
            <strong>{String(ranking.stageName || ranking.dancerName || "Dancer")}</strong>
            <span>{ranking.rank ? `#${ranking.rank}` : "Ranked"}</span>
          </div>
        ))}
      </div>
      {status ? <p>{status}</p> : null}
      </details>
    </div>
  );
}

function ImageModerationQueue({
  records,
  onRecordsChange,
  onActionConfirmed,
  focused = false, onBusyChange, onReviewed,
}: {
  records: Array<Record<string, unknown>>;
  onRecordsChange: (records: Array<Record<string, unknown>>) => void;
  onActionConfirmed: (message: string) => void;
  focused?: boolean; onBusyChange?: (busy: boolean) => void;
  onReviewed?: (id: string, decision: "approved" | "rejected") => void;
}) {
  const [filter, setFilter] = useState("review");
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const mountedRef = useRef(false);
  const loadSequenceRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);
  const controlsBusy = isLoading || isMutating;
  useEffect(() => { onBusyChange?.(controlsBusy); return () => onBusyChange?.(false); }, [controlsBusy, onBusyChange]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSequenceRef.current += 1;
      actionSequenceRef.current += 1;
      loadAbortRef.current?.abort();
      actionAbortRef.current?.abort();
      actionInFlightRef.current = false;
    };
  }, []);

  function beginImageModerationAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = actionSequenceRef.current + 1;
    actionSequenceRef.current = requestId;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { controller, requestId };
  }

  function isCurrentImageModerationAction(request: { controller: AbortController; requestId: number }) {
    return mountedRef.current && !request.controller.signal.aborted && request.requestId === actionSequenceRef.current;
  }

  function finishImageModerationAction(request: { controller: AbortController; requestId: number }) {
    if (actionAbortRef.current === request.controller) actionAbortRef.current = null;
    if (request.requestId === actionSequenceRef.current) actionInFlightRef.current = false;
    if (mountedRef.current && request.requestId === actionSequenceRef.current) setIsMutating(false);
  }

  async function loadQueue(nextFilter = filter) {
    if (!mountedRef.current) return;
    const requestId = loadSequenceRef.current + 1;
    loadSequenceRef.current = requestId;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    setIsLoading(true);
    setMessage("");
    try {
      const data = await requestAdminJson(`/api/admin/image-moderation?decision=${encodeURIComponent(nextFilter)}`, {
        cache: "no-store",
        signal: controller.signal,
        fallbackMessage: "Unable to load image moderation queue.",
      });
      if (!mountedRef.current || controller.signal.aborted || requestId !== loadSequenceRef.current) return;
      const nextRecords = Array.isArray(data.records) ? data.records : [];
      onRecordsChange(nextRecords);
      setMessage(`${nextRecords.length} image moderation records loaded.`);
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || requestId !== loadSequenceRef.current) return;
      setMessage(error instanceof Error ? error.message : "Unable to load image moderation queue. Check your connection and try again.");
    } finally {
      if (loadAbortRef.current === controller) loadAbortRef.current = null;
      if (mountedRef.current && requestId === loadSequenceRef.current) setIsLoading(false);
    }
  }

  async function decide(recordId: string, decision: "approved" | "rejected") {
    if (decision === "approved" && !await confirmDashboardAction("Approve this photo and publish it?", "Approve and publish")) return;
    const request = beginImageModerationAction();
    if (!request) return;

    setIsMutating(true);
    setMessage(decision === "approved" ? "Publishing approved photo..." : "Rejecting photo...");
    try {
      const data = await requestAdminJson("/api/admin/image-moderation", {
        method: "POST",
        signal: request.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ recordId, decision, version: records.find(record => String(record.id) === recordId)?.updated_at, notes: "" }),
        fallbackMessage: "Unable to update moderation record.",
      });
      if (!isCurrentImageModerationAction(request)) return;
      if (data.record?.id !== recordId || data.record.decision !== decision) throw new Error("The photo decision could not be confirmed. Refresh the queue before trying again.");
      onRecordsChange(records.filter((record) => String(record.id) !== recordId));
      const confirmation =
        decision === "approved"
          ? "Picture approved and published successfully."
          : "Picture rejected successfully and removed from private review storage.";
      setMessage(confirmation);
      onActionConfirmed(confirmation);
      onReviewed?.(recordId, decision);
    } catch (error) {
      if (!isCurrentImageModerationAction(request)) return;
      setMessage(error instanceof Error ? error.message : "Unable to update moderation record. Check your connection and try again.");
    } finally {
      finishImageModerationAction(request);
    }
  }

  return (
    <div className="image-moderation-manager">
      <div className="image-moderation-filters" hidden={focused}>
        <select
          value={filter}
          disabled={controlsBusy}
          onChange={(event) => {
            setFilter(event.target.value);
            loadQueue(event.target.value);
          }}
        >
          <option value="review">Pending review</option>
          <option value="approved">Approved</option>
        </select>
        <RefreshButton label="Refresh photo queue" busy={isLoading} type="button" onClick={() => loadQueue()} disabled={controlsBusy} />
      </div>
      {message ? <p>{message}</p> : null}
      <div className="image-moderation-list">
        {records.slice(0, 12).map((record) => {
          const recordId = String(record.id || "");
          const reasonCodes = Array.isArray(record.reasonCodes) ? record.reasonCodes : Array.isArray(record.reason_codes) ? record.reason_codes : [];
          return (
            <article className="image-moderation-row" key={recordId}>
              {record.thumbnailUrl ? <a href={String(record.thumbnailUrl)} target="_blank" rel="noopener noreferrer" aria-label="Open full image for review"><img src={String(record.thumbnailUrl)} alt="Image awaiting review" style={{ objectFit: "contain" }} /></a> : <div className="moderation-thumb-empty">Private</div>}
              <div className="image-moderation-copy">
                <strong>{String(record.upload_context || "photo upload")}</strong>
                <span>{String(record.decision || "review")} / {String(record.status || "pending")}</span>
                <small>{String(record.created_at || "")}</small>
                <small>{record.club_reviewed_at ? "Club approved · MyDancr final review" : "MyDancr review"}</small>
                <small>Reasons: {reasonCodes.length ? reasonCodes.join(", ") : "None"}</small>

                {String(record.decision) === "review" ? (
                  <>
                    <p>Final review: inspect the full image against MyDancr guidelines. Dancer media must show only that dancer, with no prohibited nudity, sexual activity, branding, contact details, or unsafe content.</p>
                    <div className="image-moderation-actions">
                      <button type="button" data-dancr-action="primary" disabled={controlsBusy || !record.thumbnailUrl} onClick={() => decide(recordId, "approved")}>Approve and publish</button>
                      <button type="button" data-dancr-action="danger" disabled={controlsBusy} onClick={() => decide(recordId, "rejected")}>Reject</button>
                    </div>
                  </>
                ) : null}
              </div>
            </article>
          );
        })}
        {!records.length ? <p className="empty">No image moderation records for this filter.</p> : null}
      </div>
    </div>
  );
}

// The profile can refresh or finish loading while it is open. Run motion
// only when its overlay mounts and when the user dismisses it.
function useAdminProfileMotion() {
  const origin = useRef<HTMLElement | null>(null);
  const overlay = useRef<HTMLDivElement | null>(null);
  const animation = useRef<Animation | undefined>(undefined);
  function profileBounds(trigger: HTMLElement) {
    const portrait = trigger.closest(".dancer-directory-row")?.querySelector(".dancer-roster-avatar");
    return (portrait || trigger).getBoundingClientRect();
  }
  const attach = useCallback((node: HTMLDivElement | null) => {
    animation.current?.cancel();
    animation.current = undefined;
    overlay.current = node;
    if (node && origin.current?.isConnected) {
      animation.current = profileActionFeedback.profileTransition(node, profileBounds(origin.current));
    }
  }, []);
  function dismiss(close: () => void) {
    const node = overlay.current;
    if (node?.inert) return;
    if (!node || !origin.current?.isConnected) return close();
    const exit = profileActionFeedback.profileTransition(node, profileBounds(origin.current), true, { opening: animation.current });
    if (!exit) return close();
    node.inert = true;
    animation.current = exit;
    exit.onfinish = exit.oncancel = () => {
      if (animation.current !== exit) return;
      // The ref cleanup releases the held exit when the overlay unmounts.
      exit.onfinish = exit.oncancel = null;
      close();
    };
  }
  return { origin, attach, dismiss };
}

function ReportManager({
  active = true, priority = "all",
  reports,
  onReportsChange,
}: {
  active?: boolean;
  priority?: string;
  reports: Array<Record<string, unknown>>;
  onReportsChange: (reports: Array<Record<string, unknown>>) => void;
}) {
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [statusById, setStatusById] = useState<Record<string, string>>({});
  const [lastClosed, setLastClosed] = useState("");
  const nextReport = useRef<HTMLButtonElement>(null);
  const [busyReportId, setBusyReportId] = useState("");
  const motion = useAdminProfileMotion();
  const [profileLoadingId, setProfileLoadingId] = useState("");
  const [previewReport, setPreviewReport] = useState<Record<string, unknown> | null>(null);
  const [previewProfile, setPreviewProfile] = useState<Record<string, unknown> | null>(null);
  const [previewStatus, setPreviewStatus] = useState("");
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);
  const profileAbortRef = useRef<AbortController | null>(null);
  const draftNotesRef = useRef<Record<string, string>>({});

  useVisibleAutoRefresh({ active, refresh: async (signal, isCurrent) => {
    if (actionInFlightRef.current) return;
    const version = actionSequenceRef.current;
    const data = await requestAdminJson("/api/admin/reports", { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), cache: "no-store" });
    if (!isCurrent() || version !== actionSequenceRef.current || actionInFlightRef.current) return;
    if (!Array.isArray(data.reports)) throw new Error("Reports are unavailable.");
    onReportsChange(mergeLiveRows(reports, data.reports, new Set(Object.keys(draftNotesRef.current).filter(id => draftNotesRef.current[id]))));
  } });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      profileAbortRef.current?.abort();
      actionInFlightRef.current = false;
    };
  }, []);

  function beginReportAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = actionSequenceRef.current + 1;
    actionSequenceRef.current = requestId;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { controller, requestId };
  }

  function isCurrentReportAction(request: { controller: AbortController; requestId: number }) {
    return mountedRef.current && !request.controller.signal.aborted && request.requestId === actionSequenceRef.current;
  }

  function finishReportAction(request: { controller: AbortController; requestId: number }) {
    if (actionAbortRef.current === request.controller) actionAbortRef.current = null;
    if (request.requestId === actionSequenceRef.current) actionInFlightRef.current = false;
    if (mountedRef.current && request.requestId === actionSequenceRef.current) setBusyReportId("");
  }

  const matching = reports.filter(report => priority === "all" || (report.priority || "normal") === priority);
  if (!reports.length) return <p className="empty">No open reports.</p>;

  async function updateReport(reportId: string, action: "resolved" | "removed") {
    const notes = (notesById[reportId] || "").trim();
    if (notes.length < 10) { setStatusById(current => ({ ...current, [reportId]: "Record the decision, notification or follow-up before closing." })); return; }
    if (action === "removed" && !await confirmDashboardAction("Restrict this reported item and linked stored-file copies from display? Profile or club reports restrict the entire profile or club.", "Restrict item", true)) return;
    const request = beginReportAction();
    if (!request) return;
    setBusyReportId(reportId);
    setStatusById((current) => ({ ...current, [reportId]: "Saving..." }));
    try {
      await requestAdminJson("/api/admin/reports", {
        method: "PATCH",
        signal: request.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reportId, action, notes }),
        fallbackMessage: "Unable to update report.",
      });
      if (!isCurrentReportAction(request)) return;
      setLastClosed(reportId);
      window.requestAnimationFrame(() => nextReport.current?.focus());
      onReportsChange(reports.filter((report) => String(report.id) !== reportId));
    } catch (error) {
      if (!isCurrentReportAction(request)) return;
      setStatusById((current) => ({
        ...current,
        [reportId]: error instanceof Error ? error.message : "Unable to update report. Check your connection and try again.",
      }));
    } finally {
      finishReportAction(request);
    }
  }

  function closeReportedProfile() {
    profileAbortRef.current?.abort();
    profileAbortRef.current = null;
    setProfileLoadingId("");
    setPreviewReport(null);
    setPreviewProfile(null);
    setPreviewStatus("");
  }

  async function openReportedProfile(report: Record<string, unknown>) {
    const profileTarget = asRecordObject(report.profileTarget);
    const profileId = asText(profileTarget.id);
    const reportId = asText(report.id);
    if (asText(profileTarget.kind) !== "dancer" || !profileId || !reportId) return;

    profileAbortRef.current?.abort();
    const controller = new AbortController();
    profileAbortRef.current = controller;
    setProfileLoadingId(reportId);
    setPreviewReport(report);
    setPreviewProfile(null);
    setPreviewStatus("Loading the reported profile...");
    try {
      const profile = await requestAdminDancerProfile(profileId, controller.signal);
      if (!mountedRef.current || controller.signal.aborted || profileAbortRef.current !== controller) return;
      setPreviewProfile(profile);
      setPreviewStatus("");
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || profileAbortRef.current !== controller) return;
      setPreviewStatus(error instanceof Error ? error.message : "Unable to load the reported profile.");
    } finally {
      if (profileAbortRef.current === controller) profileAbortRef.current = null;
      if (mountedRef.current && !controller.signal.aborted) setProfileLoadingId("");
    }
  }

  return (
    <>
    <div className="report-list">
      {lastClosed && matching.length > 0 && <button ref={nextReport} type="button" className="admin-continue" onClick={() => {
        document.getElementById("report-" + matching[0].id)?.focus();
        setLastClosed("");
      }}>Next report →</button>}
      {!matching.length && <p role="status">No reports at this priority.</p>}
      <p><Link href="/admin?alert=compliance_case">Open Safety & privacy operations</Link> to assign cases, record notices and follow-up, or restrict content while keeping the case open.</p>
      {matching.map((report) => {
        const reportId = String(report.id || "");
        const intake = asRecordObject(report.intake);
        const profileTarget = asRecordObject(report.profileTarget);
        const profileKind = asText(profileTarget.kind);
        const profileSlug = asText(profileTarget.slug);
        return (
          <div className="report-row" key={reportId} id={"report-" + reportId} tabIndex={-1}>
            {report.priority === "urgent" && <strong className="admin-priority">Urgent</strong>}
            <strong>{String(report.targetLabel || report.targetType || "Reported item")}</strong>
            <span className="report-reason"><b>Why it was reported</b>{String(report.reason || "Reason pending")}</span>
            {report.details ? <p><b>Reporter details</b>{String(report.details)}</p> : null}
            <p><b>{String(report.caseKind || "safety")} - {String(report.priority || "normal")}</b> - Case {reportId}</p>
            <p>Received: {String(report.createdAt || "")}<br />Next action due: {String(report.nextActionDueAt || "Review required")}<br />{String(report.deadlineBasis || "")}</p>
            {Object.entries(intake).filter(([, value]) => value !== "" && value !== null).map(([key, value]) => <p key={key}><b>{key}: </b>{String(value)}</p>)}
            <p>Contact the reporter using the supplied address. This queue does not send a response automatically. For media removal, search for separately uploaded identical copies and record the result.</p>
            <label>Decision and follow-up<textarea maxLength={2000} value={notesById[reportId] || ""} onChange={event => { draftNotesRef.current[reportId] = event.target.value; setNotesById(current => ({ ...current, [reportId]: event.target.value })); }} placeholder="Action taken, duplicate search, reporter response and any further work" /></label>
            <div className="report-actions">
              {profileKind === "dancer" && asText(profileTarget.id) ? (
                <button type="button" className="secondary-action" onClick={event => { motion.origin.current = event.currentTarget; void openReportedProfile(report); }} disabled={profileLoadingId === reportId}>
                  {profileLoadingId === reportId ? "Opening profile..." : "View reported profile"}
                </button>
              ) : null}
              {profileKind === "venue" && profileSlug ? (
                <Link className="secondary-action report-profile-link" href={`/venues/${encodeURIComponent(profileSlug)}`} target="_blank">
                  View reported club profile
                </Link>
              ) : null}
              <button type="button" onClick={() => updateReport(reportId, "resolved")} disabled={Boolean(busyReportId)}>
                {busyReportId === reportId ? "Saving..." : "Resolve"}
              </button>
              {report.targetId && ["dancer_profile", "profile_photo", "tv_video", "venue", "shift"].includes(String(report.targetType)) ? <button type="button" onClick={() => updateReport(reportId, "removed")} disabled={Boolean(busyReportId)}>Restrict content and close</button> : null}
            </div>
            {statusById[reportId] ? <p>{statusById[reportId]}</p> : null}
          </div>
        );
      })}
    </div>
    {previewReport ? (
      <div ref={motion.attach} className="admin-preview-overlay" role="dialog" aria-modal="true" aria-label="Reported dancer profile" onClick={() => motion.dismiss(closeReportedProfile)}>
        <div className="admin-preview-modal admin-profile-modal reported-profile-modal" onClick={(event) => event.stopPropagation()}>
          <button className="admin-preview-close" type="button" onClick={() => motion.dismiss(closeReportedProfile)} data-close-control="" aria-label="Close reported profile"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
          <h3>{previewProfile ? `${asText(previewProfile.stageName || previewProfile.stage_name) || "Dancer"} — reported profile` : "Reported profile"}</h3>
          <section className="reported-profile-context" aria-label="Report context">
            <small>Reported target</small>
            <strong>{asText(previewReport.targetLabel || previewReport.targetType) || "Reported profile"}</strong>
            <dl>
              <div><dt>Why it was reported</dt><dd>{asText(previewReport.reason) || "Reason pending"}</dd></div>
              <div><dt>Reporter details</dt><dd>{asText(previewReport.details) || "No additional details were supplied."}</dd></div>
              <div><dt>Reported</dt><dd>{formatDate(previewReport.createdAt)}</dd></div>
              <div><dt>Target record</dt><dd>{labelize(asText(previewReport.targetType))} · {asText(previewReport.targetId) || "No record ID"}</dd></div>
            </dl>
          </section>
          {previewStatus ? <p role={previewStatus.startsWith("Unable") ? "alert" : "status"}>{previewStatus}</p> : null}
          {previewProfile ? (
            <AdminDancerFullProfile
              profile={previewProfile}
              activeTab="all"
              actionBusy
              deletingContentKey=""
              onDeletePhoto={() => undefined}
              onDeleteSocial={() => undefined}
            />
          ) : null}
        </div>
      </div>
    ) : null}
    </>
  );
}

function VenueSignupRequestQueue({
  requests,
  venues,
  claimCodes,
  onRequestsChange,
  onVenuesChange,
  onClaimCodesChange,
  onActionConfirmed,
  onContinueSetup,
}: {
  requests: Array<Record<string, unknown>>;
  venues: Array<Record<string, unknown>>;
  claimCodes: Array<Record<string, unknown>>;
  onRequestsChange: (requests: Array<Record<string, unknown>>) => void;
  onVenuesChange: (venues: Array<Record<string, unknown>>) => void;
  onClaimCodesChange: (claimCodes: Array<Record<string, unknown>>) => void;
  onActionConfirmed: (message: string) => void;
  onContinueSetup?: (venueId: string) => void;
}) {
  const [visibleCount, setVisibleCount] = useState(25);
  const visibleRequests = requests.slice(0, visibleCount);
  const [feedbackByRequest, setFeedbackByRequest] = useState<Record<string, string>>({});
  const [notesByRequest, setNotesByRequest] = useState<Record<string, string>>({});
  const [statusByRequest, setStatusByRequest] = useState<Record<string, string>>({});
  const [archiving, setArchiving] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState("");
  const continueSetup = useRef<HTMLButtonElement>(null);
  const [approvedVenue, setApprovedVenue] = useState<{ id: string; name: string } | null>(null);
  const [issuedAccess, setIssuedAccess] = useState<{
    requestId: string;
    venueName: string;
    code: string;
    emailDelivered: boolean;
  } | null>(null);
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
      actionInFlightRef.current = false;
    };
  }, []);

  function beginVenueSignupReview() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = actionSequenceRef.current + 1;
    actionSequenceRef.current = requestId;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { controller, requestId };
  }

  function isCurrentVenueSignupReview(request: { controller: AbortController; requestId: number }) {
    return mountedRef.current && !request.controller.signal.aborted && request.requestId === actionSequenceRef.current;
  }

  function finishVenueSignupReview(request: { controller: AbortController; requestId: number }) {
    if (actionAbortRef.current === request.controller) actionAbortRef.current = null;
    if (request.requestId === actionSequenceRef.current) actionInFlightRef.current = false;
    if (mountedRef.current && request.requestId === actionSequenceRef.current) setBusyRequestId("");
  }

  async function reviewRequest(request: Record<string, unknown>, decision: "approved" | "rejected") {
    const requestId = asText(request.id);
    const notes = notesByRequest[requestId]?.trim() || "";
    const applicantFeedback = feedbackByRequest[requestId]?.trim() || "";
    if (decision === "rejected" && !applicantFeedback) {
      setStatusByRequest((current) => ({ ...current, [requestId]: "Enter a message for the club explaining what to correct." }));
      return;
    }
    if (decision === "rejected" && !await confirmDashboardAction(`Reject ${asText(request.venueName) || "this club"}'s access request?`, "Reject request", true)) return;
    const review = beginVenueSignupReview();
    if (!review) return;

    setBusyRequestId(requestId);
    setStatusByRequest((current) => ({
      ...current,
      [requestId]: decision === "approved" ? "Approving club and creating private access..." : "Rejecting request...",
    }));

    try {
      const data = await requestAdminJson("/api/admin/venue-signup-requests", {
        method: "POST",
        signal: review.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          requestId,
          decision,
          notes: notes || null,
          applicantFeedback: decision === "rejected" ? applicantFeedback : null,
          confirmAgentReferral: decision === "approved" && Boolean(asText(request.referringAgentId)),
        }),
        fallbackMessage: "Unable to review the club request.",
      });
      if (!isCurrentVenueSignupReview(review)) return;

      onRequestsChange(requests.filter((item) => asText(item.id) !== requestId));
      if (decision === "approved" && data.venue?.id) {
        const venueId = asText(data.venue.id);
        window.requestAnimationFrame(() => continueSetup.current?.focus());
        setApprovedVenue({ id: venueId, name: asText(data.venue.name) || asText(request.venueName) });
        const normalizedVenue = {
          ...data.venue,
          signup_request: data.request || request,
          is_active: data.venue.isActive !== false,
          owner_user_id: data.managerAccountReady ? asText(data.request?.requesterUserId) : null,
        };
        onVenuesChange(
          venues.some((venue) => asText(venue.id) === venueId)
            ? venues.map((venue) => asText(venue.id) === venueId ? { ...venue, ...normalizedVenue } : venue)
            : [normalizedVenue, ...venues],
        );
        if (data.claimCode?.id) {
          onClaimCodesChange([
            data.claimCode,
            ...claimCodes.map((claimCode) => (
              asText(claimCode.venueId) === venueId && asText(claimCode.status) === "active"
                ? { ...claimCode, status: "revoked", revokedAt: new Date().toISOString() }
                : claimCode
            )),
          ]);
        }
        if (data.accessCode) setIssuedAccess({
          requestId,
          venueName: asText(data.venue.name) || asText(request.venueName),
          code: asText(data.accessCode),
          emailDelivered: data.emailDelivery?.delivered === true,
        });
        else setIssuedAccess(null);
      }
      onActionConfirmed(data.message || (decision === "approved" ? "Club request approved." : "Club request rejected."));
    } catch (error) {
      if (!isCurrentVenueSignupReview(review)) return;
      setStatusByRequest((current) => ({
        ...current,
        [requestId]: error instanceof Error ? error.message : "Unable to review the club request.",
      }));
    } finally {
      finishVenueSignupReview(review);
    }
  }

  async function copyIssuedAccessCode() {
    if (!issuedAccess?.code) return;
    try {
      await copyAdminText(issuedAccess.code);
      onActionConfirmed("Private club access code copied.");
    } catch {
      onActionConfirmed("Select and copy the private access code manually.");
    }
  }

  return (
    <section className="venue-request-queue" aria-labelledby="venue-request-queue-title">
      <div className="venue-request-queue-head">
        <span>
          <strong id="venue-request-queue-title">Club signup requests</strong>
          <small>Verify the business before issuing manager access.</small>
        </span>
        <em>{visibleRequests.length} of {requests.length} pending</em>
      </div>
      <AdminInboxActions disabled={Boolean(busyRequestId) || archiving} items={visibleRequests.map(request => ({ kind: "club_application", id: asText(request.id), version: asText(request.updatedAt), title: asText(request.venueName) || "Club application" }))}
        onStart={() => { actionInFlightRef.current = true; setArchiving(true); }}
        onSettled={() => { actionInFlightRef.current = false; setArchiving(false); }}
        onComplete={archived => onRequestsChange(requests.filter(request => !archived.some(item => item.id === asText(request.id))))} />
      {issuedAccess ? (
        <div className="venue-request-issued" role="status" aria-live="polite">
          <span className="eyebrow">Approved — copy once</span>
          <strong>{issuedAccess.venueName}</strong>
          <p>
            {issuedAccess.emailDelivered
              ? "The private code was emailed to the business contact. Copy it only if a secure backup delivery is needed."
              : "Email delivery was unavailable. Copy this code now and send it to the verified contact through a secure channel."}
          </p>
          <code>{issuedAccess.code}</code>
          <button type="button" onClick={copyIssuedAccessCode}>Copy private access code</button>
          <button className="secondary" type="button" onClick={() => setIssuedAccess(null)}>Done</button>
        </div>
      ) : null}
      {approvedVenue && onContinueSetup ? <button ref={continueSetup} data-dancr-action="primary" type="button" disabled={Boolean(busyRequestId) || archiving} onClick={() => onContinueSetup(approvedVenue.id)}>Continue {approvedVenue.name} setup →</button> : null}
      <div className="venue-request-list">
        {visibleRequests.map((request) => {
          const requestId = asText(request.id);
          const isBusy = busyRequestId === requestId;
          return (
            <details className="venue-request-row" key={requestId}>
              <summary>
                <span>
                  <strong>{asText(request.venueName) || "Club request"}</strong>
                  <small>{[asText(request.city), asText(request.state)].filter(Boolean).join(", ")} · {asText(request.contactName)}{request.referringAgentId ? ` · Referred by ${asText(request.referringAgentName) || "sales agent"}` : ""}</small>
                </span>
                <span className="venue-disclosure" aria-hidden="true">⌄</span>
              </summary>
              <div className="venue-request-details">
                <dl>
                  <div><dt>Public address</dt><dd>{[asText(request.streetAddress), asText(request.city), asText(request.state), asText(request.postalCode)].filter(Boolean).join(", ")}</dd></div>
                  <div><dt>Contact</dt><dd>{asText(request.contactName)} · {asText(request.contactTitle)}</dd></div>
                  <div><dt>Business email</dt><dd><a href={`mailto:${asText(request.contactEmail)}`}>{asText(request.contactEmail)}</a></dd></div>
                  {request.loginEmail ? <div><dt>Manager login</dt><dd>{asText(request.loginEmail)} · Login already created</dd></div> : null}
                  <div><dt>Public club phone</dt><dd>{asText(request.publicPhone) || "Confirm with the club before listing"}</dd></div>
                  <div><dt>Private verification phone</dt><dd><a href={`tel:${asText(request.contactPhone)}`}>{asText(request.contactPhone)}</a></dd></div>
                  {request.website ? <div><dt>Website</dt><dd><a href={asText(request.website)} target="_blank" rel="noopener noreferrer">Open website</a></dd></div> : null}
                  {request.message ? <div><dt>Request note</dt><dd>{asText(request.message)}</dd></div> : null}
                  {request.referringAgentId ? <div><dt>Agent referral</dt><dd>{asText(request.referringAgentName) || "Active sales agent"} · confirm this relationship before approval</dd></div> : null}
                  <div><dt>Submitted</dt><dd>{formatDate(request.submittedAt)}</dd></div>
                </dl>
                <div className="venue-request-private-workspace">
                  <strong>{request.referringAgentId ? "Approval confirms the agent referral" : "Approval creates a private club workspace"}</strong>
                  <small>{request.referringAgentId
                    ? `Confirm that ${asText(request.referringAgentName) || "the listed sales agent"} introduced this club. Approval records the agent attribution and creates the private club workspace.`
                    : request.loginEmail ? "Approval unlocks the manager’s existing login and emails a dashboard link. Prepare the page and Club Deal, then send both to the club for final approval."
                    : "This older application needs a one-time signup code. Once connected, the manager reviews the page and deal prepared by MyDancr."}</small>
                </div>
                <label>
                  Internal review notes
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={notesByRequest[requestId] || ""}
                    onChange={(event) => setNotesByRequest((current) => ({ ...current, [requestId]: event.target.value }))}
                    placeholder="Optional, visible only to MyDancr"
                    disabled={Boolean(busyRequestId) || archiving}
                  />
                </label>
                <label>
                  Message to the club if rejected
                  <textarea rows={2} maxLength={2000} disabled={Boolean(busyRequestId) || archiving}
                    placeholder="Explain what needs correcting. Required for rejection."
                    value={feedbackByRequest[requestId] || ""}
                    onChange={event => setFeedbackByRequest(current => ({ ...current, [requestId]: event.target.value }))} />
                </label>
                <div className="venue-request-actions">
                  <button data-dancr-action="primary" type="button" disabled={Boolean(busyRequestId) || archiving} onClick={() => reviewRequest(request, "approved")}>
                    {isBusy ? "Working..." : request.referringAgentId ? "Confirm agent & approve" : "Approve & send access"}
                  </button>
                  <button data-dancr-action="danger" className="secondary" type="button" disabled={Boolean(busyRequestId) || archiving} onClick={() => reviewRequest(request, "rejected")}>
                    Reject request
                  </button>
                </div>
                {statusByRequest[requestId] ? <p role="status" aria-live="polite">{statusByRequest[requestId]}</p> : null}
              </div>
            </details>
          );
        })}
        {visibleRequests.length < requests.length && <button type="button" disabled={Boolean(busyRequestId) || archiving}
          onClick={() => setVisibleCount(count => count + 25)}>Show more applications</button>}
        {!requests.length ? <p className="empty">No club signup requests are waiting for review.</p> : null}
      </div>
    </section>
  );
}

function VenueManager({
  clubDeals, dealRequests, onClubDealsChange, onDealRequestsChange, onActionConfirmed,
  venues,
  claimCodes,
  onVenuesChange, onVenueDeleted,
  onClaimCodesChange,
  onOpenOperations,
  resumeClub, onResume, overviewRevision, requestedClubId = "", onClubChange, requestedDealTarget, requestedTableTarget, stage = "all", setStage, filterRevision, onApplications,
}: {
  clubDeals: Array<Record<string, unknown>>;
  dealRequests: Array<Record<string, unknown>>;
  onClubDealsChange: (deals: Array<Record<string, unknown>>) => void;
  onDealRequestsChange: (requests: Array<Record<string, unknown>>) => void;
  onActionConfirmed: (message: string) => void;
  venues: Array<Record<string, unknown>>;
  claimCodes: Array<Record<string, unknown>>;
  onVenuesChange: (venues: Array<Record<string, unknown>>) => void;
  onVenueDeleted: (venueId: string) => void;
  onClaimCodesChange: (claimCodes: Array<Record<string, unknown>>) => void;
  onOpenOperations: (venueId: string, section: AdminGuestSection) => void;
  requestedClubId?: string; onClubChange?: (id: string) => void;
  stage?: ClubStage;
  resumeClub: string; onResume: () => void; overviewRevision?: number;
  setStage: (stage: ClubStage) => void;
  filterRevision: number;
  onApplications: () => void;
  requestedTableTarget?: { id: string; venueId: string } | null;
  requestedDealTarget?: { id: string; venueId: string; revision: number } | null;
}) {
  const [view, setView] = useState({ id: "", section: "overview", page: false, deals: false, equipment: false });
  const [focusStep, setFocusStep] = useState("");
  const returnPoint = useRef<{ id: string; top?: number } | null>(null);
  const previousOverview = useRef(overviewRevision);
  const section = view.id === requestedClubId ? view.section : "overview";
  const activePage = useRef("");
  activePage.current = section === "page" ? requestedClubId : "";
  const selectSection = useCallback((next: string, step = "") => {
    setFocusStep(step);
    setView(current => ({
      id: requestedClubId, section: next,
      page: next === "page" || (current.id === requestedClubId && current.page),
      deals: next === "deals" || (current.id === requestedClubId && current.deals),
      equipment: next === "equipment" || (current.id === requestedClubId && current.equipment),
    }));
  }, [requestedClubId]);
  const [commercialStates, setCommercialStates] = useState<Record<string, { dirty: boolean; busy: boolean }>>({});
  const [searchQuery, setSearchQuery] = useState("");
  useEffect(() => { setSearchQuery(""); }, [filterRevision]);
  const [pageDrafts, setPageDrafts] = useState<Record<string, ClubPageDraft>>(() => Object.fromEntries(
    venues.flatMap(venue => { const id = asText(venue.id), draft = loadAdminFormDraft("club-page", id); return draft ? [[id, draft]] : []; }),
  ));
  const [unsavedByVenue, setUnsavedByVenue] = useState<Record<string, boolean>>(() => Object.fromEntries(Object.keys(pageDrafts).map(id => [id, true])));
  const [hoursResetByVenue, setHoursResetByVenue] = useState<Record<string, number>>({});
  const [statusByVenue, setStatusByVenue] = useState<Record<string, string>>({});
  const [busyVenueId, setBusyVenueId] = useState("");
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);
  const controlsBusy = Boolean(busyVenueId);
  const dealVenues = new Set(clubDeals.filter(deal => deal.isActive === true).map(deal => asText(deal.venueId)));
  const accounts = venues.map(venue => venue.has_active_club_deal == null
    ? { ...venue, has_active_club_deal: dealVenues.has(asText(venue.id)) } : venue);
  const venue = accounts.find(item => asText(item.id) === requestedClubId);
  const requestedVenueAvailable = Boolean(venue);
  const revealedDealRevision = useRef(0);

  useEffect(() => {
    if (!requestedDealTarget || requestedClubId !== requestedDealTarget.venueId || !requestedVenueAvailable
      || revealedDealRevision.current === requestedDealTarget.revision) return;
    if (section !== "deals") {
      selectSection("deals");
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(`admin-deal-request-${requestedDealTarget.id}`);
      revealedDealRevision.current = requestedDealTarget.revision;
      if (!target) return;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [requestedDealTarget, requestedClubId, requestedVenueAvailable, section, dealRequests, selectSection]);

  useEffect(() => {
    if (previousOverview.current === overviewRevision && !resumeClub) return;
    previousOverview.current = overviewRevision;
    selectSection("overview");
  }, [overviewRevision, resumeClub, selectSection]);

  useEffect(() => {
    if (requestedTableTarget?.venueId === requestedClubId && requestedVenueAvailable) selectSection("equipment");
  }, [requestedTableTarget, requestedClubId, requestedVenueAvailable, selectSection]);

  useEffect(() => {
    if (!requestedClubId && !returnPoint.current) return;
    const frame = window.requestAnimationFrame(() => {
      if (requestedClubId && requestedVenueAvailable) {
        const detail = document.getElementById(`admin-club-${requestedClubId}`);
        if (detail && !detail.closest("[hidden]")) {
          detail.focus({ preventScroll: true });
          detail.scrollIntoView({ block: "start", behavior: "instant" });
        }
      } else if (!requestedClubId && returnPoint.current) {
        const { id, top } = returnPoint.current;
        const button = document.getElementById(`manage-club-${id}`);
        const target = button || document.getElementById("admin-club-accounts");
        target?.focus({ preventScroll: true });
        if (button && top !== undefined) window.scrollTo({ top, behavior: "instant" });
        else target?.scrollIntoView({ block: "start" });
        returnPoint.current = null;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [requestedClubId, requestedVenueAvailable]);

  useEffect(() => {
    if (!focusStep || clubStepSection(focusStep) !== section) return;
    const frame = window.requestAnimationFrame(() => {
      const account = document.getElementById(`admin-club-${requestedClubId}`);
      const target = account?.querySelector<HTMLElement>(`[data-setup-step="${focusStep}"]`)
        || account?.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])');
      if (!target) return;
      const control = focusStep === "deal" || target.matches("button,a,input") ? target
        : target.querySelector<HTMLElement>(focusStep === "publish" ? "[data-send-review]" : "input,select,button,a");
      (control || target).focus({ preventScroll: true });
      target.scrollIntoView({ block: "start", behavior: "instant" });
      setFocusStep("");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusStep, section, requestedClubId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      actionInFlightRef.current = false;
    };
  }, []);

  function beginVenueAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = actionSequenceRef.current + 1;
    actionSequenceRef.current = requestId;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { controller, requestId };
  }

  function isCurrentVenueAction(action: { controller: AbortController; requestId: number }) {
    return mountedRef.current && !action.controller.signal.aborted && action.requestId === actionSequenceRef.current;
  }

  function finishVenueAction(action: { controller: AbortController; requestId: number }) {
    if (actionAbortRef.current === action.controller) actionAbortRef.current = null;
    if (action.requestId === actionSequenceRef.current) actionInFlightRef.current = false;
    if (mountedRef.current && action.requestId === actionSequenceRef.current) setBusyVenueId("");
  }

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const matchingStage = stage === "all" ? accounts : accounts.filter(venue =>
    clubStage(venue) === stage && (stage === "live" || stage === "hidden" || !venue.admin_archived_at));
  const visibleVenues = normalizedSearch
    ? matchingStage.filter((venue) => [venue.name, venue.city, venue.state, venue.address]
      .some((value) => asText(value).toLowerCase().includes(normalizedSearch)))
    : matchingStage;

  function setVenueStatus(venueId: string, message: string) {
    setStatusByVenue((current) => ({ ...current, [venueId]: message }));
  }

  function clearPageDraft(venueId: string) {
    saveAdminFormDraft("club-page", venueId, null);
    setPageDrafts(current => { const next = { ...current }; delete next[venueId]; return next; });
  }

  function keepPageDraft(venueId: string, form: HTMLFormElement, hours?: { opensAt: string; closesAt: string; openDays?: string; weeklyHours?: string }) {
    const values = new FormData(form);
    const fields = ["name", "address", "city", "state", "phone", "website", "timezone", "opensAt", "closesAt", "openDays", "weeklyHours", "transportEnabled"];
    const draft = { ...Object.fromEntries(fields.map(key => [key, String(values.get(key) || "")])), ...hours } as ClubPageDraft;
    setPageDrafts(current => ({ ...current, [venueId]: draft }));
    setUnsavedByVenue(current => ({ ...current, [venueId]: true }));
    if (!saveAdminFormDraft("club-page", venueId, draft)) setVenueStatus(venueId, "Draft recovery is unavailable in this browser. Save progress before refreshing.");
  }

  function mergeVenue(venueId: string, next: Record<string, unknown>) {
    onVenuesChange(venues.map((item) => {
      if (asText(item.id) !== venueId) return item;
      return {
        ...item,
        ...next,
        ...(next.logoImageUrl !== undefined ? { logo_image_url: next.logoImageUrl, logo_storage_path: next.logoStoragePath } : {}),
        ...(next.coverImageUrl !== undefined ? { cover_image_url: next.coverImageUrl, cover_image_storage_path: next.coverImageStoragePath } : {}),
      };
    }));
  }

  async function saveVenuePage(event: React.FormEvent<HTMLFormElement>, venue: Record<string, unknown>) {
    event.preventDefault();
    const venueId = asText(venue.id);
    if (actionInFlightRef.current || commercialBusy) return;
    if (!saveDetails) {
      openSetupStep(nextPageStep);
      return;
    }
    const form = new FormData(event.currentTarget);
    const isPublished = clubAccountStatus(venue).canHide;
    const fields = ["name", "address", "city", "state", "phone", "website", "timezone", "opensAt", "closesAt"];
    const body = Object.fromEntries(fields
      .map((key) => [key, String(form.get(key) || "").trim()]));
    const action = beginVenueAction();
    if (!action) return;
    try {
      setBusyVenueId(venueId);
      setVenueStatus(venueId, isPublished ? "Updating published club page..." : "Saving private club page...");
      const data = await requestAdminJson("/api/admin/venues", {
        method: "PATCH",
        signal: action.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ venueId, ...body, ...(form.get("weeklyHours") ? { weeklyHours: JSON.parse(String(form.get("weeklyHours"))) } : {}), openDays: String(form.get("openDays") ?? "0,1,2,3,4,5,6").split(",").filter(Boolean).map(Number), transportEnabled: form.get("transportEnabled") === "yes" }),
        fallbackMessage: "Unable to save club page.",
      });
      if (!isCurrentVenueAction(action)) return;
      if (!data.venue) throw new Error("Unable to save club page.");
      if (data.venue.id !== venueId) throw new Error("The saved page did not match this club. Please try again.");
      clearPageDraft(venueId);
      mergeVenue(venueId, data.venue);
      setUnsavedByVenue(current => ({ ...current, [venueId]: false }));
      setVenueStatus(venueId, isPublished ? "Club page updated. Your changes are live." : venue.page_review_status === "published" ? "Club details updated. Approval is saved and the club remains hidden." : "Club page saved.");
      if (activePage.current === venueId) openSetupStep(nextPageStep);
    } catch (error) {
      if (!isCurrentVenueAction(action)) return;
      setVenueStatus(venueId, error instanceof Error ? error.message : "Unable to save club page.");
    } finally {
      finishVenueAction(action);
    }
  }

  async function uploadVenueImage(venue: Record<string, unknown>, kind: "logo" | "cover", file: File | null, approval?: "selected" | LogoReview) {
    const venueId = asText(venue.id);
    if (!file && !approval) { setVenueStatus(venueId, `Choose a ${kind} image first.`); return; }
    const action = beginVenueAction();
    if (!action) return;
    let queued = false;
    try {
      setBusyVenueId(venueId);
      setVenueStatus(venueId, kind === "logo" ? "" : "Checking and uploading club cover…");
      let review = approval === "selected" ? undefined : approval;
      if (file) {
        const body = new FormData();
        body.set("venueId", venueId);
        body.set("kind", kind);
        body.set("file", file);
        const data = await requestAdminJson("/api/admin/venues/media", {
          method: "POST", signal: action.controller.signal, body,
          fallbackMessage: `Unable to upload club ${kind}.`,
        });
        if (!isCurrentVenueAction(action)) return;
        if (!data.venue) throw new Error(`Unable to upload club ${kind}.`);
        if (data.venue.id !== venueId) throw new Error("The upload did not match this club.");
        if (!data.pendingReview) {
          mergeVenue(venueId, data.venue);
          const message = `Club ${kind} saved.`;
          if (kind === "cover") setVenueStatus(venueId, message);
          return message;
        }
        if (kind === "cover") {
          setVenueStatus(venueId, asText(data.message));
          return;
        }
        queued = true;
        if (approval !== "selected") return "Logo uploaded privately. Check the preview to approve it.";
        review = data.venue.logoReview;
      }
      if (!review || kind !== "logo") throw new Error("Refresh the logo to check its review status.");
      const saved = await approveClubLogo(venueId, review, action.controller.signal);
      if (!isCurrentVenueAction(action)) return;
      mergeVenue(venueId, saved);
      return "Logo approved and saved.";
    } catch (error) {
      if (!isCurrentVenueAction(action)) return;
      const message = error instanceof Error ? error.message : `Unable to upload club ${kind}.`;
      if (kind === "cover") setVenueStatus(venueId, message);
      else if (queued) throw new LogoReviewError("Logo uploaded. " + message);
      else throw error;
    } finally {
      finishVenueAction(action);
    }
  }

  async function removeVenueImage(venue: Record<string, unknown>, kind: "logo" | "cover") {
    const venueId = asText(venue.id);
    if (!await confirmDashboardAction(`Remove this club ${kind}?`, "Remove image", true)) return;
    const action = beginVenueAction();
    if (!action) return;
    try {
      setBusyVenueId(venueId);
      const data = await requestAdminJson("/api/admin/venues/media", {
        method: "DELETE",
        signal: action.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ venueId, kind }),
        fallbackMessage: `Unable to remove club ${kind}.`,
      });
      if (!isCurrentVenueAction(action)) return;
      if (!data.venue) throw new Error(`Unable to remove club ${kind}.`);
      mergeVenue(venueId, data.venue);
      setVenueStatus(venueId, `Club ${kind} removed.`);
    } catch (error) {
      if (!isCurrentVenueAction(action)) return;
      setVenueStatus(venueId, error instanceof Error ? error.message : `Unable to remove club ${kind}.`);
    } finally {
      finishVenueAction(action);
    }
  }

  async function sendVenuePageForReview(venue: Record<string, unknown>) {
    const venueId = asText(venue.id);
    const action = beginVenueAction();
    if (!action) return;
    try {
      setBusyVenueId(venueId);
      setVenueStatus(venueId, "Sending private page to the club...");
      const data = await requestAdminJson("/api/admin/venues", {
        method: "PATCH",
        signal: action.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ venueId, action: "send_for_review" }),
        fallbackMessage: "Unable to update club page workflow.",
      });
      if (!isCurrentVenueAction(action)) return;
      if (!data.venue) throw new Error("Unable to update club page workflow.");
      mergeVenue(venueId, data.venue);
      setVenueStatus(venueId, "Review sent. The club can now approve the exact page and make it live.");
    } catch (error) {
      if (!isCurrentVenueAction(action)) return;
      setVenueStatus(venueId, error instanceof Error ? error.message : "Unable to update club page workflow.");
    } finally {
      finishVenueAction(action);
    }
  }

  function activeCodeForVenue(venueId: string) {
    return claimCodes.find((claimCode) => (
      asText(claimCode.venueId) === venueId
      && asText(claimCode.status) === "active"
      && new Date(asText(claimCode.expiresAt)).getTime() > Date.now()
    ));
  }

  function venuePagePreviewHref(venue: Record<string, unknown>) {
    const params = new URLSearchParams({
      city: asText(venue.city),
      venue: asText(venue.slug) || asText(venue.name),
      venue_id: asText(venue.id),
      venue_preview: "1",
      preview_source: "admin",
      preview_version: clubPreviewVersion(venue, clubDeals),
    });
    return `/?${params.toString()}`;
  }

  function openSetupStep(step: string) {
    selectSection(clubStepSection(step), step);
  }

  async function changeVenueVisibility(venue: Record<string, unknown>, visible: boolean) {
    const venueId = asText(venue.id);
    const name = asText(venue.name) || "this club";
    if (!await confirmDashboardAction(visible
      ? `Restore ${name} to the public site using its existing approval?`
      : `Hide ${name} from the public site? Its approval, dancers and setup will be kept.`, visible ? "Restore club" : "Hide club", !visible)) return;
    const action = beginVenueAction();
    if (!action) return;
    try {
      setBusyVenueId(venueId);
      setVenueStatus(venueId, visible ? "Restoring club to the public site…" : "Hiding club from the public site…");
      const data = await requestAdminJson("/api/admin/venues", {
        method: "PATCH",
        signal: action.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ venueId, action: visible ? "restore" : "hide" }),
        fallbackMessage: "Unable to update club.",
      });
      if (!isCurrentVenueAction(action)) return;
      if (!data.venue || data.venue.id !== venueId || data.venue.is_active !== visible || data.venue.page_review_status !== "published") throw new Error("Could not confirm the club visibility change. Refresh and try again.");

      onVenuesChange(venues.map((item) => (String(item.id) === venueId ? { ...item, ...data.venue } : item)));
      setVenueStatus(venueId, visible ? "Club restored. Its existing approval and setup were kept." : "Club hidden. Its approval and setup are saved. You can restore it here.");
    } catch (error) {
      if (!isCurrentVenueAction(action)) return;
      setVenueStatus(venueId, error instanceof Error ? error.message : "Unable to update club.");
    } finally {
      finishVenueAction(action);
    }
  }

  async function deleteClub(venue: Record<string, unknown>) {
    const venueId = asText(venue.id);
    const name = asText(venue.name).trim();
    const typedName = await promptDashboardAction(`Permanently delete ${name} in ${asText(venue.city)}? This closes the club workspace, ends dancer check-ins and disables its tags and roster links. Dancers keep their accounts and media. Billing history is retained.\n\nType the club name to confirm deletion of ${name}`, { field: "Club name", action: "Continue", danger: true });
    if (typedName === null) return;
    if (typedName.trim() !== name) {
      setVenueStatus(venueId, "The name did not match. The club is still here.");
      return;
    }
    if (!await confirmDashboardAction(`Delete ${name} permanently? This cannot be undone.`, "Delete club", true)) return;
    const action = beginVenueAction();
    if (!action) return;
    try {
      setBusyVenueId(venueId);
      setVenueStatus(venueId, "Deleting club…");
      const data = await requestAdminJson("/api/admin/venues", {
        method: "DELETE", signal: action.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ venueId, confirmName: typedName.trim() }),
        fallbackMessage: "Unable to delete this club.",
      });
      if (!isCurrentVenueAction(action)) return;
      if (data.venueId !== venueId || !data.deletedAt || !Number.isFinite(Date.parse(data.deletedAt))) {
        throw new Error("Club deletion could not be confirmed. Refresh the club list.");
      }
      clearPageDraft(venueId);
      saveAdminFormDraft("club-deal", venueId, null);
      saveAdminFormDraft("club-deal-selection", venueId, null);
      onVenueDeleted(venueId);
      onActionConfirmed(`${name} was deleted.`);
    } catch (error) {
      if (isCurrentVenueAction(action)) setVenueStatus(venueId, error instanceof Error ? error.message : "Unable to delete this club.");
    } finally {
      finishVenueAction(action);
    }
  }

  async function revokeAccessCode(venueId: string, claimCode: Record<string, unknown>) {
    if (!await confirmDashboardAction("Revoke this access code? It will stop working immediately.", "Revoke code", true)) return;
    const action = beginVenueAction();
    if (!action) return;
    try {
      setBusyVenueId(venueId);
      setVenueStatus(venueId, "Revoking access code...");
      const data = await requestAdminJson("/api/admin/venue-claim-codes", {
        method: "POST",
        signal: action.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "revoke", codeId: asText(claimCode.id) }),
        fallbackMessage: "Unable to revoke club access code.",
      });
      if (!isCurrentVenueAction(action)) return;
      if (!data.claimCode) throw new Error("Unable to revoke club access code.");

      onClaimCodesChange(claimCodes.map((item) => (
        asText(item.id) === asText(data.claimCode.id) ? data.claimCode : item
      )));
      setVenueStatus(venueId, "Access code revoked.");
    } catch (error) {
      if (!isCurrentVenueAction(action)) return;
      setVenueStatus(venueId, error instanceof Error ? error.message : "Unable to revoke club access code.");
    } finally {
      finishVenueAction(action);
    }
  }

  function pageRequirements(item: Record<string, unknown>) {
    return [
      { label: "Club details", step: "page", complete: Boolean(asText(item.name) && asText(item.address) && findAvailableMyDancrCity(item.city) && asText(item.state)) },
      { label: "Public phone", step: "page", complete: Boolean(asText(item.phone)) },
      { label: "Club hours", step: "hours", complete: Boolean(asText(item.opens_at) && asText(item.closes_at) && asText(item.timezone)) },
      { label: "Club logo", step: "branding", complete: Boolean(asText(item.logo_image_url)) },
      { label: "Active Club Deal", step: "deal", complete: dealVenues.has(asText(item.id)) },
    ];
  }
  const pendingDealsByClub = new Map<string, number>();
  for (const request of dealRequests) {
    if (!["pending", "under_review"].includes(asText(request.status))) continue;
    const id = asText(request.venueId);
    pendingDealsByClub.set(id, (pendingDealsByClub.get(id) || 0) + 1);
  }

  if (!venue) return (
    <div className="venue-manager club-directory">
      <div className="club-account-section-title">
        <h2>Club directory</h2>
        <button type="button" onClick={onApplications}>New applications →</button>
      </div>
      <div className="club-directory-filters">
        <label>Search by name or location
          <input type="search" value={searchQuery} onChange={event => setSearchQuery(event.target.value)}
            placeholder="Name, city, state or address" />
        </label>
        <label>Club status
          <select value={stage} onChange={event => setStage(event.target.value as ClubStage)}>
            {clubStages.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </label>
      </div>
      <div className="club-account-section-title">
        <small role="status">{visibleVenues.length} of {venues.length} {venues.length === 1 ? "club" : "clubs"}</small>
        {normalizedSearch || stage !== "all" ? <button type="button" onClick={() => { setSearchQuery(""); setStage("all"); }}>Clear filters</button> : null}
      </div>
      <ul className="club-directory-list">
        {visibleVenues.map(item => {
          const id = asText(item.id);
          const state = clubAccountStatus(item);
          const pendingDeals = pendingDealsByClub.get(id) || 0;
          const next = state.stage !== "live" ? clubNextStep(item, pageRequirements(item).find(requirement => !requirement.complete)?.label)
            : pendingDeals ? `${pendingDeals} deal request${pendingDeals === 1 ? "" : "s"}`
            : unsavedByVenue[id] ? "Unsaved club page changes" : "";
          return <li key={id} className="club-directory-card">
            <AdminClubIdentity venue={item} />
            {next ? <small className="club-directory-next">{next}</small> : null}
            <button type="button" id={`manage-club-${id}`} className="club-directory-open"
              aria-label={`Manage club ${asText(item.name)} in ${asText(item.city)}`}
              onClick={() => {
                returnPoint.current = { id, top: window.scrollY };
                setView({ id, section: "overview", page: false, deals: false, equipment: false });
                setFocusStep("");
                onClubChange?.(id);
              }}>Manage club <span aria-hidden="true">→</span></button>
          </li>;
        })}
      </ul>
      {!visibleVenues.length ? <p className="empty">{venues.length ? "No clubs match this search." : "No clubs returned."}</p> : null}
    </div>
  );

  const venueId = asText(venue.id);
  const pageDraft = pageDrafts[venueId];
  const activeCode = activeCodeForVenue(venueId);
  const availableCity = findAvailableMyDancrCity(venue.city);
  const registration = asRecordObject(venue.signup_request);
  const connectedManager = Boolean(asText(venue.owner_user_id || venue.ownerUserId));
  const reviewStatus = asText(venue.page_review_status);
  const { stage: accountStage, canRestore, canHide, needsDeal } = clubAccountStatus(venue);
  const setupComplete = accountStage === "live" || accountStage === "hidden";
  const commercialState = commercialStates[venueId + ":deal"];
  const commercialDirty = commercialState?.dirty ?? Boolean(loadAdminFormDraft("club-deal", venueId));
  const commercialBusy = commercialState?.busy;
  const requirements = pageRequirements(venue);
  const saveDetails = Boolean(unsavedByVenue[venueId]) || (!setupComplete && reviewStatus === "admin_draft");
  const nextPageStep = commercialDirty || !requirements[4].complete ? "deal" : "preview";
  const pageAction = nextPageStep === "deal"
    ? saveDetails ? "Save & go to Deals →" : "Continue to Deals →"
    : saveDetails ? "Save & review →" : "Preview and review →";
  const missing = requirements.find(requirement => !requirement.complete);
  const isReady = !missing;
  const pendingDeals = pendingDealsByClub.get(venueId) || 0;
  const opened = view.id === venueId;
  const navId = `club-account-${venueId}`;
  const panel = (id: string) => ({
    id: `${navId}-${id}-panel`, role: "tabpanel", "aria-labelledby": `${navId}-${id}-tab`,
    hidden: section !== id, tabIndex: -1, className: "club-account-content",
  });
  const reviewBlocker = commercialDirty ? "Save the edited deal before continuing."
    : unsavedByVenue[venueId] ? "Save the club page before continuing."
    : missing ? `Complete ${missing.label.toLowerCase()} before continuing.`
    : !connectedManager ? "Connect the manager before sending for approval." : "";
  return (
    <section key={venueId} className="venue-manager club-account" id={`admin-club-${venueId}`} tabIndex={-1} aria-label={asText(venue.name)}>
      <button type="button" className="club-account-back" data-step-back="" disabled={controlsBusy || commercialBusy} onClick={() => {
        returnPoint.current ??= { id: venueId };
        setFocusStep("");
        onClubChange?.("");
      }}>All club accounts</button>
      <AdminClubIdentity venue={venue} detail />
      <AdminSectionNav id={navId} label="Club account sections" items={clubAccountSections} selected={section} onSelect={selectSection} />
      {section !== "page" && statusByVenue[venueId] ? <p className="club-account-message" role="status" aria-live="polite">{statusByVenue[venueId]}</p> : null}
      <section {...panel("overview")}>
        {asText(venue.address) && <p>{asText(venue.address)}</p>}
        {reviewStatus === "changes_requested" && <div className="club-account-notice">
          <strong>Changes requested by the club</strong>
          {asText(venue.page_review_notes) && <p>{asText(venue.page_review_notes)}</p>}
          {venue.page_reviewed_at ? <small>{formatDate(venue.page_reviewed_at)}</small> : null}
          <button type="button" onClick={() => openSetupStep("page")}>Review club page →</button>
        </div>}
        {needsDeal ? <div className="club-account-notice">
          <strong>Hidden until an offer is active</strong>
          <p>Activating a deal will return this approved club to the public site.</p>
          <button type="button" onClick={() => openSetupStep("deal")}>Add an active deal →</button>
        </div> : canRestore ? <div className="club-account-notice">
          <strong>Hidden by an administrator</strong>
          <p>Approval is saved. Review visibility before restoring this club.</p>
          <button type="button" onClick={() => openSetupStep("visibility")}>Review visibility →</button>
        </div> : null}
        {pendingDeals > 0 && <button type="button" onClick={() => openSetupStep("deal")}>Review {pendingDeals} deal request{pendingDeals === 1 ? "" : "s"} →</button>}
        {unsavedByVenue[venueId] && <button type="button" onClick={() => openSetupStep("page")}>Continue editing club page →</button>}
        {commercialDirty && <button type="button" onClick={() => openSetupStep("deal")}>Continue editing deal →</button>}
        {!setupComplete && <AdminClubSetupChecklist resume={resumeClub === venueId} onResume={onResume} venue={venue}
          pageReady={requirements.slice(0, 2).every(item => item.complete)} hasDeal={requirements[4].complete}
          previewVersion={clubPreviewVersion(venue, clubDeals)} onOpen={openSetupStep} />}
        <div className="club-account-review" data-setup-step="publish" tabIndex={-1}>
          {!setupComplete && <p>{reviewStatus === "venue_review" ? "Waiting for the manager to approve the saved page and deal."
            : reviewStatus === "venue_approved" ? "The manager approved the saved club page."
            : "The club reviews its information and deal together before going live."}</p>}
          <a data-setup-step="preview" className="venue-page-preview-action" href={venuePagePreviewHref(venue)} rel="noopener noreferrer" target="_blank">Preview full customer page</a>
          {!setupComplete && reviewStatus !== "venue_approved" && <>
            <button type="button" className="primary-action" disabled={controlsBusy || Boolean(commercialBusy || commercialDirty || unsavedByVenue[venueId]) || !isReady || !connectedManager}
              data-send-review onClick={() => void sendVenuePageForReview(venue)}>{reviewStatus === "venue_review" ? "Resend club review" : "Send for approval"}</button>
            {reviewBlocker && <small>{reviewBlocker}</small>}
          </>}
          {(commercialDirty || unsavedByVenue[venueId]) && <small>Preview shows the last saved page and deal.</small>}
        </div>
        <div className="club-account-block">
          <h3>Guest operations</h3>
          <nav className="admin-club-shortcuts" aria-label={`${asText(venue.name)} operations`}>
            {([["visits", "VIP visits"], ["guests", "Guest list"], ["rides", "Ride requests"], ["results", "Results"]] as const)
              .map(([destination, label]) => <button key={destination} type="button" disabled={controlsBusy} onClick={() => onOpenOperations(venueId, destination)}>{label}</button>)}
          </nav>
        </div>
      </section>
      <section {...panel("page")} data-setup-step="page">
        {opened && view.page && <>
          <h3>Public details</h3>
          <form id={`venue-page-editor-${venueId}`} key={`${venueId}:${hoursResetByVenue[venueId] || 0}`} className="venue-page-editor" data-admin-unsaved={Boolean(unsavedByVenue[venueId])} onChange={event => {
            if (!((event.target as HTMLElement).getAttribute("name") || "").startsWith("clubHours")) keepPageDraft(venueId, event.currentTarget);
          }} onReset={() => { clearPageDraft(venueId); setHoursResetByVenue(current => ({ ...current, [venueId]: (current[venueId] || 0) + 1 })); }} onSubmit={(event) => void saveVenuePage(event, venue)} onInvalidCapture={(event) => {
            const input = event.target as HTMLInputElement;
            setVenueStatus(venueId, `${input.labels?.[0]?.textContent || "Field"}: ${input.validationMessage}`);
          }}>
            <label>Club name<input name="name" defaultValue={pageDraft?.name ?? asText(venue.name)} required readOnly={controlsBusy} /></label>
            <label>Public address<input name="address" defaultValue={pageDraft?.address ?? asText(venue.address)} readOnly={controlsBusy} />{!asText(venue.address) && <small>Needed before approval</small>}</label>
            <label>City
              <select name="city" defaultValue={pageDraft?.city ?? availableCity ?? ""} required disabled={controlsBusy} onChange={event => {
                const city = findAvailableMyDancrCity(event.currentTarget.value);
                const form = event.currentTarget.form;
                if (city && form) {
                  (form.elements.namedItem("state") as HTMLInputElement).value = CLUB_MARKET_STATES[city];
                  (form.elements.namedItem("timezone") as HTMLInputElement).value = city === "Las Vegas" ? "America/Los_Angeles" : "America/New_York";
                }
              }}>
                <option value="" disabled>Select an available city</option>
                {MYDANCR_AVAILABLE_CITIES.map(city => <option key={city} value={city}>{city}</option>)}
              </select>
              {!availableCity && asText(venue.city) ? <small>The submitted city, {asText(venue.city)}, is unavailable. Select an available city.</small> : null}
            </label>
            <label>State<input name="state" defaultValue={pageDraft?.state ?? asText(venue.state)} readOnly={controlsBusy} />{!asText(venue.state) && <small>Needed before approval</small>}</label>
            <label>Public phone<input name="phone" defaultValue={pageDraft?.phone ?? asText(venue.phone)} readOnly={controlsBusy} type="tel" />{!asText(venue.phone) && <small>Needed before approval</small>}</label>
            <label>Website<input name="website" defaultValue={pageDraft?.website ?? asText(venue.website)} readOnly={controlsBusy} inputMode="url" /></label>
            <label>Offers transport
              <select name="transportEnabled" defaultValue={pageDraft?.transportEnabled ?? (venue.transport_enabled === true ? "yes" : "no")} disabled={controlsBusy}>
                <option value="no">No</option><option value="yes">Yes</option>
              </select>
              <small>Enables guest ride requests and the club’s transport inbox.</small>
            </label>
            <label data-setup-step="hours">Time zone<input name="timezone" defaultValue={pageDraft?.timezone ?? (asText(venue.timezone) || (availableCity && availableCity !== "Las Vegas" ? "America/New_York" : "America/Los_Angeles"))} required readOnly={controlsBusy} /></label>
            <AdminClubHoursFields key={JSON.stringify([venue.opens_at, venue.closes_at, venue.open_days, venue.weekly_hours, hoursResetByVenue[venueId]])}
              opensAt={pageDraft?.opensAt ?? asText(venue.opens_at)} closesAt={pageDraft?.closesAt ?? asText(venue.closes_at)} busy={controlsBusy}
              openDays={pageDraft?.openDays !== undefined ? pageDraft.openDays.split(",").filter(Boolean).map(Number) : Array.isArray(venue.open_days) ? venue.open_days as number[] : undefined}
              weeklyHours={pageDraft ? undefined : venue.weekly_hours} weeklyHoursDraft={pageDraft?.weeklyHours}
              onHoursChange={(hours, form) => { if (form) keepPageDraft(venueId, form, hours); }} />
            {!requirements[2].complete && <small>Set opening and closing hours before approval.</small>}
            {canHide ? <small>Save changes to update the live club page.</small> : null}
          </form>
          <h3>Club images</h3>
          <div className="venue-page-media-admin" data-setup-step="branding">
            <AdminClubLogo key={venueId} venueId={venueId} active={section === "page"} disabled={controlsBusy}
              currentUrl={asText(venue.logo_image_url)}
              onRefresh={saved => mergeVenue(venueId, saved)}
              onSave={(file, approval) => uploadVenueImage(venue, "logo", file, approval)}
              onRemove={() => void removeVenueImage(venue, "logo")} />
            <form onSubmit={event => {
              event.preventDefault();
              const file = new FormData(event.currentTarget).get("file");
              void uploadVenueImage(venue, "cover", file instanceof File ? file : null);
            }}>
              <strong>Club detail cover (optional)</strong>
              <small>Use the original camera image for the clearest club page.</small>
              {asText(venue.cover_image_url) ? <img src={asText(venue.cover_image_url)} alt={`${asText(venue.name)} cover`} /> : <span>No cover uploaded</span>}
              <input accept="image/*,.heic,.heif" name="file" type="file" required disabled={controlsBusy} />
              <button type="submit" disabled={controlsBusy}>{asText(venue.cover_image_url) ? "Replace cover" : "Upload cover"}</button>
              {asText(venue.cover_image_url) && <button data-dancr-action="danger" className="secondary" type="button" disabled={controlsBusy}
                onClick={() => void removeVenueImage(venue, "cover")}>Remove</button>}
            </form>
          </div>
          <div className="venue-page-workflow-actions">
            {section === "page" && statusByVenue[venueId] && <p className="club-account-message" role="status">{statusByVenue[venueId]}</p>}
            <small>Save images separately above.</small>
            <button className="primary-action" type="submit" form={`venue-page-editor-${venueId}`} aria-busy={busyVenueId === venueId}
              disabled={controlsBusy || commercialBusy}>{pageAction}</button>
            {nextPageStep === "deal" && <button type="button" disabled={controlsBusy || commercialBusy}
              onClick={() => openSetupStep("preview")}>{unsavedByVenue[venueId] ? "Preview saved page →" : "Preview and review →"}</button>}
            {unsavedByVenue[venueId] && <><span>Unsaved page changes</span><button data-dancr-action="tertiary" type="button" disabled={controlsBusy} onClick={() => {
              (document.getElementById(`venue-page-editor-${venueId}`) as HTMLFormElement | null)?.reset();
              setUnsavedByVenue(current => ({ ...current, [venueId]: false }));
            }}>Cancel changes</button></>}
          </div>
        </>}
      </section>
      <section {...panel("deals")} data-setup-step="deal">
        {opened && view.deals && <>
          <AdminClubDealManager scopedVenueId={venueId} venues={[venue]} clubDeals={clubDeals} dealRequests={dealRequests}
            onClubDealsChange={onClubDealsChange} onDealRequestsChange={onDealRequestsChange} onActionConfirmed={onActionConfirmed}
            onEditorStateChange={state => setCommercialStates(current => ({ ...current, [venueId + ":deal"]: state }))} />
          <AdminClubAgreement key={venueId} venueId={venueId} />
        </>}
      </section>
      <section {...panel("access")} data-setup-step="access">
        {section === "access" && <>
          <h3>Manager access</h3>
          {connectedManager ? (
            <div className="venue-access-state connected">
              <p>Club account connected. A verified manager controls access, so one-time codes are disabled.</p>
            </div>
          ) : activeCode ? (
            <>
              <div className="venue-access-state">
                <strong>Active one-time access code</strong>
                <p>
                  {`Created from the approved club request and expires ${formatDate(activeCode.expiresAt)}. The code can be used once to create this club's manager account.`}
                </p>
              </div>
              <div className="venue-access-actions">
                <button data-dancr-action="danger" className="secondary" type="button" disabled={controlsBusy} onClick={() => revokeAccessCode(venueId, activeCode)}>
                  Revoke access code
                </button>
              </div>
            </>
          ) : (
            <div className="venue-access-state inactive">
              <strong>No active access code</strong>
              <p>Review the original club request. New codes are issued only through the approved request workflow.</p>
            </div>
          )}
          {registration.id ? <section className="club-account-block" aria-label="Club registration details" data-setup-step="application" tabIndex={-1}>
            <h3>Original application</h3>
            <p>These are the details provided at signup. Edit current information in Club page.</p>
            <div className="submission-grid">
              <SubmissionValue label="Club name" value={registration.venueName} />
              <SubmissionValue label="Public address" value={[registration.streetAddress, registration.city, registration.state, registration.postalCode].filter(Boolean).join(", ")} wide />
              <SubmissionValue label="Contact name" value={registration.contactName} />
              <SubmissionValue label="Contact title" value={registration.contactTitle} />
              <SubmissionValue label="Business email" value={registration.contactEmail} />
              <SubmissionValue label="Private verification phone" value={registration.contactPhone} />
              <SubmissionValue label="Public club phone" value={registration.publicPhone} />
              <SubmissionValue label="Manager login email" value={registration.loginEmail} />
              <SubmissionValue label="Website" value={registration.website} />
              {registration.message ? <SubmissionValue label="Signup note" value={registration.message} wide /> : null}
              <SubmissionValue label="Submitted" value={formatDate(registration.submittedAt)} />
            </div>
          </section> : <p data-setup-step="application" tabIndex={-1}>No original application is linked to this club.</p>}
          <button type="button" onClick={onApplications}>View club requests →</button>
        </>}
      </section>
      <section {...panel("equipment")}>
        {opened && view.equipment && <>
          <p>Test each sticker and check-in tag at the club. Equipment does not block publication.</p>
          <div data-setup-step="tables"><AdminInternalNfcTables key={venueId} venueId={venueId} name={asText(venue.name)} inline active={section === "equipment"} searchTarget={requestedTableTarget?.venueId === venueId ? requestedTableTarget : null} /></div>
          <div className="club-account-block" data-setup-step="stickers">
            <h3>Dancer check-in tags</h3>
            <AdminNfcInventoryPanel scopedVenueId={venueId} />
          </div>
        </>}
      </section>
      <section {...panel("settings")}>
        {section === "settings" && <>
          <div className="club-account-visibility" data-setup-step="visibility" tabIndex={-1}>
            <h3>Public visibility</h3>
            {canHide ? <>
              <p>This club is listed. Hiding it keeps its approval and setup.</p>
              <button type="button" disabled={controlsBusy || commercialBusy} onClick={() => changeVenueVisibility(venue, false)}>Hide club</button>
            </> : canRestore ? <>
              <p>The page is hidden. Restoring it uses the existing approval.</p>
              {missing && <button type="button" onClick={() => openSetupStep(missing.step)}>Complete {missing.label.toLowerCase()} →</button>}
              {reviewBlocker && isReady && <small>{reviewBlocker}</small>}
              <button type="button" disabled={controlsBusy || !isReady || Boolean(commercialBusy || commercialDirty || unsavedByVenue[venueId])} onClick={() => changeVenueVisibility(venue, true)}>Restore club</button>
            </> : needsDeal ? <>
              <p>The page is hidden until it has an active deal.</p>
              <button type="button" onClick={() => openSetupStep("deal")}>Add an active deal →</button>
            </> : <button type="button" onClick={() => selectSection("overview")}>Review setup and approval →</button>}
          </div>
          <div className="club-account-block"><AdminVenueColors key={venueId} venueId={venueId} slug={asText(venue.slug)} name={asText(venue.name)} /></div>
          <div className="club-account-block club-account-danger">
            <h3>Permanent deletion</h3>
            <p>Deleting this club closes its workspace, ends check-ins and disables its tags and roster links. Dancer accounts, media and billing history are kept.</p>
            <button className="danger-action" data-dancr-action="danger" type="button" disabled={controlsBusy || Boolean(commercialBusy)} onClick={() => void deleteClub(venue)}>Delete club</button>
          </div>
        </>}
      </section>
    </section>
  );
}

type ApprovalActionRequest = { controller: AbortController; requestId: number };

function ApprovalQueue({
  items,
  openById,
  onToggleOpen,
  onKeepOpen,
  onSocialReviewed,
  onProfileUpdated,
  onReviewed,
  onActionConfirmed,
  onContentReviewed, onBusyChange, onManageDancer,
}: {
  items: Array<Record<string, unknown>>;
  openById: Record<string, boolean>;
  onToggleOpen: (dancerId: string) => void;
  onKeepOpen: (dancerId: string) => void;
  onSocialReviewed: (dancerId: string, targetId: string, status: "approved" | "rejected", notes: string) => void;
  onProfileUpdated: (profile: Record<string, unknown>) => void;
  onReviewed: (dancerId: string) => void;
  onActionConfirmed: (message: string) => void;
  onContentReviewed?: (dancerId: string, kind: "photo" | "social_link", targetId: string, status: "approved" | "rejected", notes: string, version: ContentReviewVersion) => void;
  onBusyChange?: (busy: boolean) => void;
  onManageDancer?: (id: string) => void;
}) {
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [statusById, setStatusById] = useState<Record<string, string>>({});
  const motion = useAdminProfileMotion();
  const [selectedProfile, setSelectedProfile] = useState<Record<string, unknown> | null>(null);
  const [selectedProfileStatus, setSelectedProfileStatus] = useState("");
  const [deletingContentKey, setDeletingContentKey] = useState("");
  const [actionBusyKey, setActionBusyKey] = useState("");
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);
  const controlsBusy = Boolean(actionBusyKey);

  useEffect(() => { onBusyChange?.(controlsBusy); return () => onBusyChange?.(false); }, [controlsBusy, onBusyChange]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      actionInFlightRef.current = false;
    };
  }, []);

  function beginApprovalAction(): ApprovalActionRequest | null {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = actionSequenceRef.current + 1;
    actionSequenceRef.current = requestId;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { controller, requestId };
  }

  function isCurrentApprovalAction(action: ApprovalActionRequest) {
    return mountedRef.current && !action.controller.signal.aborted && action.requestId === actionSequenceRef.current;
  }

  function finishApprovalAction(action: ApprovalActionRequest) {
    if (actionAbortRef.current === action.controller) actionAbortRef.current = null;
    if (action.requestId === actionSequenceRef.current) actionInFlightRef.current = false;
    if (mountedRef.current && action.requestId === actionSequenceRef.current) setActionBusyKey("");
  }

  if (!items.length) return <p className="empty">No real pending dancer applications.</p>;

  async function openFullProfile(item: Record<string, unknown>) {
    if (onManageDancer) { onManageDancer(asText(item.id)); return; }
    const action = beginApprovalAction();
    if (!action) return;
    setActionBusyKey(`profile:${asText(item.id)}`);
    setSelectedProfile(item);
    setSelectedProfileStatus("Loading full profile...");
    try {
      const detail = await requestAdminDancerProfile(asText(item.id), action.controller.signal);
      if (!isCurrentApprovalAction(action)) return;
      setSelectedProfile(detail);
      setSelectedProfileStatus("");
    } catch (error) {
      if (!isCurrentApprovalAction(action)) return;
      setSelectedProfileStatus(error instanceof Error ? error.message : "Unable to load dancer profile.");
    } finally {
      finishApprovalAction(action);
    }
  }

  async function deleteProfileContent(kind: "photo" | "social-link", targetId: string, label: string) {
    if (!selectedProfile) return;
    const dancerId = asText(selectedProfile.id);
    const confirmed = await confirmDashboardAction(`Permanently delete ${label} from ${asText(selectedProfile.stageName || selectedProfile.stage_name) || "this dancer"}'s profile? This cannot be undone.`, "Delete permanently", true);
    if (!confirmed) return;
    const action = beginApprovalAction();
    if (!action) return;

    const key = `${kind}:${targetId}`;
    setActionBusyKey(key);
    setDeletingContentKey(key);
    setSelectedProfileStatus(`Deleting ${kind === "photo" ? "picture" : "social link"}...`);
    try {
      const updated = await requestAdminDancerContentDeletion(dancerId, kind, targetId, action.controller.signal);
      if (!isCurrentApprovalAction(action)) return;
      setSelectedProfile(updated.profile);
      onProfileUpdated(updated.profile);
      setSelectedProfileStatus("");
      onActionConfirmed(`${label} deleted from the dancer profile.`);
    } catch (error) {
      if (!isCurrentApprovalAction(action)) return;
      setSelectedProfileStatus(error instanceof Error ? error.message : `Unable to delete ${label}.`);
    } finally {
      if (isCurrentApprovalAction(action)) setDeletingContentKey("");
      finishApprovalAction(action);
    }
  }

  async function rejectProfile(dancerId: string) {
    const action = beginApprovalAction();
    if (!action) return;
    setActionBusyKey(`reject:${dancerId}`);
    setStatusById((current) => ({ ...current, [dancerId]: "Saving..." }));
    try {
      const expectedVersion = items.find(item => asText(item.id) === dancerId)?.profileReviewVersion;
      if (!isProfileReviewVersion(expectedVersion)) throw new Error("Refresh the approval queue before reviewing this profile.");
      const data = await requestAdminJson("/api/admin/approvals", {
        method: "POST",
        signal: action.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dancerId, status: "rejected", notes: notesById[dancerId] || null, expectedVersion }),
        fallbackMessage: "Unable to review profile.",
      });
      if (!isCurrentApprovalAction(action)) return;
      if (data.review?.dancerId !== dancerId || data.review?.status !== "rejected" || data.review?.decision !== "rejected"
        || typeof data.review?.reviewId !== "string" || !data.review.reviewId
        || typeof data.review?.reviewedAt !== "string" || !Number.isFinite(Date.parse(data.review.reviewedAt))
        || !isProfileReviewVersion(data.review?.reviewVersion) || data.review.reviewVersion.status !== "rejected"
        || data.review.reviewVersion.is_public !== false || data.review.reviewVersion.verification_status !== "rejected") {
        throw new Error("The review could not be confirmed. Refresh the approval queue before trying again.");
      }
      const confirmation = "Dancer profile rejected successfully." + (data.review.notificationNeedsReview ? " Notification could not be confirmed." : "");
      setStatusById((current) => ({ ...current, [dancerId]: confirmation }));
      onActionConfirmed(confirmation);
      onReviewed(dancerId);
    } catch (error) {
      if (!isCurrentApprovalAction(action)) return;
      setStatusById((current) => ({
        ...current,
        [dancerId]: error instanceof Error ? error.message : "Unable to review profile. Check your connection and try again.",
      }));
    } finally {
      finishApprovalAction(action);
    }
  }

  return (
    <div className="approval-list">
      {items.map((item) => {
        const dancerId = String(item.id || "");
        const stageName = asText(item.stageName || item.stage_name);
        const city = asText(item.city);
        const status = asText(item.status);
        const isOpen = Boolean(openById[dancerId]);
        const pendingItems = pendingSubmittedContent(item);
        const hasPendingItems = pendingItems.length > 0;
        const reviewStatus = statusById[dancerId] || "";
        const isSaving = reviewStatus === "Saving...";
        return (
          <div className="approval-row" key={dancerId}>
            <div className="approval-summary">
              <span>
                <button className="admin-profile-name-link" type="button" disabled={controlsBusy} onClick={event => { motion.origin.current = event.currentTarget; void openFullProfile(item); }}>
                  {stageName || "Stage name not submitted"}
                </button>
                <small>{[city || "City not submitted", status || "pending"].join(" - ")}</small>
              </span>
              <button
                className="secondary-action"
                type="button"
                disabled={controlsBusy}
                onClick={() => onToggleOpen(dancerId)}
              >
                {isOpen ? "Hide submission" : "View submission"}
              </button>
            </div>
            {isOpen ? (
              <SubmissionDetails
                item={item}
                onContentReviewed={onContentReviewed}
                onKeepOpen={() => onKeepOpen(dancerId)}
                onSocialReviewed={onSocialReviewed}
                onActionConfirmed={onActionConfirmed}
                actionBusy={controlsBusy}
                beginAction={beginApprovalAction}
                isCurrentAction={isCurrentApprovalAction}
                finishAction={finishApprovalAction}
                onActionStarted={setActionBusyKey}
              />
            ) : null}
            {hasPendingItems ? <p className="approval-blocked">Review pending items first: {pendingItems.join(", ")}.</p> : null}
            <textarea
              placeholder="Review notes"
              rows={2}
              value={notesById[dancerId] || ""}
              disabled={controlsBusy}
              onChange={(event) => setNotesById((current) => ({ ...current, [dancerId]: event.target.value }))}
            />
            <div className="approval-actions">
              <button className="secondary-action" type="button" disabled={controlsBusy} onClick={event => { motion.origin.current = event.currentTarget; void openFullProfile(item); }}>
                View full profile
              </button>
              <button data-dancr-action="danger" type="button" onClick={() => rejectProfile(dancerId)} disabled={controlsBusy}>
                {isSaving ? "Saving..." : "Reject profile"}
              </button>
            </div>
            {reviewStatus ? <p role="status" aria-live="polite">{reviewStatus}</p> : null}
          </div>
        );
      })}
      {selectedProfile ? (
        <div ref={motion.attach} className="admin-preview-overlay" role="dialog" aria-modal="true" aria-label="Full dancer profile" onClick={() => {
          if (!controlsBusy) motion.dismiss(() => setSelectedProfile(null));
        }}>
          <div className="admin-preview-modal admin-profile-modal" onClick={(event) => event.stopPropagation()}>
            <button
              className="admin-preview-close"
              type="button"
              onClick={() => motion.dismiss(() => setSelectedProfile(null))}
              data-close-control="" aria-label="Close full profile"
              disabled={controlsBusy}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
            <h3>{`${asText(selectedProfile.stageName || selectedProfile.stage_name) || "Dancer"} — full profile`}</h3>
            {selectedProfileStatus ? <p role={selectedProfileStatus.startsWith("Unable") ? "alert" : "status"}>{selectedProfileStatus}</p> : null}
            {selectedProfileStatus !== "Loading full profile..." ? (
              <AdminDancerFullProfile
                profile={selectedProfile}
                activeTab="all"
                actionBusy={controlsBusy}
                deletingContentKey={deletingContentKey}
                onDeletePhoto={(targetId, label) => deleteProfileContent("photo", targetId, label)}
                onDeleteSocial={(targetId, label) => deleteProfileContent("social-link", targetId, label)}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

type AdminPreview = {
  kind: "image" | "file" | "link";
  title: string;
  url: string;
};

type ReviewFeedback = {
  tone: "working" | "success" | "error";
  message: string;
};

function SubmissionDetails({
  item,
  onKeepOpen,
  onSocialReviewed,
  onActionConfirmed,
  actionBusy,
  beginAction,
  isCurrentAction,
  finishAction,
  onActionStarted,
  onContentReviewed,
}: {
  item: Record<string, unknown>;
  onKeepOpen: () => void;
  onSocialReviewed: (dancerId: string, targetId: string, status: "approved" | "rejected", notes: string) => void;
  onActionConfirmed: (message: string) => void;
  actionBusy: boolean;
  beginAction: () => ApprovalActionRequest | null;
  isCurrentAction: (action: ApprovalActionRequest) => boolean;
  finishAction: (action: ApprovalActionRequest) => void;
  onActionStarted: (key: string) => void;
  onContentReviewed?: (dancerId: string, kind: "photo" | "social_link", targetId: string, status: "approved" | "rejected", notes: string, version: ContentReviewVersion) => void;
}) {
  const photos = labelSubmittedPhotos(asRecordArray(item.photos));
  const socials = normalizeSubmissionSocials(item);
  const reviews = asRecordArray(item.reviews);
  const dancerId = asText(item.id);
  const submittedBy = asText(item.stageName || item.stage_name) || "this dancer";
  const [reasonByKey, setReasonByKey] = useState<Record<string, string>>({});
  const [statusByKey, setStatusByKey] = useState<Record<string, string>>({});
  const [feedbackByKey, setFeedbackByKey] = useState<Record<string, ReviewFeedback>>({});
  const [workingByKey, setWorkingByKey] = useState<Record<string, boolean>>({});
  const [preview, setPreview] = useState<AdminPreview | null>(null);
  const activeActionRef = useRef<ApprovalActionRequest | null>(null);
  const versionByKeyRef = useRef<Record<string, { source: string; version: ContentReviewVersion }>>({});

  useEffect(() => () => {
    activeActionRef.current?.controller.abort();
    activeActionRef.current = null;
  }, []);

  function openPreview(event: MouseEvent<HTMLAnchorElement>, nextPreview: AdminPreview) {
    event.preventDefault();
    if (!nextPreview.url || nextPreview.url === "#") return;
    setPreview(nextPreview);
  }

  async function reviewContent(
    event: MouseEvent<HTMLButtonElement>,
    targetType: "photo" | "social_link",
    targetId: string,
    status: "approved" | "rejected",
    label: string,
  ) {
    event.preventDefault();
    event.stopPropagation();
    onKeepOpen();
    const key = `${targetType}:${targetId}`;
    const notes = reasonByKey[key]?.trim() || "";
    if (status === "rejected" && !notes) {
      setFeedbackByKey((current) => ({
        ...current,
        [key]: { tone: "error", message: "Add a reason before disapproving this item." },
      }));
      return;
    }
    const loadedItem = (targetType === "photo" ? photos : socials).find(item => asText(item.id) === targetId);
    const source = JSON.stringify(loadedItem?.reviewVersion ?? null);
    const cached = versionByKeyRef.current[key];
    const expectedVersion = cached?.source === source ? cached.version : loadedItem?.reviewVersion;
    if (!isContentReviewVersion(expectedVersion, targetType)) {
      setFeedbackByKey(current => ({ ...current, [key]: { tone: "error", message: "Refresh the approval queue before reviewing this item." } }));
      return;
    }
    const action = beginAction();
    if (!action) return;
    activeActionRef.current = action;
    onActionStarted(key);

    setWorkingByKey((current) => ({ ...current, [key]: true }));
    setFeedbackByKey((current) => ({
      ...current,
      [key]: { tone: "working", message: "Saving review..." },
    }));

    try {
      const data = await requestAdminJson("/api/admin/approvals", {
        method: "POST",
        signal: action.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "review_content",
          dancerId,
          targetType,
          targetId,
          expectedVersion,
          status,
          notes,
          label,
        }),
        fallbackMessage: "Unable to save this review.",
      });
      if (!isCurrentAction(action)) return;

      const responseStatus = asText(data.review?.status);
      if (responseStatus !== status || data.review?.dancerId !== dancerId || data.review?.targetId !== targetId
        || data.review?.targetType !== targetType || !isContentReviewVersion(data.review?.reviewVersion, targetType)
        || data.review.reviewVersion.review?.id !== data.review.reviewId
        || data.review.reviewVersion.review?.status !== responseStatus) {
        throw new Error("The review could not be confirmed. Refresh the approval queue.");
      }
      const savedStatus = responseStatus as "approved" | "rejected";
      versionByKeyRef.current[key] = { source, version: data.review.reviewVersion };
      const confirmation = `${label} ${savedStatus === "approved" ? "approved" : "rejected"} successfully.`;
      setStatusByKey((current) => ({ ...current, [key]: savedStatus }));
      if (targetType === "social_link") {
        onSocialReviewed(dancerId, targetId, savedStatus, notes);
      }
      setFeedbackByKey((current) => ({
        ...current,
        [key]: { tone: "success", message: confirmation + (data.review.notificationNeedsReview ? " Notification could not be confirmed." : "") },
      }));
      onActionConfirmed(confirmation);
      onKeepOpen();
      onContentReviewed?.(dancerId, targetType, targetId, savedStatus, notes, data.review.reviewVersion);
    } catch (error) {
      if (!isCurrentAction(action)) return;
      setFeedbackByKey((current) => ({
        ...current,
        [key]: {
          tone: "error",
          message: error instanceof Error ? error.message : "Unable to save this review. Check your connection and try again.",
        },
      }));
    } finally {
      if (activeActionRef.current === action) activeActionRef.current = null;
      if (isCurrentAction(action)) {
        onKeepOpen();
        setWorkingByKey((current) => ({ ...current, [key]: false }));
      }
      finishAction(action);
    }
  }

  return (
    <div className="submission-detail">
      <section className="submission-section">
        <h3>Profile information</h3>
        <div className="submission-grid">
          <SubmissionValue label="Stage name" value={item.stageName || item.stage_name} />
          <SubmissionValue label="City" value={item.city} />
          <SubmissionValue label="Slug" value={item.slug} />
          <SubmissionValue label="Profile status" value={item.status} />
          <SubmissionValue label="Identity review" value={item.verificationStatus || item.verification_status} />
          <SubmissionValue label="Photo review" value={item.photoReviewStatus || item.photo_review_status} />
          <SubmissionValue label="Submitted" value={formatDate(item.createdAt || item.created_at)} />
        </div>
      </section>

      <section className="submission-section">
        <h3>Photos submitted</h3>
        {photos.length ? (
          <div className="submission-media-grid">
            {photos.map((photo, index) => {
              const imageUrl = asText(photo.imageUrl || photo.image_url);
              const storagePath = asText(photo.storagePath || photo.storage_path);
              const photoId = asText(photo.id);
              const targetId = photoId;
              const key = `photo:${targetId}`;
              const status = statusByKey[key] || asText(photo.reviewStatus || photo.review_status) || "pending";
              const feedback = feedbackByKey[key];
              const isWorking = Boolean(workingByKey[key]);
              const reason = asText(photo.reviewNotes || photo.review_notes);
              const isApproved = status === "approved";
              const isDisapproved = status === "rejected";
              const label = asText(photo.displayLabel) || adminPhotoLabel(photos, photo);
              return (
                <div className="submission-review-card" key={photoId || storagePath || imageUrl || `${dancerId}-photo-missing-id`}>
                  <a
                    className="submission-thumb"
                    href={imageUrl || "#"}
                    onClick={(event) => openPreview(event, { kind: "image", title: `Submitted dancer ${label}`, url: imageUrl })}
                  >
                    {imageUrl ? <img src={imageUrl} alt={`Submitted dancer ${label}`} /> : <span>No image URL</span>}
                    <small>{status}</small>
                  </a>
                  <small>Submitted by {submittedBy}</small>
                  {!targetId ? <small>Missing photo ID. Refresh the queue before approving this picture.</small> : null}
                  {reason ? <small>Reason: {reason}</small> : null}
                  <textarea
                    placeholder="Reason for disapproval"
                    value={reasonByKey[key] || ""}
                    disabled={actionBusy}
                    onChange={(event) => setReasonByKey((current) => ({ ...current, [key]: event.target.value }))}
                  />
                  <small>Type the reason, then press Save disapproval.</small>
                  <div className="content-review-actions">
                    <button type="button" onClick={(event) => reviewContent(event, "photo", targetId, "approved", label)} disabled={!targetId || actionBusy}>
                      {isWorking ? "Saving..." : isApproved ? "Approved" : "Approve picture"}
                    </button>
                    <button className="secondary-action" type="button" onClick={(event) => reviewContent(event, "photo", targetId, "rejected", label)} disabled={!targetId || actionBusy}>
                      {isWorking ? "Saving..." : isDisapproved ? "Disapproved" : "Save disapproval"}
                    </button>
                  </div>
                  <ReviewFeedbackMessage feedback={feedback} />
                </div>
              );
            })}
          </div>
        ) : (
          <p className="submission-empty">No photos submitted.</p>
        )}
      </section>

      <section className="submission-section">
        <h3>Account approval</h3>
        <p className="submission-empty">Approval is based on the dancer&apos;s club affiliation and profile and media review.</p>
      </section>

      <section className="submission-section">
        <h3>Social links</h3>
        {socials.length ? (
          <div className="submitted-social-review-list">
            {socials.map((social, index) => {
              const targetId = asText(social.id);
              const key = `social_link:${targetId}`;
              const status = statusByKey[key] || asText(social.reviewStatus) || "pending";
              const feedback = feedbackByKey[key];
              const isWorking = Boolean(workingByKey[key]);
              const reason = asText(social.reviewNotes);
              const isApproved = status === "approved";
              const isDisapproved = status === "rejected";
              return (
                <div
                  className={`submitted-social-review ${isApproved ? "is-approved" : isDisapproved ? "is-rejected" : ""}`}
                  key={targetId || `${social.platform}-${index}`}
                >
                  <a
                    className={`submitted-social-icon social-${social.platform}`}
                    href={social.url || "#"}
                    onClick={(event) => openPreview(event, { kind: "link", title: `${social.label} link`, url: social.url || "" })}
                    aria-label={`${social.label}: ${social.handle ? `@${social.handle.replace(/^@/, "")}` : social.url || "submitted social"}`}
                    title={`${social.label}${social.handle ? ` @${social.handle.replace(/^@/, "")}` : ""}`}
                  >
                    <SubmittedSocialIcon platform={social.platform} />
                  </a>
                  <small className={`submitted-social-review-status ${isApproved ? "is-approved" : isDisapproved ? "is-rejected" : ""}`}>
                    {social.label} / {isApproved ? "✓ Approved" : isDisapproved ? "Disapproved" : "Pending review"}
                  </small>
                  {reason ? <small>Reason: {reason}</small> : null}
                  <textarea
                    placeholder="Reason for disapproval"
                    value={reasonByKey[key] || ""}
                    disabled={actionBusy}
                    onChange={(event) => setReasonByKey((current) => ({ ...current, [key]: event.target.value }))}
                  />
                  <div className="content-review-actions">
                    <button type="button" onClick={(event) => reviewContent(event, "social_link", targetId, "approved", social.label)} disabled={!targetId || actionBusy || isApproved}>
                      {isWorking ? "Saving..." : isApproved ? "Approved" : "Approve social"}
                    </button>
                    <button className="secondary-action" type="button" onClick={(event) => reviewContent(event, "social_link", targetId, "rejected", social.label)} disabled={!targetId || actionBusy}>
                      {isWorking ? "Saving..." : isDisapproved ? "Disapproved" : "Save disapproval"}
                    </button>
                  </div>
                  <ReviewFeedbackMessage feedback={feedback} />
                </div>
              );
            })}
          </div>
        ) : (
          <p className="submission-empty">No social links submitted.</p>
        )}
      </section>

      <section className="submission-section">
        <h3>Review history</h3>
        {reviews.length ? (
          <div className="submission-files">
            {reviews.map((review, index) => (
              <div className="submission-link" key={asText(review.id) || index}>
                <strong>{asText(review.reviewType || review.review_type) || "Review"}</strong>
                <small>
                  {asText(review.status) || "pending"}
                  {asText(review.notes) ? ` - ${asText(review.notes)}` : ""}
                </small>
              </div>
            ))}
          </div>
        ) : (
          <p className="submission-empty">No prior review notes.</p>
        )}
      </section>

      <details className="submission-json">
        <summary>Full submitted record</summary>
        <pre>{JSON.stringify(item, null, 2)}</pre>
      </details>
      {preview ? (
        <div className="admin-preview-overlay" role="dialog" aria-modal="true" aria-label={preview.title} onClick={() => setPreview(null)}>
          <div className="admin-preview-modal" onClick={(event) => event.stopPropagation()}>
            <button className="admin-preview-close" type="button" onClick={() => setPreview(null)} data-close-control="" aria-label="Close preview">
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
            <h3>{preview.title}</h3>
            {preview.kind === "image" ? (
              <img src={preview.url} alt={preview.title} />
            ) : preview.kind === "file" ? (
              <iframe src={preview.url} title={preview.title} />
            ) : (
              <div className="admin-preview-link">
                <strong>Submitted link</strong>
                <p>{preview.url}</p>
                <a href={preview.url} target="_blank" rel="noreferrer">
                  Open link
                </a>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ReviewFeedbackMessage({ feedback }: { feedback?: ReviewFeedback }) {
  if (!feedback) return null;
  return (
    <p
      className={`review-feedback ${feedback.tone}`}
      role={feedback.tone === "error" ? "alert" : "status"}
      aria-live="polite"
    >
      {feedback.tone === "success" ? <span aria-hidden="true">✓</span> : null}
      {feedback.message}
    </p>
  );
}

function labelSubmittedPhotos(photos: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const primary = photos.find((photo) => photo.isPrimary || photo.is_primary);
  const ordered = primary ? [primary, ...photos.filter((photo) => photo !== primary)] : photos;
  return ordered.map((photo, index) => ({
    ...photo,
    displayLabel: index === 0 ? "Main Photo" : `Photo ${index + 1}`,
  }));
}

function adminPhotoLabel(photos: Array<Record<string, unknown>>, photo: Record<string, unknown>) {
  const index = photos.findIndex((item) => asText(item.id) === asText(photo.id) && asText(item.id));
  if (index >= 0) return index === 0 ? "Main Photo" : `Photo ${index + 1}`;
  return photo.isPrimary || photo.is_primary ? "Main Photo" : "Photo";
}

function pendingSubmittedContent(item: Record<string, unknown>) {
  void item;
  return [];
}

function SubmittedSocialIcon({ platform }: { platform: string }) {
  if (platform === "instagram") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="5" />
        <circle cx="12" cy="12" r="3.4" />
        <path d="M17.2 6.8h.01" />
      </svg>
    );
  }
  if (platform === "tiktok") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M15.8 3c.3 2.5 1.8 4.1 4.2 4.4v3.2c-1.6 0-3-.5-4.2-1.4v6.1c0 3.3-2.3 5.7-5.5 5.7A5.2 5.2 0 0 1 5 15.8c0-3.1 2.4-5.4 5.5-5.4.4 0 .8 0 1.1.1v3.4a2.6 2.6 0 0 0-1.2-.3 2.1 2.1 0 0 0-2.1 2.2c0 1.3.9 2.2 2.1 2.2s2.1-.9 2.1-2.4V3h3.3Z" />
      </svg>
    );
  }
  if (platform === "snapchat") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3.2c2.7 0 4.6 2 4.6 4.8v2.5c0 .6.5.9 1.1 1.1.6.2 1.2.4 1.2.9 0 .6-.7.9-1.5 1.1-.4.1-.5.4-.3.8.6 1.1 1.5 1.8 2.7 2.1.3.1.4.5.2.8-.8.7-1.8.8-2.5.8-.5 0-.8.2-1.1.6-.6.7-1.3 1.1-2.2 1.1-.7 0-1.2-.2-1.7-.5a1.1 1.1 0 0 0-1.1 0c-.5.3-1 .5-1.7.5-.9 0-1.6-.4-2.2-1.1-.3-.4-.6-.6-1.1-.6-.7 0-1.7-.1-2.5-.8-.2-.3-.1-.7.2-.8 1.2-.3 2.1-1 2.7-2.1.2-.4.1-.7-.3-.8-.8-.2-1.5-.5-1.5-1.1 0-.5.6-.7 1.2-.9.6-.2 1.1-.5 1.1-1.1V8c0-2.8 1.9-4.8 4.6-4.8Z" />
      </svg>
    );
  }
  if (platform === "onlyfans") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9.2" cy="12" r="5.4" />
        <circle cx="9.2" cy="12" r="2.15" className="logo-cutout" />
        <path d="M13.9 8.2h6.2c.5 0 .8.5.6 1l-1 2.2c-.1.3-.4.5-.7.5h-3.2l-1.1 3.9c-.1.4-.5.7-.9.7h-3.1l2.3-7.5c.1-.5.5-.8.9-.8Z" />
      </svg>
    );
  }
  if (platform === "x") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 4l14 16" />
        <path d="M19 4 5 20" />
      </svg>
    );
  }
  return <span aria-hidden="true">{platform.slice(0, 1).toUpperCase() || "S"}</span>;
}

function normalizeSubmissionSocials(item: Record<string, unknown>) {
  const rawLinks = asRecordArray(item.socialLinks || item.social_links);
  const mappedLinks: Array<Record<string, unknown>> = rawLinks.length
    ? rawLinks
    : Object.entries((item.socials || {}) as Record<string, unknown>).map(([platform, value]) => ({ platform, url: value, handle: value }));

  return mappedLinks
    .filter((social) => social.isActive !== false && social.is_active !== false)
    .map((social) => {
      const platform = asText(social.platform || social.type).toLowerCase();
      const submittedUrl = asText(social.url || social.href);
      const url = safeSocialProfileUrl(platform, submittedUrl) || "";
      const handle = asText(social.handle || social.username || social.value) || socialHandleFromUrl(submittedUrl);
      return {
        id: asText(social.id),
        platform,
        label: socialPlatformLabel(platform),
        handle,
        url,
        reviewVersion: social.reviewVersion,
        reviewStatus: asText(social.reviewStatus || social.review_status),
        reviewNotes: asText(social.reviewNotes || social.review_notes),
      };
    })
    .filter((social) => social.platform && (social.handle || social.url));
}

async function requestAdminDancerProfile(dancerId: string, signal?: AbortSignal) {
  if (!dancerId) throw new Error("Unable to load dancer profile.");
  const data = await requestAdminJson(`/api/admin/dancers/${encodeURIComponent(dancerId)}`, {
    signal,
    fallbackMessage: "Unable to load dancer profile.",
  });
  if (!data.profile) throw new Error("Unable to load dancer profile.");
  return data.profile as Record<string, unknown>;
}

async function requestAdminDancerContentDeletion(
  dancerId: string,
  kind: "photo" | "social-link",
  targetId: string,
  signal?: AbortSignal,
) {
  if (!dancerId || !targetId) throw new Error(`Unable to delete dancer ${kind}.`);

  const resource = kind === "photo" ? "photos" : "social-links";
  const data = await requestAdminJson(
    `/api/admin/dancers/${encodeURIComponent(dancerId)}/${resource}/${encodeURIComponent(targetId)}`,
    {
      method: "DELETE",
      signal,
      fallbackMessage: `Unable to delete dancer ${kind}.`,
    },
  );
  if (!data.profile) throw new Error(`Unable to delete dancer ${kind}.`);
  return data as { profile: Record<string, unknown>; deleted: Record<string, unknown> };
}

function DancerDirectory({
  onActionConfirmed,
  requestedDancerId = "", rosterTarget, onProfileClose,
  requestedClubId = "", onClubChange,
}: {
  onActionConfirmed: (message: string) => void;
  onProfileClose?: () => void;
  rosterTarget?: { mode: string } | null;
  requestedDancerId?: string;
  requestedClubId?: string; onClubChange?: (id: string) => void;
}) {
  const motion = useAdminProfileMotion();
  const [roster, setRoster] = useState<AdminDancerRosterResult | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [scheduleFilter, setScheduleFilter] = useState("all");
  const [moderationFilter, setModerationFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("");
  const [venueFilter, setVenueFilter] = useState(requestedClubId);
  useEffect(() => { setVenueFilter(requestedClubId); }, [requestedClubId]);
  const [sort, setSort] = useState("updated");
  const [page, setPage] = useState(1);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [isLoadingRoster, setIsLoadingRoster] = useState(true);
  const [selectedId, setSelectedId] = useState("");
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [status, setStatus] = useState("");
  const [lifecycleReason, setLifecycleReason] = useState("");
  const [detailTab, setDetailTab] = useState("overview");
  const [actionBusyKey, setActionBusyKey] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);
  const controlsBusy = Boolean(actionBusyKey) || reviewBusy;
  const isDeleting = actionBusyKey.startsWith("delete-profile:");
  const deletingContentKey = actionBusyKey.startsWith("photo:") || actionBusyKey.startsWith("social-link:") ? actionBusyKey : "";

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      actionInFlightRef.current = false;
    };
  }, []);

  function beginDirectoryAction(key: string): ApprovalActionRequest | null {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = actionSequenceRef.current + 1;
    actionSequenceRef.current = requestId;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    setActionBusyKey(key);
    return { controller, requestId };
  }

  function isCurrentDirectoryAction(action: ApprovalActionRequest) {
    return mountedRef.current && !action.controller.signal.aborted && action.requestId === actionSequenceRef.current;
  }

  function finishDirectoryAction(action: ApprovalActionRequest) {
    if (actionAbortRef.current === action.controller) actionAbortRef.current = null;
    if (action.requestId === actionSequenceRef.current) actionInFlightRef.current = false;
    if (mountedRef.current && action.requestId === actionSequenceRef.current) setActionBusyKey("");
  }

  function resetRoster(mode = "") {
    setQuery(""); setDebouncedQuery(""); setCityFilter(""); setSourceFilter("all");
    setStatusFilter(mode === "admin-corrections" ? "rejected" : "all");
    setScheduleFilter(mode === "admin-working-now" ? "working_now" : "all");
    setModerationFilter("all"); setVenueFilter(""); setSort("updated"); setPage(1);
  }
  useEffect(() => {
    if (rosterTarget) { resetRoster(rosterTarget.mode); setSelectedId(""); setProfile(null); }
  }, [rosterTarget]);

  useEffect(() => {
    if (requestedDancerId) {
      motion.origin.current = null;
      void openProfile({ id: requestedDancerId });
    }
    // The destination is consumed once per requested dancer; edits keep their current tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedDancerId]);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(timeout);
  }, [query]);

  useEffect(() => {
    setPage(1);
  }, [debouncedQuery, statusFilter, scheduleFilter, moderationFilter, sourceFilter, cityFilter, venueFilter, sort]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      q: debouncedQuery,
      status: statusFilter,
      schedule: scheduleFilter,
      moderation: moderationFilter,
      source: sourceFilter,
      city: cityFilter,
      venueId: venueFilter,
      sort,
      page: String(page),
      pageSize: "20",
    });
    setIsLoadingRoster(true);
    setStatus("");
    requestAdminJson(`/api/admin/dancers?${params.toString()}`, {
      signal: controller.signal,
      fallbackMessage: "Unable to load dancer roster.",
    })
      .then((data) => {
        if (!data.roster) throw new Error("Unable to load dancer roster.");
        if (page > data.roster.totalPages) {
          setPage(Math.max(1, data.roster.totalPages));
          return;
        }
        setRoster(data.roster);
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setStatus(error instanceof Error ? error.message : "Unable to load dancer roster.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingRoster(false);
      });
    return () => controller.abort();
  }, [debouncedQuery, statusFilter, scheduleFilter, moderationFilter, sourceFilter, cityFilter, venueFilter, sort, page, refreshVersion]);

  async function openProfile(item: Record<string, unknown>) {
    const dancerId = asText(item.id);
    if (!dancerId) return;
    const action = beginDirectoryAction(`profile:${dancerId}`);
    if (!action) return;

    setSelectedId(dancerId);
    setProfile(null);
    setDetailTab("overview");
    setLifecycleReason("");
    setStatus("Loading full profile...");
    try {
      const detail = await requestAdminDancerProfile(dancerId, action.controller.signal);
      if (!isCurrentDirectoryAction(action)) return;
      setProfile(detail);
      setStatus("");
    } catch (error) {
      if (!isCurrentDirectoryAction(action)) return;
      setStatus(error instanceof Error ? error.message : "Unable to load dancer profile.");
    } finally {
      finishDirectoryAction(action);
    }
  }

  async function updateLifecycle(action: "disable" | "reactivate") {
    if (!profile) return;
    const dancerId = asText(profile.id);
    if (!dancerId) return;
    if (lifecycleReason.trim().length < 4) {
      setStatus("Add a short reason before changing profile access.");
      return;
    }
    const request = beginDirectoryAction(`lifecycle:${dancerId}`);
    if (!request) return;
    setStatus(action === "disable" ? "Disabling profile..." : "Reactivating profile...");
    try {
      const data = await requestAdminJson(`/api/admin/dancers/${encodeURIComponent(dancerId)}`, {
        method: "PATCH",
        signal: request.controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, reason: lifecycleReason.trim() }),
        fallbackMessage: "Unable to update dancer lifecycle.",
      });
      if (!data.profile) throw new Error("Unable to update dancer lifecycle.");
      if (!isCurrentDirectoryAction(request)) return;
      setProfile(data.profile);
      setLifecycleReason("");
      setRefreshVersion((value) => value + 1);
      setStatus("");
      onActionConfirmed(action === "disable" ? "Dancer profile disabled and hidden." : "Dancer profile reactivated using its saved approval state.");
    } catch (error) {
      if (!isCurrentDirectoryAction(request)) return;
      setStatus(error instanceof Error ? error.message : "Unable to update dancer lifecycle.");
    } finally {
      finishDirectoryAction(request);
    }
  }

  async function deleteProfileContent(kind: "photo" | "social-link", targetId: string, label: string) {
    if (!profile) return;
    const dancerId = asText(profile.id);
    const stageName = asText(profile.stageName || profile.stage_name) || "this dancer";
    const confirmed = await confirmDashboardAction(`Permanently delete ${label} from ${stageName}'s profile? This cannot be undone.`, "Delete permanently", true);
    if (!confirmed) return;

    const key = `${kind}:${targetId}`;
    const action = beginDirectoryAction(key);
    if (!action) return;
    setStatus(`Deleting ${kind === "photo" ? "picture" : "social link"}...`);
    try {
      const updated = await requestAdminDancerContentDeletion(dancerId, kind, targetId, action.controller.signal);
      if (!isCurrentDirectoryAction(action)) return;
      setProfile(updated.profile);
      setRefreshVersion((value) => value + 1);
      setStatus("");
      onActionConfirmed(`${label} deleted from ${stageName}'s profile.`);
    } catch (error) {
      if (!isCurrentDirectoryAction(action)) return;
      setStatus(error instanceof Error ? error.message : `Unable to delete ${label}.`);
    } finally {
      finishDirectoryAction(action);
    }
  }

  const loadingProfile = actionBusyKey === `profile:${selectedId}`;
  const dismissalBlocked = reviewBusy || Boolean(actionBusyKey && !loadingProfile);
  function closeProfile() {
    if (dismissalBlocked) return;
    if (loadingProfile) {
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      actionInFlightRef.current = false;
      setActionBusyKey("");
    }
    onProfileClose?.();
    setSelectedId("");
    setProfile(null);
    setStatus("");
  }

  async function deleteProfile(item: Record<string, unknown>) {
    const dancerId = asText(item.id);
    const stageName = asText(item.stageName || item.stage_name) || "this dancer";
    if (!dancerId) return;

    const confirmed = await confirmDashboardAction(`Permanently delete ${stageName}'s dancer profile, profile photos, any legacy identity files, schedules, and profile activity? Their login account will remain. This cannot be undone.`, "Delete profile", true);
    if (!confirmed) return;
    const typedName = await promptDashboardAction(`Type ${stageName} to permanently delete this profile.`, { field: "Stage name", action: "Delete permanently", danger: true });
    if (typedName !== stageName) {
      setStatus("Permanent deletion canceled because the stage name did not match.");
      return;
    }

    const action = beginDirectoryAction(`delete-profile:${dancerId}`);
    if (!action) return;
    setStatus("Deleting profile and stored content...");
    try {
      const data = await requestAdminJson(`/api/admin/dancers/${encodeURIComponent(dancerId)}`, {
        method: "DELETE",
        signal: action.controller.signal,
        fallbackMessage: "Unable to delete dancer profile.",
      });
      if (!isCurrentDirectoryAction(action)) return;

      setRefreshVersion((value) => value + 1);
      const warningCount = Array.isArray(data.deleted?.warnings) ? data.deleted.warnings.length : 0;
      onActionConfirmed(
        warningCount
          ? `${stageName}'s profile was deleted. ${warningCount} storage cleanup warning${warningCount === 1 ? "" : "s"} were logged.`
          : `${stageName}'s profile and stored content were deleted. The login account remains.`,
      );
      setSelectedId("");
      setProfile(null);
      setStatus("");
    } catch (error) {
      if (!isCurrentDirectoryAction(action)) return;
      setStatus(error instanceof Error ? error.message : "Unable to delete dancer profile.");
    } finally {
      finishDirectoryAction(action);
    }
  }

  const selectedCard = selectedId ? roster?.items.find(item => item.id === selectedId) : null;
  const profileName = asText(profile?.stageName || profile?.stage_name) || selectedCard?.stageName;
  return (
    <div className="dancer-management">
      <div className="admin-roster-shortcuts">
        <button type="button" aria-pressed={statusFilter === "needs_action"} onClick={() => setStatusFilter(statusFilter === "needs_action" ? "all" : "needs_action")}>Needs action</button>
        <button type="button" aria-pressed={scheduleFilter === "working_now"} onClick={() => setScheduleFilter(scheduleFilter === "working_now" ? "all" : "working_now")}>Working now</button>
        <button type="button" onClick={() => { resetRoster(); onClubChange?.(""); }}>Clear filters</button>
      </div>
      <div className="dancer-roster-summary">
        <span><strong>{roster?.total ?? 0}</strong><small>matching profiles</small></span>
        <span><strong>{roster?.items.filter((item) => item.schedule.state === "working_now").length ?? 0}</strong><small>working now on page</small></span>
        <span><strong>{roster?.items.filter((item) => item.openReports > 0).length ?? 0}</strong><small>reported on page</small></span>
      </div>
      <div className="dancer-roster-filters" role="search" aria-label="Search and filter dancer profiles">
        <label className="dancer-roster-search"><span>Search</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Stage name, city, email, or slug" /></label>
        <RosterSelect label="Profile state" value={statusFilter} onChange={setStatusFilter} options={[["all", "All profiles"], ["needs_action", "Needs action"], ["draft", "Draft"], ["pending_review", "Pending"], ["approved", "Live"], ["rejected", "Rejected"], ["disabled", "Disabled / archived"]]} />
        <RosterSelect label="Schedule" value={scheduleFilter} onChange={setScheduleFilter} options={[["all", "Any schedule"], ["working_now", "Working now"], ["upcoming", "Upcoming"], ["no_schedule", "No schedule"]]} />
        <details className="admin-secondary" style={{ gridColumn: "1 / -1" }}><summary>More filters &amp; sorting{moderationFilter !== "all" || sourceFilter !== "all" || cityFilter || venueFilter || sort !== "updated" ? " · Applied" : ""}</summary>
        <div className="dancer-roster-filters">
        <RosterSelect label="Moderation" value={moderationFilter} onChange={setModerationFilter} options={[["all", "Any moderation"], ["pending", "Pending review"], ["clear", "No pending review"]]} />
        <RosterSelect label="Source" value={sourceFilter} onChange={setSourceFilter} options={[["all", "Demo and standard"], ["demo", "Demo assignments"], ["standard", "Standard profiles"]]} />
        <RosterSelect label="City" value={cityFilter} onChange={setCityFilter} options={[["", "All cities"], ...(roster?.filters.cities || []).map((city) => [city, city] as [string, string])]} />
        <RosterSelect label="Club" value={venueFilter} onChange={value => { setVenueFilter(value); onClubChange?.(value); }} options={[["", "All clubs"], ...(roster?.filters.venues || []).map((venue) => [venue.id, `${venue.name} · ${venue.city}`] as [string, string])]} />
        <RosterSelect label="Sort" value={sort} onChange={setSort} options={[["updated", "Recently active"], ["created", "Newest profiles"], ["name", "Stage name"], ["status", "Profile state"]]} />
        </div>
        </details>
      </div>
      {status ? <p className="dancer-roster-status" role={status.startsWith("Unable") ? "alert" : "status"}>{status}</p> : null}
      {isLoadingRoster ? <p className="empty">Loading dancer roster…</p> : null}
      {!isLoadingRoster && !roster?.items.length ? <p className="empty">No dancer profiles match these filters.</p> : null}
      <div className="dancer-directory-list" aria-busy={isLoadingRoster}>
      {(roster?.items || []).map((item) => {
        const dancerId = item.id;
        const stageName = item.stageName || "Stage name not submitted";
        return (
          <article className="dancer-directory-row" key={dancerId}>
            <button className="dancer-directory-profile-link" type="button" disabled={controlsBusy} onClick={event => { motion.origin.current = event.currentTarget; void openProfile(item as unknown as Record<string, unknown>); }}>
              <span className="dancer-roster-avatar">{item.avatarUrl ? <VenueGridImage src={item.avatarUrl} srcSet={item.avatarSrcSet || undefined} /> : <span>{stageName.slice(0, 1).toUpperCase()}</span>}</span>
              <span className="dancer-roster-identity"><strong>{stageName}</strong><small>{item.email || "No account email"}</small><small>{item.city}{item.venue ? ` · ${item.venue.name}` : " · No active club"}</small></span>
              <span className="dancer-roster-badges"><RosterBadge value={item.status} /><RosterBadge value={item.schedule.state} />{item.isDemo ? <RosterBadge value="demo" /> : null}{item.openReports ? <RosterBadge value={`${item.openReports} open report${item.openReports === 1 ? "" : "s"}`} tone="danger" /> : null}</span>
            </button>
            <div className="dancer-roster-data">
              <span><small>Media</small><strong>{item.media.approved} approved · {item.media.pending} pending</strong></span>
              <span><small>Affiliations</small><strong>{item.affiliationCount}</strong></span>
              <span><small>Last activity</small><strong>{formatDate(item.lastActivityAt)}</strong></span>
            </div>
            <div className="dancer-directory-actions">
              <button className="secondary-action" type="button" disabled={controlsBusy} onClick={event => { motion.origin.current = event.currentTarget; void openProfile(item as unknown as Record<string, unknown>); }}>
                View full profile &amp; management
              </button>
            </div>
          </article>
        );
      })}
      </div>
      {roster && roster.totalPages > 1 ? <nav className="dancer-roster-pagination" aria-label="Dancer roster pages"><button type="button" className="secondary-action" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button><span>Page {roster.page} of {roster.totalPages}</span><button type="button" className="secondary-action" disabled={page >= roster.totalPages} onClick={() => setPage((value) => Math.min(roster.totalPages, value + 1))}>Next</button></nav> : null}
      {selectedId ? (
        <div ref={motion.attach} className="admin-preview-overlay" role="dialog" aria-modal="true" aria-label="Full dancer profile" onClick={() => { if (!dismissalBlocked) motion.dismiss(closeProfile); }}>
          <div className="admin-preview-modal admin-profile-modal" onClick={(event) => event.stopPropagation()}>
            <button
              className="admin-preview-close"
              type="button"
              onClick={() => motion.dismiss(closeProfile)}
              data-close-control="" aria-label="Close full profile"
              disabled={dismissalBlocked}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
            <div className="admin-profile-identity">
              {selectedCard?.avatarUrl && <span className="dancer-roster-avatar"><VenueGridImage src={selectedCard.avatarUrl} srcSet={selectedCard.avatarSrcSet || undefined} /></span>}
              <h3>{profileName ? `${profileName} — full profile` : "Full dancer profile"}</h3>
            </div>
            {status ? <p role={status.startsWith("Unable") ? "alert" : "status"}>{status}</p> : null}
            {profile ? (
              <>
              <nav className="admin-dancer-tabs" aria-label="Dancer management sections">
                {[["overview", "Overview"], ["review", "Review submission"], ["media", "Profile & media"], ["affiliations", "Clubs & shifts"], ["analytics", "Analytics & reports"], ["history", "History"]].map(([id, label]) => <button type="button" key={id} className={detailTab === id ? "active" : ""} disabled={controlsBusy} onClick={() => setDetailTab(id)}>{label}</button>)}
              </nav>
              {detailTab === "review" ? <ApprovalQueue items={[profile]} openById={{ [selectedId]: true }} onToggleOpen={() => {}} onKeepOpen={() => {}}
                onBusyChange={setReviewBusy} onManageDancer={() => setDetailTab("overview")}
                onSocialReviewed={(id, targetId, status, notes) => setProfile(current => current ? withReviewedSocial(current, targetId, status, notes) : current)}
                onContentReviewed={(id, kind, targetId, status, notes, version) => {
                  if (asText(profile.id) !== id) return;
                  const field = kind === "photo" ? "photos" : "socialLinks";
                  const updated = { ...profile, [field]: asRecordArray(profile[field]).map(row => row.id === targetId ? { ...row, reviewStatus: status, reviewNotes: notes, reviewVersion: version } : row) };
                  setProfile(updated); setRefreshVersion(value => value + 1);
                }}
                onProfileUpdated={setProfile}
                onReviewed={() => { void openProfile({ id: selectedId }); setRefreshVersion(value => value + 1); }} onActionConfirmed={onActionConfirmed} /> : null}
              {detailTab !== "review" ?
              <AdminDancerFullProfile
                profile={profile}
                activeTab={detailTab}
                actionBusy={controlsBusy}
                deletingContentKey={deletingContentKey}
                onDeletePhoto={(targetId, label) => deleteProfileContent("photo", targetId, label)}
                onDeleteSocial={(targetId, label) => deleteProfileContent("social-link", targetId, label)}
              /> : null}
              </>
            ) : null}
            {profile ? (
              <div className="admin-profile-delete-zone">
                <strong>Profile access and retention</strong>
                <p>Disable a profile for a reversible hold. Permanent deletion is reserved for verified deletion requests or required data removal.</p>
                <label><span>Required action reason</span><textarea value={lifecycleReason} disabled={controlsBusy} onChange={(event) => setLifecycleReason(event.target.value)} maxLength={500} placeholder="Why this profile is being disabled or reactivated" /></label>
                <div className="admin-profile-lifecycle-actions">
                  {asText(profile.status) === "disabled" ? <button className="secondary-action" type="button" onClick={() => updateLifecycle("reactivate")} disabled={controlsBusy}>Reactivate profile</button> : <button className="danger-action" type="button" onClick={() => updateLifecycle("disable")} disabled={controlsBusy}>Disable profile</button>}
                  <details><summary>Permanent deletion</summary><p>This removes profile data and stored media. The login account remains.</p><button className="danger-action" type="button" onClick={() => deleteProfile(profile)} disabled={controlsBusy}>{isDeleting ? "Deleting profile..." : "Permanently delete profile"}</button></details>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function RosterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Array<[string, string]> }) {
  return <label><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}>{options.map(([id, text]) => <option key={id || "all"} value={id}>{text}</option>)}</select></label>;
}

function RosterBadge({ value, tone = "neutral" }: { value: string; tone?: "neutral" | "danger" }) {
  return <em className={`dancer-roster-badge ${tone} is-${value.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`}>{labelize(value)}</em>;
}

function AdminDancerFullProfile({
  profile,
  activeTab,
  actionBusy,
  deletingContentKey,
  onDeletePhoto,
  onDeleteSocial,
}: {
  profile: Record<string, unknown>;
  activeTab: string;
  actionBusy: boolean;
  deletingContentKey: string;
  onDeletePhoto: (targetId: string, label: string) => void;
  onDeleteSocial: (targetId: string, label: string) => void;
}) {
  const account = asRecordObject(profile.account);
  const subscription = asRecordObject(profile.subscription);
  const photos = labelSubmittedPhotos(asRecordArray(profile.photos));
  const socials = asRecordArray(profile.socialLinks || profile.social_links);
  const reviews = asRecordArray(profile.reviews);
  const operations = asRecordObject(profile.operations);
  const affiliations = asRecordArray(operations.affiliations);
  const shifts = asRecordArray(operations.shifts);
  const videos = asRecordArray(operations.videos);
  const reports = asRecordArray(operations.reports);
  const accountHistory = asRecordArray(operations.accountHistory || operations.account_history);
  const analytics = asRecordObject(operations.analytics);

  return (
    <div className="admin-full-profile">
      {activeTab === "all" || activeTab === "overview" ? <section className="submission-section">
        <h3>Profile information</h3>
        <div className="submission-grid">
          <SubmissionValue label="Stage name" value={profile.stageName || profile.stage_name} />
          <SubmissionValue label="City" value={profile.city} />
          <SubmissionValue label="Slug" value={profile.slug} />
          <SubmissionValue label="Profile ID" value={profile.id} />
          <SubmissionValue label="User ID" value={profile.userId || profile.user_id} />
          <SubmissionValue label="Profile status" value={profile.status} />
          <SubmissionValue label="Public visibility" value={profile.isPublic === false || profile.is_public === false ? "Hidden" : "Visible"} />
          <SubmissionValue label="Approval review" value={profile.verificationStatus || profile.verification_status} />
          <SubmissionValue label="Photo review" value={profile.photoReviewStatus || profile.photo_review_status} />
          <SubmissionValue label="Created" value={formatDate(profile.createdAt || profile.created_at)} />
          <SubmissionValue label="Last updated" value={formatDate(profile.updatedAt || profile.updated_at)} />
          <SubmissionValue label="Approved" value={formatDate(profile.approvedAt || profile.approved_at)} />
          <SubmissionValue label="Disabled" value={formatDate(profile.disabledAt || profile.disabled_at)} />
        </div>
      </section> : null}

      {activeTab === "all" || activeTab === "overview" ? <section className="submission-section">
        <h3>Login account</h3>
        <div className="submission-grid">
          <SubmissionValue label="Email" value={account.email} />
          <SubmissionValue label="Display name" value={account.displayName || account.display_name} />
          <SubmissionValue label="Account state" value={account.accountState || account.account_state} />
          <SubmissionValue label="Account created" value={formatDate(account.createdAt || account.created_at)} />
        </div>
      </section> : null}

      {activeTab === "all" || activeTab === "overview" ? <section className="submission-section">
        <h3>Account approval</h3>
        <p className="submission-empty">MyDancr controls profile approval. Club affiliations are recorded separately from account and media decisions.</p>
      </section> : null}

      {activeTab === "all" || activeTab === "media" ? <section className="submission-section">
        <h3>Photos ({photos.length})</h3>
        <p className="submission-empty">The approved main photo also supplies the avatar on public listings and club rosters.</p>
        {photos.length ? (
          <div className="submission-media-grid">
            {photos.map((photo, index) => {
              const imageUrl = asText(photo.imageUrl || photo.image_url);
              const photoId = asText(photo.id);
              const label = asText(photo.displayLabel) || `Photo ${index + 1}`;
              return (
                <div className="submission-thumb admin-managed-content" key={photoId || index}>
                  <a className="admin-managed-content-link" href={imageUrl || "#"} target="_blank" rel="noreferrer">
                    {imageUrl ? <img src={imageUrl} alt={label} /> : <span>No image URL</span>}
                    <strong>{label}</strong>
                    <small>{asText(photo.reviewStatus || photo.review_status) || "pending"}</small>
                  </a>
                  <button
                    className="danger-action"
                    type="button"
                    onClick={() => onDeletePhoto(photoId, label)}
                    disabled={!photoId || actionBusy}
                  >
                    {deletingContentKey === `photo:${photoId}` ? "Deleting picture..." : "Delete picture"}
                  </button>
                </div>
              );
            })}
          </div>
        ) : <p className="submission-empty">No profile photos.</p>}
      </section> : null}

      {activeTab === "all" || activeTab === "media" ? <section className="submission-section">
        <h3>Social links ({socials.length})</h3>
        {socials.length ? (
          <div className="submission-files">
            {socials.map((social, index) => {
              const socialId = asText(social.id);
              const label = asText(social.platform) || "Social link";
              const socialUrl = safeSocialProfileUrl(asText(social.platform), asText(social.url));
              return (
                <div className="submission-link admin-managed-content" key={socialId || index}>
                  <a className="admin-managed-content-link" href={socialUrl || undefined} target="_blank" rel="noopener noreferrer">
                    <strong>{label}</strong>
                    <small>{asText(social.handle) || asText(social.url)}</small>
                    <small>{asText(social.reviewStatus || social.review_status) || "pending"}</small>
                  </a>
                  <button
                    className="danger-action"
                    type="button"
                    onClick={() => onDeleteSocial(socialId, `${label} social link`)}
                    disabled={!socialId || actionBusy}
                  >
                    {deletingContentKey === `social-link:${socialId}` ? "Deleting social..." : "Delete social link"}
                  </button>
                </div>
              );
            })}
          </div>
        ) : <p className="submission-empty">No social links.</p>}
      </section> : null}

      {activeTab === "all" || activeTab === "media" ? <section className="submission-section">
        <h3>Videos ({videos.length})</h3>
        {videos.length ? <div className="submission-files">{videos.map((video, index) => <div className="submission-link" key={asText(video.id) || index}><strong>{asText(video.status) || "Unknown state"}</strong><small>{formatValue(video.duration_seconds || video.durationSeconds)} seconds</small><small>{formatDate(video.published_at || video.publishedAt || video.created_at || video.createdAt)}</small></div>)}</div> : <p className="submission-empty">No uploaded videos.</p>}
      </section> : null}

      {activeTab === "all" || activeTab === "overview" ? <section className="submission-section">
        <h3>Subscription</h3>
        {Object.keys(subscription).length ? (
          <div className="submission-grid">
            <SubmissionValue label="Status" value={subscription.status} />
            <SubmissionValue label="Period end" value={formatDate(subscription.currentPeriodEnd || subscription.current_period_end)} />
          </div>
        ) : <p className="submission-empty">No subscription record.</p>}
      </section> : null}

      {activeTab === "all" || activeTab === "history" ? <section className="submission-section">
        <h3>Review history ({reviews.length})</h3>
        {reviews.length ? (
          <div className="submission-files">
            {reviews.map((review, index) => (
              <div className="submission-link" key={asText(review.id) || index}>
                <strong>{asText(review.reviewType || review.review_type) || "Review"} — {asText(review.status) || "pending"}</strong>
                <small>{asText(review.notes) || "No notes"}</small>
                <small>{formatDate(review.reviewedAt || review.reviewed_at || review.createdAt || review.created_at)}</small>
              </div>
            ))}
          </div>
        ) : <p className="submission-empty">No review history.</p>}
      </section> : null}

      {activeTab === "all" || activeTab === "affiliations" ? <>
        <section className="submission-section"><h3>Club affiliations ({affiliations.length})</h3>{affiliations.length ? <div className="submission-files">{affiliations.map((item, index) => { const venue = asRecordObject(item.venues); return <div className="submission-link" key={asText(item.id) || index}><strong>{asText(venue.name) || "Club"} · {labelize(asText(item.status))}</strong><small>{asText(venue.city) || "City unavailable"}</small><small>{formatDate(item.approved_at || item.approvedAt || item.revoked_at || item.revokedAt)}</small></div>; })}</div> : <p className="submission-empty">No club affiliations.</p>}</section>
        <section className="submission-section"><h3>Shift history ({shifts.length})</h3>{shifts.length ? <div className="submission-files">{shifts.map((item, index) => { const venue = asRecordObject(item.venues); return <div className="submission-link" key={asText(item.id) || index}><strong>{asText(venue.name) || "Club"} · {labelize(asText(item.status))}</strong><small>{formatDate(item.starts_at || item.startsAt)} to {formatDate(item.ends_at || item.endsAt)}</small><small>{labelize(asText(item.shift_source || item.shiftSource) || "scheduled")}</small></div>; })}</div> : <p className="submission-empty">No posted or historical shifts.</p>}</section>
      </> : null}


      {activeTab === "all" || activeTab === "analytics" ? <>
        <section className="submission-section"><h3>Customer activity</h3><div className="submission-grid"><SubmissionValue label="Followers" value={analytics.followers} /><SubmissionValue label="Profile views" value={analytics.profileViews || analytics.profile_views} /><SubmissionValue label="Direction requests" value={analytics.directionRequests || analytics.direction_requests} /><SubmissionValue label="Active shifts" value={analytics.activeShifts || analytics.active_shifts} /></div></section>
        <section className="submission-section"><h3>Reports ({reports.length})</h3>{reports.length ? <div className="submission-files">{reports.map((item, index) => <div className="submission-link" key={asText(item.id) || index}><strong>{asText(item.reason) || "Report"} · {labelize(asText(item.status))}</strong><small>{asText(item.details) || "No additional details"}</small><small>{formatDate(item.created_at || item.createdAt)}</small></div>)}</div> : <p className="submission-empty">No reports against this profile.</p>}</section>
      </> : null}

      {activeTab === "all" || activeTab === "history" ? <section className="submission-section"><h3>Admin account history ({accountHistory.length})</h3>{accountHistory.length ? <div className="submission-files">{accountHistory.map((item, index) => <div className="submission-link" key={asText(item.id) || index}><strong>{labelize(asText(item.action) || "Admin action")}</strong><small>{asText(item.notes) || "No notes"}</small><small>{formatDate(item.created_at || item.createdAt)}</small></div>)}</div> : <p className="submission-empty">No administrative lifecycle history.</p>}</section> : null}
    </div>
  );
}

function withReviewedSocial(
  item: Record<string, unknown>,
  targetId: string,
  status: "approved" | "rejected",
  notes: string,
) {
  const socialLinks = asRecordArray(item.socialLinks || item.social_links).map((social) =>
    asText(social.id) === targetId
      ? {
          ...social,
          reviewStatus: status,
          reviewNotes: notes || null,
        }
      : social
  );

  return {
    ...item,
    socialLinks,
  };
}

function socialPlatformLabel(platform: string) {
  const labels: Record<string, string> = {
    instagram: "Instagram",
    tiktok: "TikTok",
    snapchat: "Snapchat",
    onlyfans: "OnlyFans",
    x: "X",
  };
  return labels[platform] || labelize(platform || "Social");
}

function socialHandleFromUrl(url: string) {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    return parsed.pathname.split("/").filter(Boolean).pop()?.replace(/^@/, "") || parsed.hostname;
  } catch {
    return url.replace(/^@/, "");
  }
}

function SubmissionValue({ label, value, wide = false }: { label: string; value: unknown; wide?: boolean }) {
  const text = asText(value);
  return (
    <div className={wide ? "submission-value wide" : "submission-value"}>
      <span>{label}</span>
      <strong>{text || "Not submitted"}</strong>
    </div>
  );
}

function asText(value: unknown) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function asRecordArray(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item));
}

function asRecordObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function formatDate(value: unknown) {
  const text = asText(value);
  if (!text) return "";
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  return date.toLocaleString();
}

function formatMoneyFromCents(value: unknown) {
  const amount = Number(value || 0);
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount / 100);
}

function Panel({
  id,
  title,
  badge,
  collapsible = true,
  children,
}: {
  id?: string;
  title: string;
  badge?: string;
  collapsible?: boolean;
  children: React.ReactNode;
}) {
  const [hasOpened, setHasOpened] = useState(false);
  const heading = <>
    <span className="admin-panel-title"><span className="admin-panel-icon"><AdminDashboardIcon section="panel" /></span><h2>{title}</h2></span>
    <span className="admin-panel-summary-side">
      {badge ? <span className="admin-panel-badge">{badge}</span> : null}
      {collapsible ? <span className="admin-panel-chevron" aria-hidden="true"><AdminDashboardIcon section="chevron" /></span> : null}
    </span>
  </>;
  if (!collapsible) return (
    <section id={id} tabIndex={-1} className={title === "Support Inbox" ? "admin-panel support-admin-panel" : "admin-panel"}>
      <header className="admin-panel-head">{heading}</header>
      <div className="admin-panel-body">{children}</div>
    </section>
  );
  return (
    <details id={id} className={title === "Support Inbox" ? "admin-panel support-admin-panel" : "admin-panel"}
      onToggle={event => { if (event.target === event.currentTarget && event.currentTarget.open) setHasOpened(true); }}>
      <summary className="admin-panel-head">{heading}</summary>
      <div className="admin-panel-body">{hasOpened ? children : null}</div>
    </details>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function ListPreview({ items, empty }: { items?: unknown[]; empty: string }) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  if (!items) return <p role="status">Subscription records unavailable.</p>;
  if (!items.length) return <p className="empty">{empty}</p>;
  const matches = items.map(item => {
    const name = previewName(item), status = asText((item as Record<string, unknown>)?.status);
    return status && name !== status ? name + " · " + labelize(status) : name;
  }).filter(name => name.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    {items.length > 4 && <label>Search subscriptions<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>}
    {matches.length ? <ul>{(all ? matches : matches.slice(0, 4)).map((name, index) => <li key={index}>{name}</li>)}</ul> : <p>No matching subscriptions.</p>}
    {matches.length > 4 && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : "View all (" + matches.length + ")"}</button>}
  </>;
}

function previewName(item: unknown) {
  if (!item || typeof item !== "object") return "Item";
  const record = item as Record<string, unknown>;
  return String(record.stageName || record.stage_name || record.name || record.email || record.status || "Item");
}

function previewDealName(item: Record<string, unknown>) {
  const deal = readFirst(item.club_deals);
  const venue = readFirst(item.venues);
  const dancer = readFirst(item.dancer_profiles);
  const dealTitle = deal ? String(deal.deal_title || "Club deal") : "Club deal";
  const venueName = venue ? String(venue.name || "Club") : "Club";
  const dancerName = dancer ? ` / ${String(dancer.stage_name || "Dancer")}` : "";
  return `${dealTitle} at ${venueName}${dancerName}`;
}

function readFirst(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) return (value[0] as Record<string, unknown>) || null;
  if (value && typeof value === "object") return value as Record<string, unknown>;
  return null;
}

async function copyAdminText(value: string) {
  if (!value) throw new Error("Nothing to copy.");
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }

  const field = document.createElement("textarea");
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) throw new Error("Unable to copy.");
}

function labelize(value: string) {
  return payoutCopy(phoneTapCopy(value.replace(/([A-Z])/g, " $1").replace(/_/g, " ").replace(/^./, (char) => char.toUpperCase())))
    .replace(/\bVenues\b/g, "Clubs").replace(/\bvenues\b/g, "clubs")
    .replace(/\bVenue\b/g, "Club").replace(/\bvenue\b/g, "club");
}

function formatValue(value: unknown) {
  if (typeof value === "number") return value.toLocaleString();
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return String(value.length);
  if (value && typeof value === "object") return String(Object.keys(value).length);
  return "0";
}

function AdminStyles() {
  return (
    <style>{`
      body { margin: 0; background: #050507; color: var(--dancr-color-text-primary); font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
      * { box-sizing: border-box; min-width: 0; }
      .admin-shell { min-height: 100vh; padding: 22px clamp(12px, 4vw, 56px) 56px; background: var(--dancr-color-background); overflow-x: hidden; }
      .top-nav, .admin-head, .admin-grid, .admin-warning, .sign-in { max-width: 1120px; margin-left: auto; margin-right: auto; }
      .top-nav { margin-bottom: 42px; display: flex; align-items: center; justify-content: space-between; gap: 18px; color: var(--dancr-color-text-muted); }
      .brand { color: #fff; text-decoration: none; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
      .nav-links { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 10px; }
      .nav-links a { min-height: 38px; display: inline-flex; align-items: center; justify-content: center; padding: 0 14px; border-radius: 999px; color: #fff; text-decoration: none; border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.05); font-weight: 700; }
      .admin-logout { min-height: 40px; padding: 0 15px; border: 1px solid rgba(255,255,255,.2); border-radius: 999px; color: #fff; background: rgba(255,255,255,.075); font: inherit; font-weight: 700; cursor: pointer; box-shadow: 0 10px 28px rgba(0,0,0,.24); }
      .admin-logout:hover, .admin-logout:focus-visible { border-color: rgba(148,229,255,.7); background: rgba(34,199,255,.12); outline: none; }
      .admin-logout:disabled { opacity: .62; cursor: wait; }
      .admin-head { display: grid; gap: 14px; margin-bottom: 24px; }
      .eyebrow { color: #94e5ff; text-transform: uppercase; letter-spacing: .18em; font-size: 12px; font-weight: 700; }
      h1 { margin: 0; font-size: clamp(32px, 8vw, 76px); line-height: .94; letter-spacing: 0; overflow-wrap: anywhere; }
      h2 { margin: 0; font-size: clamp(18px, 4vw, 22px); line-height: 1.15; overflow-wrap: anywhere; }
      p { margin: 0; color: var(--dancr-color-text-muted); font-size: clamp(14px, 3.8vw, 18px); line-height: 1.45; max-width: 58ch; overflow-wrap: anywhere; }
      .admin-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
      .admin-panel { border: 1px solid var(--dancr-color-border); background: rgba(12,12,18,.86); border-radius: 8px; padding: clamp(12px, 2.8vw, 16px); overflow: hidden; }
      .admin-panel-head { cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 10px; list-style: none; }
      header.admin-panel-head { cursor: default; }
      .admin-panel-head::-webkit-details-marker { display: none; }
      .admin-panel-head:focus-visible { border-radius: 8px; outline: 2px solid #94e5ff; outline-offset: 4px; }
      .admin-panel-summary-side { display: flex; align-items: center; gap: 9px; }
      .admin-panel-chevron { color: var(--dancr-color-text-muted); font-size: 22px; line-height: 1; transition: transform .18s ease; }
      .admin-panel[open] .admin-panel-chevron { transform: rotate(180deg); }
      .admin-panel-body { display: grid; gap: 10px; padding-top: 14px; }
      .admin-panel-badge { flex: 0 0 auto; padding: 6px 9px; border-radius: 999px; color: #090911; background: #94e5ff; font-size: 12px; font-weight: 700; white-space: nowrap; }
      .admin-warning { margin-bottom: 14px; display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 13px 14px; border: 1px solid rgba(255,193,92,.38); border-radius: 8px; color: #fff4d8; background: rgba(99,63,13,.34); }
      .admin-warning > div { display: grid; gap: 7px; }
      .admin-warning ul { gap: 4px; }
      .admin-warning li { color: #f4ddb1; font-size: 13px; }
      .admin-warning button { flex: 0 0 auto; padding: 0 14px; color: #211506; background: #ffd98f; }
      .admin-action-toast { position: fixed; z-index: 120; top: 16px; left: 50%; width: min(520px, calc(100vw - 24px)); min-height: 56px; transform: translateX(-50%); display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--dancr-color-success-medium); border-radius: 10px; color: var(--dancr-color-text-primary); background: var(--dancr-color-success-soft); box-shadow: 0 18px 56px rgba(0,0,0,.55); }
      .admin-action-toast > span { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 999px; color: var(--dancr-color-background); background: var(--dancr-color-success); font-weight: 700; }
      .admin-action-toast strong { overflow-wrap: anywhere; }
      .admin-action-toast button { width: 34px; min-height: 34px; padding: 0; border-radius: 999px; color: var(--dancr-color-text-primary); background: rgba(255,255,255,.08); font-size: 22px; line-height: 1; }
      .sign-in { max-width: 430px; display: grid; gap: 14px; padding: 18px; box-shadow: 0 28px 80px rgba(0,0,0,.38); }
      .segmented { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 5px; border-radius: 8px; background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.1); }
      .segmented button { min-height: 42px; border: 0; border-radius: 8px; color: #fff; background: transparent; font-weight: 700; cursor: pointer; }
      .segmented button.active { background: linear-gradient(var(--dancr-color-brand-primary), var(--dancr-color-brand-primary)); }
      .sign-in label { display: grid; gap: 7px; color: var(--dancr-color-text-primary); font-size: 13px; font-weight: 700; }
      input, select { min-height: 42px; border-radius: 8px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff; padding: 0 12px; font: inherit; }
      .password-control { position: relative; display: flex; align-items: center; }
      .password-control input { width: 100%; padding-right: 58px; }
      .password-control button { position: absolute; right: 8px; top: 50%; transform: translateY(-50%); width: 30px; height: 30px; min-height: 30px; padding: 0; border: 0; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; color: var(--dancr-color-text-primary); background: rgba(255,255,255,.055); cursor: pointer; z-index: 2; }
      .password-control button[aria-pressed="true"], .password-control button:hover { color: #fff; background: rgba(109, 40, 255, 0.18); box-shadow: none; }
      .password-control svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
      button { min-height: 42px; border: 0; border-radius: 8px; color: #090911; background: #f7f2ff; font-weight: 700; cursor: pointer; white-space: normal; line-height: 1.15; }
      .password-control button { width: 30px; min-width: 30px; max-width: 30px; height: 30px; min-height: 30px; padding: 0; }
      button:disabled { opacity: .62; cursor: wait; }
      .forgot-password { width: 100%; min-height: 44px; justify-self: stretch; padding: 0 12px; border: 1px solid rgba(248,250,252,.12); border-radius: 12px; background: rgba(24,24,29,.94); color: rgba(255,255,255,.88); font-size: 13px; font-weight: 700; line-height: 1.15; text-align: center; cursor: pointer; }
      .forgot-password:hover, .forgot-password:focus-visible { border-color: var(--dancr-color-brand-primary); color: #fff; outline: 2px solid var(--dancr-color-brand-primary); outline-offset: 2px; }
      .metric { min-height: 54px; display: grid; align-content: center; gap: 4px; border-top: 1px solid rgba(255,255,255,.08); }
      .metric:first-child { border-top: 0; }
      .metric span, .empty { color: var(--dancr-color-text-muted); font-size: 13px; font-weight: 700; }
      .metric strong { color: #fff; font-size: clamp(17px, 4.4vw, 20px); overflow-wrap: anywhere; }
      ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
      li { color: var(--dancr-color-text-primary); overflow-wrap: anywhere; }
      .approval-list { display: grid; gap: 12px; }
      .approval-row { display: grid; gap: 8px; padding: 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.04); }
      .approval-summary { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
      .approval-summary span { display: grid; gap: 2px; min-width: 0; }
      .admin-profile-name-link, .dancer-directory-profile-link { appearance: none; width: fit-content; max-width: 100%; padding: 0; border: 0; color: #fff; background: transparent; font: inherit; text-align: left; text-decoration: underline; text-decoration-color: rgba(53,216,255,.46); text-underline-offset: 4px; cursor: pointer; }
      .admin-profile-name-link { font-weight: 700; }
      .admin-profile-name-link:hover, .admin-profile-name-link:focus-visible, .dancer-directory-profile-link:hover strong, .dancer-directory-profile-link:focus-visible strong { color: #8ceaff; text-decoration-color: #35d8ff; }
      .approval-summary small { color: var(--dancr-color-text-muted); font-size: 12px; font-weight: 700; overflow-wrap: anywhere; }
      .approval-row span { color: var(--dancr-color-text-muted); }
      .approval-row textarea { min-height: 72px; resize: vertical; border-radius: 8px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff; padding: 10px 12px; font: inherit; }
      .approval-actions { display: flex; gap: 8px; flex-wrap: wrap; }
      .approval-row button { color: #090911; background: #f7f2ff; padding: 0 12px; }
      .approval-row .secondary-action { color: var(--dancr-color-text-primary); background: rgba(48, 48, 56, 0.16); border: 1px solid var(--dancr-color-border); }
      .approval-row p { color: #94e5ff; font-size: 14px; }
      .approval-blocked { padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(255,214,102,.22); background: rgba(255,214,102,.08); color: #ffd666 !important; font-size: 13px !important; }
      .admin-panel:has(.dancer-management) { grid-column: 1 / -1; }
      .dancer-management { display: grid; gap: 14px; }
      .dancer-roster-summary { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 8px; }
      .dancer-roster-summary > span { display: grid; gap: 2px; padding: 11px; border: 1px solid rgba(148,229,255,.14); border-radius: 9px; background: rgba(148,229,255,.035); }
      .dancer-roster-summary strong { color: #fff; font-size: 21px; }
      .dancer-roster-summary small { color: var(--dancr-color-text-muted); font-size: 11px; font-weight: 700; }
      .dancer-roster-filters { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 9px; padding: 12px; border: 1px solid rgba(255,255,255,.08); border-radius: 10px; background: rgba(255,255,255,.025); }
      .dancer-roster-filters label, .admin-profile-delete-zone label { display: grid; gap: 5px; color: var(--dancr-color-text-muted); font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; }
      .dancer-roster-filters input, .dancer-roster-filters select { width: 100%; background: #15151c; }
      .dancer-roster-filters option { color: #fff; background: #15151c; }
      .dancer-roster-search { grid-column: span 2; }
      .dancer-roster-clear { align-self: end; min-height: 42px; }
      .dancer-roster-status { max-width: none; padding: 10px 12px; border: 1px solid rgba(148,229,255,.2); border-radius: 8px; color: #d5f8ff; background: rgba(148,229,255,.05); font-size: 13px; }
      .dancer-directory-list { display: grid; gap: 10px; }
      .dancer-directory-row { display: grid; grid-template-columns: minmax(280px,1.2fr) minmax(340px,1fr) auto; align-items: center; gap: 12px; padding: 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.035); }
      .dancer-directory-row:hover { border-color: rgba(148,229,255,.25); background: rgba(148,229,255,.045); }
      .dancer-directory-profile-link { display: grid; grid-template-columns: 52px minmax(0,1fr); align-items: center; gap: 10px; width: 100%; text-decoration: none; }
      .dancer-roster-avatar { grid-row: span 2; display: grid; place-items: center; width: 52px; height: 52px; overflow: hidden; border: 1px solid rgba(148,229,255,.26); border-radius: 999px; color: #fff; background: rgba(20, 20, 27, 0.16); font-size: 20px; font-weight: 700; }
      .dancer-roster-avatar img { width: 100%; height: 100%; object-fit: cover; }
      .dancer-roster-identity { display: grid; gap: 2px; }
      .dancer-roster-badges { grid-column: 2; display: flex; flex-wrap: wrap; gap: 5px; }
      .dancer-roster-badge { padding: 4px 7px; border: 1px solid rgba(255,255,255,.12); border-radius: 999px; color: var(--dancr-color-text-muted); background: rgba(255,255,255,.045); font-size: 9px; font-style: normal; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; }
      .dancer-roster-badge.is-approved, .dancer-roster-badge.is-working-now { color: var(--dancr-color-success); border-color: var(--dancr-color-success-medium); background: var(--dancr-color-success-soft); }
      .dancer-roster-badge.is-pending-review, .dancer-roster-badge.is-upcoming { color: #94e5ff; border-color: rgba(148,229,255,.25); background: rgba(148,229,255,.06); }
      .dancer-roster-badge.is-disabled, .dancer-roster-badge.danger { color: #ffb3bf; border-color: rgba(255,104,124,.3); background: rgba(255,104,124,.07); }
      .dancer-roster-badge.is-demo { color: var(--dancr-color-text-muted); border-color: var(--dancr-color-border); background: rgba(20, 20, 27, 0.1); }
      .dancer-roster-data { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 7px; }
      .dancer-roster-data > span { display: grid; gap: 2px; }
      .dancer-roster-data small { color: var(--dancr-color-text-muted); font-size: 9px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
      .dancer-roster-data strong { color: var(--dancr-color-text-primary); font-size: 11px; }
      .dancer-directory-row strong { color: #fff; overflow-wrap: anywhere; }
      .dancer-directory-row small { color: var(--dancr-color-text-muted); font-size: 12px; overflow-wrap: anywhere; }
      .dancer-directory-actions { display: grid; gap: 8px; }
      .dancer-directory-actions button { min-height: 40px; padding: 8px 10px; }
      .dancer-roster-pagination { display: flex; align-items: center; justify-content: center; gap: 12px; }
      .dancer-roster-pagination span { color: var(--dancr-color-text-muted); font-size: 12px; font-weight: 700; }
      .dancer-roster-pagination button { padding: 0 14px; }
      .secondary-action { color: var(--dancr-color-text-primary); background: rgba(48, 48, 56, 0.16); border: 1px solid var(--dancr-color-border); }
      .danger-action { color: #fff; background: rgba(202,36,63,.88); border: 1px solid rgba(255,122,142,.56); padding: 9px 12px; }
      .danger-action:hover { background: rgba(225,45,73,.96); }
      .submission-detail { display: grid; gap: 12px; padding: 12px; border-radius: 8px; border: 1px solid var(--dancr-color-border); background: rgba(5,5,8,.72); }
      .submission-section { display: grid; gap: 8px; }
      .submission-section h3 { margin: 0; color: #fff; font-size: 14px; letter-spacing: .08em; text-transform: uppercase; }
      .submission-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .submission-value { display: grid; gap: 3px; padding: 10px; border-radius: 8px; background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.06); }
      .submission-value.wide { grid-column: 1 / -1; }
      .submission-value span { color: var(--dancr-color-text-muted); font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; }
      .submission-value strong { color: var(--dancr-color-text-primary); font-size: 13px; overflow-wrap: anywhere; white-space: pre-wrap; }
      .submission-media-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
      .submission-thumb, .submission-link { color: var(--dancr-color-text-primary); text-decoration: none; border-radius: 8px; border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.045); overflow: hidden; }
      .submission-thumb { display: grid; gap: 6px; padding: 6px; }
      .submission-thumb img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 6px; background: #050507; }
      .submission-thumb small, .submission-link small { color: var(--dancr-color-text-muted); font-size: 12px; overflow-wrap: anywhere; }
      .admin-managed-content { display: grid; gap: 8px; }
      .admin-managed-content-link { display: grid; gap: 6px; min-width: 0; color: inherit; text-decoration: none; }
      .admin-managed-content > .danger-action { width: 100%; min-height: 38px; }
      .submission-files { display: grid; gap: 8px; }
      .submission-link { display: grid; gap: 3px; padding: 10px; }
      .submission-link strong { overflow-wrap: anywhere; }
      .submission-review-card { display: grid; gap: 8px; padding: 8px; border-radius: 8px; border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.035); }
      .submission-review-card.is-approved { border-color: var(--dancr-color-success-medium); background: var(--dancr-color-success-soft); }
      .submission-review-card.is-rejected { border-color: rgba(255,104,124,.38); background: rgba(255,104,124,.075); }
      .submission-review-card > small { color: var(--dancr-color-text-muted); font-size: 12px; overflow-wrap: anywhere; }
      .submission-review-status.is-approved { color: var(--dancr-color-success) !important; font-weight: 700; }
      .submission-review-status.is-rejected { color: #ffb3bf !important; font-weight: 700; }
      .submission-review-card textarea { width: 100%; min-height: 68px; resize: vertical; border-radius: 8px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff; padding: 10px 12px; font: inherit; }
      .content-review-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .content-review-actions button { min-height: 38px; padding: 0 10px; font-size: 12px; white-space: normal; line-height: 1.15; }
      .review-feedback { display: flex; align-items: center; gap: 7px; width: 100%; max-width: none; padding: 9px 10px; border-radius: 8px; font-size: 12px !important; font-weight: 700; }
      .review-feedback.success { color: var(--dancr-color-text-primary) !important; border: 1px solid var(--dancr-color-success-medium); background: var(--dancr-color-success-soft); }
      .review-feedback.working { color: #94e5ff !important; border: 1px solid rgba(148,229,255,.28); background: rgba(148,229,255,.08); }
      .review-feedback.error { color: #ffb3bf !important; border: 1px solid rgba(255,104,124,.38); background: rgba(255,104,124,.1); }
      .submitted-social-icons, .submitted-social-review-list { display: grid; gap: 8px; }
      .submitted-social-review { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 8px; align-items: center; padding: 8px; border-radius: 8px; border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.035); }
      .submitted-social-review.is-approved { border-color: var(--dancr-color-success-medium); background: var(--dancr-color-success-soft); }
      .submitted-social-review.is-rejected { border-color: rgba(255,104,124,.38); background: rgba(255,104,124,.075); }
      .submitted-social-review small, .submitted-social-review textarea, .submitted-social-review .content-review-actions, .submitted-social-review .review-feedback { grid-column: 2; }
      .submitted-social-review small { color: var(--dancr-color-text-muted); font-size: 12px; overflow-wrap: anywhere; }
      .submitted-social-review-status.is-approved { color: var(--dancr-color-success) !important; font-weight: 700; }
      .submitted-social-review-status.is-rejected { color: #ffb3bf !important; font-weight: 700; }
      .submitted-social-review textarea { width: 100%; min-height: 58px; resize: vertical; border-radius: 8px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff; padding: 8px 10px; font: inherit; }
      .submitted-social-icon { width: 44px; height: 44px; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 44px; padding: 0; line-height: 1; border-radius: 999px; color: var(--dancr-color-text-primary); border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.055); text-decoration: none; }
      .submitted-social-icon:hover { color: #fff; border-color: rgba(34,199,255,.48); background: rgba(34,199,255,.12); }
      .submitted-social-icon svg { display: block; width: 22px; height: 22px; margin: 0; flex: 0 0 22px; fill: currentColor; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
      .submitted-social-icon.social-instagram svg, .submitted-social-icon.social-x svg { fill: none; }
      .submitted-social-icon .logo-cutout { fill: #050507; stroke: none; }
      .admin-preview-overlay { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; padding: 16px; background: rgba(0,0,0,.74); backdrop-filter: blur(10px); }
      .admin-preview-modal { position: relative; width: min(760px, 100%); max-height: min(86vh, 760px); overflow: auto; display: grid; gap: 12px; padding: 16px; border-radius: 8px; border: 1px solid var(--dancr-color-border); background: #08080c; box-shadow: 0 24px 80px rgba(0,0,0,.62); }
      .admin-preview-modal h3 { margin: 0; padding-right: 48px; color: #fff; font-size: 17px; overflow-wrap: anywhere; }
      .admin-preview-close { position: absolute; top: 10px; right: 10px; width: 38px; min-height: 38px; border-radius: 999px; border: 1px solid rgba(255,255,255,.16); color: var(--dancr-color-text-primary); background: rgba(255,255,255,.06); font-size: 24px; line-height: 1; }
      .admin-preview-modal img { width: 100%; max-height: 70vh; object-fit: contain; border-radius: 8px; background: #050507; }
      .admin-preview-modal iframe { width: 100%; height: min(70vh, 620px); border: 1px solid rgba(255,255,255,.1); border-radius: 8px; background: #050507; }
      .admin-preview-link { display: grid; gap: 10px; padding: 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.045); color: var(--dancr-color-text-primary); overflow-wrap: anywhere; }
      .admin-preview-link p { margin: 0; color: var(--dancr-color-text-muted); }
      .admin-preview-link a { justify-self: start; color: #090911; background: #f7f2ff; border-radius: 999px; padding: 10px 14px; text-decoration: none; font-weight: 700; }
      html:has(.admin-preview-overlay .admin-profile-modal) { overflow: hidden; }
      .admin-profile-identity { display: flex; align-items: center; gap: 12px; padding-right: 44px; }
      .admin-profile-identity .dancer-roster-avatar { flex: none; }
      .admin-profile-modal { width: min(920px, 100%); max-height: 92vh; }
      .admin-dancer-tabs { position: sticky; top: -16px; z-index: 4; display: flex; gap: 6px; overflow-x: auto; padding: 10px 0; background: #08080c; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.35) transparent; }
      .admin-dancer-tabs button { flex: 0 0 auto; min-height: 36px; padding: 0 10px; color: var(--dancr-color-text-muted); border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.04); font-size: 11px; }
      .admin-dancer-tabs button.active { color: #fff; border-color: rgba(148,229,255,.4); background: rgba(148,229,255,.1); }
      .admin-full-profile { display: grid; gap: 18px; }
      .admin-full-profile .submission-thumb img { aspect-ratio: 4 / 5; max-height: none; object-fit: cover; }
      .admin-profile-delete-zone { display: grid; gap: 9px; padding: 14px; border-radius: 8px; border: 1px solid rgba(255,104,124,.38); background: rgba(255,104,124,.08); }
      .admin-profile-delete-zone p { color: #ffccd4; font-size: 13px; }
      .admin-profile-delete-zone button { justify-self: start; }
      .admin-profile-delete-zone textarea { width: 100%; min-height: 64px; padding: 10px; resize: vertical; border: 1px solid rgba(255,255,255,.14); border-radius: 8px; color: #fff; background: rgba(255,255,255,.055); font: inherit; text-transform: none; }
      .admin-profile-lifecycle-actions { display: flex; align-items: flex-start; gap: 9px; flex-wrap: wrap; }
      .admin-profile-lifecycle-actions details { flex: 1 1 240px; padding: 10px; border: 1px solid rgba(255,104,124,.25); border-radius: 8px; }
      .admin-profile-lifecycle-actions summary { cursor: pointer; color: #ffccd4; font-weight: 700; }
      .admin-profile-lifecycle-actions details p { margin: 8px 0; }
      .submission-empty { color: var(--dancr-color-text-muted); font-size: 13px; }
      .submission-json { border-radius: 8px; border: 1px solid rgba(255,255,255,.08); padding: 10px; background: rgba(255,255,255,.035); }
      .submission-json summary { cursor: pointer; color: #94e5ff; font-weight: 700; }
      .submission-json pre { max-height: 260px; overflow: auto; color: var(--dancr-color-text-primary); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
      .venue-request-queue { display: grid; gap: 12px; padding: 14px; border: 1px solid rgba(148,229,255,.18); border-radius: 11px; background: var(--dancr-color-surface-card); }
      .venue-request-queue-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      .venue-request-queue-head > span { display: grid; gap: 3px; }
      .venue-request-queue-head strong { color: #fff; font-size: 16px; }
      .venue-request-queue-head small { color: var(--dancr-color-text-muted); }
      .venue-request-queue-head em { flex: 0 0 auto; padding: 6px 9px; border: 1px solid rgba(148,229,255,.24); border-radius: 999px; color: #94e5ff; background: rgba(148,229,255,.07); font-size: 11px; font-style: normal; font-weight: 700; }
      .venue-request-list { display: grid; gap: 8px; }
      .venue-request-row { border: 1px solid rgba(255,255,255,.1); border-radius: 10px; background: #09090e; overflow: hidden; }
      .venue-request-row > summary { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 10px; padding: 12px; cursor: pointer; list-style: none; }
      .venue-request-row > summary::-webkit-details-marker { display: none; }
      .venue-request-row > summary > span:first-child { display: grid; gap: 3px; }
      .venue-request-row > summary strong { color: #fff; overflow-wrap: anywhere; }
      .venue-request-row > summary small { color: var(--dancr-color-text-muted); overflow-wrap: anywhere; }
      .venue-request-row[open] > summary .venue-disclosure { transform: rotate(180deg); }
      .venue-request-details { display: grid; gap: 12px; padding: 0 12px 12px; border-top: 1px solid rgba(255,255,255,.07); }
      .venue-request-details dl { display: grid; gap: 8px; margin: 12px 0 0; }
      .venue-request-details dl > div { display: grid; grid-template-columns: 118px minmax(0,1fr); gap: 10px; }
      .venue-request-details dt { color: var(--dancr-color-text-muted); font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; }
      .venue-request-details dd { margin: 0; color: var(--dancr-color-text-primary); font-size: 13px; overflow-wrap: anywhere; }
      .venue-request-details a { color: #94e5ff; }
      .venue-request-details label { display: grid; gap: 7px; color: var(--dancr-color-text-primary); font-size: 12px; font-weight: 700; }
      .venue-request-details label small { color: var(--dancr-color-text-muted); font-weight: 700; line-height: 1.4; }
      .venue-request-details select, .venue-request-details textarea { width: 100%; min-height: 42px; padding: 9px 10px; border: 1px solid rgba(255,255,255,.14); border-radius: 8px; color: #fff; background: #15151c; font: inherit; }
      .venue-request-details textarea { min-height: 76px; resize: vertical; }
      .venue-request-actions { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; }
      .venue-request-actions button, .venue-request-issued button { min-height: 42px; padding: 0 12px; color: #090911; background: #f7f2ff; }
      .venue-request-actions button.secondary, .venue-request-issued button.secondary { color: var(--dancr-color-text-primary); border-color: rgba(255,255,255,.16); background: rgba(255,255,255,.06); }
      .venue-request-actions button:disabled { cursor: wait; opacity: .62; }
      .venue-request-details > p { color: #94e5ff; font-size: 13px; }
      .venue-request-issued { display: grid; gap: 9px; padding: 13px; border: 1px solid var(--dancr-color-success-medium); border-radius: 10px; background: var(--dancr-color-success-soft); }
      .venue-request-issued strong { color: #fff; }
      .venue-request-issued p { color: var(--dancr-color-text-primary); font-size: 13px; line-height: 1.45; }
      .venue-request-issued code { user-select: all; color: #fff; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: clamp(18px,5vw,24px); font-weight: 700; letter-spacing: .08em; overflow-wrap: anywhere; }
      .venue-manager { display: grid; gap: 14px; }
      .admin-info-note { margin: 0; padding: 12px 14px; border: 1px solid rgba(148,229,255,.22); border-radius: 10px; color: #d5f8ff !important; background: rgba(148,229,255,.055); line-height: 1.5; }
      .venue-manager form { display: grid; gap: 10px; padding-top: 12px; }
      .venue-manager label { display: grid; gap: 7px; color: var(--dancr-color-text-primary); font-size: 13px; font-weight: 700; }
      .venue-manager input { min-height: 42px; border-radius: 8px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff; padding: 10px 12px; font: inherit; }
      .venue-manager input[readonly] { color: #94a3b8; background: #111118; }
      .venue-manager input:focus { border-color: rgba(148,229,255,.7); outline: 2px solid rgba(148,229,255,.16); outline-offset: 1px; }
      .venue-manager button { color: #090911; background: #f7f2ff; padding: 0 12px; }
      .venue-manager button.secondary { color: var(--dancr-color-text-primary); border-color: rgba(255,255,255,.16); background: rgba(255,255,255,.06); }
      .venue-manager button:disabled { cursor: wait; opacity: .62; }
      .venue-manager p { color: #94e5ff; font-size: 14px; }
      .venue-disclosure { color: var(--dancr-color-text-muted); font-size: 21px; line-height: 1; transition: transform .18s ease; }
      .venue-access-state { display: grid; gap: 5px; }
      .venue-access-state strong { color: #fff; }
      .venue-access-state p { color: var(--dancr-color-text-muted); font-size: 13px; }
      .venue-access-state.inactive strong { color: var(--dancr-color-text-muted); }
      .venue-access-secret { display: grid; gap: 8px; padding: 12px; border: 1px solid rgba(148,229,255,.42); border-radius: 9px; background: rgba(148,229,255,.065); }
      .venue-access-secret > span { color: #94e5ff; font-size: 11px; font-weight: 700; letter-spacing: .15em; text-transform: uppercase; }
      .venue-access-secret code { user-select: all; color: #fff; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: clamp(18px, 5vw, 24px); font-weight: 700; letter-spacing: .08em; overflow-wrap: anywhere; }
      .venue-access-actions { display: grid; gap: 8px; }
      .venue-status { margin-top: 10px; color: #94e5ff !important; }
      .venue-page-editor { grid-template-columns: repeat(2,minmax(0,1fr)); }
      .venue-page-editor label:nth-child(1), .venue-page-editor label:nth-child(2), .venue-page-editor > button, .venue-page-editor > small { grid-column: 1 / -1; }
      .venue-page-editor > button { justify-self: start; min-height: 42px; }
      .venue-page-media-admin { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 9px; }
      .venue-page-media-admin form { align-content: start; min-width: 0; }
      .venue-page-media-admin strong { color: #f8fafc; }
      .venue-page-media-admin img, .venue-page-media-admin form > span { width: 100%; aspect-ratio: 16 / 10; display: grid; place-items: center; border: 1px solid rgba(255,255,255,.08); border-radius: 7px; color: #64748b; background: #050507; object-fit: contain; }
      .venue-page-media-admin input[type="file"] { width: 100%; min-width: 0; font-size: 11px; }
      .venue-page-workflow-actions { display: grid; gap: 8px; }
      .venue-page-workflow-actions button, .venue-page-preview-action { min-height: 44px; }
      .venue-page-preview-action { display: inline-flex; align-items: center; justify-content: center; padding: 0 15px; border: 1px solid var(--dancr-color-border); border-radius: 8px; color: #fff; background: linear-gradient(135deg,rgba(48, 48, 56, 0.26),rgba(48, 48, 56, 0.14)); box-shadow: none; font-size: 12px; font-weight: 700; text-align: center; text-decoration: none; }
      .venue-page-preview-action:hover { border-color: var(--dancr-color-border-strong); background: linear-gradient(135deg,rgba(48, 48, 56, 0.38),rgba(48, 48, 56, 0.22)); }
      .venue-page-preview-action:focus-visible { outline: 2px solid var(--dancr-color-brand-primary); outline-offset: 3px; }
      .venue-page-workflow-actions small { color: #94a3b8; line-height: 1.45; }
      .report-list { display: grid; gap: 12px; }
      .report-row { display: grid; gap: 8px; padding: 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.04); }
      .report-row span { color: var(--dancr-color-text-muted); }
      .report-row .report-reason, .report-row p { display: grid; gap: 3px; margin: 0; color: var(--dancr-color-text-primary); font-size: 14px; line-height: 1.45; }
      .report-row :is(.report-reason, p) b { color: #94e5ff; font-size: 10px; letter-spacing: .09em; text-transform: uppercase; }
      .report-row .report-actions { display: flex; gap: 8px; flex-wrap: wrap; }
      .report-row button { color: #090911; background: #f7f2ff; padding: 0 12px; }
      .report-row .report-profile-link { display: inline-flex; align-items: center; justify-content: center; min-height: 36px; padding: 0 12px; border: 1px solid rgba(148,229,255,.32); border-radius: 8px; color: var(--dancr-color-text-primary); background: rgba(148,229,255,.08); font-size: 12px; font-weight: 700; text-decoration: none; }
      .reported-profile-modal { display: grid; gap: 14px; }
      .reported-profile-context { display: grid; gap: 5px; padding: 14px; border: 1px solid rgba(255,180,84,.34); border-radius: 10px; background: rgba(255,180,84,.08); }
      .reported-profile-context > small { color: #ffd19a; font-size: 10px; font-weight: 700; letter-spacing: .11em; text-transform: uppercase; }
      .reported-profile-context > strong { color: #fff; font-size: 17px; }
      .reported-profile-context dl { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; margin: 7px 0 0; }
      .reported-profile-context dl > div { display: grid; gap: 3px; min-width: 0; padding: 9px; border-radius: 8px; background: rgba(0,0,0,.18); }
      .reported-profile-context dt { color: var(--dancr-color-text-muted); font-size: 10px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
      .reported-profile-context dd { margin: 0; color: #fff; font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; }
      .dmca-admin, .dmca-case-list, .dmca-case-detail, .dmca-agent-settings form { display: grid; gap: 10px; }
      .dmca-admin-summary { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
      .dmca-admin-summary a { color: #94e5ff; font-size: 12px; font-weight: 700; }
      .dmca-agent-warning { margin: 0; padding: 10px 12px; border: 1px solid rgba(255,180,84,.34); border-radius: 8px; color: #ffd19a !important; background: rgba(255,180,84,.09); font-size: 12px !important; }
      .dmca-agent-settings, .dmca-case-row { padding: 11px; border: 1px solid rgba(255,255,255,.08); border-radius: 8px; background: rgba(255,255,255,.035); }
      .dmca-agent-settings summary, .dmca-case-row summary { cursor: pointer; color: #fff; font-weight: 700; }
      .dmca-agent-settings form { grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 12px; }
      .dmca-agent-settings label, .dmca-case-detail label { display: grid; gap: 6px; color: var(--dancr-color-text-primary); font-size: 12px; font-weight: 700; }
      .dmca-agent-settings input, .dmca-case-detail textarea { width: 100%; min-height: 40px; padding: 9px 10px; border: 1px solid rgba(255,255,255,.14); border-radius: 8px; color: #fff; background: rgba(255,255,255,.055); }
      .dmca-agent-settings button { justify-self: start; color: #090911; background: #f7f2ff; }
      .dmca-agent-check { grid-template-columns: 20px minmax(0, 1fr); align-items: center; }
      .dmca-agent-check input { width: 18px; min-height: 18px; }
      .dmca-admin-status { margin: 0; padding: 9px 11px; border: 1px solid rgba(140,234,255,.26); border-radius: 8px; color: #bff7ff !important; background: rgba(53,216,255,.08); font-size: 12px !important; }
      .dmca-case-row summary { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: center; }
      .dmca-case-row summary span { display: grid; gap: 3px; min-width: 0; }
      .dmca-case-row summary small { color: var(--dancr-color-text-muted); overflow-wrap: anywhere; }
      .dmca-case-row summary em { color: #94e5ff; font-size: 11px; font-style: normal; }
      .dmca-case-detail { margin-top: 12px; }
      .dmca-case-detail p { margin: 0; color: var(--dancr-color-text-muted); font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; }
      .dmca-case-detail a { color: #94e5ff; font-size: 12px; font-weight: 700; overflow-wrap: anywhere; }
      .dmca-case-detail > small { color: var(--dancr-color-text-muted); overflow-wrap: anywhere; }
      .dmca-case-detail textarea { min-height: 78px; resize: vertical; }
      .dmca-counter-summary { display: grid; gap: 5px; padding: 10px; border: 1px solid rgba(50,255,164,.28); border-radius: 8px; background: rgba(50,255,164,.07); }
      .dmca-case-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .dmca-case-actions button { min-height: 38px; padding: 8px 10px; }
      .support-admin-panel { grid-column: span 2; }
      .support-inbox-list, .support-inbox-thread, .support-inbox-messages { display: grid; gap: 14px; min-width: 0; }
      .support-inbox-toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-start; }
      .support-inbox-toolbar > div { min-width: 0; max-width: 100%; margin: 0; }
      .support-inbox-thread { padding: 16px; border-radius: 14px; border: 1px solid var(--dancr-color-border); background: rgba(255,255,255,.02); }
      .support-inbox-thread.is-escalated { border-color: rgba(255,180,84,.52); box-shadow: inset 3px 0 #ffb454; }
      .support-thread-heading { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px 12px; padding-bottom: 12px; border-bottom: 1px solid rgba(255,255,255,.08); }
      .support-thread-heading > div { flex: 1; min-width: 0; }
      .support-thread-heading h3 { margin: 0; color: var(--dancr-color-text-primary); font-size: 16px; font-weight: 600; overflow-wrap: anywhere; }
      .support-inbox-thread .support-thread-heading p { margin-top: 4px; color: var(--dancr-color-text-muted); font-size: 12px; }
      .support-thread-status { flex: 0 0 auto; padding: 4px 8px; border-radius: 999px; color: var(--dancr-color-text-muted); background: rgba(255,255,255,.05); font-size: 11px; font-weight: 600; }
      .support-thread-status.needs-reply { color: #fbbf24; background: rgba(251,191,36,.1); }
      .support-escalation { display: grid; gap: 5px; padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(255,180,84,.32); background: rgba(255,180,84,.09); }
      .support-escalation strong { color: #ffd19a; font-size: 12px; letter-spacing: .05em; }
      .support-escalation p { margin: 0; color: #ffe1bd; }
      .support-escalation.priority-urgent { border-color: rgba(255,91,116,.55); background: rgba(255,91,116,.12); }
      .support-escalation.priority-urgent strong { color: #ff9cac; }
      .support-inbox-message { display: grid; gap: 7px; justify-self: start; max-width: 92%; min-width: 0; padding: 10px 12px; border-radius: 12px 12px 12px 3px; background: rgba(255,255,255,.055); }
      .support-inbox-message.from-admin { justify-self: end; border-radius: 12px 12px 3px 12px; background: var(--dancr-color-control-secondary); }
      .support-message-meta { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 3px 14px; color: var(--dancr-color-text-muted); font-size: 11px; }
      .support-message-meta strong { font-size: 11px; font-weight: 600; overflow-wrap: anywhere; }
      .support-message-meta span { white-space: nowrap; }
      .support-inbox-thread p { color: var(--dancr-color-text-muted); font-size: 14px; line-height: 1.5; }
      .support-inbox-message p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
      .support-reply-composer { display: grid; gap: 8px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,.08); }
      .support-reply-label { display: grid; gap: 6px; color: var(--dancr-color-text-primary); font-size: 13px; font-weight: 600; }
      .support-inbox-thread textarea { width: 100%; min-height: 64px; resize: vertical; border-radius: 10px; border: 1px solid var(--dancr-color-border); background: rgba(255,255,255,.035); color: #fff; padding: 10px 12px; font: inherit; font-size: 14px; }
      .support-reply-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px 12px; }
      .support-reply-actions p { flex: 1; font-size: 12px; color: var(--dancr-color-text-muted); }
      .support-inbox-thread button { min-height: 44px; padding: 0 14px; }
      .ranking-manager { display: grid; gap: 12px; }
      .ranking-manager form { display: grid; gap: 10px; }
      .ranking-manager label { display: grid; gap: 7px; color: var(--dancr-color-text-primary); font-size: 13px; font-weight: 700; }
      .ranking-manager input { min-height: 42px; border-radius: 8px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff; padding: 10px 12px; font: inherit; }
      .ranking-manager button { color: #090911; background: #f7f2ff; padding: 0 12px; }
      .ranking-manager p { color: #94e5ff; font-size: 14px; }
      .ranking-list { display: grid; gap: 8px; }
      .ranking-row { display: flex; justify-content: space-between; gap: 10px; padding: 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.04); }
      .ranking-row span { color: #94e5ff; font-weight: 700; }
      .image-moderation-manager, .image-moderation-list, .image-moderation-copy { display: grid; gap: 10px; }
      .image-moderation-filters { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: center; }
      .image-moderation-row { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 10px; padding: 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.04); }
      .image-moderation-row img, .moderation-thumb-empty { width: 112px; aspect-ratio: 1; border-radius: 8px; background: #050507; object-fit: cover; border: 1px solid rgba(255,255,255,.08); }
      .moderation-thumb-empty { display: grid; place-items: center; color: var(--dancr-color-text-muted); font-size: 12px; font-weight: 700; }
      .image-moderation-copy strong { color: #fff; overflow-wrap: anywhere; }
      .image-moderation-copy span, .image-moderation-copy small { color: var(--dancr-color-text-muted); font-size: 12px; overflow-wrap: anywhere; }
      .image-moderation-copy details { border-radius: 8px; border: 1px solid rgba(255,255,255,.08); padding: 8px; background: rgba(5,5,8,.52); }
      .image-moderation-copy summary { cursor: pointer; color: #94e5ff; font-size: 12px; font-weight: 700; }
      .image-moderation-copy pre { max-height: 180px; overflow: auto; color: var(--dancr-color-text-primary); white-space: pre-wrap; font-size: 11px; }
      .image-moderation-copy textarea { width: 100%; min-height: 64px; resize: vertical; border-radius: 8px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff; padding: 8px 10px; font: inherit; }
      .image-moderation-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .deal-activity-manager, .deal-activity-list { display: grid; gap: 10px; }
      .deal-filters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; align-items: end; }
      .deal-filters label { display: grid; gap: 7px; color: var(--dancr-color-text-primary); font-size: 13px; font-weight: 700; }
      .deal-activity-row { display: grid; gap: 4px; padding: 12px; border-radius: 8px; border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.04); }
      .deal-activity-row span { color: var(--dancr-color-text-muted); font-size: 13px; }
      .deal-activity-row em { color: #94e5ff; font-size: 13px; font-style: normal; font-weight: 700; }
      .deal-activity-row button { justify-self: start; min-height: 34px; padding: 0 12px; }
      .deal-settlement-ledger { display: grid; gap: 5px; margin-top: 6px; padding: 10px; border: 1px solid rgba(148,163,184,.18); border-radius: 8px; background: rgba(5,5,7,.54); }
      .deal-settlement-ledger > strong { color: #f8fafc; font-size: 13px; }
      .deal-settlement-action { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: center; }
      .deal-settlement-action input { min-height: 38px; border: 1px solid rgba(148,229,255,.22); border-radius: 8px; color: #fff; background: rgba(148,229,255,.06); padding: 0 10px; font: inherit; }
      .admin-grid:empty { display: none; }
      .admin-workspace-nav { position: sticky; z-index: 30; top: 8px; max-width: 1120px; margin: 0 auto 18px; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; padding: 6px; border: 1px solid rgba(255,255,255,.12); border-radius: 12px; background: rgba(8,8,12,.9); backdrop-filter: blur(18px); box-shadow: 0 16px 50px rgba(0,0,0,.38); }
      .admin-workspace-nav button { position: relative; min-height: 46px; padding: 8px 12px; color: var(--dancr-color-text-muted); background: transparent; border: 1px solid transparent; }
      .admin-workspace-nav button.active { color: #fff; border-color: rgba(148,229,255,.28); background: linear-gradient(var(--dancr-color-brand-primary), var(--dancr-color-brand-primary)); box-shadow: none; }
      .admin-workspace-nav button span { position: absolute; top: 3px; right: 5px; display: grid; place-items: center; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 999px; color: #071016; background: #94e5ff; font-size: 10px; font-weight: 700; }
      .operations-center, .workspace-lead { max-width: 1120px; margin: 0 auto 18px; display: grid; gap: 14px; }
      .admin-workspace-heading { width: 100%; max-width: 1120px; display: grid; gap: 7px; margin: 0 auto 14px; padding: 8px 2px 2px; }
      .admin-workspace-heading h2 { font-size: clamp(28px, 5vw, 40px); }
      .admin-workspace-heading p { color: var(--dancr-color-text-muted); font-size: 15px; }
      .admin-workspace-loading { width: 100%; max-width: 1120px; display: grid; gap: 14px; margin: 0 auto 18px; }
      .admin-workspace-loading header, .admin-workspace-loading > div { display: grid; gap: 10px; padding: 18px; border: 1px solid rgba(255,255,255,.1); border-radius: 16px; background: #0b0b10; }
      .admin-workspace-loading > div { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .admin-workspace-loading span:not(.dashboard-sr-only) { display: block; min-height: 62px; border-radius: 10px; background: linear-gradient(100deg, rgba(255,255,255,.045) 20%, rgba(20, 20, 27, 0.12) 45%, rgba(255,255,255,.045) 70%); background-size: 240% 100%; animation: adminDashboardLoadingPulse 1.25s ease-in-out infinite; }
      .admin-workspace-loading header span { min-height: 15px; width: 58%; }
      .admin-workspace-loading header span.wide { min-height: 28px; width: 34%; }
      .admin-club-deal-form { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 10px; padding: 12px; border: 1px solid var(--dancr-color-border); border-radius: 10px; background: rgba(20, 20, 27, 0.045); }
      .admin-deal-request-inbox { display: grid; gap: 8px; padding: 12px; border: 1px solid rgba(34,211,238,.24); border-radius: 10px; background: rgba(34,211,238,.035); }
      .admin-deal-request-inbox > div { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
      .admin-deal-request-inbox h3 { margin: 0; }
      .admin-deal-request-inbox > div > span { padding: 5px 8px; border: 1px solid rgba(34,211,238,.35); border-radius: 999px; color: #67e8f9; font-size: 10px; font-weight: 700; }
      .admin-deal-request-inbox article { display: grid; grid-template-columns: minmax(0,1fr) auto auto auto; align-items: center; gap: 8px; padding: 10px; border: 1px solid rgba(255,255,255,.1); border-radius: 8px; background: #111118; }
      .admin-deal-request-inbox article > div { display: grid; gap: 3px; }
      .admin-deal-request-inbox article small { color: #94a3b8; line-height: 1.35; }
      .admin-deal-request-inbox article > span { color: #67e8f9; font-size: 10px; font-weight: 700; }
      .admin-deal-request-inbox article > button { min-height: 38px; padding: 0 10px; }
      .admin-club-deal-request-link { margin: 0; padding: 9px; border-left: 3px solid #22d3ee; color: #cbd5e1; background: rgba(34,211,238,.06); font-size: 11px; }
      .admin-club-deal-form label { display: grid; gap: 6px; color: var(--dancr-color-text-primary); font-size: 12px; font-weight: 700; }
      .admin-club-deal-form .wide { grid-column: 1 / -1; }
      .admin-club-deal-form input, .admin-club-deal-form select, .admin-club-deal-form textarea { width: 100%; min-height: 42px; box-sizing: border-box; padding: 9px 10px; border: 1px solid rgba(255,255,255,.14); border-radius: 8px; color: #fff; background: #15151c; font: inherit; }
      .admin-club-deal-form textarea { resize: vertical; }
      .admin-club-deal-form textarea[readonly] { color: #cbd5e1; background: #111118; }
      .admin-club-deal-publish-state > span { min-height: 42px; display: flex; align-items: center; gap: 9px; padding: 0 11px; border: 1px solid rgba(255,255,255,.14); border-radius: 8px; background: #15151c; }
      .admin-club-deal-publish-state input { width: 18px; min-height: 18px; height: 18px; accent-color: #10b981; }
      .admin-club-deal-agreement { display: grid; gap: 4px; padding: 12px; border: 1px solid rgba(16,185,129,.28); border-radius: 9px; background: rgba(16,185,129,.055); }
      .admin-club-deal-agreement span, .admin-club-deal-agreement small { color: #94a3b8; }
      .admin-club-deal-actions { display: flex; flex-wrap: wrap; gap: 8px; }
      .admin-club-deal-actions > button { min-height: 42px; }
      .admin-club-deal-list { display: grid; grid-template-columns: repeat(auto-fit,minmax(220px,1fr)); gap: 8px; }
      .admin-club-deal-item { display: grid; gap: 8px; padding: 12px; border: 1px solid rgba(255,255,255,.12); border-radius: 9px; color: #f8fafc; background: #111118; }
      .admin-club-deal-item.selected { border-color: var(--dancr-color-brand-primary); box-shadow: none; }
      .admin-club-deal-edit { display: grid; gap: 7px; padding: 0; border: 0; color: inherit; background: transparent; text-align: left; cursor: pointer; }
      .admin-club-deal-edit span { display: flex; justify-content: space-between; gap: 8px; }
      .admin-club-deal-edit small { color: #6ee7b7; }
      .admin-club-deal-edit em { color: #94a3b8; font-size: 11px; font-style: normal; }
      .admin-club-deal-item > .danger-action { min-height: 44px; }
      .operations-status-line, .workspace-lead > header { display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; padding: 8px 2px 2px; }
      .workspace-lead > header { display: grid; justify-content: stretch; }
      .operations-status-line > div, .workspace-lead > header { gap: 7px; }
      .operations-status-line h2, .workspace-lead h2 { font-size: clamp(24px, 5vw, 38px); }
      .health-pill { flex: 0 0 auto; padding: 8px 11px; border-radius: 999px; font-size: 12px; font-weight: 700; }
      .health-pill.healthy { color: var(--dancr-color-success); border: 1px solid var(--dancr-color-success-medium); background: var(--dancr-color-success-soft); }
      .health-pill.warning { color: #ffd19a; border: 1px solid rgba(255,180,84,.34); background: rgba(255,180,84,.1); }
      .attention-grid { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 8px; }
      .attention-grid button { min-height: 102px; display: grid; align-content: center; justify-items: start; gap: 2px; padding: 12px; text-align: left; color: #fff; border: 1px solid rgba(255,255,255,.1); background: rgba(16,16,23,.88); }
      .attention-grid button:hover, .attention-grid button:focus-visible { border-color: rgba(148,229,255,.44); background: rgba(21,23,31,.96); }
      .attention-grid span { color: var(--dancr-color-text-muted); font-size: 11px; font-weight: 700; }
      .attention-grid strong { font-size: 27px; line-height: 1; }
      .attention-grid small { color: var(--dancr-color-text-muted); font-size: 10px; text-transform: uppercase; letter-spacing: .08em; }
      .operations-layout { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
      .operations-metric-grid { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px !important; }
      .operations-list { display: grid; gap: 7px; }
      .operations-list > div { min-height: 50px; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 9px 10px; border: 1px solid rgba(255,255,255,.07); border-radius: 8px; background: rgba(255,255,255,.035); }
      .operations-list span { display: grid; gap: 2px; }
      .operations-list strong { color: #fff; font-size: 13px; overflow-wrap: anywhere; }
      .operations-list small { color: var(--dancr-color-text-muted); font-size: 11px; overflow-wrap: anywhere; }
      .operations-list em { color: #94e5ff; font-size: 10px; font-style: normal; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; }
      .exception-block { display: grid; gap: 8px; padding: 10px; border: 1px solid rgba(255,180,84,.28); border-radius: 8px; background: rgba(255,180,84,.06); }
      .exception-block > strong { color: #ffd19a; font-size: 12px; text-transform: uppercase; letter-spacing: .05em; }
      .quick-links { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px !important; }
      .quick-links button, .panel-link-button { min-height: 40px; padding: 8px 11px; color: var(--dancr-color-text-primary); border: 1px solid rgba(148,229,255,.24); background: rgba(148,229,255,.07); }
      .data-freshness { justify-self: end; color: var(--dancr-color-text-muted); font-size: 11px; }
      .health-row { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 10px; }
      .health-row > div { display: grid; gap: 3px; }
      .health-row strong { color: #fff; }
      .health-row small { color: var(--dancr-color-text-muted); }
      .health-dot { width: 12px; height: 12px; border-radius: 999px; }
      .health-dot.healthy { background: var(--dancr-color-success); box-shadow: 0 0 16px var(--dancr-color-success-medium); }
      .health-dot.warning { background: #ffb454; box-shadow: 0 0 16px rgba(255,180,84,.5); }
      .health-warning { display: grid; gap: 2px; padding: 9px 10px; border-radius: 8px; border: 1px solid rgba(255,180,84,.25); background: rgba(255,180,84,.06); }
      .health-warning strong { color: #ffd19a; font-size: 12px; }
      .health-warning span { color: #f0d1aa; font-size: 11px; overflow-wrap: anywhere; }
      .activity-timeline { display: grid; gap: 0; padding: 6px 14px 14px; border: 1px solid var(--dancr-color-border); border-radius: 10px; background: rgba(12,12,18,.86); }
      .activity-timeline article { position: relative; display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 10px; padding: 14px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
      .activity-timeline article:last-child { border-bottom: 0; }
      .timeline-marker { width: 10px; height: 10px; margin-top: 4px; border-radius: 999px; background: #94e5ff; box-shadow: 0 0 15px rgba(148,229,255,.4); }
      .activity-timeline article > div { display: grid; gap: 3px; }
      .activity-timeline strong { color: #fff; }
      .activity-timeline span, .activity-timeline small { color: var(--dancr-color-text-muted); font-size: 12px; }
      .activity-timeline p { color: var(--dancr-color-text-primary); font-size: 13px; }
      .admin-search { display: grid; gap: 7px; color: var(--dancr-color-text-primary); font-size: 12px; font-weight: 700; }
      .account-table { display: grid; padding: 0 14px; border: 1px solid var(--dancr-color-border); border-radius: 10px; background: rgba(12,12,18,.86); }
      .account-table [role="row"] { min-height: 68px; display: grid; grid-template-columns: 2fr .7fr .7fr 1fr; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
      .account-table [role="row"]:last-child { border-bottom: 0; }
      .account-table [role="cell"] { color: var(--dancr-color-text-primary); font-size: 12px; overflow-wrap: anywhere; }
      .account-table [role="cell"]:first-child { display: grid; gap: 3px; }
      .account-table strong { color: #fff; }
      .account-table small { color: var(--dancr-color-text-muted); }
      .account-state { justify-self: start; padding: 5px 8px; border-radius: 999px; border: 1px solid rgba(255,255,255,.1); }
      .account-state.active { color: var(--dancr-color-success) !important; border-color: var(--dancr-color-success-medium); background: var(--dancr-color-success-soft); }
      .account-state.disabled { color: #ffd19a !important; border-color: rgba(255,180,84,.3); background: rgba(255,180,84,.08); }
      @media (max-width: 1020px) { .admin-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 680px) {
        .admin-grid, .venue-page-editor, .venue-page-media-admin, .deal-filters, .submission-grid, .submission-media-grid, .image-moderation-row, .image-moderation-filters, .dmca-agent-settings form, .dmca-case-actions { grid-template-columns: 1fr; }
        .support-admin-panel { grid-column: auto; }
        .top-nav, .admin-warning { align-items: flex-start; flex-direction: column; margin-bottom: 28px; }
        .nav-links { justify-content: flex-start; }
        .approval-summary { display: grid; grid-template-columns: 1fr; }
        .approval-actions, .report-row .report-actions, .content-review-actions, .venue-access-actions, .reported-profile-context dl { display: grid; grid-template-columns: 1fr; }
        .approval-row button, .report-row button, .report-row .report-profile-link, .venue-manager button, .venue-request-actions button, .venue-request-issued button, .deal-activity-row button { width: 100%; }
        .venue-request-details dl > div { grid-template-columns: 1fr; gap: 2px; }
        .venue-request-actions { grid-template-columns: 1fr; }
        .deal-settlement-action { grid-template-columns: 1fr; }
        .admin-club-deal-form, .admin-deal-request-inbox article { grid-template-columns: 1fr; }
        .admin-club-deal-form .wide { grid-column: 1; }
        .admin-shell { padding-left: 8px; padding-right: 8px; overflow-x: hidden; }
        .admin-head, .admin-grid, .admin-panel, .approval-row, .submission-detail, .submission-section, .submission-review-card, .submitted-social-review, .submitted-social-review-list, .submitted-social-icons { width: 100%; max-width: 100%; min-width: 0; overflow-x: hidden; }
        .admin-panel, .approval-row, .submission-detail { padding: 10px; }
        .submission-review-card { padding: 8px; }
        .submitted-social-review { grid-template-columns: 32px minmax(0, 1fr); gap: 7px; align-items: start; padding: 7px; }
        .submitted-social-review small, .submitted-social-review textarea, .submitted-social-review .content-review-actions, .submitted-social-review .review-feedback { grid-column: 1 / -1; }
        .submitted-social-icon { width: 32px; height: 32px; min-width: 32px; flex-basis: 32px; }
        .submitted-social-icon svg { width: 17px; height: 17px; min-width: 17px; flex-basis: 17px; }
        .image-moderation-row img, .moderation-thumb-empty { width: 100%; max-height: 260px; object-fit: contain; }
        .submission-review-card textarea, .submitted-social-review textarea, .content-review-actions button { width: 100%; max-width: 100%; }
        .submission-thumb img { max-height: 260px; object-fit: contain; }
        h1, h2, h3, p, small, span, strong { overflow-wrap: anywhere; }
        .admin-head { gap: 10px; margin-bottom: 18px; }
        .admin-workspace-nav { top: 4px; grid-template-columns: repeat(3, minmax(0, 1fr)); overflow: visible; }
        .admin-workspace-nav button { min-height: 43px; padding: 7px 8px; font-size: 11px; scroll-snap-align: start; }
        .operations-status-line { align-items: flex-start; flex-direction: column; }
        .attention-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .attention-grid button { min-height: 82px; }
        .operations-layout, .operations-metric-grid, .quick-links { grid-template-columns: 1fr; }
        .operations-list > div { grid-template-columns: 1fr; }
        .operations-list em { justify-self: start; }
        .account-table { padding: 0 10px; }
        .account-table [role="row"] { grid-template-columns: 1fr auto; gap: 7px; }
        .account-table [role="cell"]:first-child, .account-table [role="cell"]:last-child { grid-column: 1 / -1; }
        .dancer-roster-summary { grid-template-columns: 1fr; }
        .dancer-roster-filters { grid-template-columns: 1fr; padding: 10px; }
        .dancer-roster-search { grid-column: 1; }
        .dancer-directory-row { grid-template-columns: 1fr; gap: 10px; }
        .dancer-roster-data { padding-left: 62px; }
        .dancer-directory-actions button { width: 100%; }
        .dancer-roster-pagination { justify-content: space-between; }
        .admin-dancer-tabs { top: -16px; }
        .admin-profile-lifecycle-actions { display: grid; grid-template-columns: 1fr; }
        .admin-profile-lifecycle-actions > button, .admin-profile-lifecycle-actions details { width: 100%; }
      }

      /* Keep the routed admin workspace visually and behaviorally aligned with the
         production customer and venue dashboards. */
      .admin-shell.dashboard-shell-admin {
        --mydancr-dashboard-gap: 18px;
        --mydancr-dashboard-panel: #0b0b10;
        --mydancr-dashboard-panel-raised: #111118;
        --mydancr-dashboard-border: rgba(255,255,255,.11);
        --mydancr-dashboard-radius: 16px;
        --mydancr-dashboard-muted: rgba(218,214,230,.72);
        min-height: 100vh;
        padding: max(18px, calc(env(safe-area-inset-top) + 12px)) clamp(12px, 4vw, 56px) 56px;
        scroll-padding-top: max(18px, calc(env(safe-area-inset-top) + 12px));
        color-scheme: dark;
        background: var(--dancr-color-background);
        -webkit-text-size-adjust: 100%;
        text-size-adjust: 100%;
      }
      .dashboard-head, .admin-grid, .admin-warning, .sign-in, .admin-workspace-nav, .operations-center, .workspace-lead, .admin-workspace-heading { width: 100%; max-width: 1120px; margin-left: auto; margin-right: auto; }
      .dashboard-head { min-height: 0; box-sizing: border-box; display: grid; gap: 18px; margin-bottom: var(--mydancr-dashboard-gap); padding: 24px 26px; border: 1px solid var(--mydancr-dashboard-border); border-radius: 24px; background: #07070a; box-shadow: 0 20px 48px rgba(0,0,0,.34); }
      .dashboard-head-row { display: grid; grid-template-columns: minmax(0, 1fr) 42px; align-items: start; gap: 18px; }
      .dashboard-head-copy { min-width: 0; display: grid; gap: 8px; align-content: center; overflow: visible; }
      .dashboard-head h1 { max-width: 100%; overflow: visible; color: var(--dancr-color-text-primary); font-family: var(--font-display); font-size: clamp(32px, 5vw, 48px); font-weight: 700; line-height: 1; letter-spacing: -.025em; text-overflow: clip; white-space: normal; }
      .dashboard-head p { color: var(--mydancr-dashboard-muted); font-size: clamp(15px, 2.2vw, 17px); line-height: 1.45; }
      .dashboard-head .eyebrow { color: #94e5ff; }
      .dashboard-close { flex: 0 0 42px; width: 42px; height: 42px; display: grid; place-items: center; border: 1px solid var(--dancr-color-border); border-radius: 50%; color: var(--dancr-color-text-primary); background: rgba(24,24,30,.82); box-shadow: inset 0 1px 0 rgba(255,255,255,.055), 0 10px 24px rgba(0,0,0,.3); text-decoration: none; transition: border-color .16s ease, background .16s ease, transform .16s ease; }
      .dashboard-close svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; }
      .dashboard-close:hover { border-color: rgba(126,234,255,.42); background: rgba(20, 20, 27, 0.92); }
      .dashboard-close:active { transform: scale(.96); }
      .dashboard-close:focus-visible { outline: 2px solid #7eeaff; outline-offset: 3px; }
      .admin-dashboard-session { min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 16px; border-top: 1px solid var(--mydancr-dashboard-border); }
      .admin-dashboard-session > span { display: inline-flex; align-items: center; gap: 8px; color: var(--mydancr-dashboard-muted); font-size: 12px; font-weight: 700; }
      .admin-dashboard-session i { flex: 0 0 9px; width: 9px; height: 9px; border-radius: 50%; background: var(--dancr-color-success); box-shadow: 0 0 13px var(--dancr-color-success-medium); }
      .admin-dashboard-session .admin-logout { min-height: 38px; padding: 0 14px; box-shadow: none; }
      .dashboard-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
      .admin-dashboard-loading { width: 100%; max-width: 1120px; display: grid; gap: var(--mydancr-dashboard-gap); margin: 0 auto; }
      .admin-dashboard-loading-command, .admin-dashboard-loading-actions, .admin-dashboard-loading-metrics { border: 1px solid var(--mydancr-dashboard-border); border-radius: var(--mydancr-dashboard-radius); background: var(--mydancr-dashboard-panel); }
      .admin-dashboard-loading-command { min-height: 226px; display: grid; grid-template-columns: 112px minmax(0,1fr); align-items: start; gap: 18px; padding: 22px; }
      .admin-dashboard-loading-pill, .admin-dashboard-loading-copy span, .admin-dashboard-loading-actions span, .admin-dashboard-loading-metrics span { display: block; background: linear-gradient(100deg, rgba(255,255,255,.055) 20%, rgba(20, 20, 27, 0.13) 45%, rgba(255,255,255,.055) 70%); background-size: 240% 100%; animation: adminDashboardLoadingPulse 1.25s ease-in-out infinite; }
      .admin-dashboard-loading-pill { width: 86px; height: 42px; border-radius: 999px; }
      .admin-dashboard-loading-copy { display: grid; gap: 13px; padding-top: 3px; }
      .admin-dashboard-loading-copy span { height: 18px; border-radius: 7px; }
      .admin-dashboard-loading-copy span:first-child { width: min(78%, 330px); height: 28px; }
      .admin-dashboard-loading-copy span:last-child { width: min(62%, 260px); }
      .admin-dashboard-loading-actions { min-height: 86px; display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 10px; padding: 12px; }
      .admin-dashboard-loading-actions span { border-radius: 12px; }
      .admin-dashboard-loading-metrics { min-height: 74px; display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 1px; overflow: hidden; }
      .admin-dashboard-loading-metrics span { border-radius: 0; }
      @keyframes adminDashboardLoadingPulse { 0% { background-position: 100% 0; } 100% { background-position: -100% 0; } }
      .admin-workspace-nav { top: max(8px, env(safe-area-inset-top)); grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 4px; margin-bottom: var(--mydancr-dashboard-gap); padding: 5px; border-color: rgba(255,255,255,.1); border-radius: 16px; background: rgba(7,7,11,.92); box-shadow: 0 16px 38px rgba(0,0,0,.4); backdrop-filter: blur(16px); }
      .admin-workspace-nav button { min-width: 0; min-height: 42px; padding: 0 8px; border: 0; border-radius: 11px; color: var(--dancr-color-text-primary); font-size: 13px; text-align: center; }
      .admin-workspace-nav button:hover { color: #fff; background: rgba(126,234,255,.08); }
      .admin-workspace-nav button:focus-visible { outline: 2px solid #7eeaff; outline-offset: 2px; }
      .admin-workspace-nav button.active { color: #fff; border: 0; background: linear-gradient(var(--dancr-color-brand-primary), var(--dancr-color-brand-primary)); box-shadow: none; }
      .admin-workspace-nav button span { top: 2px; right: 3px; }
      .admin-grid { grid-template-columns: 1fr; gap: var(--mydancr-dashboard-gap); }
      .admin-panel { border-color: var(--mydancr-dashboard-border); border-radius: var(--mydancr-dashboard-radius); background: var(--mydancr-dashboard-panel); box-shadow: none; }
      .support-admin-panel { grid-column: auto; }
      .admin-warning { margin-bottom: var(--mydancr-dashboard-gap); border-radius: 14px; }
      .sign-in { max-width: 520px; display: grid; gap: 14px; padding: 18px; border-color: var(--mydancr-dashboard-border); border-radius: var(--mydancr-dashboard-radius); background: var(--mydancr-dashboard-panel); box-shadow: 0 28px 80px rgba(0,0,0,.38); }
      .sign-in .segmented { width: 100%; gap: 6px; padding: 5px; border-radius: 16px; background: rgba(255,255,255,.045); }
      .sign-in .segmented button { min-height: 46px; border-radius: 12px; }
      .sign-in .segmented button.active { background: linear-gradient(var(--dancr-color-brand-primary), var(--dancr-color-brand-primary)); box-shadow: none; }
      .sign-in input { min-height: 48px; border-radius: 12px; background: var(--dancr-color-control-secondary); font-size: 16px; }
      .sign-in .forgot-password { width: 100%; min-height: 44px; justify-self: stretch; border: 1px solid rgba(248,250,252,.12); border-radius: 12px; color: rgba(255,255,255,.88); background: rgba(24,24,29,.94); }
      .sign-in > button[type="submit"] { width: 100%; min-height: 48px; border: 1px solid var(--dancr-color-brand-primary); border-radius: 12px; color: #fff; background: linear-gradient(var(--dancr-color-brand-primary), var(--dancr-color-brand-primary)); box-shadow: none; }
      .sign-in > button[type="submit"]:hover, .sign-in > button[type="submit"]:focus-visible { border-color: var(--dancr-color-brand-primary); outline: 2px solid var(--dancr-color-brand-primary); outline-offset: 2px; }

      @media (prefers-reduced-motion: reduce) {
        .admin-dashboard-loading-pill, .admin-dashboard-loading-copy span, .admin-dashboard-loading-actions span, .admin-dashboard-loading-metrics span, .admin-workspace-loading span:not(.dashboard-sr-only) { animation: none; }
        .dashboard-close { transition: none; }
      }
      @media (max-width: 680px) {
        .admin-shell.dashboard-shell-admin { padding-left: 12px; padding-right: 12px; padding-bottom: max(132px, calc(env(safe-area-inset-bottom) + 104px)); }
        .admin-dashboard-head { padding: 18px; border-radius: 20px; }
        .dashboard-head-row { gap: 10px; }
        .dashboard-head h1 { font-size: clamp(30px, 9vw, 38px); }
        .admin-dashboard-session { align-items: flex-start; flex-direction: column; }
        .admin-dashboard-session .admin-logout { width: 100%; }
        .admin-dashboard-loading-command { min-height: 206px; grid-template-columns: 1fr; }
        .admin-dashboard-loading-actions { grid-template-columns: 1fr; }
        .admin-dashboard-loading-metrics { grid-template-columns: 1fr; min-height: 174px; }
        .admin-dashboard-loading-metrics span { border-top: 1px solid var(--mydancr-dashboard-border); }
        .admin-dashboard-loading-metrics span:first-child { border-top: 0; }
        .admin-workspace-nav { top: max(4px, env(safe-area-inset-top)); grid-template-columns: repeat(3, minmax(0, 1fr)); overflow: visible; }
        .admin-workspace-nav button { min-height: 44px; padding: 0 6px; font-size: 12px; }
        .admin-workspace-loading > div { grid-template-columns: 1fr; }
        .admin-panel, .approval-row, .submission-detail { padding: 12px; }
        .sign-in { gap: 13px; padding: 16px; }
      }
    `}</style>
  );
}
