"use client";
import { useEffect, useState } from "react";
import RefreshButton from "../components/RefreshButton";
import { requestAdminJson } from "./admin-session";

type FileSummary = { queue_key: string; kind: string; dancer_name: string | null; venue_name: string | null; updated_at: string };

export default function AdminStalledMedia({ venueId, active, onBack }: { venueId: string; active: boolean; onBack: () => void }) {
  const [result, setResult] = useState<{ items: FileSummary[]; count: number } | null>(null);
  const [page, setPage] = useState(0);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setError(false); setResult(null);
    const params = new URLSearchParams({ view: "stalled", page: String(page), venueId });
    void requestAdminJson("/api/admin/media-workspace?" + params, { signal: controller.signal, cache: "no-store" })
      .then(data => {
        if (controller.signal.aborted) return;
        if (page && data.count <= page * 30) setPage(0);
        else setResult(data);
      }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [active, page, venueId, revision]);
  return <section className="admin-panel admin-stalled">
    <div className="admin-panel-head"><h2>File preparation stalled</h2>
      <RefreshButton label="Refresh stalled files" busy={!result && !error} onClick={() => setRevision(n => n + 1)} /></div>
    <p>Files with no progress for over 30 minutes. Review becomes available once preparation and club approval are complete.</p>
    <button type="button" data-step-back="" onClick={onBack}>Back to media reviews</button>
    {error ? <p role="alert">Could not check file preparation. Refresh to try again.</p> :
      !result ? <p role="status">Checking stalled files…</p> :
      !result.count ? <p role="status">No stalled files.</p> : <>
        <p>{result.count} stalled · Page {page + 1}</p>
        {result.items.map(file => <article key={file.queue_key}><strong>{file.dancer_name || file.venue_name || "Upload"} · {file.kind}</strong>
          <p>{file.dancer_name && file.venue_name ? file.venue_name + " · " : ""}Last update {new Date(file.updated_at).toLocaleString()}</p>
          <small>{file.queue_key}</small></article>)}
        <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
        <button type="button" disabled={(page + 1) * 30 >= result.count} onClick={() => setPage(page + 1)}>Next</button>
      </>}
  </section>;
}
