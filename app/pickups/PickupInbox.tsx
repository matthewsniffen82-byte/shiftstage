"use client";
import { formatEventTime } from "@/src/lib/dancr/display-time";
import { localDateInTimeZone } from "@/src/lib/dancr/schedule";
import RefreshButton from "../components/RefreshButton";
import { useVisibleAutoRefresh } from "../components/useVisibleAutoRefresh";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import VenueAdminUtilities from "../dashboard/VenueAdminUtilities";
import type { PhonePickupRequest, PickupVenue } from "@/src/lib/dancr/pickup-domain";
import { PickupAccountGate, requestPickupJson } from "./pickup-session";
import "./pickup-inbox.css";

export default function PickupInbox() {
  return <PickupAccountGate>{role => <Inbox role={role} />}</PickupAccountGate>;
}
function Inbox({ role }: { role: "venue" | "admin" }) {
  const [requests, setRequests] = useState<PhonePickupRequest[]>([]), [venues, setVenues] = useState<PickupVenue[]>([]);
  const [venueId, setVenueId] = useState(""), [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [period, setPeriod] = useState("all");
  const timeZone = venues.find(venue => venue.id === venueId)?.timezone || "UTC";
  function selectPeriod(value: string) {
    setPeriod(value);
    setFrom(value === "custom" ? dates.get("from") ?? "" : "");
    setTo(value === "custom" ? dates.get("to") ?? "" : "");
  }
  const [error, setError] = useState(""), [loading, setLoading] = useState(true), [more, setMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const paginationLock = useRef(false), mounted = useRef(false), queryRef = useRef("");
  const readVersion = useRef(0);
  const dates = new URLSearchParams();
  if (venueId) { dates.set("venueId", venueId); dates.set("timeZone", timeZone); }
  if (period === "custom") {
    if (from) dates.set("from", from);
    if (to) dates.set("to", to);
  } else if (period !== "all") {
    const today = localDateInTimeZone(timeZone);
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - (period === "today" ? 0 : Number(period) - 1));
    dates.set("from", start.toISOString().slice(0, 10)); dates.set("to", today);
  }
  const query = dates.toString();
  queryRef.current = query;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const controller = new AbortController();
    void requestPickupJson("/api/pickups/settings", { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) { setVenues(data.venues); if (data.venues.length === 1) setVenueId(data.venues[0].id); } })
      .catch(() => { /* Requests remain available when the optional venue filter fails. */ });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    readVersion.current += 1;
    const controller = new AbortController(); setLoading(true); setError(""); setRequests([]); setMore(false);
    void requestPickupJson("/api/pickups?" + query, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) { setRequests(data.phoneRequests); setMore(data.hasMorePhoneRequests); }
    }).catch(failure => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Unable to load ride requests."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, revision]);
  useVisibleAutoRefresh({ scopeKey: query, refresh: async (signal, isCurrent) => {
    if (loading || paginationLock.current) return;
    const version = readVersion.current;
    const rows: PhonePickupRequest[] = [];
    let hasMore = false;
    do {
      const data = await requestPickupJson("/api/pickups?" + query + "&phoneOffset=" + rows.length, { signal, cache: "no-store" });
      if (!isCurrent() || version !== readVersion.current || paginationLock.current) return;
      if (!Array.isArray(data.phoneRequests)) throw new Error("Ride requests are unavailable.");
      rows.push(...data.phoneRequests);
      hasMore = data.hasMorePhoneRequests;
      if (!data.phoneRequests.length) break;
    } while (hasMore && rows.length < Math.max(1, requests.length));
    setRequests([...new Map(rows.map(row => [row.id, row])).values()]); setMore(hasMore); setError("");
  } });
  async function loadMore() {
    if (paginationLock.current) return;
    readVersion.current += 1;
    paginationLock.current = true; setLoading(true); setError("");
    const expectedQuery = query;
    try {
      const data = await requestPickupJson("/api/pickups?" + query + "&phoneOffset=" + requests.length);
      if (mounted.current && expectedQuery === queryRef.current) {
        setRequests(current => [...new Map([...current, ...data.phoneRequests].map(r => [r.id, r])).values()]); setMore(data.hasMorePhoneRequests);
      }
    } catch (failure) { if (mounted.current && expectedQuery === queryRef.current) setError(failure instanceof Error ? failure.message : "Unable to load more pickups."); }
    finally { paginationLock.current = false; if (mounted.current && expectedQuery === queryRef.current) setLoading(false); }
  }
  return <section className="pickup-card pickup-inbox" aria-labelledby="pickup-inbox-title">
    <VenueAdminUtilities />
    <header className="pickup-inbox-header">
      <Link className="pickup-inbox-back dancr-home-back" href={role === "admin" ? "/admin" : "/dashboard/venue"}><span aria-hidden="true">‹</span> Back to dashboard</Link>
      <div className="pickup-inbox-heading"><h1 id="pickup-inbox-title">Ride requests</h1><RefreshButton label="Refresh ride requests" busy={loading} onClick={() => setRevision(value => value + 1)} disabled={loading} /></div>
      <p>Call or email guests to arrange their ride. Dates and times use {timeZone.replaceAll("_", " ")}.</p>
    </header>
    <div className="pickup-period" role="group" aria-label="Ride request period">{[["all", "All"], ["today", "Today"], ["7", "7 days"], ["30", "30 days"], ["custom", "Custom"]].map(([value, title]) => <button className="pickup-button" key={value} type="button" aria-pressed={period === value} disabled={loading} onClick={() => selectPeriod(value)}>{title}</button>)}</div>
    <div className="pickup-filters">
      {venues.length > 1 && <label>Club<select disabled={loading} value={venueId} onChange={event => setVenueId(event.target.value)}><option value="">All clubs</option>{venues.map(venue => <option key={venue.id} value={venue.id}>{venue.name}</option>)}</select></label>}
      {period === "custom" ? <><label>From date<input disabled={loading} type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>
      <label>Through date<input disabled={loading} type="date" value={to} onChange={event => setTo(event.target.value)} /></label></> : null}
    </div>
    {error && <p className="pickup-inbox-state dashboard-error" role="alert">{error} <button className="dashboard-retry" type="button" disabled={loading} onClick={() => setRevision(value => value + 1)}>Try again</button></p>}{loading && <p className="pickup-inbox-state" role="status">Loading ride requests…</p>}
    {!loading && !error && !requests.length && <p className="pickup-inbox-state">No ride requests found.</p>}
    <div className="pickup-list">{requests.map(request => <article className="pickup-list-item" key={request.id}>
      <div className="pickup-request-heading"><strong>{request.name}</strong><span>{request.venue_name}</span></div>
      <span>{request.party_size} {request.party_size === 1 ? "guest" : "guests"} · {request.location}</span>
      <time dateTime={request.requested_at}>{formatEventTime(request.requested_at, timeZone)}</time>
      <div className="pickup-contact-actions"><a className="pickup-button" href={"tel:" + request.phone} aria-label={`Call ${request.name} at ${request.phone}`}>Call</a>
      <a className="pickup-button" href={"mailto:" + encodeURIComponent(request.email)} aria-label={`Email ${request.name} at ${request.email}`}>Email</a></div>
    </article>)}</div>
    {more && <button className="pickup-button pickup-load-more" disabled={loading} onClick={() => void loadMore()}>Load more requests</button>}
  </section>;
}
