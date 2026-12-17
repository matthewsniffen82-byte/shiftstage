"use client";
import { useEffect, useState } from "react";
import { AdminAccountLink, type OpenAccount } from "./AdminAccountLink";
import { requestAdminJson } from "./admin-session";
import { ADMIN_DATA_CHANGED } from "./admin-data-events";
import { AdminStaffCreate, AdminStaffSetupEmail } from "./AdminStaffSetup";
import type { StaffRole, Workspace } from "@/src/lib/dancr/admin-workspace-policy";
export type WorkspaceAccess = { userId: string; role: StaffRole; workspaces: Workspace[]; venues: Array<Record<string, unknown>>; staff: Array<{ id: string; email: string; display_name: string; admin_workspace_role: StaffRole }> };
type SearchResult = { type: string; id: string; label: string; detail: string; role?: string; venueId?: string };
export function AdminGlobalSearch({ onOpen, onAccount }: { onAccount?: OpenAccount; onOpen?: (result: SearchResult) => void }) {
  const [q, setQ] = useState(""), [results, setResults] = useState<SearchResult[]>([]), [error, setError] = useState("");
  const [selected, setSelected] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    if (q.trim().length < 2) { setResults([]); return; }
    const timer = setTimeout(() => void requestAdminJson(`/api/admin/search?q=${encodeURIComponent(q.trim())}`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setResults(data.results); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setSearching(false); }), 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [q, retry]);
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== "/" || event.ctrlKey || event.altKey || event.metaKey || document.querySelector('[role="dialog"]')) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input,textarea,select"))) return;
      event.preventDefault();
      document.getElementById("admin-search")?.focus();
    }
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);
  return <div className="admin-global-search"><label>Search MyDancr<input id="admin-search" type="search" aria-keyshortcuts="/" placeholder={onAccount ? "Dancer, club, email or table" : "Dancer, club or email"} value={q} onChange={e => { setSelected(null); setResults([]); setError(""); setSearching(e.target.value.trim().length >= 2); setQ(e.target.value); }} /></label>
    {error && <p role="alert">{error} <button className="dashboard-retry" type="button" onClick={() => { setError(""); setSearching(true); setRetry(value => value + 1); }}>Try again</button></p>}
    {q.trim().length >= 2 && !error && (searching || !results.length) && <p role="status">
      {searching ? "Searching…" : "No results found. Try a different search."}
    </p>}
    {q.trim().length >= 2 && results.length > 0 && <ul aria-label="Search results">{results.map(result => <li key={`${result.type}:${result.id}`}><button type="button" onClick={() => { setSelected(result); setQ(""); onOpen?.(result); }}><strong>{result.label}</strong><small>{result.type} · {result.detail}</small></button></li>)}</ul>}
    {selected && selected.type !== "account" && !onAccount && <aside><strong>{selected.label}</strong><p>{selected.detail}</p><button type="button" onClick={() => setSelected(null)}>Close details</button></aside>}
    {selected?.type === "account" && <aside><strong>{selected.label}</strong><p>{selected.detail}</p>{onAccount && <AdminAccountLink key={selected.id} role={selected.role || ""} userId={selected.id} onOpen={link => { setSelected(null); onAccount(link); }} />}<button type="button" onClick={() => setSelected(null)}>Close account details</button></aside>}
  </div>;
}
export function AdminStaffPermissions({ access, onSaved }: { access: WorkspaceAccess; onSaved: (message: string) => void }) {
  const [staff, setStaff] = useState(access.staff), [draft, setDraft] = useState<Record<string, StaffRole>>({});
  const [busy, setBusy] = useState(""), [error, setError] = useState("");
  async function save(id: string) {
    setBusy(id); setError("");
    try { await requestAdminJson("/api/admin/workspace", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, role: draft[id] }) });
      setStaff(rows => rows.map(row => row.id === id ? { ...row, admin_workspace_role: draft[id] } : row));
      setDraft(values => { const next = { ...values }; delete next[id]; return next; }); onSaved("Staff permissions saved.");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to save permissions."); } finally { setBusy(""); }
  }
  return <section><p>Owner: all sections. Content reviewer: media approval. Safety & privacy: case handling and coverage information. Support: inbox and account search. Billing: club subscription roster.</p>{error && <p role="alert">{error}</p>}
    {access.role === "owner" && <AdminStaffCreate onSaved={onSaved} onAdded={person => setStaff(rows => rows.some(row => row.id === person.id) ? rows.map(row => row.id === person.id ? person : row) : [...rows, person])} />}
    {staff.map(person => <div className="admin-staff-row" key={person.id}><strong>{person.display_name || person.email}</strong><span>{person.email}</span>
      <label>Staff role<select disabled={Boolean(busy) || person.id === access.userId} value={draft[person.id] || person.admin_workspace_role} onChange={e => setDraft(values => ({ ...values, [person.id]: e.target.value as StaffRole }))}>
        <option value="owner">Owner</option><option value="reviewer">Content reviewer</option><option value="compliance">Safety & privacy</option><option value="support">Support</option><option value="billing">Billing</option></select></label>
      {draft[person.id] && <><span>Unsaved change</span><button data-dancr-action="primary" type="button" disabled={Boolean(busy)} onClick={() => void save(person.id)}>Save</button><button data-dancr-action="tertiary" type="button" disabled={Boolean(busy)} onClick={() => setDraft(values => { const next = { ...values }; delete next[person.id]; return next; })}>Cancel</button></>}
      {access.role === "owner" && person.id !== access.userId && <AdminStaffSetupEmail id={person.id} onSaved={onSaved} />}
    </div>)}</section>;
}
export function AdminUrgentWork({ onOpen, onStalled, active = true }: { active?: boolean; onStalled?: (count: number | null) => void; onOpen: (workspace: Workspace, panel?: string) => void }) {
  const [data, setData] = useState<{ oldestStalled?: string | null; ready: number; overdue: number; stalled: number; setups: number; checkedAt: string } | null>(null), [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController(); let pending = false;
    const load = async () => {
      if (pending || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const result = await requestAdminJson(active ? "/api/admin/workspace/summary" : "/api/admin/workspace/summary?stalledOnly=1", { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (active) { setData(result); setError(""); }
        onStalled?.(result.stalled);
      }
      catch { if (!controller.signal.aborted) setError("Media delay counts unavailable. Retrying automatically."); } finally { pending = false; }
    };
    void load(); const timer = setInterval(() => void load(), 60000);
    window.addEventListener(ADMIN_DATA_CHANGED, load);
    document.addEventListener("visibilitychange", load);
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener(ADMIN_DATA_CHANGED, load); document.removeEventListener("visibilitychange", load); };
  }, [active, onStalled]);
  const delays = ([['overdue', 'Media waiting over 24 hours'], ['stalled', 'File preparation stalled']] as const)
    .filter(([key]) => data && data[key] > 0);
  if (data && !delays.length && !error) return null;
  return <>
    {!data && !error && <p role="status">Checking media delays…</p>}
    {delays.map(([key, label]) => <button type="button" key={key} onClick={() => onOpen("approvals", key === "overdue" ? "admin-overdue-media" : "admin-stalled-media")}>
      <span>{label}<small style={{display: "block"}}>{key === "overdue" ? "Review waiting uploads" : "Check processing" + (data?.oldestStalled ? " · oldest update " + new Date(data.oldestStalled).toLocaleString() : "")}</small></span><strong>{data?.[key]}</strong><span aria-hidden="true">→</span>
    </button>)}
    {error && <p role="status">{error}</p>}
  </>;
}
