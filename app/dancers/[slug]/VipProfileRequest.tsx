"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { DASHBOARD_SESSION_KEY, readSession, requestDashboardJson } from "@/app/dashboard/dashboard-session";
import { safeLocalReturnPath } from "@/src/lib/dancr/safe-return-path";
import type { VipState, VipVenue } from "@/src/lib/dancr/vip-types";
import { queueVipProfileDancer, readVipWorkspace, VIP_DRAFT_PREFIX } from "@/src/lib/dancr/vip-draft-storage";
import { isVipRequestable } from "@/src/lib/dancr/vip-dashboard";
import "./vip-profile-request.css";

function dashboardVenue(returnHref: string) {
  const path = safeLocalReturnPath(returnHref);
  if (!path) return "";
  const url = new URL(path, "https://mydancr.invalid");
  return url.pathname === "/vip" ? url.searchParams.get("venueId") || "" : "";
}

function signedInCustomer() {
  const session = readSession();
  return session?.accessToken && session.account?.role === "customer" ? session.account.id || "" : "";
}

export default function VipProfileRequest({ dancerId, stageName, returnHref, children }: {
  dancerId: string; stageName: string; returnHref: string; children: ReactNode;
}) {
  const venueId = dashboardVenue(returnHref);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [access, setAccess] = useState<{ accountId: string; venue: VipVenue; available: boolean } | null>(null);
  const [fallback, setFallback] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [queued, setQueued] = useState(false);
  const [feedbackHost, setFeedbackHost] = useState<HTMLElement | null>(null);
  const venue = access?.accountId === accountId && access.venue.id === venueId ? access.venue : null;
  const queueHref = `/vip?venueId=${encodeURIComponent(venueId)}#vip-plan`;

  useEffect(() => {
    setFeedbackHost(document.getElementById("vip-profile-feedback"));
    const sync = () => {
      const id = signedInCustomer();
      setAccountId(id);
      if (!venue || !id || id !== accountId) { setQueued(false); return; }
      try {
        const { drafts } = readVipWorkspace(window.localStorage, id);
        setQueued(!!drafts[venueId]?.selected.includes(dancerId));
      } catch { setQueued(false); }
    };
    const changed = (event: StorageEvent) => {
      if (!event.key || event.key === DASHBOARD_SESSION_KEY || event.key === VIP_DRAFT_PREFIX + accountId) sync();
    };
    sync();
    window.addEventListener("storage", changed);
    window.addEventListener("focus", sync);
    return () => { window.removeEventListener("storage", changed); window.removeEventListener("focus", sync); };
  }, [accountId, venue, venueId, dancerId]);

  useEffect(() => {
    const controller = new AbortController();
    setAccess(null); setFallback(false); setLoadError(""); setError("");
    if (accountId && venueId) {
      const params = new URLSearchParams({ view: "dancers", venueId });
      requestDashboardJson(`/api/vip?${params}`, {
        expectedRole: "customer", cache: "no-store", timeoutMs: 20000, signal: controller.signal,
        fallbackMessage: "Unable to check VIP access. Try again.",
      }).then((data: VipState) => {
        if (controller.signal.aborted || signedInCustomer() !== accountId) return;
        const member = data.venues.find(item => item.id === venueId);
        if (!member || data.selectedVenueId !== venueId) { setFallback(true); return; }
        setAccess({ accountId, venue: member, available: data.dancers.some(dancer => dancer.id === dancerId && isVipRequestable(dancer)) });
      }).catch(failure => {
        if (controller.signal.aborted || signedInCustomer() !== accountId) return;
        if (failure?.status === 401 || failure?.status === 403) setFallback(true);
        else setLoadError("Unable to check VIP access. Try again.");
      });
    }
    return () => controller.abort();
  }, [accountId, dancerId, venueId, revision]);

  const unavailable = !queued && !access?.available;
  function toggleRequest() {
    if (!venue || unavailable || !accountId) return;
    if (signedInCustomer() !== accountId) { setAccountId(signedInCustomer()); return; }
    setError("");
    try {
      queueVipProfileDancer(window.localStorage, accountId, venueId, dancerId, !queued);
      setQueued(!queued);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to update your selection. Open My dancers and try again.");
    }
  }

  if (!venueId || accountId === "" || fallback) return children;
  return <div className="profile-tonight-deal vip-profile-request">
    <button type="button" className="vip-profile-request-action primary-action" disabled={!venue || unavailable}
      aria-label={`Request ${stageName}`} aria-pressed={queued} aria-busy={!venue && !loadError}
      onClick={toggleRequest}>
      <span>{queued ? "Requested" : "Request"}</span>
    </button>
    {feedbackHost && createPortal(<>
      {loadError && <div role="alert" className="vip-profile-request-hint">{loadError}
        <button type="button" onClick={() => setRevision(value => value + 1)}>Try again</button>
      </div>}
      {venue && unavailable && <p className="vip-profile-request-hint">Only dancers working now at {venue.name} can be requested.</p>}
      {error && <p role="alert" className="vip-profile-request-hint">{error}</p>}
      {error && <a className="vip-profile-request-hint" href={queueHref}>Open My dancers →</a>}
    </>, feedbackHost)}
  </div>;
}
