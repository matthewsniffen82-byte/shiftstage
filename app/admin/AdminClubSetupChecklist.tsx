"use client";

import { useEffect, useState } from "react";
import { requestAdminJson } from "./admin-session";
import { ADMIN_DATA_CHANGED } from "./admin-data-events";

export type ClubSetupStep = { id: string; label: string; complete: boolean; detail: string };
export function clubSetupSteps(venue: Record<string, unknown>, pageReady: boolean, hasDeal: boolean, previewed: boolean): ClubSetupStep[] {
  const connected = Boolean(venue.owner_user_id || venue.ownerUserId);
  const verified = Boolean((venue.signup_request as { id?: string } | null)?.id);
  const hours = Boolean(venue.opens_at && venue.closes_at && venue.timezone);
  const sent = venue.page_review_status === "venue_review";
  const completed = venue.is_active === true || Boolean(venue.published_at);
  return [
    { id: "application", label: "Business verification", complete: verified || completed, detail: verified ? "Application approved" : "Check the original business details" },
    { id: "access", label: "Manager account", complete: connected, detail: connected ? "Manager connected" : "Check the manager’s invitation" },
    { id: "page", label: "Address & contact", complete: pageReady, detail: pageReady ? "Public details saved" : "Confirm the name, address, city, state and public phone" },
    { id: "hours", label: "Hours & time zone", complete: hours, detail: hours ? String(venue.timezone) : "Set opening and closing times and the local time zone" },
    { id: "branding", label: "Official logo", complete: Boolean(venue.logo_image_url), detail: venue.logo_image_url ? "Logo saved" : "Upload the logo. A cover is optional." },
    { id: "deal", label: "Club Deal", complete: hasDeal, detail: hasDeal ? "Active offer saved" : "Add an active offer and check the guest terms" },
    { id: "preview", label: "Customer page preview", complete: previewed || completed, detail: previewed ? "Saved page opened on this device" : "Open the saved page and check the customer experience" },
    { id: "publish", label: "Club approval", complete: completed, detail: completed ? "Setup complete" : sent ? "Waiting for the club’s approval" : venue.page_review_status === "changes_requested" ? "Update the requested details and send again" : "Preview and send for approval" },
  ];
}

// A preview receipt is local to this browser and this saved package. It never authorizes publication.
export function clubPreviewVersion(venue: Record<string, unknown>, deals: Record<string, unknown>[]) {
  const saved = JSON.stringify([venue.id, venue.name, venue.address, venue.city, venue.state, venue.phone, venue.website,
    venue.opens_at, venue.closes_at, venue.open_days, venue.weekly_hours, venue.timezone, venue.transport_enabled,
    venue.logo_image_url, venue.cover_image_url, deals.filter(deal => deal.venueId === venue.id && deal.isActive)]);
  let hash = 0;
  for (let i = 0; i < saved.length; i++) hash = Math.imul(hash, 31) + saved.charCodeAt(i) | 0;
  return (hash >>> 0).toString(36);
}

