import { apiError } from "@/src/lib/api";
import { readBoundedJsonObject } from "@/src/lib/bounded-json-body";
import { readNotificationEmailToken, redeemNotificationEmail } from "@/src/lib/dancr/notification-email-link";
import { enforcePublicRequestRateLimit, PublicRequestRateLimitError } from "@/src/lib/dancr/public-request-rate-limit";
import { VENUE_APPROVAL_HEADERS } from "@/src/lib/dancr/venue-approval-link";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";

export async function POST(request: Request) {
  try {
    const body = await readBoundedJsonObject(request,{maxBytes:2048,invalidMessage:"Invalid email link.",tooLargeMessage:"Invalid email link."});
    const claim = readNotificationEmailToken(body.link,body.to);
    const admin = createAdminSupabaseClient();
    await enforcePublicRequestRateLimit(admin,{namespace:"notification_email_login",request,subject:claim.id,windowSeconds:600,ipLimit:40,subjectLimit:12});
    const bearer = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    const result = await redeemNotificationEmail(admin,claim,bearer,body.attempt);
    // A renewed session has no local VIP marker. Only return current memberships
    // for the authenticated recipient, never for a manual sign-in challenge.
    if (claim.role === "customer" && typeof body.to === "string" && body.to.startsWith("/dashboard/customer")
      && !("signInRequired" in result && result.signInRequired)) {
      const id = "account" in result ? result.account?.id : result.recipientId;
      if (id) {
        const { data, error } = await admin.from("venue_vip_members")
          .select("venue_id,venues!inner(is_active,owner:app_users!venues_owner_user_id_fkey!inner(role,account_state))")
          .eq("user_id", id).eq("active", true).eq("venues.is_active", true)
          .eq("venues.owner.role", "venue").eq("venues.owner.account_state", "active").order("created_at");
        if (error) throw error;
        return Response.json({ ok: true, ...result, vipVenues: (data || []).map(row => row.venue_id) }, { headers: VENUE_APPROVAL_HEADERS });
      }
    }
    return Response.json({ok:true,...result},{headers:VENUE_APPROVAL_HEADERS});
  } catch (error) {
    if (error instanceof PublicRequestRateLimitError) return Response.json({ok:false,error:"Please wait before opening this link again."},
      {status:429,headers:{...VENUE_APPROVAL_HEADERS,"retry-after":String(error.retryAfterSeconds)}});
    const response = apiError(error,"Unable to open this email link.");
    for (const [key,value] of Object.entries(VENUE_APPROVAL_HEADERS)) response.headers.set(key,value);
    return response;
  }
}
