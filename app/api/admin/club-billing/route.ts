import { NextResponse } from "next/server";
import { apiError } from "@/src/lib/api";
import { requireAdmin } from "@/src/lib/dancr/admin";
import { readClubBilling, type ClubBilling } from "@/src/lib/dancr/club-billing";
import { getOptionalServerEnv } from "@/src/lib/server-env";
import { getStripe } from "@/src/lib/stripe";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { createRequestSupabaseContext } from "@/src/lib/supabase/request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const { client, user, session } = await createRequestSupabaseContext(request);
    await requireAdmin(client, user.id, "billing");
    const respond = (billing: ClubBilling) => NextResponse.json({ ok: true, billing, session },
      { headers: { "Cache-Control": "private, no-store" } });
    if (!getOptionalServerEnv("STRIPE_SECRET_KEY")) return respond({ state: "disconnected", records: [] });
    const db = createAdminSupabaseClient();
    const [venues, links] = await Promise.all([
      db.from("venues").select("id", { count: "exact" }).is("admin_deleted_at", null),
      db.from("club_finance_accounts").select("venue_id,stripe_customer_id", { count: "exact" }).not("stripe_customer_id", "is", null),
    ]);
    if (venues.error || links.error || venues.data.length !== venues.count || links.data.length !== links.count) {
      return respond({ state: "unavailable", records: [] });
    }
    const clubs = new Set<string>(venues.data.map(row => row.id));
    const customers = new Map<string, string>(links.data.map(row => [row.stripe_customer_id, row.venue_id]));
    try {
      return respond(await readClubBilling(getStripe(), clubs, customers));
    } catch {
      return respond({ state: "unavailable", records: [] });
    }
  } catch (error) { return apiError(error, "Unable to check club billing."); }
}
