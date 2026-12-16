import { authorizeCronRequest } from "@/src/lib/dancr/cron-auth";
import { drainSiteDelivery } from "@/src/lib/dancr/site-delivery";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const unauthorized = authorizeCronRequest(request);
  if (unauthorized) return unauthorized;
  try {
    const counts = await drainSiteDelivery(createAdminSupabaseClient());
    if (counts.failed || counts.retries) console.warn("SITE_DELIVERY_RETRIES", counts);
    return Response.json({ ok: true, ...counts });
  } catch {
    console.error("SITE_DELIVERY_UNAVAILABLE");
    return Response.json({ ok: false }, { status: 500 });
  }
}
