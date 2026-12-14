import type { SupabaseClient } from "@supabase/supabase-js";
import { safeErrorMetadata } from "../security/safe-error-metadata";
import { isActiveNfcPresence } from "./shift-presence";

type DancrClient = SupabaseClient;

type QueryWarning = {
  section: string;
  message: string;
};

type CountResult = {
  count: number;
  warning?: QueryWarning;
};

export type AdminOperationsCenter = {
  checkedAt: string;
  attention: {
    mediaBatches: number;
    photos: number;
    videos: number;
    reports: number;
    urgent: number;
    dmca: number;
    support: number;
    venues: number;
    clubRequests: number;
    dealRequests: number;
    clubPageChanges: number;
    overdue: number;
    total: number;
  };
  followUp: { awaitingClub: number | null; corrections: number | null; answered: number | null; newAccounts24h: number | null; unread: number | null };
  counts: { clubs: number | null; dancers: number | null; tapStickers: number | null };
  guests?: { pendingVip: number | null; activeVip: number | null; guestList24h: number | null; rides24h: number | null; emailUpdates: number | null; textUpdates: number | null };
  live: {
    checkedInCount: number | null;
    checkedInDancers: Array<Record<string, unknown>>;
    activeVenueCount: number;
    qrGeneratedToday: number;
    qrRedeemedToday: number;
    suspiciousQrToday: number;
    missedCheckIns: Array<Record<string, unknown>>;
  };
  analytics: {
    totalAccounts: number;
    activeDancers: number;
    newAccounts7d: number;
    profileViews7d: number;
    profileViews30d: number;
    directionRequests7d: number;
    newFollows7d: number;
    publishedVideos30d: number;
  };
  activity: Array<Record<string, unknown>>;
  accounts: Array<Record<string, unknown>>;
  warnings: QueryWarning[];
};

