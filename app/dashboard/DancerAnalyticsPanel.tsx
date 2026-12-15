"use client";

import { useEffect, useRef, useState } from "react";
import type { DancerAnalyticsPeriod, DancerAnalyticsSelection, DancerAudienceAnalytics, DancerEngagementMetric, DancerRequestCounts, DancerRosterActivity } from "@/src/lib/dancr/dancer-analytics-types";
import { DashboardDataRequestError, requestDashboardJson } from "./dashboard-session";
import { DancerResultsTrend } from "./DancerResultsTrend";
import { DancerRequestDialog } from "./DancerRequestDialog";
import type { DancerRequestChannel, DancerRequestWindow } from "@/src/lib/dancr/dancer-request-types";
import RefreshButton from "../components/RefreshButton";
import "./dancer-results.css";

const number = (value: number) => new Intl.NumberFormat("en-US").format(value);
function contentLabel(item: DancerAudienceAnalytics["topContent"][number], index: number) {
  const caption = item.label.trim();
  if (caption && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}(?:\.\w+)?$/i.test(caption)) return caption;
  return `${item.kind === "video" ? "Video" : "Photo"} ${index + 1}`;
}

const channels = { internal: "In club", vip: "VIP", external: "Public site" } as const;
const periods = { shift: "This shift", tonight: "Tonight", "7d": "7 days", "30d": "30 days", all: "All time" } as const;
const dateLabel = (value: string, timezone = "America/Los_Angeles") => new Date(value).toLocaleDateString("en-US", { timeZone: timezone, month: "short", day: "numeric", year: "numeric" });
function dateRangeLabel(start: string, end: string, timezone: string) {
  const from = dateLabel(start, timezone), to = dateLabel(end, timezone);
  return from === to ? from : `${from} – ${to}`;
}
const timezoneLabel = (value: string, timezone: string) => new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "short" })
  .formatToParts(new Date(value)).find(part => part.type === "timeZoneName")?.value || timezone.replaceAll("_", " ");

function checkInLabel(start: string, timeZone: string) {
  const date = new Date(start);
  const day = date.toLocaleDateString("en-US", { timeZone, month: "short", day: "numeric" });
  const time = date.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  return `${day} at ${time}`;
}

function rosterSummary(period: DancerAnalyticsPeriod, { checkIns, recordedHours }: DancerRosterActivity) {
  if (period !== "shift") {
    return `${number(checkIns)} ${checkIns === 1 ? "check-in" : "check-ins"} · ${recordedHours.toFixed(1)} recorded hours`;
  }
  // Recorded time can exist without a separate dancer tap in the shift window.
  if (recordedHours === 0) return "No hours recorded yet";
  if (recordedHours < 1) {
    const minutes = Math.floor(recordedHours * 60);
    if (!minutes) return "Less than a minute so far";
    return `${minutes} ${minutes === 1 ? "minute" : "minutes"} so far`;
  }
  const hours = Number(recordedHours.toFixed(1));
  return `${hours} ${hours === 1 ? "hour" : "hours"} so far`;
}

function readAnalytics(value: unknown): DancerAudienceAnalytics | null {
  if (!value || typeof value !== "object") return null;
  const data = value as DancerAudienceAnalytics;
  return Object.hasOwn(periods, data.period) && data.profileViews && data.audience && Array.isArray(data.topContent) && Array.isArray(data.trend)
    && data.videoViews && Number.isFinite(data.videoViews.value) && data.videoViews.value >= 0
    && (data.videoViews.previous === null || (Number.isFinite(data.videoViews.previous) && data.videoViews.previous >= 0))
    && Number.isFinite(Date.parse(data.periodStart)) && Number.isFinite(Date.parse(data.periodEnd))
    && data.performance?.current && data.performance.alerts && Array.isArray(data.performance.clubs) && Array.isArray(data.performance.shifts)
    && Number.isFinite(data.performance.vipFollowers) && data.performance.vipFollowers >= 0
    && data.performance.clubs.every(club => Number.isFinite(club.vipFollowers) && club.vipFollowers >= 0) ? data : null;
}

