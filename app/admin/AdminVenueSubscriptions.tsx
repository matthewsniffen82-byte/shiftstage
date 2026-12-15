"use client";

import { useState } from "react";

function pageStatus(venue: Record<string, unknown>) {
  if (venue.is_active === true) return "Published";
  if (venue.is_active === false) return "Unpublished";
  return "Unavailable";
}

export default function AdminVenueSubscriptions({ venues }: { venues?: Array<Record<string, unknown>> }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const query = search.trim().toLowerCase();
  const filtered = venues?.filter(venue =>
    (status === "all" || pageStatus(venue) === status)
    && [venue.name, venue.city, venue.state].join(" ").toLowerCase().includes(query));

  return <section className="venue-subscriptions" aria-label="Club subscriptions">
    <div className="subscription-summary">
      <article>
        <strong>Subscription only</strong>
        <p>Club Deals, guest passes and verified admissions are included with the club subscription.</p>
      </article>
    </div>
    <div className="subscription-roster">
      <h2>Club subscription roster</h2>
      <p>Page status shows whether a club page is published. Payments are not tracked here.</p>
      <div className="subscription-filters">
        <label>Find a club<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Club name or city" /></label>
        <label>Page status<select value={status} onChange={event => setStatus(event.target.value)}>
          <option value="all">All clubs</option>
          <option value="Published">Published</option>
          <option value="Unpublished">Unpublished</option>
        </select></label>
      </div>
      {filtered ? <>
        <small>{filtered.length} {filtered.length === 1 ? "club" : "clubs"} listed</small>
        <ul>{filtered.map(venue => <li key={String(venue.id)}>
          <div><strong>{String(venue.name || "Club")}</strong><span>{[venue.city, venue.state].filter(Boolean).join(", ")}</span></div>
          <span>Page status · {pageStatus(venue)}</span>
        </li>)}</ul>
        {!filtered.length && <p>{venues?.length ? "No clubs match these filters." : "No clubs are available in this roster yet."}</p>}
      </> : <p role="status">Club roster unavailable. Refresh to try again.</p>}
    </div>
    <style>{`
      .venue-subscriptions{display:grid;gap:16px}
      .subscription-summary article,.subscription-roster{padding:20px;border:1px solid var(--dancr-color-border);border-radius:16px;background:var(--dancr-color-surface-card)}
      .venue-subscriptions p,.subscription-roster li>span{color:var(--dancr-color-text-muted);line-height:1.5}
      .subscription-summary p{margin:6px 0 0}.subscription-roster h2{margin-top:0}
      .subscription-filters{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:12px;margin:16px 0}
      .subscription-roster label{display:grid;gap:8px}.subscription-roster input{box-sizing:border-box;width:100%;padding:12px;background:var(--dancr-color-control-secondary);color:var(--dancr-color-text-primary);border:1px solid var(--dancr-color-border);border-radius:10px;font:inherit}
      .subscription-roster ul{list-style:none;padding:0;margin-bottom:0}.subscription-roster li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;padding:16px 0;border-top:1px solid var(--dancr-color-border);align-items:center;overflow-wrap:anywhere}
      .subscription-roster li div{display:grid;gap:6px}.subscription-roster li div span,.subscription-roster small{color:var(--dancr-color-text-muted);font-size:13px}
      @media(max-width:600px){.subscription-filters,.subscription-roster li{grid-template-columns:1fr}.subscription-roster,.subscription-summary article{padding:14px}}
    `}</style>
  </section>;
}
