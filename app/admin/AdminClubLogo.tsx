"use client";

import { useEffect, useRef, useState } from "react";
import { requestAdminJson } from "./admin-session";

export type LogoReview = { id: string; version: string };
type PendingLogo = LogoReview & { previewUrl: string };
const confirmation = "I confirm this is the club’s official logo and it meets MyDancr’s guidelines.";

async function readLogo(venueId: string, signal: AbortSignal) {
  const data = await requestAdminJson("/api/admin/venues/media?venueId=" + encodeURIComponent(venueId), {
    signal, cache: "no-store", timeoutMs: 15000,
  });
  if (data.venue?.id !== venueId) throw new Error("Unable to confirm the club for this logo.");
  return data;
}

// Use the exact upload receipt, even when another admin is editing the same club.
export async function approveClubLogo(venueId: string, review: LogoReview, signal: AbortSignal) {
  if (!review?.id || !review.version) throw new Error("Refresh the logo to confirm its review status.");
  const { record } = await requestAdminJson("/api/admin/image-moderation", {
    method: "POST", headers: { "content-type": "application/json" }, signal, timeoutMs: 60000,
    body: JSON.stringify({ recordId: review.id, version: review.version, decision: "approved", notes: confirmation }),
  });
  if (record?.id !== review.id || record.decision !== "approved" || record.status !== "approved" ||
      !record.final_storage_path || record.venue_media_context?.venueId !== venueId || record.upload_context !== "venue_logo") {
    throw new Error("Logo approval could not be confirmed. Refresh the logo before trying again.");
  }
  const { venue } = await readLogo(venueId, signal);
  if (!venue.logoImageUrl || venue.logoStoragePath !== record.final_storage_path) {
    throw new Error("The saved logo changed. Refresh to see the current logo.");
  }
  return venue;
}

export default function AdminClubLogo({ venueId, currentUrl, active, disabled, onSave, onRemove, onRefresh }: {
  venueId: string; currentUrl: string; active: boolean; disabled: boolean;
  onSave: (file: File | null, approval?: "selected" | LogoReview) => Promise<string | undefined>;
  onRemove: () => void;
  onRefresh: (venue: Record<string, unknown>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState<{ file: File; url: string } | null>(null);
  const [pending, setPending] = useState<PendingLogo | null>(null);
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState("");
  const [failed, setFailed] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [readError, setReadError] = useState(false);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  useEffect(() => () => { if (selection) URL.revokeObjectURL(selection.url); }, [selection]);
  useEffect(() => {
    if (!active || disabled || saving) return;
    const controller = new AbortController();
    void readLogo(venueId, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setReadError(false);
      setPending(data.pending || null);
      if ((data.venue.logoImageUrl || "") !== currentUrl) refresh.current(data.venue);
    }).catch(() => { if (!controller.signal.aborted) setReadError(true); });
    return () => controller.abort();
  }, [venueId, currentUrl, active, disabled, saving, revision]);

  const preview = selection ? selection.url : pending ? pending.previewUrl : currentUrl;
  const hasPreview = Boolean(preview && loaded === preview && failed !== preview);
  const unreadable = Boolean(preview && failed === preview);
  const canApprove = Boolean(selection || pending) && hasPreview;
  const locked = disabled || saving;

  function clearSelection() {
    if (input.current) input.current.value = "";
    setSelection(null);
  }
  async function save() {
    if (locked || (!canApprove && !(selection && unreadable))) return;
    setSaving(true);
    setMessage("");
    try {
      const result = await onSave(selection?.file || null, canApprove ? (selection ? "selected" : pending || undefined) : undefined);
      if (!result) return;
      clearSelection();
      setPending(null);
      setMessage(result);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save the logo.");
      // A queued upload can still be reviewed without sending the file again.
      if (error instanceof LogoReviewError) clearSelection();
    } finally {
      setSaving(false);
    }
  }

  return <form onSubmit={event => { event.preventDefault(); void save(); }}>
    <strong>Official logo</strong>
    <small>Use a square or near-square image at least 512 × 512 pixels.</small>
    {preview && !unreadable ? <img key={preview} src={preview} data-club-logo=""
      alt={selection ? "Selected logo" : pending ? "Private logo awaiting approval" : "Approved club logo"}
      onLoad={() => setLoaded(preview)} onError={() => setFailed(preview)} />
      : <span>{unreadable || pending ? "Preview unavailable" : "No approved logo"}</span>}
    {selection ? <small>{unreadable ? "Upload privately to preview this format before approval." : "Selected on this device. Not uploaded yet."}</small>
      : pending ? <small>Uploaded · Private until approved{currentUrl ? ". The current logo stays in place." : "."}</small> : null}
    {canApprove && <small>{confirmation}</small>}
    {selection || pending ? <button className="primary-action" type="submit" disabled={locked || (!canApprove && !(selection && unreadable))}>
      {saving ? "Saving logo…" : selection ? unreadable ? "Upload for preview" : "Approve & upload logo" : "Approve logo"}
    </button> : null}
    {message && <p role="status">{message}</p>}
    {readError && <p role="alert">Couldn’t check for a pending logo.</p>}
    {(readError || (!selection && (unreadable || (pending && !preview)))) &&
      <button className="dashboard-retry" type="button" disabled={locked} onClick={() => { setFailed(""); setLoaded(""); setRevision(value => value + 1); }}>Try again</button>}
    <input ref={input} aria-label="Choose official logo" accept="image/*,.heic,.heif" name="file" type="file" disabled={locked}
      onChange={event => {
        const file = event.currentTarget.files?.[0];
        setSelection(file ? { file, url: URL.createObjectURL(file) } : null);
        setMessage("");
      }} />
    {selection ? <button type="button" disabled={locked} onClick={clearSelection}>Cancel selection</button>
      : currentUrl && !pending ? <button type="button" className="secondary" data-dancr-action="danger" disabled={locked}
        onClick={() => { setMessage(""); onRemove(); }}>Remove logo</button> : null}
  </form>;
}

export class LogoReviewError extends Error {}
