"use client";

import { DashboardEmptyState } from "../components/DashboardEmptyState";
import { useEffect, useRef, useState } from "react";
import { useDashboardHelpArea } from "../components/dashboard-help-scope";
import { requestDashboardJson } from "./dashboard-session";
import VenueGridImage from "./VenueGridImage";
import VenueMediaReviewPanel from "./VenueMediaReviewPanel";
import MediaReviewDancerCard, { mediaItemCount } from "../components/MediaReviewDancerCard";
import RefreshButton from "../components/RefreshButton";
import "./venue-media-review.css";

type ApprovalCard = { dancerId: string; stageName: string; city: string; status: "pending" | "rejected" | "media"; mediaCount: number; revision: string | null; expired: boolean; avatarUrl: string | null };

export default function VenueDancerApprovalPanel({ venueId, active, refreshKey, onCountChange }: {
  venueId: string; active: boolean; refreshKey?: string | null; onCountChange?: (count: number | null) => void;
}) {
  const [requests, setRequests] = useState<ApprovalCard[]>([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"approved" | "rejected" | "pending" | "">("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const selected = requests.find(row => row.dancerId === selectedId);
  useDashboardHelpArea(selected?.status === "media" ? "venue-media" : selected ? "venue-profile-review" : "venue-new-dancers", active);
  const [pendingMedia, setPendingMedia] = useState<number | null>(null);
  const [batchRevisions, setBatchRevisions] = useState<Record<string, string>>();
  const profileReview = selected?.status === "pending" && !selected.expired;
  const [mediaBusy, setMediaBusy] = useState(false);
  const loadedPage = useRef<string | null>(null);
  const action = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const lastCard = useRef<string | null>(null);
  const cards = useRef<Record<string, HTMLButtonElement | null>>({});
  useEffect(() => () => action.current?.abort(), []);
  useEffect(() => {
    if (selected?.dancerId) heading.current?.focus({ preventScroll: true });
    else if (lastCard.current) (cards.current[lastCard.current] || heading.current)?.focus({ preventScroll: true });
  }, [selected?.dancerId]);
  useEffect(() => {
    if (busy || mediaBusy) return;
    const controller = new AbortController();
    const page = `${venueId}:${offset}:${refresh}`;
    setLoading(active && loadedPage.current !== page);
    requestDashboardJson(`/api/venue/dancer-approvals?queue=all&offset=${offset}${active ? "" : "&countOnly=1"}`, { expectedRole: "venue", cache: "no-store", signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        if (data.venueId !== venueId) {
          loadedPage.current = null; onCountChange?.(null);
          setRequests([]); setSelectedId(""); setPendingMedia(null);
          throw new Error("Your club changed. Refresh the dashboard.");
        }
        if (!Number.isSafeInteger(data.count) || data.count < 0 || (active && !Array.isArray(data.requests))) throw new Error("Unable to confirm the approvals queue.");
        onCountChange?.(data.count);
        setLoadError("");
        if (active) {
          loadedPage.current = page;
          setRequests(data.requests); setHasMore(data.hasMore);
          setSelectedId(previous => data.requests.some((row: ApprovalCard) => row.dancerId === previous) ? previous : "");
          if (offset && !data.requests.length) setOffset(value => Math.max(0, value - 25));
        }
      })
      .catch(reason => {
        if (controller.signal.aborted) return;
        if (reason?.status === 401 || reason?.status === 403) {
          loadedPage.current = null; onCountChange?.(null);
          setRequests([]); setSelectedId(""); setPendingMedia(null); setHasMore(false);
        }
        setLoadError(reason instanceof Error ? reason.message : "Unable to load approvals.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [offset, refresh, active, refreshKey, venueId, onCountChange, busy, mediaBusy]);

  async function review(request: ApprovalCard, decision: "approved" | "rejected" | "pending") {
    if (action.current || loading || loadError || request.expired || !request.revision || mediaBusy ||
      (decision === "approved" && (pendingMedia !== 0 || (profileReview && !batchRevisions)))) return;
    const controller = new AbortController();
    action.current = controller;
    setBusy(decision); setMessage(""); setError("");
    try {
      const result = await requestDashboardJson("/api/venue/dancer-approvals", { method: "POST", expectedRole: "venue", signal: controller.signal,
        headers: { "content-type": "application/json" }, body: JSON.stringify({ dancerId: request.dancerId, revision: request.revision, decision,
          ...(profileReview && decision === "approved" ? { batchRevisions } : {}) }) });
      if (controller.signal.aborted) return;
      const checkInMessage = result.shiftCheckedIn === true
        ? "Working Now is active from their saved NFC tap, using accepted MyDancr-approved media and their chosen visibility."
        : result.checkInStatus === "media_batch_pending" ? "MyDancr is reviewing their media. Check-in is pending."
        : result.checkInStatus === "tap_expired" ? "Their saved tap’s six-hour window has ended. They need a new eligible club tap to go Working Now."
        : result.checkInStatus === "active_other_club" ? "They must check out of their current club before tapping here."
          : result.checkInStatus === "cooldown" ? "This club’s cooldown is still active. They can return when it ends."
          : result.checkInStatus === "agreement_pending" ? "They need to accept the current dancer agreement."
          : "Awaiting required media approval. Their saved tap will finish check-in if approval arrives within six hours of that tap; otherwise they must tap again.";
      setMessage(decision === "approved" ? `${request.stageName} is affiliated with your club. ${checkInMessage}` : decision === "pending" ? `Review reopened for ${request.stageName}.` : `${request.stageName}'s request was declined for this club.`);
      setSelectedId(""); setPendingMedia(null);
      setRefresh(value => value + 1);
    } catch (reason) {
      if (!controller.signal.aborted) { setError(reason instanceof Error ? reason.message : "Unable to save the decision."); setRefresh(value => value + 1); }
    } finally { if (!controller.signal.aborted) { action.current = null; setBusy(""); } }
  }

  const declined = requests.filter(row => row.status === "rejected");
  const pending = requests.filter(row => row.status !== "rejected");
  function dancerCard(request: ApprovalCard, index: number) {
    return <MediaReviewDancerCard key={request.dancerId} name={request.stageName} subtitle={request.city} count={request.mediaCount}
      label={request.status === "media" ? "Media update" : "New dancer"}
      detail={request.expired ? "Request expired" : request.status === "rejected" ? "Previously declined" : undefined}
      portrait={request.avatarUrl ? <span className="venue-card-photo" aria-hidden="true"><VenueGridImage src={request.avatarUrl} gridIndex={index} /></span> : <span className="venue-media-dancer-placeholder" aria-hidden="true">{request.stageName.slice(0, 1)}</span>}
      buttonRef={node => { cards.current[request.dancerId] = node; }}
      disabled={loading || Boolean(busy) || (request.expired && !request.mediaCount)}
      accessibleLabel={`Review ${request.stageName}’s ${request.status === "media" ? "media update" : "profile & media"}. ${mediaItemCount(request.mediaCount)}.${request.expired ? " Request expired. The dancer must tap again." : ""}`}
      onOpen={() => {
        lastCard.current = request.dancerId;
        setSelectedId(request.dancerId); setPendingMedia(null); setError(""); setMessage("");
      }} />;
  }

  return <section id="venue-dancer-approvals" className={selected ? "club-join-requests" : "club-join-requests media-batch-review"} tabIndex={-1} aria-labelledby={selected ? "venue-join-media-title" : "club-join-title"} aria-busy={loading || Boolean(busy)}>
    {!selected && <header className="media-batch-toolbar"><h2 id="club-join-title" ref={heading} tabIndex={-1}>Approvals</h2>
      {!loadError && <RefreshButton label="Refresh approvals" busy={loading} type="button" disabled={loading || Boolean(busy)} onClick={() => { setError(""); setRefresh(value => value + 1); }} />}</header>}
    {message && !selected ? <p role="status">{message}</p> : null}
    {loadError ? <p className="dashboard-error" role="alert">{loadError} <button className="dashboard-retry" type="button" disabled={loading || Boolean(busy)} onClick={() => setRefresh(value => value + 1)}>Try again</button></p> : null}
    {error ? <p role="alert">{error}</p> : null}
    {loading && !requests.length ? <p className="dashboard-loading" role="status">Loading approvals…</p> : !selected && offset === 0 && !pending.length && !error && !loadError ? <DashboardEmptyState title="No dancers awaiting review">New dancer applications will appear here.</DashboardEmptyState> : null}
    {!selected && pending.length > 0 && <div className="media-batch-grid venue-dancer-grid">{pending.map(dancerCard)}</div>}
    {!selected && declined.length > 0 && <details open={declined.some(row => row.dancerId === lastCard.current) || undefined}><summary>Previously declined</summary>
      <div className="media-batch-grid venue-dancer-grid">{declined.map((card, index) => dancerCard(card, pending.length + index))}</div>
    </details>}
    {selected ? <section aria-labelledby="venue-join-media-title">
      <div className="venue-media-controls"><button className="venue-media-back" data-step-back="" type="button" disabled={Boolean(busy) || mediaBusy}
        onClick={() => { setSelectedId(""); setPendingMedia(null); }}>All dancers</button></div>
      <h2 id="venue-join-media-title" ref={heading} tabIndex={-1}>{selected.stageName}</h2>
      {selected.status !== "rejected" && <VenueMediaReviewPanel key={selected.dancerId} venueId={venueId} active={active} refreshKey={`${refreshKey ?? ""}/${refresh}`} reviewDancer={{ id: selected.dancerId, stageName: selected.stageName }}
        profileReview={profileReview} locked={Boolean(busy)} onReviewStateChange={(pending, revisions) => { setPendingMedia(pending); setBatchRevisions(revisions); }}
        onBusyChange={setMediaBusy} onSubmitted={text => { setMessage(text); setRefresh(value => value + 1); }} />}
      {selected.status !== "media" && <>{selected.expired && <p>The dancer must tap again before profile approval.</p>}
      <div className="club-join-actions">
        {selected.status === "rejected" ? <button type="button" aria-busy={busy === "pending"} disabled={loading || Boolean(loadError) || Boolean(busy) || selected.expired}
          onClick={() => review(selected, "pending")}>Reopen review</button> : <button type="button" data-dancr-action="primary" aria-busy={busy === "approved"} disabled={loading || Boolean(loadError) || Boolean(busy) || mediaBusy || selected.expired || pendingMedia !== 0 || (profileReview && !batchRevisions)} onClick={() => review(selected, "approved")}>{profileReview && selected.mediaCount > 0 ? "Approve dancer & submit review" : `Approve ${selected.stageName}’s profile`}</button>}
        {selected.status === "pending" ? <button type="button" data-dancr-action="danger" aria-busy={busy === "rejected"} disabled={loading || Boolean(loadError) || Boolean(busy) || mediaBusy || selected.expired} onClick={() => review(selected, "rejected")}>Decline {selected.stageName}</button> : null}
      </div></>}
    </section> : null}
    {!selected && (offset > 0 || hasMore) ? <nav aria-label="Approval request pages"><button type="button" disabled={!offset || loading || Boolean(busy)} onClick={() => setOffset(value => Math.max(0, value - 25))}>Previous</button><button type="button" disabled={!hasMore || loading || Boolean(busy)} onClick={() => setOffset(value => value + 25)}>Next</button></nav> : null}
  </section>;
}
