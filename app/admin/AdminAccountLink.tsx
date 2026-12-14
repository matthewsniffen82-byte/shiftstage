"use client";

import { useEffect, useRef, useState } from "react";
import { requestAdminJson } from "./admin-session";

type Destination = { kind: "club" | "dancer"; id: string; label: string };
export type OpenAccount = (target: Destination) => void;

export function AdminAccountLink({ userId, role, onOpen }: { userId: string; role: string; onOpen: OpenAccount }) {
  const [links, setLinks] = useState<Destination[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  if (!userId || !["venue", "dancer"].includes(role)) return null;
  async function findAccount() {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller; setBusy(true); setError("");
    try {
      const result = await requestAdminJson("/api/admin/search?accountId=" + encodeURIComponent(userId), { signal: controller.signal, cache: "no-store" });
      if (controller.signal.aborted) return;
      if (!result.links?.length) setError("No linked profile found.");
      else if (result.links.length === 1) onOpen(result.links[0]);
      else setLinks(result.links);
    } catch {
      if (!controller.signal.aborted) setError("Could not find linked profiles. Try again.");
    } finally {
      if (!controller.signal.aborted) { current.current = null; setBusy(false); }
    }
  }
  return <div className="admin-account-link">
    {links.length ? links.map(link => <button key={link.id} type="button" onClick={() => onOpen(link)}>{link.label} →</button>) :
      <button type="button" disabled={busy} onClick={findAccount}>{busy ? "Checking…" : role === "venue" ? "Open club →" : "Open dancer →"}</button>}
    {error && <small role="status">{error}</small>}
  </div>;
}
