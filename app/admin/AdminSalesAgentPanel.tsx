"use client";

import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import { requestAdminJson } from "./admin-session";

type Row = Record<string, any>;

export default function AdminSalesAgentPanel({ onActionConfirmed }: { onActionConfirmed: (message: string) => void }) {
  const [program, setProgram] = useState<Row | null>(null); const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false); const [userId, setUserId] = useState("");
  const [sponsorId, setSponsorId] = useState(""); const [depth, setDepth] = useState<3 | 5>(3);
  const [agentStatus, setAgentStatus] = useState("active"); const [venueId, setVenueId] = useState("");
  const [signerId, setSignerId] = useState(""); const [agreement, setAgreement] = useState("");
  const mountedRef = useRef(false); const loadSequenceRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null); const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null); const actionInFlightRef = useRef(false);
  const agents = Array.isArray(program?.agents) ? program.agents : []; const accounts = Array.isArray(program?.accountCandidates) ? program.accountCandidates : [];
  const venues = Array.isArray(program?.venues) ? program.venues : []; const attributions = Array.isArray(program?.attributions) ? program.attributions : [];
  const activeAgents = agents.filter((row: Row) => row.status === "active"); const agentById = new Map(agents.map((row: Row) => [row.id, row]));

  const load = useCallback(async () => {
    const requestId = loadSequenceRef.current + 1; loadSequenceRef.current = requestId;
    loadAbortRef.current?.abort(); const controller = new AbortController(); loadAbortRef.current = controller;
    try {
      const data = await requestAdminJson("/api/admin/sales-agents", {
        cache: "no-store", signal: controller.signal,
        fallbackMessage: "Unable to load sales agents.",
      });
      if (!mountedRef.current || controller.signal.aborted || requestId !== loadSequenceRef.current) return;
      setProgram(data.program); setMessage("");
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || requestId !== loadSequenceRef.current) return;
      setMessage(error instanceof Error ? error.message : "Unable to load sales agents.");
    } finally {
      if (loadAbortRef.current === controller) loadAbortRef.current = null;
    }
  }, []);
  useEffect(() => {
    mountedRef.current = true; void load();
    return () => {
      mountedRef.current = false; loadSequenceRef.current += 1; actionSequenceRef.current += 1;
      loadAbortRef.current?.abort(); actionAbortRef.current?.abort(); actionInFlightRef.current = false;
    };
  }, [load]);

  async function submit(event: SyntheticEvent, body: Row, confirmation: string) {
    event.preventDefault();
    if (!mountedRef.current || actionInFlightRef.current) return;
    actionInFlightRef.current = true; loadSequenceRef.current += 1; loadAbortRef.current?.abort();
    const requestId = actionSequenceRef.current + 1; actionSequenceRef.current = requestId;
    actionAbortRef.current?.abort(); const controller = new AbortController(); actionAbortRef.current = controller;
    setWorking(true); setMessage("");
    try {
      const data = await requestAdminJson("/api/admin/sales-agents", {
        method: "POST",
        signal: controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        fallbackMessage: "Unable to update sales agents.",
      });
      if (!mountedRef.current || controller.signal.aborted || requestId !== actionSequenceRef.current) return;
      setProgram(data.program); setMessage(confirmation); onActionConfirmed(confirmation);
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || requestId !== actionSequenceRef.current) return;
      setMessage(error instanceof Error ? error.message : "Unable to update sales agents.");
    } finally {
      if (actionAbortRef.current === controller) actionAbortRef.current = null;
      if (requestId === actionSequenceRef.current) actionInFlightRef.current = false;
      if (mountedRef.current && requestId === actionSequenceRef.current) setWorking(false);
    }
  }

  return <section className="sales-workspace"><header><span>Club sales</span><h2>Sales agents and club attribution</h2>
    <p>Manage sales agents and the clubs they introduced. Club billing is subscription only.</p></header>
    <div className="sales-metrics"><Metric label="Active agents" value={program?.metrics?.activeAgents || 0} /><Metric label="Attributed clubs" value={program?.metrics?.attributedVenues || 0} /></div>
    <div className="sales-forms"><form onSubmit={(event) => submit(event, { action: "set_agent", userId, sponsorAgentId: sponsorId || null, commissionDepthLimit: depth, status: agentStatus }, "Sales agent saved.")}>
      <h3>Designate an agent</h3><label>Active MyDancr account<select required value={userId} onChange={(event) => { const next = event.target.value; setUserId(next); const found = agents.find((row: Row) => row.user_id === next); setSponsorId(found?.sponsor_agent_id || ""); setDepth(found?.commission_depth_limit === 5 ? 5 : 3); setAgentStatus(found?.status || "active"); }}><option value="">Select account</option>{accounts.map((row: Row) => <option key={row.id} value={row.id}>{accountLabel(row)}</option>)}</select></label>
      <label>Sponsor<select value={sponsorId} onChange={(event) => setSponsorId(event.target.value)}><option value="">No sponsor</option>{activeAgents.filter((row: Row) => row.user_id !== userId).map((row: Row) => <option key={row.id} value={row.id}>{agentLabel(row)}</option>)}</select></label>
      <label>Role<select value={depth} onChange={(event) => setDepth(event.target.value === "5" ? 5 : 3)}><option value="3">Sales Agent · L1–L3</option><option value="5">Founding Agent · L1–L5</option></select></label>
      <label>Status<select value={agentStatus} onChange={(event) => setAgentStatus(event.target.value)}><option value="active">Active</option><option value="suspended">Suspended</option><option value="terminated">Terminated</option></select></label>
      <button data-dancr-action="primary" disabled={working || !userId}>Save agent</button></form>
      <form onSubmit={(event) => submit(event, { action: "assign_venue", venueId, signingAgentId: signerId, agreementReference: agreement }, "Club attribution saved.")}>
        <h3>Attribute a signed club</h3><p>The agent attribution is saved with the agreement for the club account.</p>
        <label>Club<select required value={venueId} onChange={(event) => setVenueId(event.target.value)}><option value="">Select club</option>{venues.map((row: Row) => <option key={row.id} value={row.id}>{row.name} · {row.city}, {row.state}</option>)}</select></label>
        <label>Signing agent<select required value={signerId} onChange={(event) => setSignerId(event.target.value)}><option value="">Select agent</option>{activeAgents.map((row: Row) => <option key={row.id} value={row.id}>{agentLabel(row)}</option>)}</select></label>
        <label>Signed agreement reference<input required minLength={3} maxLength={180} value={agreement} onChange={(event) => setAgreement(event.target.value)} /></label>
        <button data-dancr-action="primary" disabled={working || !venueId || !signerId}>Save attribution</button></form></div>
    {message ? <p className="sales-message" role="status">{message}</p> : null}
    <section className="sales-list"><h3>Agent roster</h3>{agents.length ? agents.map((row: Row) => <article key={row.id}><div><strong>{agentLabel(row)}</strong><small>{row.account?.email}</small></div><span>{row.commission_depth_limit === 5 ? "Founding Agent" : "Sales Agent"}</span><span>Sponsor: {agentById.get(row.sponsor_agent_id) ? agentLabel(agentById.get(row.sponsor_agent_id)) : "None"}</span><b>{row.status}</b></article>) : <p>No sales agents designated.</p>}</section>
    <section className="sales-list"><h3>Active club attribution</h3>{attributions.filter((row: Row) => !row.superseded_at).map((row: Row) => <article key={row.id}><div><strong>{row.venue?.name || "Club"}</strong><small>{row.agreement_reference}</small></div><span>Signed by {row.signingAgent ? agentLabel(row.signingAgent) : "Agent"}</span><span>{new Date(row.effective_from).toLocaleDateString()}</span></article>)}</section>
    <style>{`.sales-workspace{display:grid;gap:16px;margin-top:18px}.sales-workspace>header,.sales-list,.sales-forms form{border:1px solid rgba(255,255,255,.1);border-radius:20px;background:#09090e;padding:20px}.sales-workspace header span{text-transform:uppercase;color:#66d9ef;letter-spacing:.14em;font-size:.75rem;font-weight:700}.sales-workspace h2{margin:5px 0}.sales-workspace p{color:var(--dancr-color-text-muted)}.sales-metrics{display:grid;grid-template-columns:repeat(2,1fr);gap:9px}.sales-metric{background:#111118;border-radius:15px;padding:14px}.sales-metric strong,.sales-metric span{display:block}.sales-metric strong{font-size:.78rem;color:var(--dancr-color-text-muted)}.sales-metric span{margin-top:5px}.sales-policy{display:flex;gap:8px;flex-wrap:wrap}.sales-policy span{background:#17171f;border-radius:999px;padding:7px 10px}.sales-forms{display:grid;grid-template-columns:1fr 1fr;gap:12px}.sales-forms form{display:grid;gap:11px}.sales-forms label{display:grid;gap:5px;font-weight:700}.sales-forms input,.sales-forms select{min-height:46px;background:#17171f;border:1px solid var(--dancr-color-border);border-radius:11px;color:#fff;padding:0 11px}.sales-workspace button{min-height:42px;border:0;border-radius:11px;padding:0 14px;font-weight:700}.sales-message{padding:12px;border:1px solid #2e5961;border-radius:12px}.sales-list{display:grid;gap:8px}.sales-list>article{display:grid;grid-template-columns:minmax(0,1.5fr) 1fr 1fr auto;gap:10px;align-items:center;background:#14141b;border-radius:13px;padding:13px}.sales-list strong,.sales-list small{display:block}.sales-list small{color:var(--dancr-color-text-muted)}.sales-list b{text-transform:capitalize}.row-actions{display:flex;gap:6px;flex-wrap:wrap}@media(max-width:800px){.sales-metrics{grid-template-columns:repeat(2,1fr)}.sales-forms{grid-template-columns:1fr}.sales-list>article{grid-template-columns:1fr}}`}</style>
  </section>;
}

function Metric({ label, value }: { label: string; value: string | number }) { return <div className="sales-metric"><strong>{label}</strong><span>{value}</span></div>; }
function accountLabel(row: Row) { return `${row.display_name || row.email || "Account"} · ${row.role === "venue" ? "club" : row.role}`; }
function agentLabel(row: Row | undefined) { return row?.account?.display_name || row?.account?.email || `Agent ${String(row?.id || "").slice(0, 8)}`; }
