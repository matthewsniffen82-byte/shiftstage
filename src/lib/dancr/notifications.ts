import type { SupabaseClient } from "@supabase/supabase-js";
import { PublicApiError } from "../api-error-policy";
import { notificationIconName } from "./notification-icon";

type DancrClient = SupabaseClient;

export async function getUserNotifications(client: DancrClient, userId: string, unreadOnly = false, include?: (row: { notification_type: string; payload: unknown }) => boolean, notificationId?: string,
  page?: { cursor: string | null; nextCursor?: string | null; unreadCount?: number; role?: string }) {
  const [at, id, ...extra] = page?.cursor?.split("|") || [];
  if (page?.cursor && (extra.length || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(at)
    || !Number.isFinite(Date.parse(at)) || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id || ""))) {
    throw new PublicApiError("INVALID_REQUEST", "Invalid notification cursor.", 400);
  }
  const size = page ? 51 : 50;
  const visible: any[] = [];
  let offset = 0;
  // Filter before the visible limit so muted categories cannot crowd out alerts.
  while (visible.length < size) {
    let query = (client as any)
      .from("notifications")
      .select("id, notification_type, channel, title, body, payload, read_at, sent_at, created_at")
      .eq("recipient_id", userId)
      .or("payload->>kind.is.null,payload->>kind.neq.club_pickup")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    if (page?.cursor) query = query.or(`created_at.lt.${at},and(created_at.eq.${at},id.lt.${id})`);
    query = include ? query.range(offset, offset + size - 1) : query.limit(size);

    if (notificationId) query = query.eq("id", notificationId);
    if (unreadOnly) query = query.is("read_at", null);

    const { data, error } = await query;
    if (error) throw error;
    visible.push(...(data || []).filter((row: any) => !include || include(row)));
    if (!include || !data || data.length < size) break;
    offset += size;
  }

  if (page) {
    page.nextCursor = visible.length > 50 ? visible[49].created_at + "|" + visible[49].id : null;
    if (!page.cursor) {
      const unread = () => (client as any).from("notifications")
        .select(page.role === "venue" ? "notification_type,payload" : "id", { count: "exact", head: page.role !== "venue" })
        .eq("recipient_id", userId).is("read_at", null)
        .or("payload->>kind.is.null,payload->>kind.neq.club_pickup");
      if (page.role === "venue" && include) {
        page.unreadCount = 0;
        for (let start = 0; ; start += 250) {
          const { data, error } = await unread().order("id").range(start, start + 249);
          if (error) throw error;
          page.unreadCount += (data || []).filter(include).length;
          if (!data || data.length < 250) break;
        }
      } else {
        const query = unread();
        const { count, error } = await (page.role === "dancer" ? query.neq("notification_type", "ranking_milestone") : query);
        if (error) throw error;
        page.unreadCount = count || 0;
      }
    }
  }

  return visible.slice(0, 50).map((notification: any) => ({
    id: notification.id,
    type: notification.notification_type,
    icon: notificationIconName(notification),
    channel: notification.channel,
    title: notification.title,
    body: notification.body,
    payload: notification.payload,
    readAt: notification.read_at,
    sentAt: notification.sent_at,
    createdAt: notification.created_at,
  }));
}

export async function markNotificationRead(client: DancrClient, userId: string, notificationId: string) {
  const readAt = new Date().toISOString();
  const { data, error } = await (client as any)
    .from("notifications")
    .update({ read_at: readAt })
    .eq("id", notificationId)
    .eq("recipient_id", userId)
    .select("id, read_at")
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new PublicApiError("NOT_FOUND", "Notification not found.", 404);

  return { id: data.id, readAt: data.read_at };
}

export async function markAllNotificationsRead(client: DancrClient, userId: string) {
  const readAt = new Date().toISOString();
  const { data, error } = await (client as any)
    .from("notifications")
    .update({ read_at: readAt })
    .eq("recipient_id", userId)
    .is("read_at", null)
    .select("id");

  if (error) throw error;

  return { readAt, count: data?.length || 0 };
}

export async function clearUserNotifications(client: DancrClient, userId: string) {
  const { data, error } = await (client as any)
    .from("notifications")
    .delete()
    .eq("recipient_id", userId)
    .select("id");

  if (error) throw error;

  return { count: data?.length || 0 };
}
