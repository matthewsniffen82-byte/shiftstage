"use client";

import { formatEventTime } from "@/src/lib/dancr/display-time";
import { DashboardEmptyState } from "../components/DashboardEmptyState";
import { confirmDashboardAction } from "../components/dashboard-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { InternalRoster, VenueRosterProfileButton } from "../internal/InternalRoster";
import { VenueDashboardIcon } from "./VenueDashboardIdentity";
import VenueGridImage from "./VenueGridImage";
import "./venue-dancer-grid.css";
import { getVenueRosterEntries, filterRosterChannel, rosterChannelVisibility, sortVenueRosterEntries, type VenueRosterSort, type VenueRosterChannel, type VenueDancerAffiliation as DancerAffiliation } from "@/src/lib/dancr/venue-roster";
import {
  readDashboardAccessToken,
  requestVenueDancerVerificationsJson,
  requestVenueNfcSupportJson,
  requestVenueNfcTagsJson,
} from "./dashboard-session";

type NfcTag = {
  id: string;
  venueId: string;
  type: "dressing_room";
  label: string;
  status: "active" | "disabled" | "revoked";
  lastTappedAt: string | null;
  tapCount: number;
  lastScannedAt: string | null;
  scanCount: number;
  createdAt: string;
};

type VenueNfcLoadOptions = {
  silent?: boolean;
};

const EMPTY_ROSTER: Array<Record<string, unknown>> = [];

async function settleVenueNfcRequest<T>(request: () => Promise<T>): Promise<PromiseSettledResult<T>> {
  try {
    return { status: "fulfilled", value: await request() };
  } catch (reason) {
    return { status: "rejected", reason };
  }
}

