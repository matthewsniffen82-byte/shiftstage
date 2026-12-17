"use client";

import { useEffect, useState } from "react";
import { requestAdminJson } from "./admin-session";

export default function AdminClubAgreement({ venueId }: { venueId: string }) {
  const [reference, setReference] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setReference(null);
    setFailed(false);
    void requestAdminJson("/api/admin/sales-agents?venueId=" + encodeURIComponent(venueId), {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]), cache: "no-store",
    }).then(data => {
      if (controller.signal.aborted) return;
      if (data.venueId !== venueId) throw new Error("Club mismatch");
      setReference(data.agreement?.agreement_reference || "");
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [venueId, revision]);
  return <section className="club-account-block">
    <h3>Sales agreement reference</h3>
    {failed ? <><p role="alert">The agreement reference could not be loaded.</p>
      <button className="dashboard-retry" type="button" onClick={() => setRevision(value => value + 1)}>Try again</button></>
      : <p role="status">{reference === null ? "Checking agreement…" : reference || "No current sales agreement reference on file."}</p>}
    <small>Manage signed references in People → Sales agents.</small>
  </section>;
}
