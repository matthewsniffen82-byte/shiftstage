"use client";

import { useState, type ReactNode } from "react";
import type { DancerPendingRequestSummary, DancerRequestWindow } from "@/src/lib/dancr/dancer-request-types";
import { useVisibleAutoRefresh } from "../components/useVisibleAutoRefresh";
import { DancerRequestDialog } from "./DancerRequestDialog";
import { requestDashboardJson } from "./dashboard-session";

export function DancerRequestAttention({ mediaActions, onCount, refreshKey = 0 }: {
  mediaActions?: ReactNode;
  onCount?: (count: number) => void;
  refreshKey?: number;
} = {}) {
  const [summary, setSummary] = useState<DancerPendingRequestSummary | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);
  const [requestWindow, setRequestWindow] = useState<DancerRequestWindow | null>(null);
  useVisibleAutoRefresh({ scopeKey: `${retry}:${refreshKey}`, intervalMs: 10_000, refreshOnMount: true, refresh: async (signal, isCurrent) => {
    try {
      const result = await requestDashboardJson("/api/dancer/requests?summary=pending", {
        expectedRole: "dancer", cache: "no-store", signal, timeoutMs: 12_000,
      });
      if (isCurrent()) { setSummary(result.summary); onCount?.(result.summary.table + result.summary.vip); setUnavailable(false); }
    } catch (failure) {
      if (!isCurrent()) return;
      if (failure && typeof failure === "object" && "status" in failure && [401, 403].includes(Number(failure.status))) {
        setSummary(null); onCount?.(0); setRequestWindow(null);
      }
      setUnavailable(true);
    }
  } });

  return <>
    {unavailable && <p className="dashboard-error" role="status">Request alerts are temporarily unavailable. <button className="dashboard-retry" type="button" onClick={() => { setUnavailable(false); setRetry(n => n + 1); }}>Try again</button></p>}
    {mediaActions && <section className="dancer-request-attention"><h2>Needs attention</h2>{mediaActions}</section>}
    {summary && (summary.table > 0 || summary.vip > 0) && <section className="dancer-request-attention" aria-labelledby="dancer-request-attention-heading" aria-live="polite">
      <h2 id="dancer-request-attention-heading">Requests to view</h2>
      {summary && (["table", "vip"] as const).map(kind => {
        const count = summary[kind];
        if (!count) return null;
        const table = kind === "table";
        const label = `${count.toLocaleString()} pending ${table ? "table" : "VIP"} request${count === 1 ? "" : "s"}`;
        return <button key={kind} type="button" aria-label={"View " + label + (table ? " · Last 6 hours" : " · All time")} onClick={() => setRequestWindow({
          channel: table ? "internal" : "vip", pending: true, since: table ? summary.tableSince : summary.vipSince, until: summary.until,
          label: table ? "Last 6 hours · All clubs" : "All time · All clubs",
        })}><span>{label} · {table ? "Last 6 hours" : "All time"}</span><strong>View →</strong></button>;
      })}
    </section>}
    {requestWindow && <DancerRequestDialog window={requestWindow} onClose={() => setRequestWindow(null)} />}
  </>;
}
