"use client";
import { formatEventTime } from "@/src/lib/dancr/display-time";
import profileActionFeedback from "@/public/profile-action-feedback";
import { dashboardBadge, dashboardIconPaths, switchDashboardTab } from "../components/dashboard-ui";
import { confirmDashboardAction } from "../components/dashboard-dialog";
import { useNotificationEmailArrival } from "../dashboard/useNotificationEmailArrival";
import RefreshButton from "../components/RefreshButton";

import "../components/dashboard-surfaces.css";
import "../components/dashboard-header.css";
import "./vip-appearance.css";

import { DashboardCloseButton } from "../components/DashboardCloseButton";
import DashboardHelp from "../components/DashboardHelp";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { readSession, requestDashboardJson, type DashboardSessionAccount } from "@/app/dashboard/dashboard-session";
import { emptyVipDraft, isVipFollowing, isVipRequestable, reconcileVipDraft, VIP_DESTINATIONS, vipDestination, vipProfileSlug, vipRequestDraft, type VipDraft } from "@/src/lib/dancr/vip-dashboard";
import { type VipDancer, type VipDashboardView, type VipRequest, type VipRequestFilter, type VipState, type VipVenue } from "@/src/lib/dancr/vip-types";
import { addVipDraftDancer, readVipWorkspace, saveVipWorkspace, setVipDraftDancer, vipDraftFingerprint, VIP_DRAFT_PREFIX } from "@/src/lib/dancr/vip-draft-storage";
import { rememberVipDashboard } from "@/src/lib/dancr/browser-session";
import VipRequests from "./VipRequests";
import { VipWorkingFollowing } from "./VipMyDancers";
import VipAccountPanel from "./VipAccountPanel";
import VipNotificationPreferences from "./VipNotificationPreferences";
import { NotificationPanel } from "@/app/dashboard/DashboardShared";
import EmailNotificationGuidance from "@/app/components/EmailNotificationGuidance";
import { useVipElementHeight } from "./useVipElementHeight";
import { ClubProfileDialog, type ProfileSelection } from "../internal/FullProfileDialog";
import type { PublicProfileActions, VipProfileIntent } from "../internal/InternalFullProfile";
import "./vip-premium.css";
import "./vip-working-alerts.css";

const VipPlan = dynamic(() => import("./VipPlan"), { loading: () => <VipLoading label="Opening your visit planner…" /> });
const requestFilters: Array<{ id: VipRequestFilter; label: string }> = [
  { id: "all", label: "All requests" }, { id: "upcoming", label: "Upcoming visits" }, { id: "past", label: "Past visits" }, { id: "pending", label: "Pending" }, { id: "confirmed", label: "Confirmed" },
  { id: "declined", label: "Declined" }, { id: "cancelled", label: "Cancelled" },
];

function requestedProfileMember(state: VipState, requestId: string, dancerId: string) {
  const nextVisit = state.summary?.nextVisit;
  const visit = nextVisit?.id === requestId ? nextVisit : state.requests.find(item => item.id === requestId);
  if (visit?.venue_id === state.selectedVenueId) return visit.dancers.find(member => member.id === dancerId && member.photoUrl !== null);
}

function vipProfileOrigin(sourceCard?: HTMLElement) {
  // Capture viewport coordinates at tap time. A roster refresh or scroll
  // can move the portrait before the shared viewer starts its expansion.
  const portrait = sourceCard?.querySelector?.(".vip-avatar, .vip-library-photo, img")?.getBoundingClientRect?.();
  const sourceRect = portrait?.width && portrait.height ? portrait : sourceCard?.getBoundingClientRect?.();
  return sourceRect?.width && sourceRect.height ? { sourceRect } : { sourceCard };
}