export async function getAdminOperationsCenter(client: DancrClient): Promise<AdminOperationsCenter> {
  const db = client as any;
  const now = new Date();
  const checkedAt = now.toISOString();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const results = await Promise.all([
    safeCount("Media batches", () => db.from("dancer_media_batches").select("id", { count: "exact", head: true }).eq("state", "admin")),
    safeCount("Photo moderation", () => db.from("admin_media_workspace").select("id", { count: "exact", head: true }).eq("stage", "staff").eq("kind", "photo").is("dancer_id", null).not("club_reviewed_at", "is", null)),
    safeCount("Content reports", () => db.from("content_reports").select("id", { count: "exact", head: true }).eq("status", "open").neq("priority", "urgent")),
    safeCount("Copyright cases", () => db.from("dmca_cases").select("id", { count: "exact", head: true }).in("status", ["submitted", "needs_information", "disabled", "countered", "court_hold"])),
    safeCount("Support inbox", () => db.from("support_threads").select("id", { count: "exact", head: true }).is("admin_archived_at", null).eq("status", "open")),
    safeCount("Club setup", () => db.from("venues").select("id", { count: "exact", head: true }).is("admin_deleted_at", null).is("admin_archived_at", null)
      .eq("is_active", false).is("published_at", null).in("page_review_status", ["admin_draft", "venue_approved"])),
    safeCount("Overdue media batches", () => db.from("dancer_media_batches").select("id", { count: "exact", head: true }).eq("state", "admin").lt("club_submitted_at", dayAgo)),
    safeCount("Overdue support", () => db.from("support_threads").select("id", { count: "exact", head: true }).is("admin_archived_at", null).eq("status", "open").lt("last_message_at", dayAgo)),
    safeCount("Overdue reports", () => db.from("content_reports").select("id", { count: "exact", head: true }).eq("status", "open").lt("next_action_due_at", checkedAt)),
    safeRows("Checked-in dancers", () => db.from("shifts")
      .select("id, status, shift_date, shift_source, starts_at, ends_at, checked_in_at, checked_out_at, location_status, location_verification_expires_at, dancer_profiles(id, stage_name, slug, city), venues(id, name, slug, city)", { count: "exact" })
      .neq("status", "cancelled")
      .not("checked_in_at", "is", null)
      .is("checked_out_at", null)
      .eq("location_status", "club_confirmed")
      .gt("location_verification_expires_at", checkedAt)
      .order("checked_in_at", { ascending: false })
      .limit(30)),
    safeCount("Active clubs", () => db.from("venues").select("id", { count: "exact", head: true }).is("admin_deleted_at", null).eq("is_active", true).eq("has_active_club_deal", true)),
    safeCount("Club Deal intents created today", () => db.from("qr_redemptions").select("id", { count: "exact", head: true }).gte("generated_at", dayAgo)),
    safeCount("Cashier tap redemptions today", () => db.from("qr_redemptions").select("id", { count: "exact", head: true }).eq("status", "redeemed").gte("redeemed_at", dayAgo)),
    safeCount("Suspicious Club Deal activity", () => db.from("qr_redemptions").select("id", { count: "exact", head: true }).eq("suspicious", true).gte("generated_at", dayAgo)),
    safeRows("Missed check-ins", () => db.from("shifts")
      .select("id, shift_date, shift_source, starts_at, ends_at, location_status, dancer_profiles(id, stage_name, slug, city), venues(id, name, slug, city)")
      .eq("status", "posted")
      .is("checked_in_at", null)
      .eq("shift_source", "scheduled")
      .lt("shift_date", checkedAt.slice(0, 10))
      .order("starts_at", { ascending: true })
      .limit(20)),
    safeCount("Accounts", () => db.from("app_users").select("id", { count: "exact", head: true }).neq("account_state", "deleted")),
    safeCount("Active dancers", () => db.from("dancer_profiles").select("id", { count: "exact", head: true }).eq("status", "approved")),
    safeCount("New accounts", () => db.from("app_users").select("id", { count: "exact", head: true }).gte("created_at", sevenDaysAgo)),
    safeCount("Profile views (7 days)", () => db.from("profile_views").select("id", { count: "exact", head: true }).gte("viewed_at", sevenDaysAgo)),
    safeCount("Profile views (30 days)", () => db.from("profile_views").select("id", { count: "exact", head: true }).gte("viewed_at", thirtyDaysAgo)),
    safeCount("Direction requests", () => db.from("direction_requests").select("id", { count: "exact", head: true }).gte("requested_at", sevenDaysAgo)),
    safeCount("New follows", () => db.from("follows").select("dancer_id", { count: "exact", head: true }).gte("created_at", sevenDaysAgo)),
    safeCount("Published videos", () => db.from("mydancr_tv_videos").select("id", { count: "exact", head: true }).eq("status", "approved").gte("published_at", thirtyDaysAgo)),
    safeRows("Admin activity", () => db.from("admin_actions")
      .select("id, admin_id, target_type, target_id, action, notes, created_at")
      .order("created_at", { ascending: false })
      .limit(60)),
    safeRows("Recent accounts", () => db.from("app_users")
      .select("id, role, display_name, email, account_state, created_at, updated_at, dancer_profiles!dancer_profiles_user_id_fkey(id, stage_name, slug, city, status)")
      .order("created_at", { ascending: false })
      .limit(60)),
    safeCount("Club signup requests", () => db.from("venue_signup_requests").select("id", { count: "exact", head: true }).is("admin_archived_at", null).eq("status", "pending")),
    safeCount("All clubs", () => db.from("venues").select("id", { count: "exact", head: true }).is("admin_deleted_at", null)),
    safeCount("All dancers", () => db.from("dancer_profiles").select("id", { count: "exact", head: true })),
    safeCount("Dancer Check-In Tags", () => db.from("nfc_tags").select("id", { count: "exact", head: true })),
    safeCount("Pending VIP visits", () => db.from("venue_vip_requests").select("id", { count: "exact", head: true }).eq("status", "pending")),
    safeCount("Active VIP members", () => db.from("venue_vip_members").select("id", { count: "exact", head: true }).eq("active", true)),
    safeCount("Guest-list signups (24h)", () => db.from("venue_guest_list_entries").select("pass_id", { count: "exact", head: true }).gte("created_at", dayAgo)),
    safeCount("Ride requests (24h)", () => db.from("club_shuttle_requests").select("id", { count: "exact", head: true }).gte("created_at", dayAgo)),
    safeCount("Email update subscriptions", () => db.from("venue_update_subscriptions").select("id", { count: "exact", head: true }).eq("channel", "email").is("withdrawn_at", null)),
    safeCount("Text update subscriptions", () => db.from("venue_update_subscriptions").select("id", { count: "exact", head: true }).eq("channel", "text").is("withdrawn_at", null)),
    safeCount("Video moderation", () => db.from("admin_media_workspace").select("id", { count: "exact", head: true }).eq("stage", "staff").eq("kind", "video").is("dancer_id", null).not("club_reviewed_at", "is", null)),
    safeCount("Club deal requests", () => db.from("venue_club_deal_requests").select("id,venues!inner()", { count: "exact", head: true }).is("venues.admin_deleted_at", null).is("admin_archived_at", null).in("status", ["pending", "under_review"])),
    safeCount("Club page changes", () => db.from("venues").select("id", { count: "exact", head: true }).is("admin_deleted_at", null).is("admin_archived_at", null).eq("page_review_status", "changes_requested")),
    safeCount("Urgent cases", () => db.from("content_reports").select("id", { count: "exact", head: true }).eq("status", "open").eq("priority", "urgent")),
    safeCount("Awaiting club", () => db.from("venues").select("id", { count: "exact", head: true }).is("admin_deleted_at", null).is("admin_archived_at", null).eq("page_review_status", "venue_review")),
    safeCount("Dancer corrections", () => db.from("dancer_profiles").select("id", { count: "exact", head: true }).eq("status", "rejected")),
    safeCount("Answered messages", () => db.from("support_threads").select("id", { count: "exact", head: true }).is("admin_archived_at", null).eq("status", "answered")),
    safeCount("New accounts (24h)", () => db.from("app_users").select("id", { count: "exact", head: true }).neq("account_state", "deleted").gte("created_at", dayAgo)),
    safeCount("Unread messages", () => db.from("support_messages").select("id,support_threads!inner(id)", { count: "exact", head: true })
      .is("read_at", null).or("sender_kind.is.null,sender_kind.eq.human").in("support_threads.user_role", ["customer", "dancer", "venue"])
      .in("sender_role", ["customer", "dancer", "venue"]).is("support_threads.admin_archived_at", null)),
  ]);

  const [
    mediaBatches, photos, reports, dmca, support, venues,
    overdueBatches, overdueSupport, overdueReports,
    checkedInDancers, activeVenueCount, qrGeneratedToday, qrRedeemedToday, suspiciousQrToday,
    missedCheckIns, totalAccounts, activeDancers, newAccounts7d, profileViews7d,
    profileViews30d, directionRequests7d, newFollows7d, publishedVideos30d, activity, accounts, clubRequests, allClubs, allDancers, tapStickers,
    pendingVip, activeVip, guestList24h, rides24h, emailUpdates, textUpdates, videos, dealRequests, clubPageChanges,
    urgent, awaitingClub, corrections, answered, newAccounts24h, unread,
  ] = results;

  const overdue = count(overdueBatches) + count(overdueSupport) + count(overdueReports);
  const attentionCounts = {
    mediaBatches: count(mediaBatches),
    photos: count(photos),
    videos: count(videos),
    reports: count(reports),
    urgent: count(urgent),
    dmca: count(dmca),
    support: count(support),
    venues: count(venues),
    clubRequests: count(clubRequests),
    dealRequests: count(dealRequests),
    clubPageChanges: count(clubPageChanges),
  };
  const warnings = results.flatMap((result) => result.warning ? [result.warning] : []);

  return {
    checkedAt,
    guests: {
      pendingVip: pendingVip.warning ? null : count(pendingVip), activeVip: activeVip.warning ? null : count(activeVip),
      guestList24h: guestList24h.warning ? null : count(guestList24h), rides24h: rides24h.warning ? null : count(rides24h),
      emailUpdates: emailUpdates.warning ? null : count(emailUpdates), textUpdates: textUpdates.warning ? null : count(textUpdates),
    },
    followUp: {
      awaitingClub: awaitingClub.warning ? null : count(awaitingClub),
      corrections: corrections.warning ? null : count(corrections),
      answered: answered.warning ? null : count(answered),
      newAccounts24h: newAccounts24h.warning ? null : count(newAccounts24h),
      unread: unread.warning ? null : count(unread),
    },
    attention: {
      ...attentionCounts,
      overdue,
      total: Object.values(attentionCounts).reduce((sum, value) => sum + value, 0),
    },
    counts: {
      clubs: allClubs.warning ? null : count(allClubs),
      dancers: allDancers.warning ? null : count(allDancers),
      tapStickers: tapStickers.warning ? null : count(tapStickers),
    },
    live: {
      checkedInCount: checkedInDancers.count ?? null,
      checkedInDancers: (checkedInDancers.rows || []).filter((shift) =>
        isActiveNfcPresence(shift, now.getTime()),
      ),
      activeVenueCount: count(activeVenueCount),
      qrGeneratedToday: count(qrGeneratedToday),
      qrRedeemedToday: count(qrRedeemedToday),
      suspiciousQrToday: count(suspiciousQrToday),
      missedCheckIns: missedCheckIns.rows || [],
    },
    analytics: {
      totalAccounts: count(totalAccounts),
      activeDancers: count(activeDancers),
      newAccounts7d: count(newAccounts7d),
      profileViews7d: count(profileViews7d),
      profileViews30d: count(profileViews30d),
      directionRequests7d: count(directionRequests7d),
      newFollows7d: count(newFollows7d),
      publishedVideos30d: count(publishedVideos30d),
    },
    activity: activity.rows || [],
    accounts: accounts.rows || [],
    warnings,
  };
}

