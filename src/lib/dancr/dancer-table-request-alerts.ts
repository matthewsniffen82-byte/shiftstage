import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { runWithServerJob, serverJobRemainingMs } from "../server-job";
import { deliverNotificationRows } from "./notification-delivery";
import { notificationPushDelivery } from "./customer-notification-delivery";
import type { InternalPushOptions } from "./internal-request-push";

// A request has at most three channel receipts. The scheduled recovery pass
// can drain 96 jobs, but only ever holds four leases at once. Leave time for
// the claim, provider deadline and final receipt even in the last wave.
const RECOVERY_WAVES = 24;
const WAVE_BUDGET_MS = 40_000;

type Delivery = {
  id: string; lease_id: string; recipient_id: string; channel: "email" | "push" | "cancellation_email";
  table_label: string; venue_name: string;
};

export async function deliverDancerTableRequestAlerts(client: SupabaseClient, requestId?: string, options: InternalPushOptions = {}) {
  const email = process.env.RESEND_API_KEY && process.env.EMAIL_FROM;
  const channels = [
    ...(email && options.event !== "cancelled" ? ["email"] : []),
    ...(email && (!requestId || options.event === "cancelled") ? ["cancellation_email"] : []),
    ...(options.event !== "cancelled" && notificationPushDelivery("").pushAvailable ? ["push"] : []),
  ];
  const counts = { configured: channels.length > 0, sent: 0, skipped: 0, retry: 0 };
  const budget = Math.floor(Math.min(50_000, (options.deadline ?? Infinity) - performance.now()));
  if (!counts.configured || budget < WAVE_BUDGET_MS) return counts;
  return runWithServerJob(async () => {
    const maxWaves = requestId ? 1 : RECOVERY_WAVES;
    let previousHead: string | undefined;
    let failedWaves = 0;
    for (let wave = 0; wave < maxWaves && serverJobRemainingMs() >= WAVE_BUDGET_MS; wave++) {
      const { data, error } = await runWithServerJob(async () => await client.rpc("claim_dancer_table_request_alerts", {
        p_request_id: requestId || null, p_limit: 4, p_channels: channels,
      }), 5_000);
      if (error) throw error;
      const jobs: Delivery[] = data || [];
      if (!jobs.length) {
        if (requestId || wave + 1 >= maxWaves || serverJobRemainingMs() < WAVE_BUDGET_MS) break;
        // The RPC may skip an entire batch of expired or cancelled jobs. An
        // empty return alone does not prove the queue is drained. Probe only
        // on recovery, and stop if a concurrent worker holds the same head.
        const next = await runWithServerJob(async () => await client
          .from("dancer_table_request_deliveries")
          .select("id")
          .in("channel", channels)
          .in("state", ["pending", "sending"])
          .or("and(state.eq.pending,available_at.lte.now),and(state.eq.sending,lease_until.lte.now)")
          .order("available_at").order("id").limit(1), 5_000);
        if (next.error) throw next.error;
        const head = next.data?.[0]?.id;
        if (!head || head === previousHead) break;
        previousHead = head;
        continue;
      }
      const sentBefore = counts.sent;
      const finished = await Promise.allSettled(jobs.map(async job => {
        let outcome: "sent" | "retry" = "retry";
        try {
          const cancelled = job.channel === "cancellation_email";
          const channel = job.channel === "push" ? "push" : "email";
          const result = await runWithServerJob(() => deliverNotificationRows(client, [{
            deliveryId: job.id, recipient_id: job.recipient_id, notification_type: "support_message",
            title: cancelled ? "Table request cancelled" : "New table request",
            body: cancelled ? `${job.table_label} at ${job.venue_name} cancelled the request for you.`
              : `${job.table_label} at ${job.venue_name} requested you. Check with club staff for the current status.`,
            payload: { kind: "dancer_table_request", ...(cancelled ? { event: "cancelled" } : {}) },
          }], { email: channel === "email", push: channel === "push" }), 30_000);
          if (result[channel] === 1) outcome = "sent";
        } catch { console.warn("DANCER_TABLE_REQUEST_ALERT_RETRY"); }
        const receipt = await runWithServerJob(async () => await client.rpc("finish_dancer_table_request_alert", {
          p_id: job.id, p_lease_id: job.lease_id, p_outcome: outcome,
        }), 5_000);
        if (receipt.error || receipt.data !== true) throw new Error("Dancer alert acknowledgement unavailable.");
        counts[outcome] += 1;
      }));
      const failure = finished.find(result => result.status === "rejected");
      if (failure?.status === "rejected") throw failure.reason;
      // Keep the previous three-wave ceiling during a sustained delivery outage.
      failedWaves = counts.sent === sentBefore ? failedWaves + 1 : 0;
      if (!requestId && failedWaves >= 3) {
        console.warn("DANCER_ALERT_DELIVERY_UNAVAILABLE", { waves: wave + 1, ...counts });
        break;
      }
      if (!requestId && (wave + 1 === maxWaves || serverJobRemainingMs() < WAVE_BUDGET_MS)) {
        console.warn("DANCER_ALERT_RECOVERY_LIMIT", { waves: wave + 1, ...counts });
      }
    }
    return counts;
  }, budget);
}
