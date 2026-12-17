"use client";

import { formatEventTime } from "@/src/lib/dancr/display-time";
import StableVideo from "../components/StableVideo";
import RefreshButton from "../components/RefreshButton";
import { InternalDashboardHelp } from "../components/DashboardHelp";

import { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { DEMO_TABLE_REQUEST_COUNT } from "@/src/lib/dancr/venue-dashboard-demo";
import type { VenueDancerAffiliation } from "@/src/lib/dancr/venue-roster";
import { notifyVenueOperationsChanged } from "@/src/lib/dancr/venue-operations";
import VenueAdminUtilities from "../dashboard/VenueAdminUtilities";
import VenueGridImage from "../dashboard/VenueGridImage";
import { InternalRequestPushSettings } from "./InternalRequestPushSettings";
import type { InternalProfile as Profile } from "./InternalFullProfile";
import { ClubProfileDialog, type ProfileSelection } from "./FullProfileDialog";
import "../dashboard/venue-dancer-grid.css";
import { dancerGridLoading, deferMediaLoad, gridPhotoSources, revealGridPhoto } from "@/src/lib/defer-media-load";
import { BROWSER_AUTH_SESSION_KEY, fetchSessionMedia, isCurrentBrowserSession, persistRefreshedBrowserAuthSession, readBrowserAuthSession } from "@/src/lib/dancr/browser-session";
import { ACCESS_TERMS_HREF, TABLE_REQUEST_NOTICE } from "@/src/lib/dancr/access-terms";
import { DEFAULT_GUEST_ACCENT, venueGuestTheme } from "@/src/lib/dancr/venue-guest-theme";
import { guestAccentMatrix, mountGuestDisplay } from "@/src/lib/dancr/venue-guest-display";
import TableRequestConsent from "./TableRequestConsent";

type Dancer = { id: string; stageName: string; workingUntil: string; avatarRevision: string; mainPhotoId: string | null; mainPhotoRevision: string; avatarPhotoFocalX?: number; avatarPhotoFocalY?: number; requestStatus?: "pending" | "acknowledged" | null; requestId?: string | null };
type ClubLink = { id: string; label: string };

function firstById<T extends { id: string }>(rows?: T[]) {
  const index = new Map<string, T>();
  for (const row of rows || []) if (!index.has(row.id)) index.set(row.id, row);
  return index;
}

type ClubRequest = { id: string; link_id: string; dancer_id: string; dancerName?: string; status: "pending" | "acknowledged"; created_at: string; attendance?: "arrived" | "no_show" | null; attendance_recorded_at?: string | null };
type TableRequestCard = ClubRequest & { sample?: true; tableLabel?: string };
type Snapshot = { accessExpiresAt?: number; serverNow?: number; preview?: boolean; venueName: string; venueCity?: string; venueSlug?: string; venueLogoUrl?: string | null; internalAccent?: string | null; dancers: Dancer[]; kind?: "table"; label?: string; role?: string; links?: ClubLink[]; requests?: ClubRequest[]; receipt?: { status: string } | null };
type DancerNotice = { message: string; error: boolean };

function TableRequestOutcomeDialog({ dancerName, tableLabel, sample, busy, error, onClose, onResolve }: {
  dancerName: string; tableLabel: string; sample?: boolean; busy: boolean; error: string;
  onClose: () => void; onResolve: (status: "completed" | "cancelled") => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previousFocus = document.activeElement;
    const modal = dialog.current;
    modal?.showModal();
    return () => {
      modal?.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
      else document.getElementById("table-requests")?.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={dialog} className="ir-consent-dialog ir-cancel-dialog" aria-labelledby="table-outcome-title" aria-describedby="table-outcome-request"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="ir-outcome-header"><h2 id="table-outcome-title">{sample ? "Sample table request" : "Table request"}</h2>
      <button type="button" data-close-control="" aria-label="Close table request" disabled={busy} onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg></button></header>
    <p id="table-outcome-request">{dancerName} · {tableLabel}</p>
    {error && <p role="alert">{error}</p>}
    <div className="ir-consent-actions">
      <button type="button" disabled={busy} onClick={() => onResolve("completed")}>Delivered</button>
      <button type="button" className="ir-secondary" disabled={busy} onClick={() => onResolve("cancelled")}>Canceled</button>
    </div>
  </dialog>;
}

const ROSTER_REFRESH_INTERVAL_MS = 30_000;

function hasActiveGuestRequest(snapshot: Snapshot | null) {
  if (!snapshot || snapshot.preview) return false;
  return snapshot.dancers.some(dancer => dancer.requestStatus)
    || Boolean(snapshot.receipt && !["completed", "cancelled", "expired"].includes(snapshot.receipt.status));
}
// Match the public grid's pinned profile; only reorder dancers in the current roster.
const STAR_PROFILE_ID = "70e50bad-b7be-45ad-bc7a-64f1cba6b5e2";
const REQUEST_SENT_NOTICE = "Request sent to club staff. Staff acknowledgement does not guarantee the dancer is available.";
const REQUEST_STATUS_LABELS: Record<string, string> = {
  pending: "Pending staff acknowledgment",
  acknowledged: "Request seen by staff",
  completed: "Request completed",
  cancelled: "Request cancelled",
  expired: "Request expired",
};
class RosterAccessError extends Error {}

async function rosterFetch(url: string, token: string | undefined, body?: Record<string, unknown>, signal?: AbortSignal) {
  const session = token ? null : readBrowserAuthSession();
  if (!token && (!session?.accessToken || session.account?.role !== "venue")) throw new RosterAccessError("Sign in with your MyDancr club account to open the internal roster.");
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (session?.accessToken) headers.authorization = `Bearer ${session.accessToken}`;
  if (session?.refreshToken) headers["x-dancr-refresh-token"] = session.refreshToken;
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  let rejectAborted: () => void = () => {};
  const deadline = new Promise<never>((_, reject) => {
    rejectAborted = () => reject(controller.signal.reason);
    controller.signal.addEventListener("abort", rejectAborted, { once: true });
  });
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });
  // Bound both the request and response body so a stalled connection cannot stop polling.
  const timer = setTimeout(() => controller.abort(new Error("The request timed out. Please try again.")), 15000);
  const request = async () => {
    if (controller.signal.aborted) throw controller.signal.reason;
    const response = await fetch(url, { method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined, headers, signal: controller.signal, cache: "no-store", credentials: "same-origin",
      priority: url.startsWith("/api/internal/profile/") ? "high" : "auto" });
    const data = await response.json().catch(() => null);
    if (controller.signal.aborted) throw controller.signal.reason;
    if (session && !isCurrentBrowserSession(session)) throw new RosterAccessError("Your account session changed. Refresh this page.");
    if (!response.ok || !data?.ok) {
      const Failure = [401, 403, 404, 410].includes(response.status) ? RosterAccessError : Error;
      throw new Failure(data?.error || "The club roster is temporarily unavailable. Please try again.");
    }
    if (session) persistRefreshedBrowserAuthSession(data.session, session);
    return data;
  };
  try {
    return await Promise.race([request(), deadline]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    controller.signal.removeEventListener("abort", rejectAborted);
  }
}

const VenueProfileContext = createContext<{
  open: (selection: ProfileSelection) => void;
  prepare: (dancerId: string) => void;
  cancelPreparation: () => void;
  syncTableRequests: (requests: ClubRequest[]) => void;
  syncRosterStatus: (dancerId: string, rosterStatus: Profile["rosterStatus"]) => void;
  syncPerformanceScore: (dancerId: string, score: NonNullable<Profile["performanceScore"]>) => void;
} | null>(null);

function syncTableRequest(context: Profile["tableRequest"], requests: ClubRequest[]) {
  if (!context || context.sample) return context;
  const request = requests.find(item => item.id === context.id);
  const state: NonNullable<Profile["tableRequest"]>["state"] = !request ? "closed" : request.status === "pending" ? "pending" : request.attendance === "arrived" ? "arrived" : "acknowledged";
  return context.state === state ? context : { ...context, state };
}

function selectedCardPhoto(button?: HTMLButtonElement) {
  const image = button?.querySelector("img");
  return image?.currentSrc || image?.src || "";
}

function ProtectedMedia({ id, kind, token, alt, className, revision, priority = false, lazy = false, grid = false }: { id: string; kind: "avatar" | "photo" | "video"; token?: string; alt: string; className?: string; revision?: string; priority?: boolean; lazy?: boolean; grid?: boolean }) {
  const mediaElement = useRef<HTMLSpanElement>(null);
  const initialLoad = useRef({ lazy, priority });
  initialLoad.current = { lazy, priority };
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setUrl("");
    setFailed(false);
    if (token) return; // Native images can stream and decode without waiting for a Blob.
    let objectUrl = "";
    const controller = new AbortController();
    const session = token ? null : readBrowserAuthSession();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopWaiting = deferMediaLoad(mediaElement.current, () => {
      if (!session?.accessToken) { setFailed(true); return; }
      timer = setTimeout(() => { setFailed(true); controller.abort(); }, 15000);
      void fetchSessionMedia(`/api/internal/${kind}/${id}${kind === "video" ? "" : "?width=320"}`, session, controller.signal, initialLoad.current.priority)
        .then(blob => {
          if (controller.signal.aborted) return;
          if (!blob) { setFailed(true); return; }
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        })
        .catch(() => { if (!controller.signal.aborted) setFailed(true); })
        .finally(() => clearTimeout(timer));
    }, { eager: !initialLoad.current.lazy || kind === "video" });
    return () => { stopWaiting(); clearTimeout(timer); controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [id, kind, token, revision]);
  const mediaUrl = token ? `/api/internal/${kind}/${id}?token=${encodeURIComponent(token)}&revision=${encodeURIComponent(revision || "")}${kind === "video" ? "" : "&width=320"}` : url;
  if (grid && kind !== "video") return <VenueGridImage src={mediaUrl} pending={!failed} pendingRef={mediaElement} lazy={!!token && lazy} priority={priority} />;
  return mediaUrl ? kind === "video" ? <StableVideo src={mediaUrl} controls playsInline preload="metadata" aria-label={alt} /> : <img key={`${mediaUrl}:${lazy}`} ref={revealGridPhoto} className={className} {...gridPhotoSources(mediaUrl, undefined, !!token && lazy)} alt={alt} decoding="async" loading={token && lazy ? "lazy" : "eager"} fetchPriority={priority ? "high" : "auto"} /> : <span ref={mediaElement} className={className} aria-label="Media loading">…</span>;
}

function VenueBrandLogo({ url, name, embed = false }: { url: string; name: string; embed?: boolean }) {
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  async function showFittedLogo(image: HTMLImageElement) {
    const browser = window as Window & { MydancrClubLogos?: { fit: (image: HTMLImageElement) => Promise<void> } };
    // A cached image can finish before the deferred logo script runs.
    if (!browser.MydancrClubLogos && document.readyState !== "complete") {
      await new Promise<void>(resolve => window.addEventListener("load", () => resolve(), { once: true }));
    }
    if (!image.isConnected) return;
    try {
      await browser.MydancrClubLogos?.fit(image);
    } catch {
      // Keep the original artwork visible when measurement is unavailable.
    }
    if (image.isConnected) setReady(true);
  }
  if (embed) return failed ? null : <img className="venue-embed-logo" src={url} alt={`${name} logo`} width={56} height={56}
    style={{ visibility: ready ? "visible" : "hidden" }} decoding="async" referrerPolicy="no-referrer"
    onLoad={event => void showFittedLogo(event.currentTarget)} onError={() => setFailed(true)} />;
  return <h1 className="ir-venue-identity">{failed ? name : <img className="ir-venue-logo" src={url} alt={name} width={208} height={76} decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />}</h1>;
}

function paintGuestRoster(root: HTMLDivElement | null) {
  if (!root) return;
  // The neutral background tiles lose half their brightness in forced dark mode.
  const surfaces = { ground: [0, 0, 0], panel: [24, 24, 24], control: [44, 44, 44] };
  const stop = mountGuestDisplay(root, (canvas, paint, dimmed) => {
    try {
      const samples = Object.entries(surfaces).map(([name, channels]) => {
        paint.fillStyle = `rgb(${channels.map(value => dimmed ? value * 2 : value).join(",")})`;
        paint.fillRect(0, 0, 1, 1);
        return [`--ir-paint-${name}`, canvas.toDataURL("image/png")] as const;
      });
      if (samples.some(([, image]) => !image.startsWith("data:image/png;base64,"))) return;
      for (const [key, image] of samples) root.style.setProperty(key, `url("${image}")`);
      root.setAttribute("data-guest-paint", "");
    } catch {
      // Keep the normal CSS surfaces when privacy settings block canvas export.
    }
  });
  if (!stop && !root.hasAttribute("data-guest-paint")) return;
  return () => {
    stop?.();
    root.removeAttribute("data-guest-paint");
    for (const name of Object.keys(surfaces)) root.style.removeProperty(`--ir-paint-${name}`);
  };
}

export function InternalRoster({ token, active = true, operationsOnly = false, sampleTableRequests = false, roster, fromClubDashboard = false, initialInternalAccent }: { token?: string; active?: boolean; operationsOnly?: boolean; sampleTableRequests?: boolean; roster?: ReactNode; fromClubDashboard?: boolean; initialInternalAccent?: string | null }) {
  const openVenueProfile = useContext(VenueProfileContext);
  const syncVenueTableRequests = openVenueProfile?.syncTableRequests;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [prompt, setPrompt] = useState<
    { action: "send"; dancerId: string; requestKey: string }
    | { action: "cancel"; dancerId: string; requestId: string; stageName: string }
    | null
  >(null);
  const [dancerNotices, setDancerNotices] = useState<Record<string, DancerNotice>>({});
  const noticeTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState("");
  const panelActive = useRef(active);
  const fastGuestPoll = useRef(false);
  const reschedule = useRef<() => void>(() => {});
  const refreshNow = useRef<(manual?: boolean) => void>(() => {});
  const [busy, setBusy] = useState(false);
  const [requestingDancers, setRequestingDancers] = useState<string[]>([]);
  const [confirmedDancers, setConfirmedDancers] = useState<string[]>([]);
  const confirmationTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [profile, setProfile] = useState<Profile | null>(null);
  const previewRequests = useRef(new Map<string, Pick<Dancer, "requestId" | "requestStatus">>());
  const [openingCard, setOpeningCard] = useState<ProfileSelection | null>(null);
  const openingProfileId = openingCard?.id || "";
  const selectedProfile = useRef("");
  const selectedTableRequest = useRef<Profile["tableRequest"]>(undefined);
  const requestKey = useRef("");
  const requestsInFlight = useRef(new Set<string>());
  const mutationInFlight = useRef(false);
  const requestKeys = useRef(new Map<string, string>());
  const refreshGeneration = useRef(0);
  const fullRefreshSequence = useRef(0);
  const alive = useRef(false);
  const openedOperation = useRef("");
  const hasSnapshot = useRef(false);
  const lastSuccess = useRef({ roster: 0, requests: 0 });
  const [stale, setStale] = useState("");
  const sampleTime = useRef(Date.now());
  const [outcomeId, setOutcomeId] = useState("");
  const [clearedSamples, setClearedSamples] = useState<string[]>([]);
  const restoredProfile = useRef(false);
  const base = token ? `/api/internal/link/${encodeURIComponent(token)}` : "/api/internal";
  const accessExpired = useRef(false);

  const clearRoster = useCallback((message = "") => {
    setPrompt(null);
    setOutcomeId(""); setClearedSamples([]);
    hasSnapshot.current = false;
    setStale("");
    previewRequests.current.clear();
    noticeTimers.current.forEach(clearTimeout); noticeTimers.current.clear(); setDancerNotices({});
    setSnapshot(null); setProfile(null); setOpeningCard(null); selectedProfile.current = ""; selectedTableRequest.current = undefined; setError(message);
  }, []);

  function dismissDancerNotice(dancerId: string) {
    clearTimeout(noticeTimers.current.get(dancerId));
    noticeTimers.current.delete(dancerId);
    setDancerNotices(current => {
      const next = { ...current };
      delete next[dancerId];
      return next;
    });
  }

  function showDancerNotice(dancerId: string, message: string, error = false) {
    clearTimeout(noticeTimers.current.get(dancerId));
    noticeTimers.current.delete(dancerId);
    setDancerNotices(current => ({ ...current, [dancerId]: { message, error } }));
    // Keep errors available until dismissed or retried; confirmations are temporary.
    if (!error) noticeTimers.current.set(dancerId, setTimeout(() => {
      if (alive.current) dismissDancerNotice(dancerId);
    }, 10000));
  }

  const refresh = useCallback(async (signal?: AbortSignal, requestsOnly = false) => {
    if (accessExpired.current) return false;
    const generation = refreshGeneration.current;
    const sequence = requestsOnly ? fullRefreshSequence.current : ++fullRefreshSequence.current;
    const current = () => alive.current && !signal?.aborted && generation === refreshGeneration.current && sequence === fullRefreshSequence.current;
    try {
      const data = await rosterFetch(requestsOnly ? "/api/internal/requests" : `${base}${token && requestKey.current ? `?requestKey=${requestKey.current}` : ""}`, token, undefined, signal);
      if (!current()) return;
      lastSuccess.current.requests = Date.now();
      if (!requestsOnly) lastSuccess.current.roster = lastSuccess.current.requests;
      setStale(requestsOnly && Date.now() - lastSuccess.current.roster > ROSTER_REFRESH_INTERVAL_MS * 2 ? "Roster" : "");
      if (requestsOnly) { setSnapshot(current => current ? { ...current, requests: data.requests } : current); return; }
      hasSnapshot.current = true;
      if (data.preview) {
        data.dancers = data.dancers.map((dancer: Dancer) => ({ ...dancer, ...(previewRequests.current.get(dancer.id) || { requestStatus: null, requestId: null }) }));
        data.receipt = null;
      }
      const nextFastPoll = Boolean(token && hasActiveGuestRequest(data));
      if (fastGuestPoll.current !== nextFastPoll) {
        fastGuestPoll.current = nextFastPoll;
        reschedule.current();
      }
      setSnapshot(data); setError("");
      if (token && !restoredProfile.current) {
        restoredProfile.current = true;
        const url = new URL(window.location.href);
        const requested = url.searchParams.get("profile");
        if (requested) {
          url.searchParams.delete("profile");
          window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
          if (data.dancers.some((dancer: Dancer) => dancer.id === requested)) selectedProfile.current = requested;
        }
      }
      const selected = selectedProfile.current;
      if (selected) {
        if (!data.dancers.some((dancer: Dancer) => dancer.id === selected)) { selectedProfile.current = ""; setProfile(null); setOpeningCard(null); }
        else {
          const result = await rosterFetch(`/api/internal/profile/${selected}${token ? `?token=${encodeURIComponent(token)}` : ""}`, token, undefined, signal);
          if (current() && selectedProfile.current === selected) setProfile({ ...result.profile, tableRequest: selectedTableRequest.current,
            ...(data.preview ? previewRequests.current.get(selected) || { requestStatus: null, requestId: null } : {}) });
        }
      }
      return true;
    } catch (reason) {
      if (!current()) return;
      // Keep a loaded roster steady through temporary connection failures. Confirmed
      // loss of access still clears protected content, as does changing accounts.
      if (reason instanceof RosterAccessError || !hasSnapshot.current) {
        clearRoster(reason instanceof Error ? reason.message : "Unable to load roster.");
      } else if (!token) {
        const age = Date.now();
        const roster = age - lastSuccess.current.roster > ROSTER_REFRESH_INTERVAL_MS * 2;
        const requests = age - lastSuccess.current.requests > 30_000;
        setStale(roster && requests ? "Roster and requests" : roster ? "Roster" : requests ? "Requests" : "");
      } else {
        setStale("Roster");
      }
      return false;
    }
  }, [base, token, clearRoster]);

  useEffect(() => {
    alive.current = true;
    accessExpired.current = false;
    const timers = confirmationTimers.current;
    const feedbackTimers = noticeTimers.current;
    clearRoster();
    let controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let nextFullRefresh = 0;
    let inFlight = false;
    let manualFeedback = false;
    let lastReturnRefresh = -Infinity;
    const schedule = () => {
      clearTimeout(timer);
      if (inFlight || !panelActive.current || document.visibilityState === "hidden") return;
      const delay = token && !fastGuestPoll.current ? ROSTER_REFRESH_INTERVAL_MS : 10_000;
      timer = setTimeout(() => void poll(controller.signal), delay);
    };
    reschedule.current = schedule;
    const poll = async (signal: AbortSignal, full = false, manual = false) => {
      if (!panelActive.current || document.visibilityState === "hidden") return;
      if (manual && token) setRefreshing(true);
      if (manual) { manualFeedback = true; setRefreshMessage(""); }
      // Focus, visibility and repeated taps can arrive together. Share one read.
      if (inFlight) return;
      inFlight = true;
      clearTimeout(timer);
      const requestsOnly = !full && !token && hasSnapshot.current && Date.now() < nextFullRefresh;
      const updated = await refresh(signal, requestsOnly);
      if (signal.aborted) return;
      inFlight = false;
      setRefreshing(false);
      if (manualFeedback && hasSnapshot.current) setRefreshMessage(updated === true ? "Roster updated." : updated === false ? "Couldn’t refresh. Your last roster is still shown. Try again." : "");
      else if (updated !== undefined) setRefreshMessage("");
      manualFeedback = false;
      if (!requestsOnly) nextFullRefresh = Date.now() + ROSTER_REFRESH_INTERVAL_MS;
      schedule();
    };
    refreshNow.current = (manual = false) => { void poll(controller.signal, true, manual); };
    const returned = () => {
      if (!panelActive.current || document.visibilityState === "hidden") {
        clearTimeout(timer); lastReturnRefresh = -Infinity; return;
      }
      if (Date.now() - lastReturnRefresh < 1000) return;
      lastReturnRefresh = Date.now();
      refreshNow.current();
    };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) returned(); };
    void poll(controller.signal);
    const sessionChanged = (event: StorageEvent) => {
      if (token || (event.key !== null && event.key !== BROWSER_AUTH_SESSION_KEY)) return;
      controller.abort(); clearTimeout(timer);
      controller = new AbortController();
      inFlight = false;
      clearRoster();
      void poll(controller.signal);
    };
    window.addEventListener("storage", sessionChanged);
    document.addEventListener("visibilitychange", returned);
    window.addEventListener("focus", returned);
    window.addEventListener("pageshow", restored);
    return () => {
      alive.current = false; refreshNow.current = () => {}; reschedule.current = () => {};
      timers.forEach(clearTimeout); timers.clear(); controller.abort(); clearTimeout(timer);
      feedbackTimers.forEach(clearTimeout); feedbackTimers.clear();
      window.removeEventListener("storage", sessionChanged);
      document.removeEventListener("visibilitychange", returned);
      window.removeEventListener("focus", returned);
      window.removeEventListener("pageshow", restored);
    };
  }, [refresh, token, clearRoster]);

  useEffect(() => {
    if (token || !snapshot) return;
    let frame = 0;
    const openOperation = () => {
      const sectionId = window.location.hash.slice(1);
      if (sectionId !== "table-requests" || openedOperation.current === sectionId) return;
      frame = window.requestAnimationFrame(() => {
        if (window.location.hash.slice(1) !== sectionId) return;
        const panel = document.getElementById(sectionId);
        if (!panel) return;
        openedOperation.current = sectionId;
        if (panel instanceof HTMLDetailsElement) panel.open = true;
        for (let parent = panel.parentElement; parent; parent = parent.parentElement) {
          if (parent instanceof HTMLDetailsElement) parent.open = true;
        }
        panel.scrollIntoView({ block: "start" });
        panel.focus({ preventScroll: true });
      });
    };
    const hashChanged = () => { openedOperation.current = ""; openOperation(); };
    openOperation();
    window.addEventListener("hashchange", hashChanged);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener("hashchange", hashChanged); };
  }, [snapshot, token]);

  async function mutate(body: Record<string, unknown>) {
    const dancerId = token && typeof body.dancerId === "string" ? body.dancerId : "";
    if (dancerId) {
      // Lock only this dancer, including rapid clicks from their full profile.
      if (requestsInFlight.current.has(dancerId)) return;
      requestsInFlight.current.add(dancerId);
      setRequestingDancers(current => [...current, dancerId]);
    } else {
      if (mutationInFlight.current) return;
      mutationInFlight.current = true;
      setBusy(true);
    }
    if (dancerId) dismissDancerNotice(dancerId);
    else setNotice("");
    try {
      // Preview the same customer flow locally. The API still forbids preview mutations.
      if (snapshot?.preview && (!dancerId || !snapshot.dancers.some(dancer => dancer.id === dancerId))) return;
      const result = snapshot?.preview
        ? { receipt: { id: body.action === "cancel_request" ? body.requestId : crypto.randomUUID(), status: body.action === "cancel_request" ? "cancelled" : "pending" } }
        : await rosterFetch(base, token, body);
      if (!alive.current) return;
      // An older background read must not overwrite a confirmed request.
      refreshGeneration.current += 1;
      if (token && typeof body.dancerId === "string" && result.receipt) {
        requestKeys.current.delete(body.dancerId);
        const status = ["pending", "acknowledged"].includes(result.receipt.status) ? result.receipt.status : null;
        const requestId = status ? result.receipt.id : null;
        if (snapshot?.preview) previewRequests.current.set(dancerId, { requestStatus: status, requestId });
        clearTimeout(confirmationTimers.current.get(dancerId));
        if (status && body.action !== "cancel_request") {
          setConfirmedDancers(current => [...current.filter(id => id !== dancerId), dancerId]);
          confirmationTimers.current.set(dancerId, setTimeout(() => {
            confirmationTimers.current.delete(dancerId);
            if (alive.current) setConfirmedDancers(current => current.filter(id => id !== dancerId));
          }, 1500));
        } else setConfirmedDancers(current => current.filter(id => id !== dancerId));
        setSnapshot(current => current ? { ...current, receipt: result.receipt, dancers: current.dancers.map(dancer => dancer.id === body.dancerId ? { ...dancer, requestStatus: status, requestId } : dancer) } : current);
        setProfile(current => current && current.id === body.dancerId ? { ...current, requestStatus: status, requestId } : current);
      }
      if (dancerId) showDancerNotice(dancerId, snapshot?.preview
        ? body.action === "cancel_request" ? "Preview request cancelled." : "Preview request sent. No club staff were notified."
        : body.action === "cancel_request" ? "Request cancelled." : REQUEST_SENT_NOTICE);
      else if (body.action === "request_status" && (body.status === "completed" || body.status === "cancelled")) {
        setSnapshot(current => current ? { ...current, requests: current.requests?.filter(item => item.id !== body.id) } : current);
        setOutcomeId("");
        setNotice(body.status === "completed" ? "Request marked delivered." : "Request canceled.");
        notifyVenueOperationsChanged();
      } else setNotice("Saved.");
      // The receipt already confirms the guest's request; refresh details quietly.
      if (snapshot?.preview) return;
      if (dancerId) void refresh();
      else await refresh();
    } catch (reason) {
      if (alive.current) {
        if (reason instanceof RosterAccessError) clearRoster(reason.message);
        else {
          const message = reason instanceof Error ? reason.message : "Unable to save.";
          if (dancerId) showDancerNotice(dancerId, message, true);
          else setNotice(message);
          if (body.action === "cancel_request" || body.action === "request_status") void refresh();
        }
      }
    }
    finally {
      if (dancerId) {
        requestsInFlight.current.delete(dancerId);
        if (alive.current) setRequestingDancers(current => current.filter(id => id !== dancerId));
      } else {
        mutationInFlight.current = false;
        if (alive.current) setBusy(false);
      }
    }
  }

  function requestDancer(dancerId: string) {
    if (!token || requestsInFlight.current.has(dancerId) || snapshot?.dancers.find(dancer => dancer.id === dancerId)?.requestStatus
      || (profile?.id === dancerId && profile.requestStatus)) return;
    if (!requestKeys.current.has(dancerId)) requestKeys.current.set(dancerId, crypto.randomUUID());
    requestKey.current = requestKeys.current.get(dancerId)!;
    setPrompt({ action: "send", dancerId, requestKey: requestKey.current });
  }

  function cancelDancer(dancerId: string, requestId: string | null | undefined, stageName: string) {
    if (!token || !requestId || requestsInFlight.current.has(dancerId) || confirmedDancers.includes(dancerId)) return;
    setPrompt({ action: "cancel", dancerId, requestId, stageName });
  }

  async function openProfile(dancer: Dancer, sourceCard?: HTMLButtonElement, tableRequest?: Profile["tableRequest"]) {
    const photoUrl = selectedCardPhoto(sourceCard);
    const card = { id: dancer.id, stageName: dancer.stageName, photoUrl, sourceCard,
      venueName: snapshot?.venueName, workingNow: Date.parse(dancer.workingUntil) > Date.now() };
    if (!token && openVenueProfile) {
      openVenueProfile.open({ ...card, tableRequest });
      return;
    }
    if (token) dismissDancerNotice(dancer.id);
    else setNotice("");
    // The authorized roster already supplies the identity and approved main photo.
    // Open that immediately in the warm viewer while the full media library loads.
    setProfile(token && snapshot ? {
      summaryOnly: true, id: dancer.id, stage_name: dancer.stageName, city: "", venueName: snapshot.venueName,
      venueSlug: snapshot.venueSlug, internalAccent: snapshot.internalAccent,
      workingUntil: dancer.workingUntil, avatarRevision: dancer.avatarRevision, requestsTonight: null,
      avatarPhotoFocalX: dancer.avatarPhotoFocalX, avatarPhotoFocalY: dancer.avatarPhotoFocalY,
      requestStatus: dancer.requestStatus || null, requestId: dancer.requestId,
      initialPhotoUrl: photoUrl || (dancer.mainPhotoId ? new URL(`/api/internal/photo/${dancer.mainPhotoId}?token=${encodeURIComponent(token)}&revision=${encodeURIComponent(dancer.mainPhotoRevision || "")}&width=320`, window.location.href).toString() : ""),
      photos: dancer.mainPhotoId ? [{ id: dancer.mainPhotoId, is_primary: true }] : [], videos: [], socialLinks: [],
    } : null);
    setOpeningCard(card);
    selectedProfile.current = dancer.id;
    selectedTableRequest.current = token ? undefined : tableRequest;
    const generation = refreshGeneration.current;
    try {
      const data = await rosterFetch(`/api/internal/profile/${dancer.id}${token ? `?token=${encodeURIComponent(token)}` : ""}`, token);
      if (alive.current && selectedProfile.current === dancer.id) {
        if (generation === refreshGeneration.current) setProfile({ ...data.profile, initialPhotoUrl: photoUrl, tableRequest: selectedTableRequest.current,
          ...(snapshot?.preview ? previewRequests.current.get(dancer.id) || { requestStatus: null, requestId: null } : {}) });
        else void refresh();
      }
    } catch (reason) {
      if (alive.current && selectedProfile.current === dancer.id) {
        selectedProfile.current = ""; setProfile(null); setOpeningCard(null);
        if (reason instanceof RosterAccessError) clearRoster(reason.message);
        else if (token) showDancerNotice(dancer.id, reason instanceof Error ? reason.message : "Profile unavailable.", true);
        else setNotice(reason instanceof Error ? reason.message : "Profile unavailable.");
      }
    }
  }

  const staff = !token;
  const dancers = useMemo(() => (snapshot?.dancers || []).slice().sort((a, b) =>
    Number(b.id === STAR_PROFILE_ID) - Number(a.id === STAR_PROFILE_ID)), [snapshot?.dancers]);
  const dancerById = useMemo(() => firstById(staff ? snapshot?.dancers : undefined), [staff, snapshot?.dancers]);
  const linkById = useMemo(() => firstById(snapshot?.links), [snapshot?.links]);
  const liveRequests = useMemo(() => (snapshot?.requests || []).slice().sort((a, b) =>
    Number(b.status === "pending") - Number(a.status === "pending") || Date.parse(b.created_at) - Date.parse(a.created_at)),
    [snapshot?.requests]);
  // Samples use authorized roster identities, but never enter the live request queue.
  const sampleRequests: TableRequestCard[] = staff && operationsOnly && sampleTableRequests
    ? [...new Map(dancers.map(dancer => [dancer.id, dancer])).values()]
      .sort((a, b) => a.stageName.localeCompare(b.stageName) || a.id.localeCompare(b.id)).slice(0, DEMO_TABLE_REQUEST_COUNT)
      .map((dancer, index): TableRequestCard => ({
        id: `demo-table-${dancer.id}`, link_id: "", dancer_id: dancer.id, dancerName: dancer.stageName,
        tableLabel: `Table ${index + 1}`, sample: true,
        status: index < 6 ? "pending" : "acknowledged",
        attendance: index >= 8 ? "arrived" : null,
        created_at: new Date(sampleTime.current - (index + 1) * 60_000).toISOString(),
      })).filter(item => !clearedSamples.includes(item.id)) : [];
  const requestCards: TableRequestCard[] = sampleRequests.length ? [...liveRequests, ...sampleRequests] : liveRequests;
  const outcomeRequest = requestCards.find(item => item.id === outcomeId);
  const requestTable = (item: TableRequestCard) => item.tableLabel || linkById.get(item.link_id)?.label || "Table";
  // Table snapshots already carry each dancer's active request, including after reload.
  // A receipt alone has no dancer identity; never assign it to an unrelated card.
  const tableRequests = staff ? [] : dancers.filter(dancer => dancer.requestStatus);
  const receiptStatus = snapshot?.receipt?.status;
  const inactiveReceipt = !!receiptStatus && ["completed", "cancelled", "expired"].includes(receiptStatus);
  useEffect(() => {
    if (panelActive.current === active) return;
    panelActive.current = active;
    if (active) refreshNow.current();
    else reschedule.current();
  }, [active]);
  const activeGuestRequest = Boolean(token && hasActiveGuestRequest(snapshot));
  useEffect(() => {
    // A new receipt changes the next deadline without remounting the roster.
    if (fastGuestPoll.current === activeGuestRequest) return;
    fastGuestPoll.current = activeGuestRequest;
    reschedule.current();
  }, [activeGuestRequest]);
  useEffect(() => {
    if (token || !snapshot?.requests) return;
    syncVenueTableRequests?.(snapshot.requests);
    selectedTableRequest.current = syncTableRequest(selectedTableRequest.current, snapshot.requests);
    setProfile(current => current && current.tableRequest !== selectedTableRequest.current
      ? { ...current, tableRequest: selectedTableRequest.current } : current);
  }, [token, snapshot?.requests, syncVenueTableRequests]);
  useEffect(() => {
    if (!token || !snapshot?.accessExpiresAt || !snapshot.serverNow) return;
    const timer = setTimeout(() => {
      accessExpired.current = true;
      refreshGeneration.current++;
      clearRoster("Your access has ended. Tap the club’s NFC sticker again.");
    }, Math.max(0, snapshot.accessExpiresAt - snapshot.serverNow));
    return () => clearTimeout(timer);
  }, [token, snapshot?.accessExpiresAt, snapshot?.serverNow, clearRoster]);

  const dashboardReturn = fromClubDashboard && !operationsOnly
    ? <a className="dancr-home-back ir-dashboard-return" href="/dashboard/venue#venue-internal-preview"><span aria-hidden="true">‹</span> Back to club dashboard</a>
    : null;
  const guestTheme = !staff && !operationsOnly ? venueGuestTheme(snapshot ? snapshot.internalAccent : initialInternalAccent) : undefined;
  const accent = guestTheme?.["--venue-guest-accent"] ?? DEFAULT_GUEST_ACCENT;
  // Show progress until the first response supplies the real venue/table identity.
  if (!staff && !snapshot && !error) return <div className="ir-shell ir-guest" aria-busy={true} data-global-navigation-swipe="ignore"
    style={guestTheme as CSSProperties | undefined} data-venue-guest-color={guestTheme ? "custom" : undefined}>
    {dashboardReturn}
    <div className="ir-loading-status" role="status">
      <span className="ir-loading-spinner" aria-hidden="true" />
      <span>Loading dancers…</span>
    </div>
  </div>;
  const venueLogoUrl = snapshot?.venueLogoUrl;
  return <div className={`ir-shell${staff ? " ir-staff" : " ir-guest"}${operationsOnly ? " ir-embedded" : ""}`} data-global-navigation-swipe="ignore"
    ref={!staff && !operationsOnly ? paintGuestRoster : undefined}
    data-dark-accent-text={guestTheme?.["--venue-guest-on-accent"] === "#050507" || undefined}
    style={guestTheme as CSSProperties | undefined} data-venue-guest-color={guestTheme ? "custom" : undefined}
    data-venue-brand={operationsOnly ? undefined : snapshot?.venueSlug}>
    {!staff && !operationsOnly && <svg aria-hidden="true" width="0" height="0" style={{ position: "absolute" }}>
      <defs>
        <filter id="ir-guest-accent" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={guestAccentMatrix(accent)} />
        </filter>
      </defs>
    </svg>}
    {staff && outcomeRequest && <TableRequestOutcomeDialog
      dancerName={outcomeRequest.dancerName || dancerById.get(outcomeRequest.dancer_id)?.stageName || "Dancer"}
      tableLabel={requestTable(outcomeRequest)} sample={outcomeRequest.sample} busy={busy} error={notice}
      onClose={() => setOutcomeId("")} onResolve={status => {
        if (outcomeRequest.sample) {
          setClearedSamples(current => [...current, outcomeRequest.id]); setOutcomeId("");
        } else void mutate({ action: "request_status", id: outcomeRequest.id, expectedStatus: outcomeRequest.status, status });
      }} />}
    {prompt?.action === "send" && <TableRequestConsent onClose={() => setPrompt(null)} onAccept={termsAcceptance => {
      setPrompt(null);
      void mutate({ dancerId: prompt.dancerId, requestKey: prompt.requestKey, termsAcceptance });
    }} />}
    {prompt?.action === "cancel" && <TableRequestConsent dancerName={prompt.stageName} onClose={() => setPrompt(null)} onConfirm={() => {
      setPrompt(null);
      void mutate({ action: "cancel_request", dancerId: prompt.dancerId, requestId: prompt.requestId });
    }} />}
    {dashboardReturn}
    {staff && !operationsOnly ? <VenueAdminUtilities /> : null}
    {!operationsOnly && !staff && snapshot ? <header className="venue-embed-heading ir-table-header">
      {venueLogoUrl ? <VenueBrandLogo key={venueLogoUrl} url={venueLogoUrl} name={snapshot.venueName} embed /> : null}
      <div className="venue-embed-identity">
        <h1 className="venue-embed-name">{snapshot.venueName}</h1>
        <div className="venue-embed-location">
          {snapshot.venueCity ? <p className="venue-embed-city">{snapshot.venueCity}</p> : null}
          {snapshot.label?.trim() && <p className="ir-table-label"><span>{snapshot.label.trim()}</span></p>}
        </div>
        <a className="venue-embed-credit" href="https://www.mydancr.com" target="_blank" rel="noopener noreferrer">Powered by mydancr.com</a>
      </div>
    </header> : !operationsOnly && staff ? <header className="ir-header"><div>
      <a className="ir-brand" href="https://www.mydancr.com" target="_blank" rel="noopener noreferrer"><span className="ir-brand-caption">Powered by mydancr.com</span>{staff ? <span>INTERNAL</span> : null}</a>
      {venueLogoUrl && snapshot ? <VenueBrandLogo key={venueLogoUrl} url={venueLogoUrl} name={snapshot.venueName} /> : <h1 className={staff ? undefined : "ir-venue-identity"}>{snapshot?.venueName || "Club roster"}</h1>}
      <p>Your floor. Your team. One live roster.</p>
    </div>{staff ? <div className="ir-actions"><a className="ir-secondary" href="/dashboard/venue">Club dashboard</a>{snapshot && <InternalDashboardHelp />}</div> : null}</header> : null}
    {error ? <section className="ir-panel" role="alert"><h2>Roster unavailable</h2><p className={staff ? "dashboard-error" : undefined}>{error}</p>{staff ? <a className="ir-button" data-sign-in-action href="/account?role=venue&mode=login&return_to=%2Finternal">Sign in to MyDancr</a> : null}<button type="button" className={staff ? "dashboard-retry" : undefined} onClick={() => void refresh()}>Try again</button></section> : !snapshot && !operationsOnly ? <p className="dashboard-loading" role="status">Loading the live roster…</p> : null}
    {notice ? <p className="ir-notice" role="status">{notice}</p> : null}
    {snapshot ? <>
      {!staff ? <div className="ir-table-context"><details className="ir-terms"><summary>View terms</summary><div>
        <p>{TABLE_REQUEST_NOTICE}</p>
        <p>Other guests using this table link can see and cancel its open requests. For adults 18 and older; club admission rules still apply.</p>
        <p><a href={ACCESS_TERMS_HREF} target="_blank" rel="noreferrer">VIP &amp; Table Access Terms</a><span aria-hidden="true"> · </span><a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a></p>
      </div></details></div> : null}
      {staff && stale && <p className="ir-refresh-message" role="status">{stale} may be outdated. Reconnecting…</p>}
      {!operationsOnly && (staff ? Boolean(snapshot.requests?.length) : tableRequests.length > 0) && <a className="ir-request-jump" href={staff ? "#table-requests" : "#ir-table-status"}>View table requests · {staff ? snapshot.requests?.length : tableRequests.length}</a>}
        {!operationsOnly ? <section className="ir-roster-section" aria-label={staff ? "Live internal roster" : "Available dancers"}>
        <div className="ir-section-title">
          {staff ? <><h2>On the floor</h2><div className="ir-roster-controls"><span className="ir-live">● {snapshot.dancers.length} checked in</span></div></> : <>
            <h2>Working Now <span className="ir-live" aria-label={`${snapshot.dancers.length} available`}>{snapshot.dancers.length}</span></h2>
            {(stale || activeGuestRequest) &&
              <RefreshButton label={stale ? "Retry roster" : "Check request status"} busy={refreshing} className="ir-roster-refresh" onClick={() => refreshNow.current(true)} />}
          </>}
        </div>
        {snapshot.preview ? <p role="status" className="ir-roster-scope-note">Customer preview · Try requests here without notifying club staff.</p> : null}
        {!staff ? <p className="ir-roster-scope-note">Additional dancers may be working at each club.</p> : null}
        {!staff && stale && !refreshMessage && <p className="ir-refresh-message" data-error="true" role="status">Couldn’t update. Showing the last roster.</p>}
        {!staff && refreshMessage ? <p className="ir-refresh-message" data-error={refreshMessage !== "Roster updated." || undefined} role="status">{refreshMessage}</p> : null}
        {dancers.length ? <div className="ir-grid ir-directory-grid">{dancers.map((dancer, index) => <article className={`ir-dancer${snapshot.kind === "table" ? " ir-dancer-requestable" : ""}`} key={dancer.id} data-request-state={!staff ? dancer.requestStatus || undefined : undefined} data-has-notice={!!dancerNotices[dancer.id] || undefined}>
          <button type="button" className="ir-profile-link" aria-label={`View ${dancer.stageName}’s full profile`} aria-describedby={dancerNotices[dancer.id] ? `ir-dancer-notice-${dancer.id}` : undefined} aria-busy={openingProfileId === dancer.id}
            onPointerDown={event => { if (staff && event.isPrimary && event.button === 0) openVenueProfile?.prepare(dancer.id); }}
            onPointerCancel={staff ? openVenueProfile?.cancelPreparation : undefined}
            onClick={event => void openProfile(dancer, event?.currentTarget)}>
            {dancer.mainPhotoId ? <ProtectedMedia key={dancer.mainPhotoId} id={dancer.mainPhotoId} revision={dancer.mainPhotoRevision} kind="photo" token={token} {...dancerGridLoading(index)} className="ir-main-photo" alt={`${dancer.stageName}’s main photo`} /> : <span className="ir-main-photo ir-photo-placeholder">Photo unavailable</span>}
            {!staff && dancer.requestStatus ? <span className="ir-card-request-state">{dancer.requestStatus === "acknowledged" ? "Seen by staff" : "Requested ✓"}</span> : null}
            <span className="ir-dancer-copy"><strong>{dancer.stageName}</strong><span>View profile ↗</span></span>
          </button>
          {snapshot.kind === "table" ? <button type="button" className="ir-table-request"
            data-request-sent={dancer.requestStatus ? "" : undefined}
            aria-label={confirmedDancers.includes(dancer.id) ? `Request sent for ${dancer.stageName}` : dancer.requestStatus ? `Cancel request for ${dancer.stageName}` : `Request ${dancer.stageName} at our table`}
            aria-busy={requestingDancers.includes(dancer.id)}
            aria-describedby={dancerNotices[dancer.id] ? `ir-dancer-notice-${dancer.id}` : undefined}
            disabled={requestingDancers.includes(dancer.id) || confirmedDancers.includes(dancer.id) || Boolean(dancer.requestStatus && !dancer.requestId)}
            onClick={() => dancer.requestStatus ? cancelDancer(dancer.id, dancer.requestId, dancer.stageName) : requestDancer(dancer.id)}>
            {requestingDancers.includes(dancer.id) ? dancer.requestStatus ? "Cancelling…" : "Sending…" : confirmedDancers.includes(dancer.id) ? <span className="internal-request-sent-label">Request sent</span> : dancer.requestStatus ? "Cancel request" : <span className="ir-request-label">Request</span>}
          </button> : null}
          {dancerNotices[dancer.id] ? <div className="ir-dancer-notice" data-error={dancerNotices[dancer.id].error || undefined}>
            <div id={`ir-dancer-notice-${dancer.id}`} role={dancerNotices[dancer.id].error ? "alert" : "status"} aria-atomic="true">
              <strong>{dancer.stageName}</strong>
              <p>{dancerNotices[dancer.id].message}</p>
            </div>
            <button type="button" className="ir-dancer-notice-dismiss" data-close-control="" aria-label={`Dismiss message for ${dancer.stageName}`} title="Dismiss message" onClick={() => dismissDancerNotice(dancer.id)}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
          </div> : null}
        </article>)}</div> : <div className="ir-empty"><h3>{staff ? "The floor is getting ready" : "No dancers are currently listed in this MyDancr roster."}</h3><p>{staff ? "Dancers appear here after choosing Internal or Both at the dancer check-in tag." : "Please check back shortly or ask club staff."}</p></div>}
      </section> : null}

      {!staff && (tableRequests.length > 0 || receiptStatus) ? <section className={`ir-table-status${!tableRequests.length && inactiveReceipt ? " is-inactive" : ""}`} id="ir-table-status" aria-label="Table request status" role="status">
        {tableRequests.length ? <>
          <ul>{tableRequests.map(dancer => <li key={dancer.id}>
            <strong>{dancer.stageName} requested · {snapshot.label || "Your table"}</strong>
            <span>{REQUEST_STATUS_LABELS[dancer.requestStatus!]}</span>
          </li>)}</ul>
          <p>Availability is not guaranteed.</p>
        </> : <>
          <strong>{REQUEST_STATUS_LABELS[receiptStatus!] || "Request status updated"} · {snapshot.label || "Your table"}</strong>
          {!inactiveReceipt ? <p>Availability is not guaranteed.</p> : null}
        </>}
      </section> : null}
      {staff && snapshot.receipt ? <p className="ir-notice" role="status">Your request: <strong>{snapshot.receipt.status === "acknowledged" ? "Seen by club staff" : snapshot.receipt.status}</strong></p> : null}
    </> : null}
      {/* Keep table requests ahead of the independently loaded roster,
          including the first paint. Unknown counts must not appear as zero. */}
      {staff ? <div className="ir-operations"><section className="ir-panel venue-card-region" id="table-requests" tabIndex={-1} aria-busy={!snapshot && !error || undefined}><h2><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h16v13H9l-5 4ZM8 8h8M8 12h5" /></svg>Table requests <span>{snapshot ? sampleRequests.length ? `${snapshot.requests?.length || 0} live` : snapshot.requests?.length || 0 : "—"}</span></h2>
        {snapshot ? <>
        {sampleRequests.length ? <p className="venue-table-sample-count">{sampleRequests.length} sample requests</p> : null}
        {requestCards.length ? <div className="venue-dancer-grid ir-request-grid" aria-label="Table request cards">{requestCards.map((item, index) => {
          const dancer = dancerById.get(item.dancer_id);
          const dancerName = item.dancerName || dancer?.stageName || "Dancer";
          const tableLabel = requestTable(item);
          const requestState = item.status === "pending" ? "pending" : item.attendance === "arrived" ? "arrived" : "acknowledged";
          const requestLabel = item.status === "pending" ? "New request" : item.attendance === "arrived" ? "Arrived at table" : "Seen by staff";
          const identity = <span className="venue-card-portrait"><span className="venue-card-photo" aria-hidden="true">
            {dancer ? <ProtectedMedia key={`${dancer.mainPhotoId || dancer.id}:${dancer.mainPhotoRevision || dancer.avatarRevision}`} id={dancer.mainPhotoId || dancer.id} kind={dancer.mainPhotoId ? "photo" : "avatar"} revision={dancer.mainPhotoId ? dancer.mainPhotoRevision : dancer.avatarRevision} alt="" grid {...dancerGridLoading(index)} /> : <VenueGridImage />}</span>
            <span className="venue-card-caption"><strong>{dancerName}</strong><small>{tableLabel}</small><span className="venue-card-status" data-state={requestState}>{item.sample ? `Sample · ${requestLabel}` : requestLabel}</span></span></span>;
          return <article className="venue-dancer-card" data-request-id={item.id} data-sample={item.sample || undefined} key={item.id}><div className="venue-table-request-identity">
            <button type="button" className="ir-profile-link venue-card-profile" aria-haspopup="dialog" aria-label={`Manage ${tableLabel} request for ${dancerName}`}
              disabled={busy} onClick={() => { setNotice(""); setOutcomeId(item.id); }}>{identity}</button></div>
            <div className="ir-request-next"><time dateTime={item.created_at}>{Math.max(0, Math.floor((Date.now() - Date.parse(item.created_at)) / 60000))} min ago</time>
              {item.sample || item.attendance === "arrived" ? <button type="button" disabled={busy} onClick={() => { setNotice(""); setOutcomeId(item.id); }}>Review outcome</button>
                : <button type="button" disabled={busy} onClick={() => void mutate(item.status === "pending" ? { action: "request_status", id: item.id, expectedStatus: item.status, status: "acknowledged" } : { action: "request_attendance", id: item.id, expectedStatus: item.status, attendance: "arrived" })}>{item.status === "pending" ? "Mark seen" : "Mark arrived"}</button>}
            </div>
            <details className="venue-card-menu" name="venue-card-details"><summary className="dashboard-menu-trigger" aria-label={`${tableLabel} request details for ${dancerName}`} title="Request details"><span className="dashboard-menu-dots" aria-hidden="true">•••</span></summary>
            <div className="venue-card-popover"><div className="venue-card-details"><strong>{tableLabel} · {dancerName}</strong>
              {item.sample ? <small>Sample request</small> : null}
              <span className="venue-card-status" data-state={requestState}>{requestLabel}</span>
              <small>Received: <time dateTime={item.created_at}>{formatEventTime(item.created_at)}</time></small>
            </div>{!item.sample ? <div className="ir-actions venue-card-actions">
          {item.status === "pending" || item.attendance === "arrived" ? <button disabled={busy} onClick={() => void mutate({ action: "request_status", id: item.id, expectedStatus: item.status, status: item.status === "pending" ? "acknowledged" : "completed" })}>{item.status === "pending" ? "Mark seen" : "Complete"}</button> : <>
            <button disabled={busy} onClick={() => void mutate({ action: "request_attendance", id: item.id, expectedStatus: item.status, attendance: "arrived" })}>Mark arrived</button>
            <button className="ir-secondary" disabled={busy} onClick={() => void mutate({ action: "request_attendance", id: item.id, expectedStatus: item.status, attendance: "no_show" })}>Didn’t arrive at table</button>
          </>}
          <button className="ir-secondary" disabled={busy} onClick={() => void mutate({ action: "request_status", id: item.id, expectedStatus: item.status, status: "cancelled" })}>Dismiss</button></div> : null}</div></details></article>;
        })}</div> : <p className="ir-empty">No open requests.</p>}
        <InternalRequestPushSettings />
        </> : <>
          <p role="status">{error ? "Table requests unavailable." : "Loading table requests…"}</p>
          {!error ? <div className="venue-dancer-grid" aria-hidden="true"><span className="venue-dancer-card" /><span className="venue-dancer-card" /><span className="venue-dancer-card" /></div> : null}
        </>}
      </section>{roster}</div> : null}
    {!staff || !openVenueProfile ? <ClubProfileDialog prewarm={!!snapshot} profile={profile} profileId={openingProfileId || profile?.id} loadingIdentity={openingCard} token={token} request={token && snapshot?.kind === "table" ? { tableLabel: snapshot.label || "our table", busy: requestingDancers.includes(profile?.id || ""), confirmed: confirmedDancers.includes(profile?.id || ""), message: dancerNotices[profile?.id || openingProfileId]?.message || "" } : undefined} onRequest={() => { if (profile) requestDancer(profile.id); }} onCancel={() => { if (profile) cancelDancer(profile.id, profile.requestId, profile.stage_name); }} onReady={() => setOpeningCard(null)} onError={() => {
      const dancerId = selectedProfile.current;
      selectedProfile.current = ""; setProfile(null); setOpeningCard(null);
      if (token && dancerId) showDancerNotice(dancerId, "That profile could not load. Please try again.", true);
      else setNotice("That profile could not load. Please try again.");
    }} onClose={() => { selectedProfile.current = ""; setProfile(null); setOpeningCard(null); }} /> : null}
    {!operationsOnly ? <footer className="ir-powered-by">
      <a href="https://www.mydancr.com" target="_blank" rel="noopener noreferrer"><span>Powered by MyDancr</span><span>www.mydancr.com</span></a>
      <p>{staff ? "Visibility is chosen by each dancer at check-in." : "Availability may change. Club staff coordinate all requests."}</p>
    </footer> : null}
  </div>;
}