export default function VipDashboard({ account, onSignOut, signingOut, accountError = "", initialVenueId = "" }: {
  account: DashboardSessionAccount; onSignOut: () => Promise<void>; signingOut: boolean; accountError?: string; initialVenueId?: string;
}) {
  const [view, setView] = useState<VipDashboardView>("overview");
  const [venueId, setVenueId] = useState(initialVenueId);
  const [venues, setVenues] = useState<VipVenue[]>([]);
  const [unread, setUnread] = useState(0);
  const [filter, setFilter] = useState<VipRequestFilter>("all");
  const [page, setPage] = useState(0);
  const [linkedRequest, setLinkedRequest] = useState("");
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState<{ key: string; data: VipState; confirmed?: string[] } | null>(null);
  const seenRequests = useRef(new Map<string, VipRequest["status"]>());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [status, setStatus] = useState<{ tone: "success" | "info"; message: string; sent?: boolean } | null>(null);
  const confirmation = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, VipDraft>>({});
  const [editing, setEditing] = useState<{ accountId: string; request: VipRequest; draft: VipDraft } | null>(null);
  const [followPending, setFollowPending] = useState<string[]>([]);
  const [optimisticFollows, setOptimisticFollows] = useState<Record<string, boolean>>({});
  const [profileSelection, setProfileSelection] = useState<(ProfileSelection & { slug?: string; requestId?: string; accountId: string; venueId: string; actions?: PublicProfileActions }) | null>(null);
  const [profileRequestError, setProfileRequestError] = useState("");
  const [profileIntent, setProfileIntent] = useState<VipProfileIntent | null>(null);
  const followRequests = useRef(new Map<string, AbortController>());
  const confirmedFollows = useRef({ revision: 0, values: new Map<string, { revision: number; following: boolean }>() });
  const dashboardSurface = useRef<HTMLElement | null>(null);
  const navigation = useRef<HTMLElement | null>(null);
  useVipElementHeight(navigation, dashboardSurface, "--vip-nav-height");
  const [draftsLoaded, setDraftsLoaded] = useState(false);
  const lastVenue = useRef("");
  const mounted = useRef(false);
  const locked = useRef(false);
  const submitAbort = useRef<AbortController | null>(null);
  const pendingRequests = useRef<Record<string, { id: string; fingerprint: string }>>({});
  const latestDrafts = useRef(drafts);
  latestDrafts.current = drafts;
  const requestScope = `${account.id}|${venueId}|${view}|${view === "requests" ? `${filter}|${page}|${linkedRequest}` : ""}`;
  const requestKey = `${requestScope}|${revision}`;
  const data = response?.key === requestScope ? { ...response.data, dancers: response.data.dancers.map(dancer => {
    const following = optimisticFollows[`${account.id}:${dancer.id}`];
    return following === undefined ? dancer : { ...dancer, following };
  }) } : null;
  const venue = venues.find(item => item.id === (linkedRequest ? data?.selectedVenueId || lastVenue.current : venueId || lastVenue.current));
  const activeEdit = editing && editing.accountId === account.id && editing.request.venue_id === venue?.id ? editing : null;
  const draft = activeEdit?.draft || (venue ? drafts[venue.id] || emptyVipDraft() : emptyVipDraft());
  const hasDraft = draft.selected.length > 0 || !!draft.date || !!draft.time;
  const selectedProfile = profileSelection && profileSelection.accountId === account.id && profileSelection.venueId === venue?.id ? profileSelection : null;
  const profileDancer = data?.dancers.find(dancer => dancer.id === selectedProfile?.id);
  const profilePreview = selectedProfile?.requestId && data
    ? requestedProfileMember(data, selectedProfile.requestId, selectedProfile.id)?.preview : profileDancer;
  const profileQueued = !!selectedProfile && draft.selected.includes(selectedProfile.id);
  const draftSnapshot = useRef({ drafts, editing });
  const selectionNames = useRef(new Map<string, string>());
  useEffect(() => {
    draftSnapshot.current = { drafts, editing };
    for (const dancer of response?.data.dancers || []) selectionNames.current.set(dancer.id, dancer.stage_name);
  }, [drafts, editing, response]);
  const profileUnavailable = !profileQueued && !isVipRequestable(profileDancer);
  const disabled = busy || signingOut;
  // Request edits the local visit draft. A background read keeps the current
  // roster usable until the response reconciles availability and selections.
  const profileRequestDisabled = disabled || !draftsLoaded || profileUnavailable;
  useNotificationEmailArrival(data && !loading && !error ? account.id : undefined);
  const viewRef = useRef(view);
  viewRef.current = view;
  const lastFetched = useRef(0);
  const refreshing = useRef(loading);
  const silentRefresh = useRef(false);
  const lastReadError = useRef("");
  useEffect(() => {
    if (!status) return;
    confirmation.current?.scrollIntoView({ block: "start", behavior: "auto" });
    confirmation.current?.focus({ preventScroll: true });
  }, [status]);
  useEffect(() => { setEditing(previous => view !== "plan" || previous?.request.venue_id !== venue?.id || previous?.accountId !== account.id ? null : previous); }, [view, venue?.id, account.id]);
  useEffect(() => { setSubmitError(""); }, [requestScope, activeEdit?.request.id]);
  useEffect(() => { setProfileSelection(null); setProfileIntent(null); setProfileRequestError(""); return () => profileActionFeedback.clearNotices(); }, [account.id, venue?.id, view]);

  useEffect(() => {
    try {
      const restored = readVipWorkspace(window.localStorage, String(account.id || ""));
      setDrafts(restored.drafts); pendingRequests.current = restored.retries;
    } catch { /* Storage may be unavailable. Planning still works in memory. */ }
    setDraftsLoaded(true);
    const syncDrafts = (event: StorageEvent) => {
      if (event.key !== VIP_DRAFT_PREFIX + account.id || readSession()?.account?.id !== account.id) return;
      try {
        window.localStorage.getItem(VIP_DRAFT_PREFIX + account.id);
        const restored = readVipWorkspace(window.localStorage, String(account.id || ""));
        pendingRequests.current = restored.retries;
        // A profile can add a dancer in another tab. Avoid echoing identical
        // writes back and forth between open dashboards.
        if (JSON.stringify(latestDrafts.current) !== JSON.stringify(restored.drafts)) {
          latestDrafts.current = restored.drafts;
          setDrafts(restored.drafts);
        }
      } catch { /* Keep the current queue if storage becomes unavailable. */ }
    };
    window.addEventListener("storage", syncDrafts);
    return () => window.removeEventListener("storage", syncDrafts);
  }, [account.id]);
  useEffect(() => {
    if (draftsLoaded && readSession()?.account?.id === account.id) {
      try { saveVipWorkspace(window.localStorage, String(account.id || ""), { drafts, retries: pendingRequests.current }); } catch { /* Optional storage. */ }
    }
  }, [drafts, draftsLoaded, account.id]);

  function persistDrafts(next: Record<string, VipDraft>) {
    try { saveVipWorkspace(window.localStorage, String(account.id || ""), { drafts: next, retries: pendingRequests.current }); } catch { /* Optional storage. */ }
  }

  useEffect(() => {
    mounted.current = true;
    const sync = () => {
      if (locked.current) { window.history.replaceState(null, "", `#vip-${viewRef.current}`); return; }
      const requestId = new URLSearchParams(window.location.search).get("requestId") || "";
      const destination = requestId && !window.location.hash ? "requests" : vipDestination(window.location.hash);
      setLinkedRequest(destination === "requests" ? requestId : "");
      setView(destination);
    };
    sync(); window.addEventListener("hashchange", sync);
    const follows = followRequests.current;
    return () => { mounted.current = false; submitAbort.current?.abort(); follows.forEach(controller => controller.abort()); window.removeEventListener("hashchange", sync); };
  }, []);
  useEffect(() => {
    const update = (returning = false) => {
      if (document.visibilityState !== "visible" || refreshing.current || locked.current || signingOut
        || followRequests.current.size || readSession()?.account?.id !== account.id || (!returning && Date.now() - lastFetched.current < 15000)) return;
      refreshing.current = true;
      silentRefresh.current = true;
      setRevision(value => value + 1);
    };
    // Returning to the app must pick up Follow/Unfollow changes from other tabs.
    const returned = () => update(true);
    window.addEventListener("focus", returned); document.addEventListener("visibilitychange", returned);
    const timer = window.setInterval(() => { if (["overview", "plan", "requests"].includes(viewRef.current)) update(); }, 60000);
    return () => { window.removeEventListener("focus", returned); document.removeEventListener("visibilitychange", returned); window.clearInterval(timer); };
  }, [account.id, signingOut]);
  useEffect(() => {
    const controller = new AbortController();
    const expectedAccount = account.id;
    const followRevision = confirmedFollows.current.revision;
    const query = new URLSearchParams({ view: view === "plan" ? "dancers" : view, venueId: venueId || lastVenue.current });
    if (view === "requests") { query.set("status", filter); query.set("page", String(page)); }
    if (view === "requests" && linkedRequest) query.set("requestId", linkedRequest);
    refreshing.current = true;
    const background = silentRefresh.current;
    if (!background) { setLoading(true); setError(""); }
    silentRefresh.current = false;
    requestDashboardJson(`/api/vip?${query}`, { expectedRole: "customer", cache: "no-store", timeoutMs: 20000, signal: controller.signal })
      .then((result: VipState) => {
        if (controller.signal.aborted || !mounted.current || readSession()?.account?.id !== expectedAccount) return;
        if (background && locked.current) return;
        const previousError = lastReadError.current;
        if (previousError) setError(previous => previous === previousError ? "" : previous);
        lastReadError.current = "";
        rememberVipDashboard(expectedAccount, result.venues.some(member => member.id === result.selectedVenueId) ? result.selectedVenueId : "");
        lastVenue.current = result.selectedVenueId;
        setVenues(result.venues);
        setProfileSelection(previous => {
          if (!previous) return null;
          const available = previous.requestId ? requestedProfileMember(result, previous.requestId, previous.id)
            : result.dancers.some(dancer => dancer.id === previous.id);
          return available ? previous : null;
        });
        if (view === "plan" && result.selectedVenueId) {
          const { drafts: current, editing: edit } = draftSnapshot.current;
          const previous = edit?.request.venue_id === result.selectedVenueId ? edit.draft : current[result.selectedVenueId];
          const removed = previous?.selected.filter(id => !result.dancers.some(dancer => dancer.id === id && isVipRequestable(dancer)));
          if (removed?.length) {
            const names = removed.map(id => selectionNames.current.get(id) || edit?.request.dancers.find(person => person.id === id)?.stageName || "Unavailable dancer");
            setStatus({ tone: "info", message: "Removed from your visit because availability changed · " + names.join(", ") + ". Review your selection before sending." });
          }
          setDrafts(previous => ({ ...previous, [result.selectedVenueId]: reconcileVipDraft(previous[result.selectedVenueId] || emptyVipDraft(), result.dancers) }));
          setEditing(previous => previous?.request.venue_id === result.selectedVenueId ? { ...previous, draft: reconcileVipDraft(previous.draft, result.dancers) } : previous);
        }
        lastFetched.current = Date.now();
        // A request can move between the pending list and the next-visit card.
        // Keep its last visible status across filters and silent refreshes.
        const visibleRequests = view === "requests" ? result.requests
          : view === "overview" && result.summary?.nextVisit ? [result.summary.nextVisit] : [];
        const confirmed = visibleRequests.filter(request => {
          const key = `${expectedAccount}:${request.id}`;
          const previous = seenRequests.current.get(key);
          seenRequests.current.set(key, request.status);
          return request.status === "confirmed" && (previous === "pending"
            || (!previous && (request.id === linkedRequest || Date.parse(request.starts_at) > Date.now())));
        }).map(request => request.id);
        // A read started before a follow was saved must not undo that newer save.
        setResponse({ key: requestScope, confirmed, data: { ...result, dancers: result.dancers.map(dancer => {
          const confirmed = confirmedFollows.current.values.get(`${expectedAccount}:${dancer.id}`);
          return confirmed && confirmed.revision > followRevision ? { ...dancer, following: confirmed.following } : dancer;
        }) } });
      })
      .catch(failure => {
        if (controller.signal.aborted || !mounted.current || readSession()?.account?.id !== expectedAccount) return;
        if (failure?.status === 401 || failure?.status === 403) { rememberVipDashboard(expectedAccount, ""); setResponse(null); setVenues([]); }
        lastReadError.current = message(failure);
        setError(lastReadError.current);
      })
      .finally(() => { if (!controller.signal.aborted && mounted.current) { refreshing.current = false; setLoading(false); } });
    return () => controller.abort();
  }, [account.id, requestKey, requestScope, venueId, view, filter, page, linkedRequest]);

  function navigate(next: VipDashboardView, nextVenueId = venue?.id) {
    if (locked.current || signingOut) return;
    const destination = next === "dancers" ? "plan" : next;
    setView(destination);
    if (linkedRequest) {
      setLinkedRequest("");
      const url = new URL(window.location.href);
      url.searchParams.delete("requestId");
      if (nextVenueId) {
        url.searchParams.set("venueId", nextVenueId);
        setVenueId(nextVenueId);
      }
      url.hash = `vip-${destination}`;
      window.history.replaceState(null, "", url);
    } else {
      window.history.replaceState(null, "", `#vip-${destination}`);
    }
  }
  function refresh() { if (!locked.current) setRevision(value => value + 1); }
  function switchClub(id: string) {
    if (linkedRequest) navigate("requests", id);
    setVenueId(id);
    setPage(0);
    setStatus(null);
  }
  function updateDraft(next: VipDraft) {
    if (!venue || locked.current || signingOut || readSession()?.account?.id !== account.id || next.selected.length > 10) return;
    setSubmitError("");
    if (activeEdit) { setEditing({ ...activeEdit, draft: next }); return; }
    setDrafts(previous => ({ ...previous, [venue.id]: next }));
  }
  function editRequest(request: VipRequest) {
    if (!venue || locked.current || signingOut || request.status !== "pending" || request.venue_id !== venue.id) return;
    setEditing({ accountId: String(account.id), request, draft: vipRequestDraft(request, venue.timezone) });
    setStatus(null); setError(""); navigate("plan");
  }
  function cancelEditing() {
    if (locked.current || signingOut) return;
    setEditing(null); navigate("requests");
  }
  async function repeatRequest(request: VipRequest) {
    if (!venue || locked.current || signingOut) return;
    const additions = request.dancers.filter(person => !draft.selected.includes(person.id));
    const room = Math.max(0, 10 - draft.selected.length);
    const included = additions.slice(0, room);
    const omitted = additions.slice(room);
    if (draft.selected.length) {
      const confirmed = await confirmDashboardAction([
        "Keep your draft and review these dancers? Only available dancers can be requested.",
        included.length ? "Add " + included.map(person => person.stageName).join(", ") : "No new dancers will be added.",
        omitted.length ? "Over the 10-person limit · " + omitted.map(person => person.stageName).join(", ") : "",
      ].filter(Boolean).join("\n"), "Review dancers");
      if (!confirmed || !mounted.current || locked.current || readSession()?.account?.id !== account.id
        || lastVenue.current !== venue.id || latestDrafts.current[venue.id] !== drafts[venue.id]) return;
    }
    for (const person of request.dancers) selectionNames.current.set(person.id, person.stageName);
    const next = { ...draft, selected: [...draft.selected, ...included.map(person => person.id)] };
    setDrafts(previous => ({ ...previous, [venue.id]: next }));
    setStatus({ tone: "info", message: "Review your previous selection. Only dancers working now at this club can be requested again." });
    navigate("plan");
  }
  function requestDancer(dancer: VipDancer) {
    if (!venue || locked.current || signingOut || loading || !isVipRequestable(dancer) || readSession()?.account?.id !== account.id) return;
    const current = drafts[venue.id] || emptyVipDraft();
    let next: VipDraft;
    try { next = addVipDraftDancer(current, dancer.id); }
    catch (failure) { setError(message(failure)); return; }
    setDrafts(previous => ({ ...previous, [venue.id]: next }));
    setEditing(null); setError("");
    setStatus({ tone: "info", message: `${dancer.stage_name} is in your visit draft. Choose a date and time, then send your request.` });
    navigate("plan");
  }
  function prepareProfile(dancer: VipDancer) {
    const current = data?.dancers.find(item => item.id === dancer.id);
    if (!venue || disabled || readSession()?.account?.id !== account.id || !current) return;
    setProfileIntent(previous => previous?.id === current.id && previous.venueId === venue.id ? previous
      : { id: current.id, venueId: venue.id, ...(current.previewPhotoIds && { previewPhotoIds: current.previewPhotoIds }) });
  }
  function prepareRequestedDancer(request: VipRequest, memberId: string) {
    if (disabled || !venue || !data || request.venue_id !== venue.id || readSession()?.account?.id !== account.id) return;
    const member = requestedProfileMember(data, request.id, memberId);
    if (!member) return;
    const previewPhotoIds = member.preview?.previewPhotoIds;
    setProfileIntent(previous => previous?.id === memberId && previous.venueId === venue.id ? previous
      : { id: memberId, venueId: venue.id, ...(previewPhotoIds && { previewPhotoIds }) });
  }
  function openProfile(dancer: VipDancer, photoUrl?: string, sourceCard?: HTMLElement) {
    const current = data?.dancers.find(item => item.id === dancer.id);
    const slug = current && vipProfileSlug(current);
    if (!venue || !current || !slug || disabled || readSession()?.account?.id !== account.id) return false;
    const origin = vipProfileOrigin(sourceCard);
    prepareProfile(current);
    setProfileRequestError("");
    setProfileSelection({ ...origin, id: current.id, slug, stageName: current.stage_name, photoUrl: photoUrl || (current.photoUrl?.startsWith("/api/internal/") ? "" : current.photoUrl) || "",
      accountId: String(account.id), venueId: venue.id,
      actions: { following: isVipFollowing(current), notificationsEnabled: current.workingAlertsEnabled === true, goingShiftIds: [] } });
    return true;
  }
  function openRequestedDancer(request: VipRequest, dancer: VipRequest["dancers"][number], photoUrl?: string, sourceCard?: HTMLElement) {
    if (disabled || !venue || !data || request.venue_id !== venue.id || readSession()?.account?.id !== account.id) return;
    const member = requestedProfileMember(data, request.id, dancer.id);
    if (!member) return;
    const origin = vipProfileOrigin(sourceCard);
    prepareRequestedDancer(request, member.id);
    setProfileRequestError("");
    setProfileSelection({ ...origin, id: member.id, stageName: member.stageName, photoUrl, requestId: request.id, accountId: String(account.id), venueId: venue.id });
  }
  function toggleProfileRequest() {
    if (!selectedProfile || selectedProfile.requestId || view === "requests" || !venue || profileRequestDisabled
      || locked.current
      || readSession()?.account?.id !== selectedProfile.accountId) return;
    try {
      const current = activeEdit?.draft || latestDrafts.current[venue.id] || emptyVipDraft();
      const next = setVipDraftDancer(current, selectedProfile.id, !profileQueued);
      if (activeEdit) setEditing({ ...activeEdit, draft: next });
      else {
        if (next !== current) delete pendingRequests.current[venue.id];
        const updated = { ...latestDrafts.current, [venue.id]: next };
        latestDrafts.current = updated;
        persistDrafts(updated); setDrafts(updated);
      }
      setProfileRequestError("");
      // Keep the profile, dashboard tab, filters and scroll position intact.
      // The shared viewer's back arrow closes it whenever the guest is ready.
    } catch (failure) { setProfileRequestError(message(failure)); }
  }
  function closeProfile(reason?: "pending") {
    setProfileSelection(null); setProfileIntent(null); setProfileRequestError("");
    if (reason !== "pending" && readSession()?.account?.id === account.id) refresh();
  }
  async function withdrawRequest(request: VipRequest) {
    if (!venue || locked.current || signingOut) return false;
    locked.current = true; setBusy(true); setError(""); setStatus(null);
    const controller = new AbortController(); submitAbort.current = controller;
    const expectedAccount = account.id;
    try {
      await requestDashboardJson("/api/vip", { expectedRole: "customer", method: "DELETE", headers: { "content-type": "application/json" },
        body: JSON.stringify({ venueId: venue.id, requestId: request.id }), timeoutMs: 30000, signal: controller.signal });
      if (!mounted.current || controller.signal.aborted || readSession()?.account?.id !== expectedAccount) return false;
      setResponse(previous => previous ? { ...previous, data: { ...previous.data,
        requests: previous.data.requests.map(item => item.id === request.id ? { ...item, status: "cancelled" } : item) } } : previous);
      setStatus({ tone: "success", message: "Request withdrawn. Your club has been notified." }); setRevision(value => value + 1);
      return true;
    } catch (failure) {
      if (mounted.current && !controller.signal.aborted && readSession()?.account?.id === expectedAccount) setError(message(failure));
      return false;
    } finally { locked.current = false; submitAbort.current = null; if (mounted.current) setBusy(false); }
  }
  async function toggleFollow(dancer: VipDancer, anchor?: HTMLButtonElement, restore = false) {
    if (disabled || followRequests.current.has(dancer.id) || readSession()?.account?.id !== account.id) return;
    const controller = new AbortController(), expectedAccount = account.id;
    const followKey = `${expectedAccount}:${dancer.id}`, saving = restore || !isVipFollowing(dancer);
    followRequests.current.set(dancer.id, controller);
    setFollowPending(previous => [...previous, dancer.id]); setError("");
    profileActionFeedback.dismiss(followKey);
    setOptimisticFollows(previous => ({ ...previous, [followKey]: saving }));
    try {
      const result = await requestDashboardJson("/api/customer/follows", {
          expectedRole: "customer", method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ dancerId: dancer.id, following: saving, ...(restore ? { notificationsEnabled: dancer.workingAlertsEnabled === true } : {}) }), timeoutMs: 20000, signal: controller.signal });
      if (!mounted.current || controller.signal.aborted || readSession()?.account?.id !== expectedAccount) return;
      if (result.following !== saving) throw new Error("Could not confirm follow status.");
      confirmedFollows.current.values.set(followKey, { revision: ++confirmedFollows.current.revision, following: result.following === true });
      const revision = confirmedFollows.current.revision;
      profileActionFeedback.show(anchor, `${result.following === true ? "Following" : "Unfollowed"} ${dancer.stage_name}`, true, {
        key: followKey,
        undo: !saving && result.following === false && dancer.profileHref ? () => {
          if (confirmedFollows.current.values.get(followKey)?.revision !== revision || !mounted.current) return;
          return toggleFollow(dancer, anchor, true);
        } : undefined,
      });
      setResponse(previous => previous ? { ...previous, data: { ...previous.data,
        dancers: previous.data.dancers.map(item => item.id === dancer.id ? { ...item, following: result.following === true } : item) } } : previous);
    } catch (failure) {
      if (mounted.current && !controller.signal.aborted && readSession()?.account?.id === expectedAccount) {
        setError(message(failure));
        profileActionFeedback.toast(`Couldn’t ${saving ? "follow" : "unfollow"} ${dancer.stage_name}. Try again.`, { tone: "error", key: followKey });
      }
    } finally {
      followRequests.current.delete(dancer.id);
      if (mounted.current) {
        setFollowPending(previous => previous.filter(id => id !== dancer.id));
        setOptimisticFollows(previous => { const next = { ...previous }; delete next[followKey]; return next; });
      }
    }
  }
  async function submit() {
    if (!venue || locked.current || loading || signingOut || readSession()?.account?.id !== account.id) return;
    const currentDraft = reconcileVipDraft(draft, data?.dancers || []);
    if (!currentDraft.selected.length || currentDraft.selected.length !== draft.selected.length) {
      updateDraft(currentDraft);
      setSubmitError("Only dancers working now at this club can be requested. Review your selection.");
      return;
    }
    locked.current = true; setBusy(true); setError(""); setSubmitError(""); setStatus(null);
    const controller = new AbortController(); submitAbort.current = controller;
    const expectedAccount = account.id;
    try {
      const input = { venueId: venue.id, localStart: `${draft.date}T${draft.time}`, dancerIds: [...draft.selected].sort() };
      if (activeEdit) {
        const result = await requestDashboardJson("/api/vip", { expectedRole: "customer", method: "PUT", headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...input, requestId: activeEdit.request.id, expectedUpdatedAt: activeEdit.request.updated_at || activeEdit.request.created_at }), timeoutMs: 30000, signal: controller.signal });
        if (!mounted.current || controller.signal.aborted || readSession()?.account?.id !== expectedAccount) return;
        setEditing(null);
        setStatus(result.changed === false
          ? { tone: "info", message: "Your request is already up to date." }
          : { tone: "success", message: `Request updated. ${venue.name} has been notified.` });
        setFilter("pending"); setPage(0); setView("requests"); setRevision(value => value + 1);
        window.history.replaceState(null, "", "#vip-requests");
        return;
      }
      const fingerprint = vipDraftFingerprint(venue.id, draft);
      if (pendingRequests.current[venue.id]?.fingerprint !== fingerprint) pendingRequests.current[venue.id] = { fingerprint, id: crypto.randomUUID() };
      persistDrafts(drafts);
      await requestDashboardJson("/api/vip", { expectedRole: "customer", method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...input, requestId: pendingRequests.current[venue.id].id }), timeoutMs: 30000, signal: controller.signal });
      if (!mounted.current || controller.signal.aborted || readSession()?.account?.id !== expectedAccount) return;
      delete pendingRequests.current[venue.id];
      // Only clear dancers that were sent; another profile tab may have added
      // someone to the queue while this request was in flight.
      const current = latestDrafts.current[venue.id] || emptyVipDraft();
      const selected = current.selected.filter(id => !input.dancerIds.includes(id));
      const next = { ...latestDrafts.current, [venue.id]: selected.length ? { ...current, selected } : emptyVipDraft() };
      persistDrafts(next);
      setDrafts(next);
      setStatus({ tone: "success", sent: true, message: `Request sent to ${venue.name}. Awaiting club confirmation.` });
      setFilter("pending"); setPage(0); setView("requests"); setRevision(value => value + 1);
      window.history.replaceState(null, "", "#vip-requests");
    } catch (failure) { if (mounted.current && !controller.signal.aborted && readSession()?.account?.id === expectedAccount) setSubmitError(message(failure)); }
    finally { locked.current = false; submitAbort.current = null; if (mounted.current) setBusy(false); }
  }

  return <main ref={dashboardSurface} className="vip-shell vip-dashboard-shell" id="vip-dashboard" data-global-navigation-swipe="ignore"><div className="vip-container">
    {/* Keep the VIP artwork and Following icon in their original colors. */}
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
      <defs>
        <filter id="vip-champagne" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values="0 0 0 0 .847059  0 0 0 0 .729412  0 0 0 0 .478431  0 0 0 1 0" />
        </filter>
        <filter id="vip-following-ink" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values="0 0 0 0 .133333  0 0 0 0 .772549  0 0 0 0 .368627  0 0 0 1 0" />
        </filter>
      </defs>
    </svg>
    <header className="dashboard-identity-header" data-account-kind="vip">
      <div className="dashboard-identity-back-row" style={{ flexWrap: "wrap", gap: 12 }}>
        <DashboardCloseButton />
        <DashboardHelp key={account.id} role="vip" context={view === "account" ? "vip-account" : !data ? "support-only" : !venue ? "vip-access" : view === "dancers" ? "vip-plan" : `vip-${view}`} accountId={account.id} />
      </div>
      <div className="dashboard-identity-row">
        <div className="dashboard-identity-avatar"><span className="vip-identity-mark" aria-hidden="true"><VipIcon kind="overview" /></span></div>
        <div className="dashboard-identity-copy">
          <span className="dashboard-identity-label">VIP · Private access</span><h1>VIP Lounge</h1>
          {venues.length > 1 ? <label className="vip-venue-select"><span className="vip-sr-only">Choose your VIP club</span><select value={venue?.id || ""} disabled={disabled || loading} onChange={event => switchClub(event.target.value)}>{venues.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label> : <p className="dashboard-identity-subtitle">{venue?.name || (loading ? "Loading your access…" : "Private invitations")}</p>}
          {venues.length > 0 && <span className="vip-venue-count">{venues.length} private {venues.length === 1 ? "club" : "clubs"}</span>}
        </div>
        {!error && <RefreshButton label="Refresh VIP dashboard" busy={loading} className="vip-refresh" disabled={disabled} onClick={refresh} />}
      </div>
    </header>
    <EmailNotificationGuidance accountId={String(account.id || "")} accountRole="vip" />
    <nav ref={navigation} className="vip-dashboard-nav" aria-label="VIP dashboard">
      {VIP_DESTINATIONS.map(item => <button type="button" key={item.id} aria-current={view === item.id ? "page" : undefined} aria-controls={`vip-panel-${item.id}`} disabled={disabled} onClick={() => { switchDashboardTab(navigation.current, view, item.id, `vip-panel-${item.id}`); navigate(item.id); }}>
        <VipIcon kind={item.id === "plan" ? "dancers" : item.id} /><span>{item.label}</span>
        {item.id === "plan" && draft.selected.length > 0 && <span className="dashboard-nav-count" aria-label={`${draft.selected.length} selected for an unsubmitted visit`}>
          <span>{dashboardBadge(draft.selected.length)}</span>
        </span>}
      </button>)}
    </nav>
    {status && <div ref={confirmation} id="vip-confirmation" className="vip-feedback vip-confirmation" data-tone={status.tone} data-request-sent={status.sent} role="status" tabIndex={-1} aria-atomic="true">
      <span className="vip-confirmation-message">
        {status.sent ? <VipIcon kind="clock" /> : status.tone === "success" && <svg className="vip-confirmation-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m5 12 4.2 4.2L19 6.5" /></svg>}
        <span>{status.message}</span>
      </span>
      <button type="button" className="vip-dismiss" onClick={() => setStatus(null)} data-close-control="" aria-label="Dismiss confirmation"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
    </div>}
    {accountError && <p className="vip-feedback vip-error dashboard-error" role="alert">{accountError}</p>}
    {error && <div className="vip-feedback vip-error dashboard-error" role="alert"><p>{error}</p><button type="button" className="dashboard-retry" disabled={disabled || loading} onClick={refresh}>Try again</button></div>}
    {loading && data && <p className="vip-updating" role="status">Updating your lounge…</p>}
    {VIP_DESTINATIONS.map(item => <section key={item.id} id={`vip-panel-${item.id}`} className="vip-destination" tabIndex={-1} aria-label={item.label} hidden={view !== item.id}>
      {view === item.id && (view === "account" ? <div className="vip-account-grid">
        <section className="vip-panel">
          <div className="vip-section-heading"><VipIcon kind="account" /><h2>Account details</h2></div>
          <dl className="vip-account-details">
            <div><dt>Current club</dt><dd>{venue?.name || "—"}</dd></div>
            <div><dt>VIP name at this club</dt><dd>{venue?.guestName || "—"}</dd></div>
          </dl>
          <VipNotificationPreferences key={account.id} accountId={account.id} />
        </section>
        <VipAccountPanel account={account} onAccountChange={() => refresh()} onSignOut={onSignOut} signingOut={signingOut} disabled={disabled} />
        <section className="vip-panel vip-clubs">
          <h2>Your VIP clubs</h2>
          {venues.length > 1 && <p>Switch clubs to view that club’s dancers and visit requests.</p>}
          {loading && !venues.length ? <p className="dashboard-loading" role="status">Loading clubs…</p> : <ul className="vip-memberships">
            {venues.map(member => <li key={member.id}>
              <div><strong>{member.name}</strong><small>{member.timezone.replaceAll("_", " ")}</small></div>
              {member.id === venue?.id
                ? <span className="vip-badge" aria-current="true">Current club</span>
                : <button type="button" data-dancr-action="secondary" disabled={disabled || loading} onClick={() => switchClub(member.id)} aria-label={`Switch to ${member.name}`}>Switch club</button>}
            </li>)}
          </ul>}
          {!loading && !venues.length && <p>Open a private invitation from your club to get started.</p>}
        </section>
      </div> : !data ? loading ? <VipLoading label={view === "plan" ? "Loading your club’s dancers…" : view === "requests" ? "Loading your requests…" : "Opening your lounge…"} /> : linkedRequest ? <button data-dancr-action="tertiary" type="button" onClick={() => navigate("requests")}>View all requests</button> : <p className="vip-empty">This section couldn’t be loaded.</p>
      : !venue ? <section className="vip-panel vip-empty-access"><VipIcon kind="overview" /><h2>Your invitation opens the door.</h2><p>Ask your club for a private VIP link. Open it to activate your access and start planning a visit.</p></section>
      : view === "overview" ? <>
        <div className="vip-welcome"><h2>Welcome, {venue.guestName}.</h2>{unread > 0 && <button type="button" onClick={() => document.getElementById("vip-updates")?.focus()}>{unread} unread {unread === 1 ? "alert" : "alerts"} ↓</button>}</div>
        <div className="vip-overview-content"><div className="vip-overview-visit">
        <section className="vip-panel vip-next-visit"><div className="vip-section-heading"><VipIcon kind="requests" /><div><h2>Your next visit</h2><p>{venue.name}</p></div></div>
          {data.summary?.nextVisit ? <>
            <VipRequests requests={[data.summary.nextVisit]} confirmed={response?.confirmed} venueName={venue.name} featured busy={disabled} onPrepareDancer={prepareRequestedDancer} onOpenDancer={openRequestedDancer} />
            <button type="button" onClick={() => { setFilter("confirmed"); setPage(0); navigate("requests"); }}>View confirmed requests →</button>
          </> : data.summary?.pendingVisit && !hasDraft ? <div className="vip-next-empty"><div>
              <h3>Waiting for club review</h3><p>{venue.name}</p>
              <p><time dateTime={data.summary.pendingVisit.starts_at}>{formatEventTime(data.summary.pendingVisit.starts_at, data.summary.pendingVisit.timezone)}</time></p>
              <button type="button" className="vip-primary" onClick={() => { setFilter("pending"); setPage(0); navigate("requests"); }}>View pending requests</button>
              <button type="button" onClick={() => navigate("plan")}>Start another request</button>
            </div></div> : <div className="vip-next-empty">
            <span className="vip-calendar-mark" aria-hidden="true"><VipIcon kind="requests" /></span>
            <div>
              <h3>{hasDraft ? "Your request is in progress" : "Plan a visit"}</h3>
              <p>{hasDraft ? "Review your dancers and visit time before sending your request." : "Choose dancers and a time. Your visit will appear here once the club confirms."}</p>
              <button className="vip-primary" type="button" onClick={() => navigate("plan")}>{hasDraft ? "Continue request" : "Start a request"} <span aria-hidden="true">→</span></button>
            </div>
          </div>}
        </section>
        {data.summary?.nextVisit && hasDraft && <button type="button" className="vip-primary" onClick={() => navigate("plan")}>Continue unsent request <span aria-hidden="true">→</span></button>}
        <div className="vip-summary-grid">
          <button type="button" className="vip-summary-card" onClick={() => { setFilter("pending"); setPage(0); navigate("requests"); }}><VipIcon kind="clock" /><span><strong>{data.summary?.pending ?? "—"}</strong><small>Awaiting club review</small></span><span aria-hidden="true">→</span></button>
          <button type="button" className="vip-summary-card" onClick={() => { setFilter("upcoming"); setPage(0); navigate("requests"); }}><VipIcon kind="requests" /><span><strong>{data.summary?.upcoming ?? "—"}</strong><small>Upcoming visits</small></span><span aria-hidden="true">→</span></button>
        </div>
        </div>
        <VipWorkingFollowing dancers={data.dancers} onPrepareProfile={prepareProfile} onOpenProfile={openProfile} onRequest={requestDancer} onBrowse={() => navigate("dancers")} busy={disabled || loading} />
        </div>
        <div className="vip-updates"><NotificationPanel key={account.id} customerMode vipMode panelId="vip-updates" onCountChange={setUnread} refreshKey={revision} /></div>
      </> : view === "plan" ? <VipPlan
        key={`${venue.id}:${activeEdit?.request.id || "new"}`} editing={!!activeEdit}
        unavailableSelections={activeEdit?.request.dancers.some(selected => !data.dancers.some(dancer => dancer.id === selected.id && isVipRequestable(dancer)))}
        onCancelEdit={cancelEditing} venue={venue} dancers={data.dancers} draft={draft} onChange={updateDraft} onSubmit={submit} submitError={submitError}
        onFollow={toggleFollow} onOpenProfile={openProfile} onPrepareProfile={prepareProfile}
        onFeedback={message => profileActionFeedback.toast(message)} followPending={followPending}
        onRequests={() => { setFilter("all"); setPage(0); navigate("requests"); }}
        busy={disabled || loading} submitting={busy}
      />
      : <>
        <div className="vip-section-heading"><VipIcon kind="requests" /><div><h2>{linkedRequest ? "Your visit request" : "Your requests"}</h2><p>{linkedRequest ? venue.name : "View plans and club responses."}</p></div></div>
        {linkedRequest ? <button data-dancr-action="tertiary" type="button" onClick={() => navigate("requests")}>View all requests</button> : <div className="vip-request-toolbar">
          <label><span className="vip-sr-only">Request status</span><select value={filter} onChange={event => { setFilter(event.target.value as VipRequestFilter); setPage(0); }} disabled={disabled}>{requestFilters.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
          <span className="vip-request-count"><strong>{data.requestCount ?? data.requests.length}</strong> {(data.requestCount ?? data.requests.length) === 1 ? "request" : "requests"}</span>
        </div>}
        {data.requests.length ? <VipRequests requests={data.requests} confirmed={response?.confirmed} venueName={venue.name} onPrepareDancer={prepareRequestedDancer} onOpenDancer={openRequestedDancer} onEdit={editRequest} onRepeat={repeatRequest} onWithdraw={withdrawRequest} busy={disabled} /> : <section className="vip-panel vip-empty-access vip-requests-empty">
          <VipIcon kind="requests" />
          <div><h3>{filter === "upcoming" ? "No upcoming visits" : filter === "past" ? "No past visits" : filter === "all" ? "No requests yet" : `No ${filter} requests`}</h3><p>{filter === "all" ? "Choose dancers and a time for your visit." : "Try another status or view all requests."}</p></div>
          <button className={filter === "all" ? "vip-primary" : undefined} type="button" disabled={disabled} onClick={() => filter === "all" ? navigate("plan") : (setFilter("all"), setPage(0))}>{filter === "all" ? "Plan a visit" : "View all requests"}</button>
        </section>}
        {(page > 0 || data.hasMore) && <nav className="vip-pagination" aria-label="Request pages"><button type="button" disabled={disabled || page === 0} onClick={() => setPage(value => value - 1)}>← Newer</button><span>Page {page + 1}</span><button type="button" disabled={disabled || !data.hasMore} onClick={() => setPage(value => value + 1)}>Older →</button></nav>}
      </>)}
    </section>)}
    <footer className="vip-dashboard-footer"><span>MyDancr VIP</span><small>Private access. Plans confirmed by your club.</small></footer>
    <ClubProfileDialog key={`${account.id}:${venue?.id || ""}`} prewarm prefetchProfile={profileIntent || undefined} profile={null} profileId={selectedProfile?.id || ""} publicSlug={selectedProfile?.slug} vipVenueId={selectedProfile?.venueId}
      publicActions={selectedProfile?.actions} loadingIdentity={selectedProfile && {
        ...selectedProfile, city: profilePreview?.city, venueName: venue?.name, workingNow: profilePreview?.working_now,
        // Request rows may only have an avatar. Never stretch it into the hero.
        photoUrl: profilePreview?.profileImages?.portraitUrl ?? (selectedProfile.requestId ? "" : selectedProfile.photoUrl),
        vipAvatar: profilePreview?.profileImages?.avatar,
        vipSummary: profilePreview?.profileSummary,
      }}
      vipRequest={selectedProfile && !selectedProfile.requestId && view !== "requests" ? { added: profileQueued,
        disabled: profileRequestDisabled,
        message: profileRequestError || (profileUnavailable ? "Only dancers working now at this club can be requested." : "") } : undefined}
      onVipRequest={toggleProfileRequest} onClose={closeProfile}
      onError={() => { setProfileSelection(null); setProfileIntent(null); setError("That profile is unavailable right now. Please try again."); }} />
  </div></main>;
}

export function VipIcon({ kind }: { kind: string }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "dancers" ? <><circle cx="9" cy="7" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6m3 11v-3a6 6 0 0 0-2-4.5" /></> : kind === "overview" ? <><path d="m3 7 4 11h10l4-11-6 4-3-7-3 7-6-4ZM7 21h10" /></> : kind === "plan" ? <><rect x="4" y="5" width="16" height="16" rx="3" /><path d="M8 3v4m8-4v4M4 10h16m-8 3v5m-2.5-2.5h5" /></> : kind === "requests" ? <><rect x="4" y="5" width="16" height="16" rx="3" /><path d="M8 3v4m8-4v4M4 10h16m-11 5 2 2 4-4" /></> : kind === "account" ? <path d={dashboardIconPaths.account} /> : kind === "clock" ? <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></> : kind === "refresh" ? <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M6 7a7 7 0 0 1 12-2l2 3M4 16l2 3a7 7 0 0 0 12-2" /></> : <><path d="M4 21V7l8-4 8 4v14M2 21h20M9 21v-5h6v5M8 9h1m6 0h1m-8 3h1m6 0h1" /></>}
  </svg>;
}
function VipLoading({ label }: { label: string }) {
  return <div className="vip-loading" role="status" aria-live="polite"><p>{label}</p></div>;
}
function message(error: unknown) { return error instanceof Error ? error.message : "Unable to load this section. Please try again."; }