const matchesSelection = (data: DancerAudienceAnalytics | null, selection: DancerAnalyticsSelection) => Boolean(data && (
  selection === "auto" ? Object.hasOwn(data, "activeShift") && data.period === (data.activeShift ? "shift" : "7d")
    : data.period === selection || (selection === "shift" && data.period === "7d" && data.activeShift === null)
));

export function DancerAnalyticsPanel({ initialAnalytics, compact = false, presenceKey, refreshKey = 0, active = true }: { initialAnalytics?: Record<string, unknown> | null; compact?: boolean; presenceKey?: string; refreshKey?: number; active?: boolean }) {
  const initial = readAnalytics(initialAnalytics);
  const [selection, setSelection] = useState<DancerAnalyticsSelection>("auto");
  const [analytics, setAnalytics] = useState(initial);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [clubId, setClubId] = useState("");
  const [channel, setChannel] = useState<keyof typeof channels>("internal");
  const [shiftLimit, setShiftLimit] = useState(5);
  const [contentLimit, setContentLimit] = useState(3);
  const [trendMetric, setTrendMetric] = useState<"views" | "followers" | "requests">("views");
  const [clubs, setClubs] = useState(initial?.performance.clubs || []);
  const [reportedShift, setReportedShift] = useState<{ key?: string; shift?: DancerAudienceAnalytics["activeShift"] }>({
    shift: initial?.activeShift,
  });
  const [requestWindow, setRequestWindow] = useState<DancerRequestWindow | null>(null);
  const refreshNow = useRef<(() => void) | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const leftPanel = useRef(false);

  useEffect(() => {
    if (!active) {
      leftPanel.current = true;
      return;
    }
    const initial = readAnalytics(initialAnalytics);
    let inFlight: AbortController | null = null;
    let timer: number | undefined;
    let checkedIn = presenceKey === undefined ? Boolean(initial?.activeShift) : presenceKey !== "off";
    let hasReport = false;
    function syncPolling() {
      if (checkedIn && document.visibilityState === "visible") {
        timer ??= window.setInterval(refresh, 60_000);
      } else {
        window.clearInterval(timer);
        timer = undefined;
      }
    }
    function display(next: DancerAudienceAnalytics) {
      hasReport = true;
      setUpdatedAt(new Date());
      setRefreshFailed(false);
      checkedIn = presenceKey === undefined ? Boolean(next.activeShift) : presenceKey !== "off";
      syncPolling();
      setAnalytics(next);
      setClubs(next.performance.clubs);
      setReportedShift({ key: presenceKey, shift: next.activeShift });
      setError("");
    }
    async function refresh(event?: Event | "manual") {
      if (document.visibilityState !== "visible" || inFlight) return;
      const controller = new AbortController();
      inFlight = controller;
      if (event === "manual") setRefreshing(true);
      try {
        const result = await requestDashboardJson(`/api/dancer/analytics?period=${selection}`, {
          cache: "no-store", expectedRole: "dancer", signal: controller.signal, timeoutMs: 15000,
          fallbackMessage: "Unable to load results. Try again.",
        });
        if (controller.signal.aborted) return;
        const next = readAnalytics(result.analytics);
        if (!next || !matchesSelection(next, selection)) throw new Error("Results period could not be confirmed.");
        display(next);
      } catch (reason) {
        if (controller.signal.aborted) return;
        if (reason instanceof DashboardDataRequestError && [401, 403].includes(reason.status)) {
          hasReport = false;
          checkedIn = false;
          syncPolling();
          setAnalytics(null);
          setClubs([]);
          setReportedShift({});
          setRequestWindow(null);
        }
        if (!hasReport) setError("Unable to load results. Try again.");
        else if (event === "manual") setRefreshFailed(true);
      } finally {
        if (inFlight === controller) {
          inFlight = null;
          if (!controller.signal.aborted) setRefreshing(false);
        }
      }
    }
    function onVisibilityChange() {
      syncPolling();
      if (document.visibilityState === "visible") void refresh();
      else {
        inFlight?.abort();
        inFlight = null;
        setRefreshing(false);
      }
    }
    setRefreshing(false);
    // Reopening a panel or changing shift must read past the dashboard's opening snapshot.
    if (initial && matchesSelection(initial, selection) && !leftPanel.current && retry === 0 && presenceKey === undefined && refreshKey === 0) {
      display(initial);
    } else {
      setAnalytics(null);
      setError("");
      syncPolling();
      void refresh();
    }
    refreshNow.current = () => void refresh("manual");
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", refresh);
    return () => {
      refreshNow.current = null;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.clearInterval(timer);
      inFlight?.abort();
    };
  }, [active, initialAnalytics, selection, retry, presenceKey, refreshKey]);

  // A check-in can change while Results is hidden, before the refresh effect runs.
  const samePresence = reportedShift.key === presenceKey;
  const current = samePresence && matchesSelection(analytics, selection) ? analytics : null;
  const activeShift = samePresence ? reportedShift.shift : undefined;
  // An undefined shift is still loading. A null shift is confirmed off duty.
  const checkedIn = activeShift === undefined ? presenceKey !== undefined && presenceKey !== "off" : Boolean(activeShift);
  const periodKnown = selection !== "auto" || presenceKey !== undefined || activeShift !== undefined;
  const defaultPeriod = checkedIn ? "shift" : "7d";
  const period = current?.period ?? (selection === "auto" ? defaultPeriod : selection);
  const shiftClub = activeShift?.venueName || "Current club";
  const periodLabel = period === "shift" || period === "tonight" || period === "all" ? periods[period] : `Last ${periods[period]}`;
  const loading = !current && !error;
  const performance = current?.performance;
  const club = performance?.clubs.find(item => item.id === (period === "shift" ? current?.activeShift?.venueId : clubId));
  const selected = club || performance;
  const roster = selected?.roster;
  const shifts = performance?.shifts.filter(shift => !club || shift.venueId === club.id) || [];
  const requestMetric = (key: keyof DancerRequestCounts): DancerEngagementMetric => ({
    value: selected!.current[key], previous: selected!.previous?.[key] ?? null,
  });
  const activityLabel = period === "shift" ? "This shift so far" : period === "tonight" ? "Tonight so far" : period === "all" ? "All recorded activity" : periodLabel;
  const showBreakdown = (section: "external" | "vip") => {
    setChannel(section);
    const details = document.getElementById("dancer-request-details-heading")?.closest("details");
    if (!details) return;
    details.open = true;
    details.querySelector("summary")?.focus({ preventScroll: true });
    details.scrollIntoView({ block: "start" });
  };
  const openRequests = (channel: DancerRequestChannel, pending: boolean) => {
    if (!current) return;
    setRequestWindow({ channel, pending, since: current.periodStart, until: current.periodEnd,
      venueId: period === "shift" ? current.activeShift?.venueId : club?.id,
      label: `${activityLabel} · ${period === "shift" ? current.activeShift?.venueName : club?.name || "All clubs"}`,
    });
  };
  const requestDialog = requestWindow && <DancerRequestDialog window={requestWindow} onClose={() => setRequestWindow(null)} />;
  const hasActivity = current && ([current.profileViews, current.newFollowers, current.contentLikes, current.videoViews].some(metric => metric.value > 0)
    || performance!.current.tableRequests > 0 || performance!.current.vipRequests > 0 || performance!.external.admissions > 0 || performance!.alerts.total > 0);

  const hasRequests = selected && (selected.current.tableRequests > 0 || selected.current.vipRequests > 0
    || selected.current.repeatVips > 0 || selected.external.admissions > 0);
  const hasChannelResults = selected && (channel === "internal" ? selected.current.tableRequests > 0
    : channel === "vip" ? selected.current.vipRequests > 0 : selected.external.claims > 0 || selected.external.admissions > 0);

  if (compact) return <section className="dancer-daily-card dancer-activity-summary" aria-label="Recent activity" aria-busy={loading}>
    <header><div><h2>{period === "shift" ? "Your shift" : "Recent activity"}</h2>{periodKnown && <p>{period === "shift" ? shiftClub : `${periodLabel} · all clubs`}</p>}</div><a href="#dancer-results">View results</a></header>
    {loading ? <p role="status">Loading activity…</p> : error ? <p role="alert" className="dashboard-error">{error} <button type="button" className="dashboard-retry" onClick={() => setRetry(value => value + 1)}>Try again</button></p> : current && performance ? hasRequests ? <>
      <dl className="dancer-activity-counts">
        <div><dt>Table requests</dt><dd>{number(performance.current.tableRequests)}</dd></div>
        <div><dt>VIP requests</dt><dd>{number(performance.current.vipRequests)}</dd></div>
        <div><dt>Returning VIP requesters</dt><dd>{number(performance.current.repeatVips)}</dd></div>
        <div><dt>Verified entries</dt><dd>{number(performance.external.admissions)}</dd></div>
      </dl>
      <p className="dancer-results-note">A request shows interest. It doesn’t confirm a visit.</p>
    </> : <p className="dancer-results-note">{roster && (roster.checkIns || roster.recordedHours) ? rosterSummary(period, roster) : "No requests or verified entries yet."}</p> : null}
  </section>;

  return <div className="dancer-analytics" aria-busy={loading}>
    <header className="dancer-results-update">
      <h2>Results</h2>
      {current && updatedAt && <time dateTime={updatedAt.toISOString()}>Updated {updatedAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>}
      <RefreshButton label="Refresh results" busy={loading || refreshing} onClick={() => refreshNow.current?.()} />
    </header>
    {current && refreshFailed && <p role="status">Couldn’t refresh. Showing your last results.</p>}
    {periodKnown && <div className="dancer-analytics-toolbar">
      <div className="dancer-analytics-period" role="group" aria-label="Analytics period">
        {([checkedIn ? "shift" : "tonight", "7d", "30d", "all"] as const).map(value => <button key={value} type="button" aria-pressed={period === value}
          onClick={() => { setError(""); setSelection(value); setShiftLimit(5); setContentLimit(3); }}>{periods[value]}</button>)}
      </div>
      <label className="dancer-results-club"><span>Club</span>
        <span className="dancer-results-club-name" aria-hidden="true">{period === "shift"
          ? shiftClub
          : clubs.find(item => item.id === clubId)?.name || "All clubs"}</span>
        <select aria-label="Club for requests and shifts" value={period === "shift" ? current?.activeShift?.venueId || "" : clubs.some(item => item.id === clubId) ? clubId : ""} disabled={loading || period === "shift"} onChange={event => { setClubId(event.target.value); setShiftLimit(5); }}>
          {period !== "shift" && <option value="">All clubs</option>}
          {period === "shift" && current?.activeShift && !clubs.some(item => item.id === current.activeShift!.venueId) && <option value={current.activeShift.venueId}>{current.activeShift.venueName}</option>}
          {clubs.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
    </div>}
    {current && <div className="dancer-results-summary">
      <p className="dancer-results-range">
        {period === "shift" ? <span className="dancer-results-range-dates">
          Checked in <time dateTime={current.periodStart} title={current.timezone.replaceAll("_", " ")}>{checkInLabel(current.periodStart, current.timezone)}</time>
        </span> : <>
          <span className="dancer-results-range-dates">{dateRangeLabel(current.periodStart, current.periodEnd, current.timezone)}</span>
          <span title={current.timezone.replaceAll("_", " ")}>{timezoneLabel(current.periodEnd, current.timezone)}{period === "tonight" ? " · so far" : ""}</span>
        </>}
      </p>
      {roster && <p className="dancer-results-note">{rosterSummary(period, roster)}</p>}
    </div>}
    {loading && <p role="status">Loading results…</p>}
    {error && <div className="dancer-analytics-error dashboard-error" role="alert"><p>{error}</p><button type="button" className="dashboard-retry" onClick={() => setRetry(value => value + 1)}>Try again</button></div>}
    {current && performance && selected && <>
      {hasRequests && <div className="dancer-analytics-metrics" aria-label={`Your results: ${periodLabel}`}>
        <EngagementCard label="Table requests" metric={requestMetric("tableRequests")} period={period} pendingCount={selected.current.tablePending} onView={pending => openRequests("internal", pending)} title="Table requests submitted for you during this period, including cancelled requests." />
        <EngagementCard label="VIP requests" metric={requestMetric("vipRequests")} period={period} pendingCount={selected.current.vipPending} onView={pending => openRequests("vip", pending)} title="Submitted VIP visit requests that included you, counted once per request." />
        <EngagementCard breakdown={() => showBreakdown("vip")} label="Returning VIP requesters" metric={requestMetric("repeatVips")} period={period} title="Unique customers who requested you during this period and had an earlier request for you at the same club. Requests can be cancelled; these are not confirmed repeat visits." />
        <EngagementCard breakdown={() => showBreakdown("external")} label="Verified entries" metric={{ value: selected.external.admissions, previous: null }} period={period} title="Admission passes attributed to you and redeemed at the club during this period. Counts entries, not unique guests or purchases." />
      </div>}
      {!hasRequests && <p className="dancer-analytics-empty">{roster || club || hasActivity || selected.external.claims
        ? "No requests or verified entries for this selection."
        : "Your results will appear here as guests follow or request you."}</p>}
      {(hasRequests || selected.external.claims > 0) && <details className="dancer-analytics-audience dancer-results-disclosure" aria-labelledby="dancer-request-details-heading">
        <summary><h3 id="dancer-request-details-heading">Request details</h3></summary>
        <div className="dancer-analytics-period dancer-results-channels" role="group" aria-label="Results channel">
          {Object.entries(channels).map(([key, label]) => <button type="button" key={key} aria-pressed={channel === key}
            onClick={() => setChannel(key as keyof typeof channels)}>{label}</button>)}
        </div>
        {!hasChannelResults && <p className="dancer-results-note">{channel === "external" ? "No passes or entries yet." : channel === "vip" ? "No VIP requests yet." : "No table requests yet."}</p>}
        {hasChannelResults && channel === "internal" && <><dl>
          <Detail label="Pending" value={selected.current.tablePending} /><Detail label="Acknowledged" value={selected.current.tableAcknowledged} />
          <Detail label="Marked complete by staff" value={selected.current.tableCompleted} /><Detail label="Cancelled" value={selected.current.tableCancelled} />
        </dl><ResultsInfo label="in-club requests">Current status of table requests submitted during this period. A request shows interest; only staff can mark it complete.</ResultsInfo></>}
        {hasChannelResults && channel === "vip" && <><dl>
          <Detail label="Pending" value={selected.current.vipPending} /><Detail label="Confirmed" value={selected.current.vipConfirmed} />
          <Detail label="Declined" value={selected.current.vipDeclined} /><Detail label="Cancelled" value={selected.current.vipCancelled} />
        </dl><ResultsInfo label="VIP requests">Submitted visit requests that included you. Confirmation records the club’s acceptance; arrival is recorded separately. Each returning requester is counted once, even across multiple requests.</ResultsInfo></>}
        {hasChannelResults && channel === "external" && <><dl>
          <Detail label="Passes attributed to you" value={selected.external.claims} /><Detail label="Club entries attributed to you" value={selected.external.admissions} />
        </dl><ResultsInfo label="public-site results">Passes claimed and admission passes redeemed during this period. Club entries measure admission to the club.</ResultsInfo></>}
      </details>}
        <details className="dancer-analytics-audience dancer-results-disclosure" aria-labelledby="dancer-check-in-activity-heading">
        <summary><h3 id="dancer-check-in-activity-heading">Check-in activity</h3></summary>
        {roster ? <>
          <dl className="dancer-roster-activity">
            <Detail label="Check-ins" value={roster.checkIns} /><Detail label="Your checkouts" value={roster.dancerCheckouts} />
            <div><dt>Recorded hours</dt><dd>{roster.recordedHours.toFixed(1)}</dd></div>
            <div><dt>Hours on both rosters</dt><dd>{roster.bothRosterHours.toFixed(1)}</dd></div>
            <div><dt>Checkout accuracy</dt><dd>{roster.checkoutEligibleDays > 0 ? `${Math.round(100 * roster.dancerCheckoutDays / roster.checkoutEligibleDays)}%` : "—"}</dd></div>
            <div><dt>Complete checkout days</dt><dd>{number(roster.dancerCheckoutDays)} / {number(roster.checkoutEligibleDays)}</dd></div>
          </dl>
          <p className="dancer-results-note">Hours include time from sessions that began earlier and any demo sessions. Check-ins count taps during this period.</p>
          <p className="dancer-results-note">{roster.activeDays > 0 ? `${number(roster.activeDays)} active club ${roster.activeDays === 1 ? "day is" : "days are"} still in progress. ` : ""}{roster.checkoutEligibleDays === 0 ? "Checkout accuracy appears after an eligible visit ends." : "Accuracy uses ended days with recorded dancer check-ins."}</p>
        </> : <p className="dancer-results-note">Check-in activity is not available in this report yet.</p>}
        <ResultsInfo label="check-in activity">Check-ins and checkouts are your recorded actions. Hours merge overlapping records. A complete checkout day means you checked out before your visit expired. Staff checkouts and automatic expiry are shown separately from your own checkouts. Active visits and older visits without recorded check-ins are excluded from checkout accuracy.</ResultsInfo>
      </details>
      <details className="dancer-analytics-audience dancer-results-disclosure" aria-labelledby="dancer-shift-results-heading">
        <summary><h3 id="dancer-shift-results-heading">Results by shift <small>Recorded working time</small></h3></summary>
        <ResultsInfo label="shift comparisons">Table requests received during recorded working time, in each club’s timezone. Requests per hour uses that recorded time. Partial recording includes shifts clipped by this date range or still in progress. Rates appear after at least one recorded hour; shorter samples show Early data. {performance.workTrackingStartedAt && `Working-time recording began ${dateLabel(performance.workTrackingStartedAt, current.timezone)}.`}</ResultsInfo>
        {shifts.length ? <ul className="dancer-results-shifts">{shifts.slice(0, shiftLimit).map(shift => <li key={`${shift.venueId}:${shift.id}`}>
          <div><strong>{shift.venueName}</strong><time dateTime={shift.startedAt}>{new Date(shift.startedAt).toLocaleString(undefined, { timeZone: shift.timezone || "UTC", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time></div>
          {shift.partial && <span className="dancer-results-partial">Partial recording</span>}
          <dl><div><dt>Hours</dt><dd>{shift.hours < 0.1 ? "<0.1" : shift.hours.toFixed(1)}</dd></div>
            <div><dt>Requests</dt><dd>{number(shift.requests)}</dd></div>
            <div><dt>Req/hr</dt><dd>{shift.hours >= 1 ? (shift.requests / shift.hours).toFixed(1) : "Early data"}</dd></div></dl>
        </li>)}</ul> : <p className="dancer-results-note">No working time recorded for this period.</p>}
        {shifts.length > shiftLimit && <button className="dancer-results-more" type="button" onClick={() => setShiftLimit(value => value + 10)}>Show more shifts</button>}
      </details>
      <details className="dancer-analytics-audience dancer-results-disclosure" aria-labelledby="dancer-audience-heading">
        <summary><h3 id="dancer-audience-heading">Audience &amp; engagement <small>Across all clubs</small></h3></summary>
        <div className="dancer-audience-heading-row">
          <h4 id="dancer-audience-current-heading">Current audience</h4>
          <ResultsInfo compact label="Your audience">Current totals across all clubs. VIP followers have active VIP access at a club you are affiliated with and are counted once, even if they turn working alerts off. Working-alert subscribers exclude muted alerts and inactive accounts.</ResultsInfo>
        </div>
        <dl className="dancer-audience-counts" aria-labelledby="dancer-audience-current-heading">
          <Detail label="Total followers" value={current.audience.totalFollowers} />
          <Detail label="Working-alert subscribers" value={performance.alerts.total} />
          <Detail label="VIP followers" value={performance.vipFollowers} />
          {club && <Detail label={`VIP followers at ${club.name}`} value={club.vipFollowers} />}
        </dl>
        <h4 id="dancer-audience-activity-heading" className="dancer-audience-activity-heading">Activity across all clubs</h4>
        <div className="dancer-analytics-metrics dancer-results-growth" role="group" aria-labelledby="dancer-audience-activity-heading">
          <EngagementCard label="New followers" metric={current.newFollowers} period={period} title="People who followed during this period and still follow you. Removed follows are not retained, so a reliable previous-period comparison is unavailable." />
          <EngagementCard label="Profile views" metric={current.profileViews} period={period} />
          <EngagementCard label="Content likes" metric={current.contentLikes} period={period} title="Likes added during this period that have not been removed." />
          <EngagementCard label="Video views" metric={current.videoViews} period={period} title="Recorded engaged views of your videos during this period." />
        </div>
        <details className="dancer-audience-trend">
          <summary>Trend chart</summary>
          <DancerResultsTrend points={current.trend} metric={trendMetric} onMetricChange={setTrendMetric} timezone={current.timezone} />
        </details>
      </details>
      {current.topContent.length > 0 && <section className="dancer-analytics-content" aria-labelledby="dancer-content-heading">
        <h3 id="dancer-content-heading">Top content <small>Across all clubs</small></h3>
        <ul>{current.topContent.slice(0, contentLimit).map((item, index) => <li key={`${item.kind}:${item.id}`}>
          <span className="dancer-analytics-thumbnail">{item.thumbnailUrl ? <img src={item.thumbnailUrl} alt={item.kind === "photo" ? `Top photo ${index + 1}` : "Video thumbnail"} loading="lazy" /> : <span aria-hidden="true">{item.kind === "video" ? "▶" : "♡"}</span>}</span>
          <span className="dancer-analytics-content-copy"><strong>{contentLabel(item, index)}</strong><small>{number(item.likes)} {item.likes === 1 ? "like" : "likes"}{item.views !== null ? ` · ${number(item.views)} ${item.views === 1 ? "video view" : "video views"}` : ""}</small></span>
        </li>)}</ul>
        {current.topContent.length > contentLimit && <button className="dancer-results-more" type="button" onClick={() => setContentLimit(value => value + 3)}>Show more content</button>}
      </section>}
    </>}
    {requestDialog}
  </div>;
}

function Detail({ label, value }: { label: string; value: number }) {
  return <div><dt>{label}</dt><dd>{number(value)}</dd></div>;
}

function EngagementCard({ label, metric, period, title, scope, pendingCount = 0, onView, breakdown }: { breakdown?: () => void; label: string; metric: DancerEngagementMetric; period: DancerAnalyticsPeriod; title?: string; scope?: string; pendingCount?: number; onView?: (pending: boolean) => void }) {
  const days = period === "30d" ? 30 : 7;
  const difference = period === "shift" || period === "tonight" || period === "all" || metric.previous === null ? null : metric.value - metric.previous;
  const trend = period === "shift" || period === "all" || period === "tonight" ? null : difference === null ? "Comparison unavailable"
    : difference === 0 ? "No change"
    : metric.previous === 0 ? `+${number(difference)} vs prior ${days} days`
    : `${difference > 0 ? "+" : "−"}${number(Math.round(Math.abs(difference) / metric.previous! * 100))}% vs prior ${days} days`;
  return <div className="dancer-analytics-metric">
    {breakdown ? <button className="dancer-request-count" type="button" onClick={breakdown}><span>{label}</span><strong>{number(metric.value)}</strong><small>View details →</small></button> : onView ? <button className="dancer-request-count" type="button" onClick={() => onView(false)} aria-label={`View ${number(metric.value)} ${label.toLowerCase()}`}>
      <span>{label}</span><strong>{number(metric.value)}</strong><small>View requests →</small>
    </button> : <><span>{label}</span><strong>{number(metric.value)}</strong></>}
    {onView && pendingCount > 0 && <button className="dancer-request-pending" type="button" onClick={() => onView(true)} aria-label={`View ${number(pendingCount)} pending ${label.toLowerCase()}`}>{number(pendingCount)} pending</button>}
    {scope && <small>{scope}</small>}
    {trend && <small className={difference !== null && difference > 0 ? "positive" : difference !== null && difference < 0 ? "negative" : undefined}>{trend}</small>}
    {title && <ResultsInfo compact label={label}>{title}</ResultsInfo>}
  </div>;
}

function ResultsInfo({ label, children, compact = false }: { label: string; compact?: boolean; children: React.ReactNode }) {
  return <details className="dancer-results-info"><summary aria-label={`About ${label}`}>{compact ? <span aria-hidden="true">ⓘ</span> : `About ${label}`}</summary><p>{children}</p></details>;
}
