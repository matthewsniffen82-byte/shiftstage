"use client";
import { useEffect, useState } from "react";
import { requestDashboardJson } from "./dashboard-session";
import { startVisibleAutoRefresh } from "@/src/lib/visible-auto-refresh";
import { VENUE_OPERATIONS_CHANGED, type VenueOperations } from "@/src/lib/dancr/venue-operations";

export function useVenueOperations(venueId: unknown) {
  const [snapshot, setSnapshot] = useState<{ venueId: unknown; operations: VenueOperations } | null>(null);
  const operations = snapshot && snapshot.venueId === venueId ? snapshot.operations : null;
  const [error, setError] = useState("");
  const [queueRevision, setQueueRevision] = useState(0);
  useEffect(() => {
    setSnapshot(null); setError("");
    if (!venueId) return;
    let initial = true;
    return startVisibleAutoRefresh({
      refreshOnMount: true,
      invalidateOn: VENUE_OPERATIONS_CHANGED,
      async refresh(signal) {
        // The panels load on mount. After that one clock drives both counts and lists.
        if (!initial) setQueueRevision(value => value + 1);
        initial = false;
        try {
          const data = await requestDashboardJson("/api/venue/operations", { expectedRole: "venue", cache: "no-store", signal, timeoutMs: 15000 });
          if (signal.aborted) return;
          if (data.venueId !== venueId) {
            setSnapshot(null);
            setError("Club access changed. Refresh to reload your dashboard.");
            return;
          }
          setSnapshot({ venueId, operations: data.operations });
          setError("");
        } catch (reason) {
          if (signal.aborted) return;
          if (reason && typeof reason === "object" && "status" in reason && [401, 403].includes(Number(reason.status))) setSnapshot(null);
          setError("Live queues could not update. Refresh to try again.");
        }
      },
    });
  }, [venueId]);
  return { operations, error, queueRefreshKey: String(queueRevision) };
}
