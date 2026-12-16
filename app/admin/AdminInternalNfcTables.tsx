"use client";
import RefreshButton from "../components/RefreshButton";
import { promptDashboardAction, confirmDashboardAction } from "../components/dashboard-dialog";
import { useEffect, useRef, useState } from "react";
import { requestAdminJson } from "./admin-session";
import { existingTableNumbers, readTableQrRange } from "./admin-table-qr-range";
import { numberedTableLabel } from "@/src/lib/dancr/table-label";
import "./admin-table-qr.css";

type Tag = { id: string; uid: string; status: string; generation: string; verified_at: string | null };
type Table = { id: string; venue_id: string; label: string; active: boolean; updated_at: string; tag: Tag | null };
type Programming = { uid: string; url: string; ndefHex: string; adminKey: string; metaKey: string; fileKey: string; piccOffset: number; macOffset: number; macInputOffset: number; fileOption: string; accessRights: string; sdmOptions: string; sdmAccessRights: string };
export default function AdminInternalNfcTables({ venueId, name, inline = false, active = true, searchTarget = null }: {
  venueId: string; name: string; inline?: boolean; active?: boolean; searchTarget?: { id: string; venueId: string } | null;
}) {
  const [loadedSearch, setLoadedSearch] = useState<typeof searchTarget>(null);
  const searchRow = useRef<HTMLLIElement>(null);
  const missingRow = useRef<HTMLParagraphElement>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [opened, setOpened] = useState(inline), [revision, setRevision] = useState(0);
  const [links, setLinks] = useState<Table[] | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [label, setLabel] = useState(""), [rangeMode, setRangeMode] = useState(false), [first, setFirst] = useState("1"), [last, setLast] = useState("20");
  const [selected, setSelected] = useState(""), [uid, setUid] = useState(""), [programming, setProgramming] = useState<Programming | null>(null);
  const pending = useRef(false), attempt = useRef<{ label: string; id: string } | null>(null), lifetime = useRef<AbortController | null>(null);
  useEffect(() => { if (!active && programming) setProgramming(null); }, [active, programming]);
  const base = "/api/admin/venues/internal-nfc";
  const apk = "/downloads/mydancr-sticker-programmer.apk?v=2";
  const [androidSetup, setAndroidSetup] = useState(false);
  useEffect(() => {
    setAndroidSetup(/Android/i.test(navigator.userAgent) && ["www.mydancr.com", "mydancr.com"].includes(location.hostname));
    function refresh() { if (document.visibilityState === "visible") setRevision(value => value + 1); }
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);
  useEffect(() => { const controller = new AbortController(); lifetime.current = controller; return () => controller.abort(); }, [venueId]);
  useEffect(() => {
    if (!opened) return;
    setRefreshing(true);
    const controller = new AbortController();
    void requestAdminJson(`${base}?venueId=${encodeURIComponent(venueId)}`, { cache: "no-store", signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      if (data.venueId !== venueId || !Array.isArray(data.links)) throw new Error("Unable to confirm table setup.");
      setLinks(data.links);
      setLoadedSearch(searchTarget?.venueId === venueId ? searchTarget : null);
    }).catch(reason => { if (!controller.signal.aborted) { setLinks(null); setMessage(reason.message); } })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [venueId, opened, revision, searchTarget]);

  // Only focus a fresh result. Refreshing the same list must not interrupt sticker setup.
  useEffect(() => {
    if (!loadedSearch || loadedSearch !== searchTarget) return;
    const frame = window.requestAnimationFrame(() => {
      const target = searchRow.current || missingRow.current;
      if (!target || target.closest("[hidden]")) return;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loadedSearch, searchTarget]);
  async function run(work: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setMessage("");
    try { await work(); } catch (reason) { if (!lifetime.current?.signal.aborted) setMessage(reason instanceof Error ? reason.message : "Unable to save. Refresh setup and try again."); }
    finally { pending.current = false; if (!lifetime.current?.signal.aborted) { setBusy(false); setRevision(value => value + 1); } }
  }
  const post = (path: string, body: object) => requestAdminJson(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.any([lifetime.current!.signal, AbortSignal.timeout(15000)]) });
  async function createTables() {
    if (!links) return;
    const range = rangeMode ? readTableQrRange(first, last).range : null;
    const single = numberedTableLabel(label);
    if (rangeMode && !range) return;
    if (!range && !single) throw new Error("Enter a positive whole table number.");
    const names = range ? Array.from({ length: range.count }, (_, index) => `Table ${range.start + index}`) : [single!];
    const existing = range ? existingTableNumbers(range, links) : new Set<number>();
    let done = 0;
    for (const nextLabel of names) {
      if (lifetime.current?.signal.aborted) return;
      if (range && existing.has(Number(nextLabel.slice(6)))) continue;
      if (attempt.current?.label !== nextLabel) attempt.current = { id: crypto.randomUUID(), label: nextLabel };
      await post(`${base}/tables`, { venueId, action: "create", ...attempt.current });
      attempt.current = null; done++; setMessage(`${done} table assignments created…`);
    }
    setLabel(""); setMessage(`${done} table assignments created. Assign and program each sticker below.`);
  }
  async function action(table: Table, action: string) {
    const data = await post(base, { venueId, linkId: table.id, action, uid, generation: table.tag?.generation });
    if (action === "preview") { window.location.assign(data.href); return; }
    if (data.programming) { setSelected(table.id); setProgramming(data.programming); setMessage("Programming settings ready. Keep the keys private."); }
    else { setProgramming(null); setMessage(action === "activate" ? "Sticker active. Customers can now tap it to open the roster." : "Sticker disabled. Its customer sessions are revoked."); }
  }
  const content = opened ? <div className="admin-table-qr-body" aria-label={`${name} table NFC stickers`}>
      <div className="admin-table-qr-heading"><h3>{inline ? "Customer roster stickers" : name}</h3><RefreshButton label="Refresh table assignments" busy={refreshing} disabled={busy} onClick={() => setRevision(value => value + 1)} /></div>
      <p>Assign an NTAG 424 DNA sticker to each table, then program, test and activate it. Customers tap the sticker to see who’s working and send table requests.</p>
      {message ? <p role="status">{message}</p> : null}
      {!links ? (refreshing && <p>Loading table assignments…</p>) : <>
        {inline && <small>{links.filter(row => row.active && row.tag?.status === "active").length} active stickers</small>}
        <div className="admin-table-qr-mode"><button type="button" aria-pressed={!rangeMode} disabled={busy} onClick={() => setRangeMode(false)}>Single table</button><button type="button" aria-pressed={rangeMode} disabled={busy} onClick={() => setRangeMode(true)}>Number range</button></div>
        <form className="admin-table-qr-create" onSubmit={event => { event.preventDefault(); void run(createTables); }}>
          {rangeMode ? <><label>First table<input inputMode="numeric" value={first} onChange={event => setFirst(event.target.value)} disabled={busy} required /></label><label>Last table<input inputMode="numeric" value={last} onChange={event => setLast(event.target.value)} disabled={busy} required /></label></> : <label>Table number<input inputMode="numeric" pattern="0*[1-9][0-9]*" value={label} onChange={event => setLabel(event.target.value)} maxLength={54} placeholder="1" disabled={busy} required /></label>}
          <button type="submit" disabled={busy || (rangeMode ? !readTableQrRange(first, last).range : !label.trim())}>Create table{rangeMode ? "s" : ""}</button>
        </form>
        {rangeMode ? <p>{readTableQrRange(first, last).error || "Existing table numbers are kept. Each new table needs its own sticker."}</p> : null}
        {loadedSearch && loadedSearch === searchTarget && !links.some(table => table.id === loadedSearch.id) &&
          <p role="status" ref={missingRow} tabIndex={-1}>That table is no longer listed for this club. Check the current assignments below.</p>}
        <ul className="admin-table-qr-list">{[...links].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })).map(table => <li key={table.id} tabIndex={-1} ref={table.id === loadedSearch?.id ? searchRow : undefined}>
          <div className="admin-table-qr-identity"><strong>{table.label}</strong><span>{!table.active ? "Table disabled" : table.tag?.status === "active" ? "Active · ready to tap" : table.tag?.status === "disabled" ? "Sticker disabled" : table.tag?.verified_at ? "Test passed · ready to activate" : table.tag ? "Needs programming / test" : "No sticker assigned"}</span></div>
          {table.active ? <>
            <div className="admin-table-qr-actions">
              <button type="button" disabled={busy} onClick={() => { setSelected(table.id); setUid(table.tag?.uid || ""); setProgramming(null); }}>Sticker setup</button>
              <button type="button" disabled={busy} onClick={() => void run(() => action(table, "preview"))}>Preview grid</button>
              {table.tag?.status === "active" ? <button type="button" disabled={busy} onClick={() => void run(() => action(table, "disable"))}>Disable sticker</button> : table.tag?.verified_at ? <button type="button" disabled={busy} onClick={() => void run(() => action(table, "activate"))}>Activate sticker</button> : null}
              <button type="button" disabled={busy} onClick={() => void run(async () => {
                const input = await promptDashboardAction("Choose a new table number.", { field: "Table number", action: "Rename table", initial: table.label.slice(6) });
                if (input === null) return;
                const next = numberedTableLabel(input);
                if (!next) throw new Error("Enter a positive whole table number.");
                if (next === table.label) return;
                await post(`${base}/tables`, { venueId, id: table.id, action: "rename", label: next, expectedUpdatedAt: table.updated_at });
                setMessage("Table number saved.");
              })}>Rename table</button>
              <button type="button" disabled={busy} onClick={() => void run(async () => {
                if (!await confirmDashboardAction(`Disable ${table.label}, revoke its access and cancel its open requests?`, "Disable table", true)) return;
                await post(`${base}/tables`, { venueId, id: table.id, action: "disable" }); setProgramming(null); setMessage("Table disabled.");
              })}>Disable table</button>
            </div>
            {selected === table.id ? <div className="admin-table-qr-body">
              {(!table.tag || table.tag.status === "staged") && <div className="admin-table-qr-body">
                <strong>Program with Android</strong>
                {androidSetup ? <>
                  <p>Tap Install programmer to install or update the app. Then tap Program this table. Keep the sticker away until the app asks you to tap it.</p>
                  <div className="admin-table-qr-actions">
                    <a href={apk} download>Install programmer</a>
                    <a href={`intent://program/${venueId}/${table.id}#Intent;scheme=mydancr-sticker;package=com.mydancr.stickers;S.browser_fallback_url=${encodeURIComponent(location.origin + apk)};end`}>Program this table</a>
                  </div>
                </> : <p>Open this table in Site Admin on an Android phone with NFC to program and test the sticker.</p>}
              </div>}
              <details><summary>Manual sticker setup</summary><div className="admin-table-qr-body">
              {!table.tag ? <form className="admin-table-qr-create" onSubmit={event => { event.preventDefault(); void run(() => action(table, "prepare")); }}><label>Sticker UID<input value={uid} onChange={event => setUid(event.target.value)} placeholder="04… (14 hex characters)" maxLength={30} disabled={busy} required /></label><button type="submit" disabled={busy || !uid.trim()}>Prepare sticker</button></form> : <><p>UID: {table.tag.uid}</p><button type="button" disabled={busy} onClick={() => void run(() => action(table, "settings"))}>Show programming settings</button></>}
              <ol><li>Read the NTAG 424 DNA UID with your NFC reader and assign it here.</li><li>Use an NTAG 424 DNA SDM programmer to apply the private settings. Writing only the URL in NFC Tools is not enough.</li><li>Tap the programmed sticker on a phone. Confirm that Sticker verified appears.</li><li>Refresh this list, activate the sticker, then tap it again to check the grid.</li></ol>
              {programming ? <section><h4>Private programming settings</h4>
                <p>Use AES mode, NDEF file 02, free read and Key 0 for write/change. Set Key 1 to metaKey, Key 2 to fileKey, and protect Key 0 with adminKey. Keep these keys private. The NDEF bytes include NLEN and an uncompressed URI; do not change the encoding or offsets.</p>
                <label>Settings for your programmer<textarea readOnly rows={10} value={JSON.stringify(programming, null, 2)} onFocus={event => event.currentTarget.select()} style={{ width: "100%", boxSizing: "border-box", fontSize: 12 }} /></label>
                <button type="button" onClick={() => { void navigator.clipboard.writeText(JSON.stringify(programming, null, 2)).then(() => setMessage("Settings copied.")).catch(() => setMessage("Select the settings above, then use your device’s Copy command.")); }}>Copy settings</button>
                <button type="button" onClick={() => setProgramming(null)}>Hide keys</button>
              </section> : null}
              </div></details>
            </div> : null}
          </> : null}
        </li>)}</ul>
        {!links.length ? <p>No table stickers yet.</p> : null}
      </>}
    </div> : null;
  if (inline) return <section className="admin-table-qr">{content}</section>;
  return <details className="admin-table-qr" onToggle={event => { if (event.currentTarget.open) setOpened(true); else { setProgramming(null); setSelected(""); } }}>
    <summary><strong>Customer roster NFC stickers</strong></summary>
    {content}
  </details>;
}