async function safeCount(section: string, query: () => PromiseLike<any>): Promise<CountResult> {
  try {
    const result = await query();
    if (result.error) throw result.error;
    if (!Number.isSafeInteger(result.count) || result.count < 0) throw new Error("ADMIN_COUNT_UNCONFIRMED");
    return { count: result.count };
  } catch (error) {
    logOperationalQueryFailure(section, error);
    return { count: 0, warning: { section, message: operationalWarningMessage() } };
  }
}

async function safeRows(section: string, query: () => PromiseLike<any>): Promise<{ rows: Array<Record<string, unknown>>; count?: number; warning?: QueryWarning }> {
  try {
    const result = await query();
    if (result.error) throw result.error;
    return { rows: Array.isArray(result.data) ? result.data : [], count: result.count };
  } catch (error) {
    logOperationalQueryFailure(section, error);
    return { rows: [], warning: { section, message: operationalWarningMessage() } };
  }
}

function count(result: { count?: number }) {
  return Number(result.count || 0);
}

function logOperationalQueryFailure(section: string, error: unknown) {
  console.warn("ADMIN_OPERATIONS_QUERY_FAILED", {
    section,
    ...safeErrorMetadata(error),
  });
}

function operationalWarningMessage() {
  return "Unable to query this operational dataset.";
}