export default function AdminClubSetupChecklist({ resume, onResume, venue, pageReady, hasDeal, previewVersion, onOpen }: {
  resume?: boolean; onResume?: () => void;
  venue: Record<string, unknown>; pageReady: boolean; hasDeal: boolean; previewVersion: string; onOpen: (step: string) => void;
}) {
  const venueId = String(venue.id);
  const completed = venue.is_active === true || Boolean(venue.published_at);
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (completed) return;
    const key = "club-preview:" + venueId;
    const read = () => { try { setPreview(localStorage.getItem(key) || ""); } catch {} };
    const changed = (event: StorageEvent) => { if (event.key === key) read(); };
    read();
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [venueId, completed]);
  const [equipmentOpen, setEquipmentOpen] = useState(false);
  const [equipment, setEquipment] = useState<{ tables: number; dressing: boolean } | null>(null);
  const [error, setError] = useState(false), [revision, setRevision] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => { clearTimeout(timer); timer = setTimeout(() => setRevision(value => value + 1), 350); };
    window.addEventListener(ADMIN_DATA_CHANGED, refresh);
    return () => { clearTimeout(timer); window.removeEventListener(ADMIN_DATA_CHANGED, refresh); };
  }, []);
  useEffect(() => {
    if (!equipmentOpen) return;
    const controller = new AbortController(); setError(false);
    const options = { cache: "no-store" as const, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) };
    void Promise.all([requestAdminJson(`/api/admin/venues/internal-nfc?venueId=${encodeURIComponent(venueId)}`, options), requestAdminJson("/api/admin/nfc-tags", options)])
      .then(([tables, stickers]) => {
        if (controller.signal.aborted) return;
        if (tables.venueId !== venueId || !Array.isArray(tables.links) || !Array.isArray(stickers.tags)) throw new Error("Setup could not be confirmed.");
        const tags = stickers.tags.filter((tag: { venueId: string; status: string }) => tag.venueId === venueId && tag.status === "active");
        setEquipment({ tables: tables.links.filter((link: { active: boolean; tag?: { status: string } | null }) => link.active && link.tag?.status === "active").length,
          dressing: tags.some((tag: { type: string }) => tag.type === "dressing_room") });
      }).catch(() => { if (!controller.signal.aborted) { setEquipment(null); setError(true); } });
    return () => controller.abort();
  }, [venueId, revision, equipmentOpen]);
  const steps = clubSetupSteps(venue, pageReady, hasDeal, preview === previewVersion);
  const next = steps.find(step => !step.complete);
  const waiting = venue.page_review_status === "venue_review";
  useEffect(() => {
    if (!resume) return;
    const frame = requestAnimationFrame(() => {
      if (!completed && !waiting && next) onOpen(next.id);
      onResume?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [resume, completed, waiting, next, onOpen, onResume]);
  return <section className="admin-club-checklist" aria-label={completed ? "Club maintenance" : "Club setup checklist"}>
    {completed ? <>
      <header><strong>Club maintenance</strong><span className="is-complete">Setup complete</span></header>
      <p>Manage the club’s details, requests, equipment and access below.</p>
    </> : <>
    <header><strong>Club setup</strong><span>{steps.filter(step => step.complete).length} of {steps.length} ready</span></header>
    {waiting ? <p role="status">Waiting for the club’s approval. You can resend the review below.</p> :
      next ? <button type="button" className="admin-setup-next" onClick={() => onOpen(next.id)}>Next · {next.label} →</button> : <p>Setup recorded. Keep physical tags tested and the club page current.</p>}
    <ol>{steps.map(step => <li key={step.id}><button type="button" onClick={() => onOpen(step.id)}>
      <span className={step.complete ? "is-complete" : ""} aria-label={step.complete ? "Complete" : "Needs attention"}>{step.complete ? "✓" : "○"}</span>
      <span><strong>{step.label}</strong><small>{step.detail}</small></span><span aria-hidden="true">›</span>
    </button></li>)}</ol>
    </>}
    <details className="admin-setup-equipment" onToggle={event => setEquipmentOpen(event.currentTarget.open)}>
      <summary>Equipment checklist{equipment ? ` · ${Number(equipment.tables > 0) + Number(equipment.dressing)} of 2 assigned` : ""}</summary>
      <p>These items never block publication. Test the stickers and check-in tags at the club.</p>
      {!equipment && !error && <p role="status">Checking equipment…</p>}
      <button type="button" onClick={() => onOpen("tables")}>{equipment ? `${equipment.tables ? "✓" : "○"} ${equipment.tables} active customer roster stickers` : "View active customer roster stickers"}</button>
      <button type="button" onClick={() => onOpen("stickers")}>{equipment?.dressing ? "✓ Check-in tag assigned" : "○ Assign check-in tag"}</button>
      {error ? <button type="button" onClick={() => setRevision(value => value + 1)}>Retry equipment status</button> : null}
    </details>
  </section>;
}
