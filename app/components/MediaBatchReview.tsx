"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { requestAdminJson } from "../admin/admin-session";
import { requestDashboardJson } from "../dashboard/dashboard-session";
import VenueGridImage from "../dashboard/VenueGridImage";
import MediaReviewDancerCard, { mediaItemCount } from "./MediaReviewDancerCard";
import RefreshButton from "./RefreshButton";
import StableVideo from "./StableVideo";
import { createReviewPreviewCache } from "@/src/lib/review-preview-cache";
import "../dashboard/venue-dancer-grid.css";
import "./media-batches.css";

type Choice = { decision: "approved" | "rejected"; notes: string };
type Summary = { id: string; revision: string; stage_name: string; venue_name: string; item_count: number; created_at: string; previewUrl?: string };
type Item = { key: string; kind: string; label: string; previewUrl: string; posterUrl: string; withdrawn: boolean;
  resolved: boolean; editable: boolean; club?: Choice; admin?: Choice };
type Batch = { id: string; revision: string; state: string; total: number; unreviewed: number; items: Item[]; avatarUrl?: string; profileApprovedByClub: boolean };
export type ReviewProgress = (pending: number | null, batchRevisions?: Record<string, string>) => void;
type Props = { role: "venue" | "admin"; active?: boolean; dancerId?: string; venueId?: string; waitingHours?: string; refreshKey?: string | null;
  onRefreshFiles?: () => void; filesBusy?: boolean;
  profileReview?: boolean; locked?: boolean; onCountChange?: (count: number) => void; onPendingChange?: ReviewProgress;
  onBusyChange?: (busy: boolean) => void; onSubmitted?: (message: string) => void };
