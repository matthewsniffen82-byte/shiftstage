"use client";

import { useState } from "react";
import type { ClubBilling } from "@/src/lib/dancr/club-billing";

export default function AdminVenueSubscriptions({ venues, billing, refreshing, refresh }: {
  venues?: Array<Record<string, unknown>>;
  billing?: ClubBilling;
  refreshing?: boolean;
  refresh?: React.ReactNode;
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const records = billing?.records || [];
  const state = billing?.state || "disconnected";
  const byClub = new Map<string, typeof records>();
  for (const row of records) {
    const entries = byClub.get(row.venueId) || [];
    entries.push(row);
    byClub.set(row.venueId, entries);
  }
  const filtered = venues?.filter(venue => status === "all" || (status === "missing" ? !byClub.has(String(venue.id)) :
    byClub.get(String(venue.id))?.some(row => row.status === status))).filter(venue => `${venue.name || ""} ${venue.city || ""} ${venue.state || ""}`.toLowerCase().includes(search.trim().toLowerCase()));

  return <section className="venue-subscriptions" aria-label="Club subscriptions">
    <div className="subscription-summary">
      <article><span>Club billing model</span><strong>Subscription only</strong><p>Club Deals, guest passes, and verified admissions are included with the club subscription.</p></article>
      <article><span>Stripe billing</span>
        <strong>{refreshing ? "Checking…" : ({ connected: "Connected", disconnected: "Not connected", partial: "Partial results", unavailable: "Unavailable" })[state]}</strong>
        <p>{state === "connected" ? "Prices are plan rates before discounts and taxes. Invoice status reflects the latest invoice." :
          state === "partial" ? "Only the first 1,000 subscriptions were checked. Totals are unavailable." :
          state === "unavailable" ? "Could not verify billing records. Try again." : "A Stripe connection is needed to confirm payments."}</p>
        {billing?.checkedAt && <small>Checked {new Date(billing.checkedAt).toLocaleString()}</small>}
        {refresh}
      </article>
    </div>
    <div className="subscription-roster">
      <h2>Club subscription roster</h2>
      <p>Page visibility and subscription status are tracked separately.</p>
      <label>Find a club<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Club name or city" /></label>
      <label>Subscription status<select value={status} onChange={e => setStatus(e.target.value)}>
        <option value="all">All clubs</option>
        {Array.from(new Set(records.map(row => row.status))).map(value => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}
        {state === "connected" && <option value="missing">No linked subscription</option>}
      </select></label>
      {filtered ? <><small>{filtered.length} clubs listed</small><ul>{filtered.map(venue => <li key={String(venue.id)}>
        <div><strong>{String(venue.name || "Club")}</strong><span>{[venue.city, venue.state].filter(Boolean).join(", ")}</span></div>
        <span>Page: {venue.is_active === true ? "Published" : venue.is_active === false ? "Unpublished" : "Unavailable"}</span>
        <div className="club-invoices">{byClub.get(String(venue.id))?.map((row, i) =>
          <div key={i}><strong>{row.status.replaceAll("_", " ")}{row.price && " · " + row.price}</strong>
            <span>{row.invoice ? "Latest invoice · " + row.invoice : "Payment status unavailable"}</span>
            {row.periodEnd && <span>{row.ending ? "Ends" : "Period ends"} {new Date(row.periodEnd * 1000).toLocaleDateString()}</span>}
          </div>) || <span>{state === "connected" ? "No linked subscription" : "Payment status unavailable"}</span>}</div>
      </li>)}</ul>{!filtered.length ? <p>{venues?.length ? "No clubs match your search." : "No clubs are available in this roster yet."}</p> : null}</> : <p role="status">Club roster unavailable. Refresh to try again.</p>}
    </div>
    <style>{`
      .venue-subscriptions{display:grid;gap:18px}.subscription-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
      .subscription-summary article,.subscription-roster{padding:22px;border:1px solid rgba(255,255,255,.12);border-radius:18px;background:var(--dancr-color-surface-card)}
      .subscription-summary article>span{font-size:12px;color:var(--dancr-color-text-muted)}.subscription-summary strong{display:block;margin-top:8px;font-size:23px;color:#fff}
      .venue-subscriptions p,.subscription-roster li>span{color:var(--dancr-color-text-muted);line-height:1.5}.subscription-roster h2{margin-top:0}
      .subscription-roster label{display:grid;gap:8px;margin:18px 0}.subscription-roster input{box-sizing:border-box;width:100%;padding:12px;background:var(--dancr-color-control-secondary);color:white;border:1px solid var(--dancr-color-border);border-radius:10px;font:inherit}
      .subscription-roster ul{list-style:none;padding:0}.subscription-roster li{display:grid;grid-template-columns:minmax(0,1.3fr) repeat(3,minmax(0,1fr));gap:14px;padding:18px 0;border-top:1px solid var(--dancr-color-border);align-items:center;overflow-wrap:anywhere}
      .subscription-roster li div{display:grid;gap:6px}.subscription-roster li div span,.subscription-roster small{color:var(--dancr-color-text-muted);font-size:13px}
      .subscription-roster li .club-invoices{grid-column:span 2;gap:12px}.club-invoices strong{text-transform:capitalize}
      @media(max-width:680px){.subscription-roster li .club-invoices{grid-column:auto}}
      @media(max-width:680px){.subscription-summary{grid-template-columns:1fr}.subscription-roster li{grid-template-columns:1fr}.subscription-roster,.subscription-summary article{padding:18px}}
    `}</style>
  </section>;
}
