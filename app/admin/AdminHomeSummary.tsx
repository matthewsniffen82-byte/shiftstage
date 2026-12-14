import type { AdminOperationsCenter } from "@/src/lib/dancr/admin-operations";
import type { Workspace } from "@/src/lib/dancr/admin-workspace-policy";
import type { ClubBilling } from "@/src/lib/dancr/club-billing";
import { adminCountLabel } from "./admin-workspace-counts";

export default function AdminHomeSummary({ operations, billing, onOpen }: {
  operations?: AdminOperationsCenter;
  billing?: ClubBilling;
  onOpen: (workspace: Workspace, panel?: string) => void;
}) {
  const follow = operations?.followUp;
  const waiting = [
    ["Waiting for club approval", follow?.awaitingClub, "clubs", "admin-waiting-clubs"],
    ["Dancer profiles needing corrections", follow?.corrections, "people", "admin-corrections"],
    ["Awaiting a reply from the sender", follow?.answered, "more", "admin-answered"],
  ] as const;
  const available = (section: string) => operations && !operations.warnings.some(w => w.section === section);
  const active = billing?.state === "connected" ? billing.records.filter(row => row.status === "active").length : null;
  return <section className="admin-home-summary" aria-label="Waiting and live activity">
    <div>
      <h2>Waiting on others</h2>
      <div className="admin-attention-list">
        {waiting.filter(([, count]) => count !== 0).map(([label, count, workspace, panel]) =>
          <button type="button" key={panel} onClick={() => onOpen(workspace, panel)}>
            <span>{label}</span><strong>{adminCountLabel(count)}</strong><small>{count == null ? "Unavailable" : "Open →"}</small>
          </button>)}
      </div>
      {waiting.every(([, count]) => count === 0) && <p>No replies or corrections pending.</p>}
    </div>
    <div>
      <h2>Live overview</h2>
      <div className="admin-live-metrics">
        <button type="button" onClick={() => onOpen("clubs", "admin-live-clubs")}><strong>{adminCountLabel(available("Active clubs") ? operations?.live.activeVenueCount : null)}</strong>Live clubs</button>
        <button type="button" onClick={() => onOpen("people", "admin-working-now")}><strong>{adminCountLabel(operations?.live.checkedInCount)}</strong>Working now</button>
        <button type="button" onClick={() => onOpen("people", "admin-recent-accounts")}><strong>{adminCountLabel(follow?.newAccounts24h)}</strong>New accounts · 24h</button>
        <button type="button" onClick={() => onOpen("money", "admin-billing-roster")}><strong>{adminCountLabel(active)}</strong>Active club subscriptions{active == null && <small>{billing?.state === "disconnected" ? "Not connected" : billing ? "Unavailable" : "Checking…"}</small>}</button>
      </div>
      {operations?.checkedAt && <small>Activity updated {new Date(operations.checkedAt).toLocaleTimeString([], {hour:"numeric", minute:"2-digit"})}</small>}
    </div>
  </section>;
}