/** One warm discovery viewer serves every dancer card in a venue workspace. */
export function VenueProfileProvider({ children, venueName, affiliations, workingNow }: {
  children: ReactNode; venueName?: string; affiliations?: VenueDancerAffiliation[]; workingNow?: Array<Record<string, unknown>>;
}) {
  const [selection, setSelection] = useState<ProfileSelection | null>(null);
  const close = useCallback(() => setSelection(null), []);
  const { profile, error, fail, prepare, cancelPreparation } = useStaffProfile(selection?.id || "", !!selection, close, selection?.photoUrl);
  const syncTableRequests = useCallback((requests: ClubRequest[]) => setSelection(current => {
    const tableRequest = syncTableRequest(current?.tableRequest, requests);
    return current && current.tableRequest !== tableRequest ? { ...current, tableRequest } : current;
  }), []);
  const syncRosterStatus = useCallback((dancerId: string, rosterStatus: Profile["rosterStatus"]) => setSelection(current =>
    current?.id === dancerId && current.rosterStatus !== undefined && current.rosterStatus !== rosterStatus
      ? { ...current, rosterStatus } : current), []);
  const syncPerformanceScore = useCallback((dancerId: string, score: NonNullable<Profile["performanceScore"]>) => setSelection(current =>
    current?.id === dancerId && current.performanceScore && (current.performanceScore.value !== score.value || current.performanceScore.period !== score.period || current.performanceScore.early !== score.early)
      ? { ...current, performanceScore: score } : current), []);
  // Opening the dialog should not re-render every card subscribed to the provider.
  const actions = useMemo(() => ({ open: setSelection, prepare, cancelPreparation, syncTableRequests, syncRosterStatus, syncPerformanceScore }),
    [prepare, cancelPreparation, syncTableRequests, syncRosterStatus, syncPerformanceScore]);
  // Results, requests and roster cards all share the dashboard's existing snapshot.
  // This is display data only. The viewer still requires its own authorized read.
  const affiliation = selection && affiliations?.find(item => item.dancerId === selection.id && item.status === "active");
  const framing = affiliation?.canViewProfile && affiliation.dancer?.id === selection?.id ? affiliation.profileAvatar : undefined;
  const avatarUrl = framing && (framing.useMainPhoto ? affiliation?.dancer?.mainPhotoUrl : affiliation?.dancer?.avatarUrl) || undefined;
  const identity = selection && {
    ...selection, avatarUrl, venueName: selection.venueName || venueName,
    avatarPosition: framing && `${framing.focalX}% ${framing.focalY}%`,
    city: selection.city || affiliation?.dancer?.city,
    workingNow: selection.workingNow ?? (workingNow?.some(shift => shift.dancerId === selection.id)
      ? true : affiliation?.workingUntil ? Date.parse(affiliation.workingUntil) > Date.now() : undefined),
  };
  return <VenueProfileContext.Provider value={actions}>
    {children}
    {error ? <p role="status" className="ir-notice">{error}</p> : null}
    <ClubProfileDialog prewarm profile={profile ? { ...profile, initialAvatarUrl: avatarUrl, tableRequest: selection?.tableRequest, rosterStatus: selection?.rosterStatus, performanceScore: selection?.performanceScore } : null} profileId={selection?.id || ""} loadingIdentity={identity} onError={fail} onClose={close} />
  </VenueProfileContext.Provider>;
}

