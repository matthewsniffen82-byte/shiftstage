import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { broadcastFollowedClubRosterAddition, broadcastFollowedDancerWorkingNow } from "./customer-follow-notifications";
import { deliverGuestReceipt } from "./guest-visit-email";
import { deliverNotificationRows } from "./notification-delivery";

type Job = {
  job_key: string; kind: "shift" | "roster" | "receipt" | "push" | "email";
  payload: Record<string, string>; lease: string; attempts: number;
};

async function activeShift(client: SupabaseClient, id: string) {
  const { data, error } = await client.from("shifts").select("dancer_id,venue_id,checked_in_at")
    .eq("id", id).eq("status", "posted").eq("location_status", "club_confirmed")
    .not("checked_in_at", "is", null).is("checked_out_at", null)
    .gt("location_verification_expires_at", new Date().toISOString()).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const channel = await client.from("dancer_shift_channels").select("visibility").eq("shift_id", id).maybeSingle();
  if (channel.error) throw channel.error;
  return ["external", "both"].includes(channel.data?.visibility) ? data : null;
}

async function processJob(client: SupabaseClient, job: Job) {
  const { payload, kind } = job;
  if (kind === "receipt") {
    const { kind: receiptKind, email, venueId } = payload;
    if (receiptKind !== "free_entry" && receiptKind !== "guest_list" && receiptKind !== "ride") throw new Error("Unknown receipt");
    return deliverGuestReceipt(client, job.job_key, { email, venueId, kind: receiptKind });
  }
  if (kind === "push" || kind === "email") {
    const { data, error } = await client.from("notifications")
      .select("id,recipient_id,notification_type,title,body,payload").eq("id", payload.id).maybeSingle();
    if (error) throw error;
    if (!data) return;
    const notice = data.payload;
    const roster = notice?.kind === "followed_club_roster_addition";
    if (!roster && (!notice?.shiftId || !await activeShift(client, notice.shiftId))) return;
    // A recipient can unfollow or lose VIP access between retries.
    const follow = await client.from(roster ? "venue_follows" : "follows").select("customer_id")
      .eq("customer_id", data.recipient_id).eq(roster ? "venue_id" : "dancer_id", roster ? notice.venueId : notice.dancerId)
      .maybeSingle();
    if (follow.error) throw follow.error;
    if (!follow.data) return;
    if (notice.kind === "vip_dancer_working_now") {
      const member = await client.from("venue_vip_members").select("venue_id")
        .eq("venue_id", notice.venueId).eq("user_id", data.recipient_id).eq("active", true).maybeSingle();
      if (member.error) throw member.error;
      if (!member.data) return;
    }
    await deliverNotificationRows(client, [{ ...data, deliveryId: data.id }], {
      email: kind === "email", push: kind === "push", retry: true,
    });
    return;
  }
  const shift = kind === "shift" ? await activeShift(client, payload.shiftId) : null;
  if (kind === "shift" && !shift) return;
  const dancerId = shift?.dancer_id ?? payload.dancerId;
  const venueId = shift?.venue_id ?? payload.venueId;
  const [dancer, venue] = await Promise.all([
    client.from("dancer_profiles").select("stage_name").eq("id", dancerId).maybeSingle(),
    client.from("venues").select("name,slug").eq("id", venueId).maybeSingle(),
  ]);
  if (dancer.error || venue.error) throw dancer.error || venue.error;
  if (!dancer.data || !venue.data) return;
  const input = { dancerId, venueId, stageName: dancer.data.stage_name, venueName: venue.data.name,
    venueSlug: venue.data.slug, queuedDelivery: true };
  if (shift) await broadcastFollowedDancerWorkingNow(client, {
    ...input, eventId: payload.shiftId, checkedInAt: shift.checked_in_at,
  });
  else await broadcastFollowedClubRosterAddition(client, { ...input, eventId: payload.eventId });
}

export async function drainSiteDelivery(client: SupabaseClient, deadline = Date.now() + 38_000) {
  const counts = { finished: 0, retries: 0, failed: 0 };
  for (let batch = 0; batch < 30 && Date.now() < deadline; batch++) {
    const { data, error } = await client.rpc("claim_site_delivery_jobs", { p_limit: 6 });
    if (error) throw error;
    if (!data?.length) break;
    const receipts = await Promise.allSettled(data.map(async (job: Job) => {
      let failed = false;
      try { await processJob(client, job); }
      catch { failed = true; }
      const retry = failed && job.attempts < 8;
      const patch = retry
        ? { lease: null, ready_at: new Date(Date.now() + 60_000 * 2 ** (job.attempts - 1)).toISOString() }
        : { lease: null, payload: {}, finished_at: new Date().toISOString(), failed };
      const saved = await client.from("site_delivery_jobs").update(patch, { count: "exact" })
        .eq("job_key", job.job_key).eq("lease", job.lease);
      if (saved.error) throw saved.error;
      // A reclaimed lease matches zero rows even on a successful HTTP response.
      if (saved.count !== 1) throw new Error("Site delivery lease could not be confirmed.");
      if (retry) counts.retries++;
      else if (failed) counts.failed++;
      else counts.finished++;
    }));
    const failure = receipts.find(result => result.status === "rejected");
    if (failure) throw failure.reason;
  }
  return counts;
}