export default function VenueNfcTagPanel({
  initialAffiliations = EMPTY_ROSTER,
  workingNow = EMPTY_ROSTER,
  sampleTableRequests = false,
  timeZone,
  workingOnly,
  onWorkingOnlyChange,
  canManageRoster = false,
  canRequestSupport = false,
  onAccessRemoved,
  active = true,
  view = "all",
}: {
  active?: boolean;
  view?: "all" | "roster" | "tools";
  initialAffiliations?: Array<Record<string, unknown>>;
  workingNow?: Array<Record<string, unknown>>;
  sampleTableRequests?: boolean;
  timeZone: string;
  workingOnly: boolean;
  onWorkingOnlyChange: (workingOnly: boolean) => void;
  canManageRoster?: boolean;
  canRequestSupport?: boolean;
  onAccessRemoved?: (affiliation: DancerAffiliation) => void;
}) {
  const [tags, setTags] = useState<NfcTag[]>([]);
  const [affiliations, setAffiliations] = useState<DancerAffiliation[]>(initialAffiliations as DancerAffiliation[]);
  const [status, setStatus] = useState("");
  const [loadError, setLoadError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [channel, setChannel] = useState<VenueRosterChannel>("all");
  const [sortOrder, setSortOrder] = useState<VenueRosterSort>("asc");
  const rosterRef = useRef<HTMLDetailsElement>(null);
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(50);
  const [testingTagId, setTestingTagId] = useState("");
  const [testStatus, setTestStatus] = useState("");
  const testBaselineRef = useRef(0);
  const testStartedAt = useRef(0);
  const hasLoaded = useRef(false);
  const [supportTagId, setSupportTagId] = useState("");
  const [supportType, setSupportType] = useState<"damaged" | "lost" | "relocate" | "replacement">("damaged");
  const [supportNotes, setSupportNotes] = useState("");
  const [supportFeedback, setSupportFeedback] = useState<{ kind: "success" | "error"; message: string } | null>(null);
  const supportSubmissionRef = useRef<{ payload: string; id: string } | null>(null);
  const mountedRef = useRef(false);
  const loadInFlightRef = useRef<Promise<void> | null>(null);
  const loadSequenceRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const savingRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!savingRef.current) setAffiliations(initialAffiliations as DancerAffiliation[]);
  }, [initialAffiliations]);

  useEffect(() => {
    if (rosterRef.current && ["#venue-dancer-roster", "#venue-working-now"].includes(window.location.hash)) rosterRef.current.open = true;
  }, [workingOnly]);

  const load = useCallback(({ silent = false }: VenueNfcLoadOptions = {}) => {
    if (!mountedRef.current || savingRef.current) return Promise.resolve();
    if (!readDashboardAccessToken("venue")) {
      loadSequenceRef.current += 1;
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      loadInFlightRef.current = null;
      setIsLoading(false);
      if (!silent) setLoadError("Sign in required.");
      return Promise.resolve();
    }
    if (loadInFlightRef.current) return loadInFlightRef.current;
    const requestId = ++loadSequenceRef.current;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    if (!silent) setIsLoading(true);

    const request = (async () => {
      const tagResult = await settleVenueNfcRequest(() => view === "roster" ? Promise.resolve({ tags: [] }) : requestVenueNfcTagsJson({
        cache: "no-store",
        fallbackMessage: "Unable to load assigned tags.",
        signal: controller.signal,
      }));
      if (!mountedRef.current || controller.signal.aborted || requestId !== loadSequenceRef.current) return;
      const rosterResult = await settleVenueNfcRequest(() => view === "tools" ? Promise.resolve({ affiliations: [] }) : requestVenueDancerVerificationsJson("", {
        cache: "no-store",
        fallbackMessage: "Unable to load the verified dancer roster.",
        signal: controller.signal,
      }));
      if (!mountedRef.current || controller.signal.aborted || requestId !== loadSequenceRef.current) return;

      if (tagResult.status === "fulfilled") setTags((tagResult.value.tags || []).filter((tag: NfcTag) => tag.type === "dressing_room"));
      if (rosterResult.status === "fulfilled") setAffiliations(rosterResult.value.affiliations || []);
      if (tagResult.status === "fulfilled" && rosterResult.status === "fulfilled") { hasLoaded.current = true; setLoadError(""); }
      if (silent) return;

      if (tagResult.status === "rejected") {
        setLoadError(tagResult.reason instanceof Error ? tagResult.reason.message : "Unable to load assigned tags.");
        return;
      }
      if (rosterResult.status === "rejected") {
        setLoadError(rosterResult.reason instanceof Error ? rosterResult.reason.message : "Unable to load the verified dancer roster.");
        return;
      }
      setStatus("");
    })().finally(() => {
      if (requestId !== loadSequenceRef.current) return;
      loadAbortRef.current = null;
      loadInFlightRef.current = null;
      if (mountedRef.current && !silent) setIsLoading(false);
    });

    loadInFlightRef.current = request;
    return request;
  }, [view]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSequenceRef.current += 1;
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      loadInFlightRef.current = null;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      actionAbortRef.current = null;
      savingRef.current = false;
    };
  }, [load]);

  useEffect(() => {
    if (!active || testingTagId) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      void load({ silent: hasLoaded.current });
    };
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [active, testingTagId, load]);

  useEffect(() => {
    if (!active || !testingTagId) return;
    const startedAt = testStartedAt.current;
    let checkInFlight = false;
    const controller = new AbortController();
    async function checkTap() {
      if (controller.signal.aborted || document.visibilityState !== "visible" || checkInFlight) return;
      if (!readDashboardAccessToken("venue")) return;
      checkInFlight = true;
      try {
        const data = await requestVenueNfcTagsJson({
          cache: "no-store",
          fallbackMessage: "Unable to check tag activity.",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const nextTags = ((data.tags || []) as NfcTag[]).filter((tag) => tag.type === "dressing_room");
        setTags(nextTags);
        const tested = nextTags.find((tag) => tag.id === testingTagId);
        if (tested && tested.scanCount > testBaselineRef.current) {
          setTestingTagId("");
          setTestStatus(`Test confirmed. ${tested.label} recorded the phone tap.`);
          return;
        }
        if (Date.now() - startedAt >= 60_000) {
          setTestingTagId("");
          setTestStatus("No phone tap was detected within 60 seconds. Unlock the phone, make sure contactless reading is enabled, and try again—or request support.");
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setTestingTagId("");
        setTestStatus(error instanceof Error ? error.message : "Unable to check tag activity.");
      } finally {
        checkInFlight = false;
      }
    }
    void checkTap();
    const timer = window.setInterval(checkTap, 3_000);
    document.addEventListener("visibilitychange", checkTap);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkTap);
    };
  }, [active, testingTagId]);

  async function removeAccess(affiliation: DancerAffiliation) {
    if (!canManageRoster || savingRef.current) return;
    const dancerName = affiliation.dancer?.stageName || "this dancer";
    if (!await confirmDashboardAction(`Remove ${dancerName} from this club? Their affiliation and current appearances at this club will end on the club roster and public MyDancr. Their account and media stay intact. Your club must allow a new tap before they can reconnect.`, "Remove dancer", true)) return;
    if (!readDashboardAccessToken("venue")) return setStatus("Sign in required.");
    if (!mountedRef.current) return;
    const requestId = ++actionSequenceRef.current;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    savingRef.current = true;
    loadSequenceRef.current += 1;
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    loadInFlightRef.current = null;
    setIsLoading(false);
    setIsSaving(true);
    try {
      await requestVenueDancerVerificationsJson("", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ affiliationId: affiliation.id, reason: "Club removed dancer check-in access." }),
        fallbackMessage: "Unable to remove check-in access.",
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted || requestId !== actionSequenceRef.current) return;
      setAffiliations((current) => current.map((item) => item.id === affiliation.id ? { ...item, status: "revoked", reentryBlocked: true } : item));
      onAccessRemoved?.(affiliation);
      setStatus(`${dancerName}'s affiliation with this club ended. Their account is preserved. Your club must allow a new tap before they can reconnect.`);
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || requestId !== actionSequenceRef.current) return;
      setStatus(error instanceof Error ? error.message : "Unable to remove check-in access.");
    } finally {
      if (requestId === actionSequenceRef.current) {
        actionAbortRef.current = null;
        savingRef.current = false;
        if (mountedRef.current) setIsSaving(false);
      }
    }
  }

  async function allowNewTap(affiliation: DancerAffiliation) {
    if (!canManageRoster || savingRef.current) return;
    if (!await confirmDashboardAction(`Allow ${affiliation.dancer?.stageName || "this dancer"} to reconnect using a new dancer check-in tap?`, "Allow new tap")) return;
    savingRef.current = true; setIsSaving(true);
    try {
      await requestVenueDancerVerificationsJson("", { method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ affiliationId: affiliation.id, action: "allow_new_tap" }), fallbackMessage: "Unable to allow a new tap." });
      if (!mountedRef.current) return;
      setAffiliations(current => current.map(item => item.id === affiliation.id ? { ...item, reentryBlocked: false } : item));
      setStatus("A new tap is allowed. The dancer must tap the club’s dancer check-in tag to reconnect.");
    } catch (error) { if (mountedRef.current) setStatus(error instanceof Error ? error.message : "Unable to allow a new tap."); }
    finally { savingRef.current = false; if (mountedRef.current) setIsSaving(false); }
  }

  function startTapTest(tag: NfcTag) {
    testStartedAt.current = Date.now();
    testBaselineRef.current = tag.scanCount;
    setTestStatus(`Ready to test ${tag.label}. Hold an unlocked phone near the physical tag within 60 seconds.`);
    setTestingTagId(tag.id);
  }

  async function sendSupportRequest() {
    if (!canRequestSupport || savingRef.current) return;
    if (!readDashboardAccessToken("venue")) return setSupportFeedback({ kind: "error", message: "Sign in required." });
    if (!supportTagId) return setSupportFeedback({ kind: "error", message: "Choose an assigned tag." });
    if (!mountedRef.current) return;
    setSupportFeedback(null);
    const requestId = ++actionSequenceRef.current;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    savingRef.current = true;
    loadSequenceRef.current += 1;
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    loadInFlightRef.current = null;
    setIsLoading(false);
    setIsSaving(true);
    try {
      const payload = JSON.stringify({ tagId: supportTagId, requestType: supportType, notes: supportNotes.trim() });
      if (supportSubmissionRef.current?.payload !== payload) {
        supportSubmissionRef.current = { payload, id: crypto.randomUUID() };
      }
      const submission = supportSubmissionRef.current;
      const data = await requestVenueNfcSupportJson({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tagId: supportTagId, requestType: supportType, notes: supportNotes.trim(), requestId: submission.id }),
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted || requestId !== actionSequenceRef.current) return;
      if (data.supportRequest?.id !== submission.id) throw new Error("The request could not be confirmed. Try again with the same details.");
      supportSubmissionRef.current = null;
      setSupportFeedback({ kind: "success", message: `MyDancr received your support request for ${tags.find((tag) => tag.id === supportTagId)?.label || "this tag"}.` });
      setSupportTagId("");
      setSupportNotes("");
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || requestId !== actionSequenceRef.current) return;
      setSupportFeedback({ kind: "error", message: error instanceof Error ? error.message : "Unable to request tag support." });
    } finally {
      if (requestId === actionSequenceRef.current) {
        actionAbortRef.current = null;
        savingRef.current = false;
        if (mountedRef.current) setIsSaving(false);
      }
    }
  }

  const activeAffiliations = affiliations.filter((item) => item.status === "active");
  const workingCount = workingNow.length;
  const rosterEntries = sortVenueRosterEntries(filterRosterChannel(getVenueRosterEntries(affiliations, workingNow, search, workingOnly), channel), sortOrder);
  const loadFailure = loadError && !isLoading && <p className="dashboard-error" role="alert">
    {loadError} <button type="button" className="dashboard-retry" disabled={isSaving} onClick={() => void load()}>Try again</button>
  </p>;
  const isRosterLoading = isLoading && !workingOnly && !activeAffiliations.length;

  const roster = <>
      <details className="venue-nfc-roster" ref={rosterRef} open={view === "roster" || undefined}>
        <summary className="venue-nfc-roster-head" hidden={view === "roster"}>
          <VenueDashboardIcon section="roster" />
          <span><strong>Dancer roster</strong><small>Dancer check-in tags set working status.</small></span>
          <b>{isLoading && !activeAffiliations.length ? "…" : `${activeAffiliations.length} affiliated`}</b>
        </summary>
        <div className="venue-roster-content venue-card-region">
        <div className="venue-roster-controls">
        <label className="venue-roster-search">
          Search dancers
          <input type="search" value={search} placeholder="Stage name" onChange={(event) => { setSearch(event.target.value); setVisibleCount(50); }} />
        </label>
        <label className="venue-roster-sort">
          Sort dancers
          <select value={sortOrder} onChange={(event) => { setSortOrder(event.target.value as VenueRosterSort); setVisibleCount(50); }}>
            <option value="asc">Name: A–Z</option>
            <option value="desc">Name: Z–A</option>
          </select>
        </label>
        </div>
        <div className="venue-roster-filters" role="group" aria-label="Filter affiliated dancers">
          <button type="button" aria-pressed={!workingOnly} onClick={() => { onWorkingOnlyChange(false); setVisibleCount(50); }}>All affiliated <b>{activeAffiliations.length}</b></button>
          <button type="button" aria-pressed={workingOnly} onClick={() => { onWorkingOnlyChange(true); setVisibleCount(50); }}>Working Now <b>{workingCount}</b></button>
        </div>
        <div className="venue-roster-filters" role="group" aria-label="Filter by current shift visibility">
          {(["all", "internal", "external"] as const).map(value => <button key={value} type="button" aria-pressed={channel === value} onClick={() => { setChannel(value); setVisibleCount(50); }}>{value === "all" ? "All channels" : value === "internal" ? "Internal" : "External"}</button>)}
        </div>
        <small>Internal means the club roster. External means public on MyDancr. Dancers can appear in both lists.</small>
        <p className="venue-roster-results" role="status">{isRosterLoading ? "Loading dancers…" : `${rosterEntries.length} ${rosterEntries.length === 1 ? "dancer" : "dancers"}${search.trim() ? " matching your search" : workingOnly ? " working now" : " affiliated"}`}</p>
        <div className="venue-dancer-grid" aria-label="Dancer roster cards">
        {rosterEntries.slice(0, visibleCount).map(({ id, affiliation, dancer, checkIn }, index) => {
          const visibility = rosterChannelVisibility(affiliation);
          const rosterStatus = visibility.internal && visibility.external ? "Internal + External"
            : visibility.internal ? "Internal only"
            : visibility.external ? "External only"
            : affiliation?.status === "active" ? "Affiliated" : null;
          const checkedInAt = typeof checkIn?.checkedInAt === "string" && Number.isFinite(Date.parse(checkIn.checkedInAt)) ? checkIn.checkedInAt : null;
          const identity = <span className="venue-card-portrait">
              <span className="venue-card-photo" aria-hidden="true">
                  <VenueGridImage src={dancer?.mainPhotoUrl || dancer?.avatarUrl} srcSet={dancer?.mainPhotoUrl ? undefined : dancer?.avatarSrcSet || undefined} sizes="(max-width: 620px) 30vw, 320px" gridIndex={index} />
              </span>
              <span className="venue-card-caption">
                <strong>{dancer?.stageName || "Dancer"}</strong>
                {rosterStatus ? <small>{rosterStatus}</small> : null}
                <span className="venue-card-status" data-state={checkIn ? "working" : "inactive"}>{checkIn ? "● Working Now" : "Not working now"}</span>
              </span>
            </span>;
          return (
          <article className="venue-dancer-card" key={id}>
            {affiliation?.canViewProfile && affiliation.dancerId
              ? <VenueRosterProfileButton dancerId={affiliation.dancerId} stageName={dancer?.stageName || "Dancer"} city={dancer?.city} workingNow={!!checkIn} rosterStatus={rosterStatus} className="ir-profile-link venue-card-profile">{identity}</VenueRosterProfileButton>
              : identity}
            <details className="venue-card-menu" name="venue-card-details"><summary className="dashboard-menu-trigger" aria-label={`Details for ${dancer?.stageName || "dancer"}`} title="Dancer details"><span className="dashboard-menu-dots" aria-hidden="true">•••</span></summary>
            <div className="venue-card-popover"><div className="venue-card-details">
              <strong>{dancer?.stageName || "Dancer"}</strong>
              <span className="venue-card-status" data-state={checkIn ? "working" : "inactive"}>{checkIn ? "● Working Now" : "Not working now"}</span>
              {visibility.internal || visibility.external ? <small>{rosterStatus}</small> : null}
              {checkedInAt ? <small>Checked in · <time dateTime={checkedInAt}>{formatEventTime(checkedInAt, timeZone)}</time></small> : null}
              {dancer?.city ? <small>{dancer.city}</small> : null}
            </div>
            <div className="venue-card-actions">
              {canManageRoster && affiliation ? (
                <button className="venue-nfc-remove-access" type="button" disabled={isSaving}
                  aria-label={`Remove ${affiliation.dancer?.stageName || "dancer"} from the club roster and public MyDancr at this club`} onClick={() => removeAccess(affiliation)}>
                  Remove access
                </button>
              ) : null}
            </div></div></details>
          </article>
          );
        })}
        </div>
        {loadFailure}
        {!loadError && !isRosterLoading && !rosterEntries.length ? <DashboardEmptyState
          title={search.trim() || channel !== "all" ? "No dancers match these filters" : workingOnly ? "No dancers are working now" : "No affiliated dancers yet"}
          action={(search.trim() || channel !== "all" || workingOnly) && <button type="button" onClick={() => {
            setSearch(""); setChannel("all"); onWorkingOnlyChange(false); setVisibleCount(50);
          }}>Clear filters</button>}>
          {search.trim() || channel !== "all" || workingOnly ? "Try viewing all affiliated dancers." : "Dancers appear here after they use this club’s check-in tag."}
        </DashboardEmptyState> : null}
        {rosterEntries.length > visibleCount ? <button type="button" onClick={() => setVisibleCount((count) => count + 50)}>Show more dancers ({rosterEntries.length - visibleCount} remaining)</button> : null}
        </div>
      </details>
      {canManageRoster && affiliations.some(item => item.status === "revoked" && item.reentryBlocked) ? <details>
        <summary>Removed dancers</summary>
        <p>Only allow a new tap when the dancer has your club’s permission to return.</p>
        {affiliations.filter(item => item.status === "revoked" && item.reentryBlocked).map(item => <div className="venue-nfc-dancer" key={item.id}>
          <span>{item.dancer?.stageName || "Dancer"}</span>
          <button type="button" disabled={isSaving} onClick={() => void allowNewTap(item)}>Allow new tap</button>
        </div>)}
      </details> : null}
      {status ? <p role="status">{status}</p> : null}
      </>;

  return (
    <article className="info-panel venue-nfc-panel" id={view === "roster" ? undefined : "venue-nfc-tags"}>
      {view === "roster" ? roster : view === "all" ? <InternalRoster operationsOnly sampleTableRequests={sampleTableRequests} roster={roster} /> : null}
      {view !== "roster" && <details className="venue-roster-stickers">
        <summary><VenueDashboardIcon section="stickers" />Dancer Check-In Tags <span>{tags.length} assigned</span></summary>
      {tags.length ? <div className="nfc-tag-list" aria-label="Assigned check-in tags">
        {tags.map((tag) => (
          <section key={tag.id} className={`nfc-tag-row ${tag.status}`}>
            <div>
              <span>Dancer check-in</span>
              <strong>{tag.label}</strong>
              <small>{tag.scanCount} phone {tag.scanCount === 1 ? "read" : "reads"} · {tag.tapCount} completed {tag.tapCount === 1 ? "action" : "actions"}{tag.lastScannedAt ? ` · Last used ${formatEventTime(tag.lastScannedAt, timeZone)}` : " · Not used yet"}</small>
            </div>
            <div className="nfc-tag-actions">
              <b>{tag.status}</b>
              {tag.status === "active" ? <button type="button" disabled={Boolean(testingTagId)} onClick={() => startTapTest(tag)}>{testingTagId === tag.id ? "Listening…" : "Test"}</button> : null}
              {canRequestSupport ? <button type="button" disabled={isSaving} onClick={() => { setSupportFeedback(null); setSupportTagId(tag.id); }}>Support</button> : null}
            </div>
          </section>
        ))}
      </div> : null}
      {testStatus ? <p className="nfc-test-status" role="status">{testStatus}</p> : null}
      {supportTagId ? (
        <section className="nfc-support-form" aria-label="Check-in tag support request">
          <strong>Request support for {tags.find((tag) => tag.id === supportTagId)?.label || "tag"}</strong>
          <label>Issue
            <select value={supportType} disabled={isSaving} onChange={(event) => setSupportType(event.target.value as typeof supportType)}>
              <option value="damaged">Damaged</option>
              <option value="lost">Lost</option>
              <option value="relocate">Needs to move</option>
              <option value="replacement">Replacement needed</option>
            </select>
          </label>
          <label>Details<textarea value={supportNotes} disabled={isSaving} maxLength={1000} rows={3} onChange={(event) => setSupportNotes(event.target.value)} /></label>
          <div><button data-dancr-action="tertiary" type="button" disabled={isSaving} onClick={() => { supportSubmissionRef.current = null; setSupportFeedback(null); setSupportTagId(""); }}>Cancel</button><button data-dancr-action="primary" type="button" disabled={isSaving} aria-busy={isSaving} onClick={() => void sendSupportRequest()}>{isSaving ? "Sending…" : "Send request"}</button></div>
        </section>
      ) : null}
      {supportFeedback ? (
        <div className={`nfc-support-feedback is-${supportFeedback.kind}`} role={supportFeedback.kind === "success" ? "status" : "alert"} aria-atomic="true">
          {supportFeedback.kind === "success" ? <strong><span aria-hidden="true">✓ </span>Request sent</strong> : null}
          <span>{supportFeedback.message}</span>
        </div>
      ) : null}
      {view === "tools" && loadFailure}
      {!tags.length && !isLoading && !loadError ? <DashboardEmptyState title="No tags assigned">Assigned check-in tags will appear here.</DashboardEmptyState> : null}
      {view === "tools" && status ? <p role="status">{status}</p> : null}
      </details>}
      <style>{`
        .nfc-support-feedback{display:grid;gap:4px;margin-top:12px;padding:12px 14px;border:1px solid var(--dancr-color-success-medium);border-radius:11px;background:var(--dancr-color-success-soft);color:var(--dancr-color-text-primary);font-size:14px;line-height:1.45;overflow-wrap:anywhere}
        .nfc-support-feedback.is-error{border-color:rgba(251,113,133,.3);background:rgba(159,18,57,.08);color:#fda4af}
        .venue-roster-content{display:grid;gap:8px;padding-top:10px}
        .venue-nfc-roster>summary[hidden]{display:none!important}
        .venue-nfc-roster:not([open])>.venue-roster-content{display:none}
        .venue-roster-controls{display:grid;grid-template-columns:minmax(0,1fr) minmax(140px,180px);gap:12px;align-items:end}
        .venue-roster-sort{display:grid;gap:6px;margin:10px 0 4px;color:var(--dancr-color-text-muted);font-size:12px;font-weight:700}
        .venue-roster-sort select{width:100%;min-height:44px;box-sizing:border-box;padding:10px 12px;border:1px solid var(--dancr-color-border);border-radius:10px;background:#111118;color:#f8fafc;font:inherit;font-size:16px}
        summary.venue-nfc-roster-head{cursor:pointer;list-style:none;min-height:48px}
        summary.venue-nfc-roster-head::-webkit-details-marker{display:none}
        summary.venue-nfc-roster-head>span{flex:1;min-width:140px}
        summary.venue-nfc-roster-head>b{white-space:nowrap}
        summary.venue-nfc-roster-head::after{content:"";width:8px;height:8px;flex:0 0 8px;border:solid var(--dancr-color-border);border-width:0 2px 2px 0;transform:rotate(45deg);margin:0 4px 4px}
        .venue-nfc-roster[open]>summary::after{transform:rotate(225deg);margin-top:8px}
        .venue-nfc-roster-head:focus-visible,.venue-roster-sort select:focus-visible{outline:2px solid var(--dancr-color-brand-primary);outline-offset:3px}
        @media(max-width:480px){.venue-roster-controls{grid-template-columns:minmax(0,1fr)}}
        .venue-roster-search{display:grid;gap:6px;margin:10px 0 4px;color:var(--dancr-color-text-muted);font-size:12px;font-weight:700}
        .venue-roster-search input{width:100%;min-width:0;box-sizing:border-box;min-height:44px;padding:10px 12px;border:1px solid var(--dancr-color-border);border-radius:10px;color:#f8fafc;background:#111118;font:inherit;font-size:16px}
        .venue-roster-search input:focus-visible,.venue-roster-actions a:focus-visible,.venue-roster-stickers summary:focus-visible{outline:2px solid var(--dancr-color-brand-primary);outline-offset:2px}
        .venue-roster-filters{display:flex;flex-wrap:wrap;gap:8px}
        .venue-roster-filters button{display:flex;gap:8px;align-items:center;font-size:12px!important}
        .venue-roster-filters button[aria-pressed="true"]{border-color:var(--dancr-color-brand-primary);background:rgba(109, 40, 255, 0.24)}
        .venue-roster-filters b{font-variant-numeric:tabular-nums;color:var(--dancr-color-text-muted)}
        .venue-roster-results{font-size:12px}
        .venue-roster-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
        .venue-roster-actions .venue-end-checkin{min-height:36px;padding:0 10px;font-size:11px;white-space:nowrap}
        .venue-roster-actions a{display:inline-flex;align-items:center;min-height:36px;padding:0 10px;border:1px solid var(--dancr-color-border);border-radius:10px;color:var(--dancr-color-text-primary);font-size:12px;font-weight:700;text-decoration:none}
        .venue-nfc-dancer-copy .venue-roster-working{color:var(--dancr-color-success);font-weight:700}
        .venue-nfc-dancer-avatar [data-dancer-avatar-border]>img{display:block;width:100%;height:100%;object-fit:cover;object-position:center top}
        .venue-roster-stickers{min-width:0;border-top:1px solid rgba(255,255,255,.1);padding-top:14px}
        .venue-roster-stickers summary{cursor:pointer;color:var(--dancr-color-text-primary);font-size:13px;font-weight:700}
        .venue-roster-stickers summary span{display:block;margin-top:4px;color:var(--dancr-color-text-muted);font-size:11px}
        .venue-roster-stickers[open]>.nfc-tag-list{margin-top:14px}
        .venue-nfc-roster-head{flex-wrap:wrap}
        .venue-nfc-dancer .venue-nfc-dancer-copy strong{white-space:normal;overflow-wrap:anywhere}
        @media(max-width:600px){.venue-nfc-panel .venue-nfc-dancer{grid-template-columns:minmax(0,1fr)}.venue-roster-actions{padding-left:58px}}
        @media(max-width:390px){.venue-roster-actions{padding-left:0}.venue-roster-actions>*{flex:1;justify-content:center}}
        .venue-nfc-roster:first-child{padding-top:0;border-top:0}
        .venue-nfc-panel{display:grid;gap:16px}.venue-nfc-panel h2,.venue-nfc-panel p{margin:4px 0}.venue-nfc-panel>div>p{color:var(--dancr-color-text-muted);line-height:1.45}.venue-nfc-roster-head span{display:grid;gap:3px}.venue-nfc-roster small{color:var(--dancr-color-text-muted);line-height:1.35}.venue-nfc-panel button{min-height:40px;padding:0 12px;border:1px solid rgba(255,255,255,.14);border-radius:10px;color:#f8fafc;background:rgba(255,255,255,.055);font:inherit;font-weight:700;cursor:pointer}.venue-nfc-panel button:focus-visible{outline:2px solid #6d28ff;outline-offset:2px}.venue-nfc-panel button:disabled{opacity:.6;cursor:wait}.nfc-tag-list{display:grid;gap:8px}.nfc-tag-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px;padding:13px;border:1px solid rgba(255,255,255,.1);border-radius:12px;background:rgba(255,255,255,.035)}.nfc-tag-row>div{display:grid;gap:2px}.nfc-tag-row span{color:var(--dancr-color-text-muted);font-size:9px;font-weight:700;letter-spacing:.12em;text-transform:uppercase}.nfc-tag-row small{color:var(--dancr-color-text-muted)}.nfc-tag-row b{color:var(--dancr-color-success);font-size:10px;text-transform:uppercase}.nfc-tag-row.disabled b,.nfc-tag-row.revoked b{color:var(--dancr-color-text-muted)}.nfc-tag-actions{display:flex!important;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}.nfc-tag-actions button{min-height:34px;font-size:11px}.nfc-test-status{padding:12px 14px;border:1px solid rgba(16,185,129,.3);border-radius:11px;color:#a7f3d0;background:rgba(16,185,129,.06)}.nfc-support-form{display:grid;gap:12px;padding:14px;border:1px solid #334155;border-radius:12px;background:#0b0b10}.nfc-support-form label{display:grid;gap:6px;color:#cbd5e1;font-size:12px;font-weight:700}.nfc-support-form select,.nfc-support-form textarea{width:100%;box-sizing:border-box;padding:11px;border:1px solid #334155;border-radius:9px;color:#f8fafc;background:#111118;font:inherit}.nfc-support-form>div{display:flex;gap:8px;flex-wrap:wrap}.venue-nfc-roster{display:grid;gap:8px;padding-top:14px;border-top:1px solid rgba(255,255,255,.1)}.venue-nfc-roster-head{display:flex;align-items:center;justify-content:space-between;gap:12px}.venue-nfc-roster-head>b{padding:6px 9px;border-radius:999px;color:var(--dancr-color-success);background:var(--dancr-color-success-soft);font-size:10px}.venue-nfc-dancer{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;padding:10px 11px;border:1px solid rgba(16,185,129,.16);border-radius:11px;background:rgba(16,185,129,.04)}.venue-nfc-dancer-identity{min-width:0;display:flex!important;align-items:center;gap:10px}.venue-nfc-dancer-avatar{width:48px;height:48px;display:grid!important;place-items:center;flex:0 0 48px;overflow:hidden;border-radius:50%;color:#f8fafc;background:#111118;font-weight:700}.venue-nfc-dancer-copy{min-width:0;display:grid!important;gap:3px}.venue-nfc-dancer-copy strong{overflow:hidden;color:#f8fafc;text-overflow:ellipsis;white-space:nowrap}.venue-nfc-remove-access{min-height:34px!important;padding:0 10px!important;border-color:rgba(251,113,133,.24)!important;color:#fda4af!important;background:rgba(159,18,57,.08)!important;font-size:11px!important;white-space:nowrap}.venue-nfc-remove-access:hover{border-color:rgba(251,113,133,.4)!important;background:rgba(159,18,57,.14)!important}.venue-nfc-roster>p{color:var(--dancr-color-text-muted)}@media(max-width:760px){.nfc-tag-row{grid-template-columns:1fr}.nfc-tag-actions{justify-content:flex-start}}@media(max-width:390px){.venue-nfc-dancer{gap:8px;padding:9px}.venue-nfc-dancer-avatar{width:44px;height:44px;flex-basis:44px}.venue-nfc-remove-access{padding:0 8px!important;font-size:10px!important}}
      `}</style>
    </article>
  );
}