function readStaffProfile(id: string, controller: AbortController): Promise<{ profile?: Profile }> {
  return rosterFetch('/api/internal/profile/' + id, undefined, undefined, controller.signal);
}

function useStaffProfile(dancerId: string, open: boolean, onClose: () => void, photoUrl = "") {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const latest = useRef({ onClose, photoUrl });
  latest.current = { onClose, photoUrl };
  // Start one authorized read on press. A scroll, long press or different
  // selection discards it. Only the matching click can take over the request.
  const pressed = useRef<{
    id: string; session: ReturnType<typeof readBrowserAuthSession>; controller: AbortController;
    request: ReturnType<typeof readStaffProfile>; timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const cancelPreparation = useCallback(() => {
    if (!pressed.current) return;
    clearTimeout(pressed.current.timer);
    pressed.current.controller.abort();
    pressed.current = null;
  }, []);
  const prepare = useCallback((id: string) => {
    cancelPreparation();
    const session = readBrowserAuthSession();
    if (!session?.accessToken || session.account?.role !== "venue") return;
    const controller = new AbortController();
    const request = readStaffProfile(id, controller);
    pressed.current = { id, session, controller, request, timer: setTimeout(cancelPreparation, 1500) };
    void request.catch(() => { if (pressed.current?.controller === controller) cancelPreparation(); });
  }, [cancelPreparation]);
  const fail = useCallback(() => {
    setProfile(null); setError("That profile could not load. Please try again."); latest.current.onClose();
  }, []);
  useEffect(() => {
    setProfile(null);
    if (!open) return;
    setError("");
    let session = readBrowserAuthSession();
    const pending = pressed.current;
    const match = pending?.id === dancerId && isCurrentBrowserSession(pending.session);
    if (match) {
      clearTimeout(pending.timer);
      pressed.current = null;
    } else cancelPreparation();
    const controller = match ? pending.controller : new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let hasProfile = false;
    const clear = () => { setProfile(null); latest.current.onClose(); };
    let reading = false;
    const poll = async (initial?: ReturnType<typeof readStaffProfile>) => {
      if (reading || controller.signal.aborted || (!initial && document.visibilityState === "hidden")) return;
      reading = true;
      clearTimeout(timer);
      try {
        if (!session || !isCurrentBrowserSession(session)) throw new RosterAccessError("Your account session changed. Refresh this page.");
        const data = await (initial ?? readStaffProfile(dancerId, controller));
        if (controller.signal.aborted) return;
        // rosterFetch validates the previous session before persisting refreshed credentials.
        session = readBrowserAuthSession();
        if (data.profile?.id !== dancerId) throw new RosterAccessError("This dancer’s full profile could not be confirmed. Refresh and try again.");
        hasProfile = true; setProfile({ ...data.profile, initialPhotoUrl: latest.current.photoUrl }); setError("");
      } catch (reason) {
        if (!controller.signal.aborted && (reason instanceof RosterAccessError || !hasProfile)) {
          controller.abort(); clear(); setError(reason instanceof Error ? reason.message : "Profile unavailable.");
        }
      } finally {
        reading = false;
        if (!controller.signal.aborted && document.visibilityState !== "hidden") timer = setTimeout(poll, ROSTER_REFRESH_INTERVAL_MS);
      }
    };
    const sessionChanged = (event: StorageEvent) => {
      if (event.key === null || event.key === BROWSER_AUTH_SESSION_KEY) {
        controller.abort(); clearTimeout(timer); clear();
      }
    };
    const checkSession = () => {
      if (!session || !isCurrentBrowserSession(session)) { controller.abort(); clearTimeout(timer); clear(); }
    };
    window.addEventListener("storage", sessionChanged);
    const visibilityChanged = () => {
      clearTimeout(timer);
      if (document.visibilityState !== "hidden") void poll();
    };
    document.addEventListener("visibilitychange", visibilityChanged);
    window.addEventListener("focus", checkSession);
    void poll(match ? pending.request : undefined);
    return () => { controller.abort(); clearTimeout(timer); window.removeEventListener("storage", sessionChanged); window.removeEventListener("focus", checkSession); document.removeEventListener("visibilitychange", visibilityChanged); };
  }, [open, dancerId, cancelPreparation]);
  useEffect(() => cancelPreparation, [cancelPreparation]);
  // Do not expose the previous dancer for a render while an effect switches IDs.
  return { profile: open && profile?.id === dancerId ? profile : null, error, fail, prepare, cancelPreparation };
}

export function VenueRosterProfileButton({ dancerId, stageName, city, workingNow, rosterStatus, performanceScore, children, className, ariaLabel }: { dancerId: string; stageName: string; city?: string; workingNow?: boolean; rosterStatus?: Profile["rosterStatus"]; performanceScore?: Profile["performanceScore"]; children?: ReactNode; className?: string; ariaLabel?: string }) {
  const openVenueProfile = useContext(VenueProfileContext);
  const syncRosterStatus = openVenueProfile?.syncRosterStatus;
  const syncPerformanceScore = openVenueProfile?.syncPerformanceScore;
  const scoreValue = performanceScore?.value;
  const scorePeriod = performanceScore?.period;
  const scoreEarly = performanceScore?.early;
  const [selection, setSelection] = useState<ProfileSelection | null>(null);
  const open = selection?.id === dancerId;
  const close = useCallback(() => setSelection(null), []);
  const { profile, error, fail, prepare, cancelPreparation } = useStaffProfile(dancerId, open && !openVenueProfile, close, selection?.photoUrl);
  useEffect(() => {
    if (rosterStatus !== undefined) syncRosterStatus?.(dancerId, rosterStatus);
  }, [dancerId, rosterStatus, syncRosterStatus]);
  useEffect(() => {
    if (scoreValue !== undefined && scorePeriod && scoreEarly !== undefined) syncPerformanceScore?.(dancerId, { value: scoreValue, period: scorePeriod, early: scoreEarly });
  }, [dancerId, scoreValue, scorePeriod, scoreEarly, syncPerformanceScore]);
  return <div className="ir-profile-control ir-staff"><button type="button" className={className}
    onPointerDown={event => { if (event.isPrimary && event.button === 0) (openVenueProfile?.prepare || prepare)(dancerId); }}
    onPointerCancel={openVenueProfile?.cancelPreparation || cancelPreparation}
    onClick={event => {
      const sourceCard = event?.currentTarget;
      const card = { id: dancerId, stageName, city, workingNow, photoUrl: selectedCardPhoto(sourceCard), sourceCard, rosterStatus, performanceScore };
      if (openVenueProfile) openVenueProfile.open(card);
      else setSelection(card);
    }} aria-label={ariaLabel || `View ${stageName} profile`} aria-busy={open && !profile}>{children || "View profile"}</button>{error ? <small role="status">{error}</small> : null}{!openVenueProfile ? <ClubProfileDialog profile={profile ? { ...profile, rosterStatus, performanceScore } : null} profileId={open ? dancerId : ""} loadingIdentity={selection} onError={fail} onClose={close} /> : null}</div>;
}
