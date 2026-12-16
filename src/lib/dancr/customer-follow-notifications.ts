import "server-only";

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deliverNotificationRows, type NotificationDeliveryRow } from "./notification-delivery";
import { customerFollowAlertEnabled, type CustomerAlertKey } from "./customer-notification-preferences";
export { customerFollowAlertsEnabled } from "./customer-notification-preferences";

type DancrClient = SupabaseClient;
type FollowSource = "follows" | "venue_follows";

type FollowNotificationInput = {
  fromTap?: boolean;
  queuedDelivery?: boolean;
  checkedInAt?: string;
  dancerId?: string;
  dealId?: string;
  eventId: string;
  stageName?: string;
  venueId: string;
  venueName: string;
  venueSlug?: string | null;
};

export async function broadcastFollowedDancerUpcomingShift(
  client: DancrClient,
  input: FollowNotificationInput & { shiftDate: string },
) {
  if (!await isDancerExternallyListed(client, input.dancerId)) return 0;
  if (!await isVenueListed(client, input.venueId)) return 0;
  const recipientIds = await followedCustomerIds(client, "follows", "dancer_id", input.dancerId || "", "upcomingShifts");
  return persistAndDeliver(client, recipientIds, input, {
    notificationType: "shift_posted",
    title: `${input.stageName} posted an upcoming shift`,
    body: `${input.stageName} posted an upcoming shift at ${input.venueName}.`,
    kind: "followed_dancer_upcoming_shift",
    payload: { shiftDate: input.shiftDate },
  });
}

export async function broadcastFollowedDancerWorkingNow(
  client: DancrClient,
  input: FollowNotificationInput,
) {
  // The database trigger covers direct and saved check-ins. Reconcile by
  // shift ID here as well, so a tap can never synchronously contact a provider.
  if (input.fromTap) {
    const { error } = await client.from("site_delivery_jobs").upsert({
      job_key: "shift/" + input.eventId, kind: "shift", payload: { shiftId: input.eventId },
    }, { onConflict: "job_key", ignoreDuplicates: true });
    if (error) throw error;
    return 0;
  }
  // VIP alerts do not require a public club deal or a public Follow subscription.
  // Keep each audience's optional delivery failure from suppressing the other.
  const vipRecipients = new Set<string>();
  let vipCount = 0;
  try {
    const { data, error } = await client.rpc(input.queuedDelivery ? "queue_vip_working_alerts" : "vip_emit_working_alerts", { p_shift: input.eventId });
    if (error) throw error;
    for (const id of data?.recipientIds || []) vipRecipients.add(id);
    const notices: NotificationDeliveryRow[] = data?.notifications || [];
    vipCount = notices.length;
    if (!input.queuedDelivery) {
      try { await deliverNotificationRows(client, notices); } catch { console.warn("VIP_WORKING_ALERT_DELIVERY_FAILED"); }
    }
  } catch (error) {
    if (input.queuedDelivery) throw error;
    console.warn("VIP_WORKING_ALERT_FAILED");
  }
  if (!await isDancerExternallyListed(client, input.dancerId)) return vipCount;
  if (!await isVenueListed(client, input.venueId)) return vipCount;
  const recipientIds = await followedCustomerIds(client, "follows", "dancer_id", input.dancerId || "", "workingNow", input.checkedInAt);
  return vipCount + await persistAndDeliver(client, recipientIds.filter(id => !vipRecipients.has(id)), input, {
    notificationType: "shift_updated",
    title: `${input.stageName} is Working Now`,
    body: `${input.stageName} is Working Now at ${input.venueName}.`,
    kind: "followed_dancer_working_now",
  });
}

export async function broadcastFollowedClubDealPublished(
  client: DancrClient,
  input: FollowNotificationInput & { dealTitle: string },
) {
  if (!await isVenueListed(client, input.venueId)) return 0;
  const recipientIds = await followedCustomerIds(client, "venue_follows", "venue_id", input.venueId, "clubDeals");
  return persistAndDeliver(client, recipientIds, input, {
    notificationType: "engagement",
    title: `New Club Deal at ${input.venueName}`,
    body: `${input.dealTitle} is now available at ${input.venueName}.`,
    kind: "followed_club_deal_published",
  });
}

export async function broadcastFollowedClubRosterAddition(
  client: DancrClient,
  input: FollowNotificationInput,
) {
  if (input.fromTap) {
    const { error } = await client.from("site_delivery_jobs").upsert({
      job_key: "roster/" + input.eventId, kind: "roster",
      payload: { dancerId: input.dancerId, eventId: input.eventId, venueId: input.venueId },
    }, { onConflict: "job_key", ignoreDuplicates: true });
    if (error) throw error;
    return 0;
  }
  if (!await isDancerExternallyListed(client, input.dancerId)) return 0;
  if (!await isVenueListed(client, input.venueId)) return 0;
  const recipientIds = await followedCustomerIds(client, "venue_follows", "venue_id", input.venueId, "newDancers");
  return persistAndDeliver(client, recipientIds, input, {
    notificationType: "engagement",
    title: `${input.stageName} joined ${input.venueName}`,
    body: `${input.stageName} was added to ${input.venueName}'s dancer roster.`,
    kind: "followed_club_roster_addition",
  });
}

