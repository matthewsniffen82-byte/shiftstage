"use client";

import { useEffect, useRef, useState } from "react";
import { requestDashboardJson } from "./dashboard-session";
import type { LoadState } from "./dashboard-types";
import ClubProgress from "../components/ClubProgress";
import { useVisibleAutoRefresh } from "../components/useVisibleAutoRefresh";

type VenueRequest = NonNullable<LoadState["venueRequest"]>;

export default function VenueApprovalPanel({ request, onApproved }: { request: VenueRequest; onApproved: () => void }) {
  const [status, setStatus] = useState(request.status);
  const [explanation, setExplanation] = useState(request.applicantFeedback);
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState("");
  const checkRef = useRef<AbortController | null>(null);

  useEffect(() => () => { checkRef.current?.abort(); }, []);

  useVisibleAutoRefresh({
    active: status === "pending", scopeKey: request.id, intervalMs: 30_000,
    refresh: (signal, current) => checkApproval(signal, current),
  });

  async function checkApproval(signal?: AbortSignal, current = () => true) {
    if (checkRef.current) return;
    const controller = new AbortController();
    checkRef.current = controller;
    if (!signal) {
      setChecking(true);
      setFeedback("Checking approval status…");
    }
    try {
      const result = await requestDashboardJson("/api/venue/signup-requests", {
        method: "GET", cache: "no-store", expectedRole: "venue",
        signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal, timeoutMs: 12000,
        fallbackMessage: "Unable to check your club request.",
      });
      if (controller.signal.aborted || !current()) return;
      if (!result.request || result.request.status === "approved") {
        onApproved();
        return;
      }
      setStatus(result.request.status);
      setExplanation(result.request.applicantFeedback || null);
      if (signal) { setFeedback(""); return; }
      setFeedback(result.request.status === "rejected"
        ? "Checked—your club request was not approved. Contact support if you need help."
        : "Checked—still waiting for approval. We’ll email you when your club is approved.");
    } catch {
      if (!signal && !controller.signal.aborted) setFeedback("Unable to check approval right now. Please try again.");
    } finally {
      if (!signal && !controller.signal.aborted) setChecking(false);
      if (checkRef.current === controller) checkRef.current = null;
    }
  }

  return <article className="info-panel venue-approval-panel">
    <h2>{status === "rejected" ? "Request not approved" : "Waiting for approval"}</h2>
    <ClubProgress stage={status === "rejected" ? "rejected" : "verification"} />
    {status === "rejected" ? <>
      {explanation && <p className="club-feedback">{explanation}</p>}
      <p>Contact support in Help &amp; Messages to send corrections or ask about this decision.</p>
    </> : <p>We’ll email you when your club is approved. Keep this login. MyDancr will prepare your page and deal for your review.</p>}
    <div className="action-row">
      <button type="button" onClick={() => checkApproval()} disabled={checking}>{checking ? "Checking…" : "Check approval status"}</button>
    </div>
    <div role="status" aria-atomic="true">{feedback && <p>{feedback}</p>}</div>
  </article>;
}