export default function MediaBatchReview(props: Props) {
  const { role, active = true, dancerId, venueId, waitingHours = "0", refreshKey, profileReview = false } = props;
  const [batches, setBatches] = useState<Summary[]>([]), [selected, setSelected] = useState("");
  const [queuePage, setQueuePage] = useState(0), [pageCount, setPageCount] = useState(0);
  const [loadedBatch, setBatch] = useState<(Batch & { view: string }) | null>(null), [offset, setOffset] = useState(0);
  const scope = JSON.stringify([role, venueId || "", dancerId || "", waitingHours]);
  const view = JSON.stringify([scope, queuePage, selected, offset]);
  const selectedSummary = batches.find(row => row.id === selected);
  const listHeading = useRef<HTMLHeadingElement>(null), selectionHeading = useRef<HTMLHeadingElement>(null);
  const lastOpened = useRef(""), cardButtons = useRef<Record<string, HTMLButtonElement | null>>({});
  const loadedView = useRef("");
  const backgroundRead = useRef<AbortController | null>(null);
  const currentView = useRef(view); currentView.current = view;
  const batch = loadedBatch?.view === view ? loadedBatch : null;
  const [saving, setBusy] = useState(false), [loading, setLoading] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const busy = saving || Boolean(props.locked);
  const reviewed = useRef<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const callbacks = useRef(props); callbacks.current = props;
  const action = useRef(false), read = useRef<AbortController | null>(null);
  const mutation = useRef<AbortController | null>(null);
  const previewCache = useRef(createReviewPreviewCache());
  useEffect(() => {
    lastOpened.current = "";
    loadedView.current = "";
    previewCache.current.clear();
    reviewed.current = {};
    setQueuePage(0); setPageCount(0);
    setBatches([]); setSelected(""); setBatch(null); setOffset(0); setMessage(""); setBusy(false); setSubmitting(false);
    return () => {
      read.current?.abort(); mutation.current?.abort(); mutation.current = null; action.current = false;
      callbacks.current.onBusyChange?.(false);
    };
  }, [scope]);
  useEffect(() => {
    if (!lastOpened.current || !active) return;
    if (selected) selectionHeading.current?.focus({ preventScroll: true });
    else {
      (cardButtons.current[lastOpened.current] || listHeading.current)?.focus({ preventScroll: true });
      lastOpened.current = "";
    }
  }, [selected, active]);
  const request = useCallback((path: string, options: Omit<RequestInit, "headers"> & { headers?: Record<string, string>; timeoutMs?: number } = {}) => role === "admin"
    ? requestAdminJson(path, options) : requestDashboardJson(path, { ...options, expectedRole: "venue" }), [role]);
  const load = useCallback(async (countOnly = false, automatic = false) => {
    if (automatic && (action.current || callbacks.current.locked)) return;
    const silent = automatic && loadedView.current === view;
    read.current?.abort(); const controller = new AbortController(); read.current = controller;
    backgroundRead.current = silent ? controller : null;
    if (!silent) { setLoading(true); setError(""); callbacks.current.onPendingChange?.(null); }
    // Retry a transient read once. Saved decisions and submissions are never replayed.
    const get = async (path: string) => {
      for (let attempt = 0; ; attempt++) {
        try { return await request(path, { signal: controller.signal, cache: "no-store", timeoutMs: 15_000 }); }
        catch (error) {
          const status = error && typeof error === "object" && "status" in error ? Number(error.status) : 0;
          const transient = error instanceof TypeError || [408, 500, 502, 503, 504].includes(status)
            || (error instanceof Error && /We couldn't load this right now|Loading took too long|Failed to fetch|Load failed|NetworkError/i.test(error.message));
          if (controller.signal.aborted || attempt > 0 || !transient) throw error;
        }
      }
    };
    try {
      const query = new URLSearchParams(); if (dancerId) query.set("dancerId", dancerId); if (venueId && role === "admin") query.set("venueId", venueId);
      if (role === "admin" && waitingHours !== "0") query.set("hours", waitingHours);
      if (countOnly) query.set("countOnly", "1");
      else if (queuePage && !dancerId) query.set("page", String(queuePage));
      const list = await get(`/api/media-batches?${query}`);
      if (controller.signal.aborted) return;
      if (role === "venue" && venueId && list.venueId !== venueId) {
        throw Object.assign(new Error("Your club changed. Refresh the dashboard."), { status: 403 });
      }
      const count = list.count;
      if (!Number.isSafeInteger(count) || count < 0) throw new Error("Unable to load the pending media count.");
      callbacks.current.onCountChange?.(count);
      if (!profileReview) callbacks.current.onPendingChange?.(count);
      setError("");
      if (countOnly) return;
      const pages = Math.ceil((list.batchCount ?? list.batches.length) / 100);
      setPageCount(pages);
      if (queuePage > 0 && queuePage >= pages) {
        setSelected(""); setOffset(0); setBatches([]); setBatch(null); setQueuePage(Math.max(0, pages - 1));
        return;
      }
      if (selected && list.batches.some((row: Summary) => row.id === selected)) {
        const data = await get(`/api/media-batches?batchId=${selected}&offset=${offset}`);
        if (controller.signal.aborted) return;
        if (data.batch?.id !== selected) throw new Error("Unable to confirm this batch. Refresh before continuing.");
        setBatch({ ...data.batch, items: previewCache.current.apply(data.batch.items), view });
      } else {
        setBatch(null); setOffset(0);
        setSelected(role === "venue" && dancerId ? list.batches[0]?.id || "" : "");
      }
      // Publish the list and selected media together once both are confirmed.
      loadedView.current = view;
      setBatches(list.batches);
      setError("");
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e && typeof e === "object" && "status" in e && [401, 403].includes(Number(e.status))) {
        loadedView.current = ""; previewCache.current.clear();
        setBatches([]); setBatch(null); reviewed.current = {};
      }
      callbacks.current.onPendingChange?.(null);
      setError(e instanceof Error ? e.message : "Unable to load batches.");
    } finally {
      if (backgroundRead.current === controller) backgroundRead.current = null;
      if (read.current === controller) { read.current = null; setLoading(false); }
    }
  }, [request, dancerId, venueId, role, selected, offset, view, profileReview, queuePage, waitingHours]);
  const backgroundCounts = !active && role === "venue" && !dancerId && Boolean(props.onCountChange);
  function goToQueuePage(page: number) {
    read.current?.abort();
    setBatches([]);
    setQueuePage(page);
  }
  useEffect(() => {
    if (!active && !backgroundCounts) return;
    const refresh = () => {
      if (backgroundCounts && (document.visibilityState === "hidden" || read.current || action.current)) return;
      void load(backgroundCounts, true);
    };
    refresh();
    // Badges must stay current even if dashboard analytics fail or this tab is never opened.
    if (!backgroundCounts) return () => { read.current?.abort(); read.current = null; };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      read.current?.abort(); read.current = null;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [active, backgroundCounts, load, refreshKey]);
  useEffect(() => { callbacks.current.onBusyChange?.(saving); }, [saving]);
  useEffect(() => {
    if (!profileReview) return;
    const report = callbacks.current.onPendingChange;
    if (!active || read.current || loading || busy || error || (batches.length && !batch)) {
      report?.(null);
      return;
    }
    if (batch) {
      if (batch.unreviewed === 0) reviewed.current[batch.id] = batch.revision;
      else delete reviewed.current[batch.id];
    }
    const revisions: Record<string, string> = {};
    let pending = 0;
    for (const row of batches) {
      const revision = row.id === batch?.id ? batch.revision : row.revision;
      if (revision && reviewed.current[row.id] === revision) revisions[row.id] = revision;
      else pending += row.id === batch?.id ? Math.max(1, batch.unreviewed) : Math.max(1, row.item_count);
    }
    report?.(pending, pending === 0 ? revisions : undefined);
  }, [profileReview, active, batch, batches, loading, busy, error]);

  async function perform(item?: Item, decision?: Choice["decision"]) {
    if (!batch || currentView.current !== view || action.current || busy || loading || (profileReview && !item)) return;
    // A decision takes precedence over a scheduled read. The server verifies
    // the displayed revision before applying it.
    if (read.current && read.current !== backgroundRead.current) return;
    backgroundRead.current?.abort(); backgroundRead.current = null; read.current = null;
    action.current = true; setBusy(true); setSubmitting(!item); setError(""); setMessage("");
    const controller = new AbortController(); mutation.current = controller;
    try {
      const result = await request("/api/media-batches", { method: "POST", signal: controller.signal, timeoutMs: item ? 30_000 : 285_000, headers: { "content-type": "application/json" }, body: JSON.stringify({
        action: item ? "save" : "submit", batchId: batch.id, revision: batch.revision,
        ...(item ? { key: item.key, decision, notes: (role === "venue" ? item.club : item.admin)?.notes ?? "" } : {}),
      }) });
      if (controller.signal.aborted || currentView.current !== view) return;
      if (result.id !== batch.id) throw new Error("Unable to confirm the saved batch. Refresh before continuing.");
      if (item) {
        setBatch(current => current?.view === view ? ({ ...current, revision: result.revision,
          unreviewed: Math.max(0, current.unreviewed - ((role === "venue" ? item.club : item.admin)?.decision ? 0 : 1)),
          items: current.items.map(row => row.key === item.key ? { ...row, [role === "venue" ? "club" : "admin"]: { decision, notes: (role === "venue" ? item.club : item.admin)?.notes ?? "" } } : row),
        }) : current);
        setMessage("Decision saved.");
      } else {
        const text = role === "venue" ? result.state === "completed"
          ? "Media review complete."
          : "Review submitted. New media is awaiting MyDancr approval."
          : "Review submitted. The dancer will receive one result email.";
        setMessage(text); callbacks.current.onSubmitted?.(text); setSelected(""); setBatch(null); setOffset(0);
        await load();
      }
    } catch (e) { if (!controller.signal.aborted && currentView.current === view) setError(e instanceof Error ? e.message : "Your choices are saved. Refresh and try submitting again."); }
    finally { if (mutation.current === controller) { mutation.current = null; action.current = false; setBusy(false); setSubmitting(false); } }
  }
  if (!active) return null;
  const title = "Review media";
  const submitLabel = role === "admin" ? "Submit media review" : "Submit review";
  return <section className="media-batch-review" aria-label={title} data-review-open={selected ? true : undefined} aria-busy={loading || busy}>
    {selected && !(role === "venue" && dancerId) && <div className="media-batch-context">
      <button type="button" data-step-back="" disabled={busy} onClick={() => { setSelected(""); setBatch(null); setOffset(0); setMessage(""); }}>All submissions</button>
      <h2 ref={selectionHeading} tabIndex={-1}>{selectedSummary?.stage_name}</h2>
      <p>{selectedSummary?.venue_name}</p>
    </div>}
    <div className="media-batch-toolbar"><h3 ref={listHeading} tabIndex={-1}>{title}</h3><RefreshButton
      label={props.onRefreshFiles ? "Refresh media reviews" : "Refresh media batches"}
      busy={loading || props.filesBusy} disabled={busy} onClick={() => { void load(); props.onRefreshFiles?.(); }} /></div>
    {role === "admin" && batch?.profileApprovedByClub && <p><strong>Profile approved by club</strong></p>}
    {batch && <p>{profileReview ? "Approve or reject each item before approving the dancer." : <>Approve or reject each item, then tap <strong>{submitLabel}</strong>.</>}</p>}
    {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
    {role === "admin" && message && !selected && !loading && !busy && !error && batches.length > 0 &&
      <button type="button" className="admin-continue" onClick={() => {
        lastOpened.current = batches[0].id; setMessage(""); setSelected(batches[0].id); setOffset(0);
      }}>Next review · {batches[0].stage_name} →</button>}
    {!selected && !loading && !batches.length && !error && <p>No submitted media waiting for review.</p>}
    {!selected && !(role === "venue" && dancerId) && <div className="media-batch-grid venue-dancer-grid" aria-label="Dancer media submissions">{batches.map((row, index) => {
      const date = new Date(row.created_at).toLocaleDateString();
      return <MediaReviewDancerCard key={row.id} name={row.stage_name} label={row.venue_name} count={row.item_count}
        subtitle={<time dateTime={row.created_at}>{date}</time>}
        portrait={<span className="venue-card-photo" aria-hidden="true"><VenueGridImage src={row.previewUrl} gridIndex={index} /></span>}
        buttonRef={node => { cardButtons.current[row.id] = node; }} disabled={busy}
        accessibleLabel={`Review ${row.stage_name}: ${mediaItemCount(row.item_count)} for ${row.venue_name}, submitted ${date}`}
        onOpen={() => { lastOpened.current = row.id; setMessage(""); setSelected(row.id); setOffset(0); }} />;
    })}</div>}
    {!selected && !dancerId && pageCount > 1 && <nav className="media-batch-toolbar" aria-label="Media submission pages">
      <button type="button" disabled={busy || loading || queuePage === 0} onClick={() => goToQueuePage(queuePage - 1)}>Previous page</button>
      <span>Page {queuePage + 1} of {pageCount}</span>
      <button type="button" disabled={busy || loading || queuePage + 1 >= pageCount} onClick={() => goToQueuePage(queuePage + 1)}>Next page</button>
    </nav>}
    {profileReview && batches.length > 1 && <label>Media batch <select value={selected} disabled={busy || loading}
      onChange={event => { setOffset(0); setSelected(event.target.value); setMessage(""); }}>
      {batches.map((row, index) => <option key={row.id} value={row.id}>Batch {index + 1} of {batches.length}</option>)}
    </select></label>}
    {batch && <>
      {batch.avatarUrl && <div className="media-batch-avatar"><img src={batch.avatarUrl} alt="" /><span>Avatar</span></div>}
      <p aria-live="polite">{batch.unreviewed ? `${batch.unreviewed} left to review` : profileReview ? "All items in this batch reviewed." : "Ready to submit."}</p>
      <div className="media-batch-grid venue-dancer-grid">{batch.items.map(item => {
        const choice = role === "venue" ? item.club : item.admin;
        return <article key={item.key}>
          <div className="venue-card-portrait media-batch-preview">
            {item.previewUrl ? item.kind === "video" ? <StableVideo src={item.previewUrl} poster={item.posterUrl || undefined} aria-label={item.label} controls playsInline preload="metadata" />
              : <a href={item.previewUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open full ${item.label.toLowerCase()}`}><img src={item.previewUrl} alt={item.label} loading="lazy" /></a>
              : <p>{item.withdrawn ? "Removed or changed since submission." : "Preview unavailable. Refresh before approving."}</p>}
            <h4 className="media-batch-label">{item.label}</h4>
          </div>
          {!item.editable && !item.withdrawn && <p>{item.resolved ? "Already approved by MyDancr." : "Not approved for this club."}</p>}
          {item.editable &&
            <div className="media-batch-choices"><button type="button" aria-pressed={choice?.decision === "approved"} data-refresh-disabled={loading && !busy && Boolean(item.previewUrl) || undefined} disabled={busy || loading || !item.previewUrl} onClick={() => void perform(item, "approved")}>{choice?.decision === "approved" ? "Approved" : "Approve"}</button>
              <button type="button" aria-pressed={choice?.decision === "rejected"} data-refresh-disabled={loading && !busy || undefined} disabled={busy || loading} onClick={() => void perform(item, "rejected")}>{choice?.decision === "rejected" ? "Rejected" : "Reject"}</button></div>}
          {role === "admin" && item.club?.notes && <p>Club note: {item.club.notes}</p>}
        </article>;
      })}</div>
      <div className="media-batch-toolbar"><button type="button" data-refresh-disabled={loading && !busy && offset > 0 || undefined} disabled={busy || loading || offset === 0} onClick={() => setOffset(n => Math.max(0, n - 12))}>Previous</button>
        <span>{offset + 1}–{Math.min(offset + 12, batch.total)} of {batch.total}</span><button type="button" data-refresh-disabled={loading && !busy && offset + 12 < batch.total || undefined} disabled={busy || loading || offset + 12 >= batch.total} onClick={() => setOffset(n => n + 12)}>Next</button></div>
      {!profileReview && <button className="media-batch-submit" type="button" aria-busy={submitting} data-refresh-disabled={loading && !busy && batch.unreviewed === 0 || undefined} disabled={busy || loading || batch.unreviewed > 0} onClick={() => void perform()}>{submitting ? "Submitting…" : busy ? "Saving…" : submitLabel}</button>}
    </>}
  </section>;
}