async function isDancerExternallyListed(client: DancrClient, dancerId?: string) {
  if (!dancerId) return false;
  const { data, error } = await client.from("dancer_profiles").select("id")
    .eq("id", dancerId).eq("is_public", true).eq("status", "approved").eq("verification_status", "approved").is("disabled_at", null).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

async function isVenueListed(client: DancrClient, venueId: string) {
  const { data, error } = await client.from("venues").select("id")
    .eq("id", venueId).eq("is_active", true).eq("has_active_club_deal", true).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

async function followedCustomerIds(
  client: DancrClient,
  source: FollowSource,
  targetColumn: "dancer_id" | "venue_id",
  targetId: string,
  alertKey: CustomerAlertKey,
  checkedInAt?: string,
): Promise<string[]> {
  if (!targetId) return [];
  const ids: string[] = [];
  let after: string | undefined;
  for (;;) {
    let query = (client as any).from(source).select("customer_id").eq(targetColumn, targetId);
    if (checkedInAt) query = query.lte("created_at", checkedInAt);
    if (after) query = query.gt("customer_id", after);
    const { data: follows, error } = await query.order("customer_id").limit(100);
    if (error) throw error;
    ids.push(...await eligibleCustomers(client, follows, alertKey));
    if (!follows || follows.length < 100) return ids;
    after = follows[follows.length - 1].customer_id;
  }
}

async function eligibleCustomers(client: DancrClient, follows: { customer_id: string }[], alertKey: CustomerAlertKey) {
  const candidateIds: string[] = Array.from(new Set<string>(
    (follows || []).map((follow: { customer_id: string }) => String(follow.customer_id)),
  ));
  if (!candidateIds.length) return [];

  const [{ data: accounts, error: accountsError }, { data: profiles, error: profilesError }] = await Promise.all([
    (client as any)
      .from("app_users")
      .select("id")
      .in("id", candidateIds)
      .eq("role", "customer")
      .eq("account_state", "active"),
    (client as any)
      .from("customer_profiles")
      .select("user_id, notification_settings")
      .in("user_id", candidateIds),
  ]);
  if (accountsError) throw accountsError;
  if (profilesError) throw profilesError;

  const activeIds = new Set((accounts || []).map((account: { id: string }) => account.id));
  const settingsById = new Map((profiles || []).map((profile: { user_id: string; notification_settings: unknown }) => (
    [profile.user_id, profile.notification_settings]
  )));
  return candidateIds.filter((customerId) => (
    activeIds.has(customerId) && customerFollowAlertEnabled(settingsById.get(customerId), alertKey)
  ));
}

async function persistAndDeliver(
  client: DancrClient,
  recipientIds: string[],
  input: FollowNotificationInput,
  notification: {
    body: string;
    kind: string;
    notificationType: NotificationDeliveryRow["notification_type"];
    payload?: Record<string, unknown>;
    title: string;
  },
) {
  const sentAt = new Date().toISOString();
  const rows = recipientIds.map((recipientId) => ({
    id: deterministicNotificationId(notification.kind, input.eventId, recipientId),
    recipient_id: recipientId,
    notification_type: notification.notificationType,
    channel: "in_app",
    title: notification.title,
    body: notification.body,
    payload: {
      kind: notification.kind,
      ...(input.queuedDelivery ? { queuedDelivery: true, ...(input.checkedInAt ? { shiftId: input.eventId } : {}) } : {}),
      dancerId: input.dancerId || null,
      dealId: input.dealId || null,
      venueId: input.venueId,
      venueSlug: input.venueSlug || null,
      ...notification.payload,
    },
    sent_at: sentAt,
  }));
  if (!rows.length) return 0;

  let count = 0;
  for (let offset = 0; offset < rows.length; offset += 100) {
    const batch = rows.slice(offset, offset + 100);
    const { data, error } = await (client as any)
      .from("notifications")
      .upsert(batch, { onConflict: "id", ignoreDuplicates: true })
      .select("id");
    if (error) throw error;
    const insertedIds = new Set((data || []).map((row: { id: string }) => row.id));
    const insertedRows = batch.filter((row) => insertedIds.has(row.id));
    if (!input.queuedDelivery) await deliverNotificationRows(client, insertedRows);
    count += insertedRows.length;
  }
  return count;
}

function deterministicNotificationId(kind: string, eventId: string, recipientId: string) {
  const digest = createHash("sha256")
    .update(`mydancr:${kind}:${eventId}:${recipientId}`)
    .digest();
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = digest.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
