import { NextResponse } from "next/server";
import { apiError } from "@/src/lib/api";
import { requireAdmin } from "@/src/lib/dancr/admin";
import { claimAdminMedia, getAdminMediaWorkspace, getAdminMediaDancers, ADMIN_UUID } from "@/src/lib/dancr/admin-media-workspace";
import { createRequestSupabaseContext } from "@/src/lib/supabase/request";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { readBoundedJsonObject } from "@/src/lib/bounded-json-body";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const { client, user, session } = await createRequestSupabaseContext(request);
    await requireAdmin(client, user.id, "reviewer");
    const db = createAdminSupabaseClient() as any;
    const params = new URL(request.url).searchParams;
    if (params.get("view") === "stalled") {
      const page = Math.min(10000, Math.max(0, Math.trunc(Number(params.get("page")) || 0)));
      const venue = params.get("venueId");
      const cutoff = new Date(Date.now() - 30 * 60000).toISOString();
      let query = db.from("admin_media_workspace")
        .select("queue_key,kind,dancer_name,venue_name,updated_at", { count: "exact" })
        .eq("stage", "processing").lt("updated_at", cutoff);
      if (venue && ADMIN_UUID.test(venue)) query = query.eq("venue_id", venue);
      const { data, error, count } = await query.order("updated_at").order("queue_key").range(page * 30, page * 30 + 29);
      if (error) throw error;
      return NextResponse.json({ ok: true, items: data, count, session }, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (params.get("historyId") && ADMIN_UUID.test(params.get("historyId")!)) {
      const { data, error } = await db.from("admin_media_review_events").select("*,actor:app_users(display_name,email)")
        .eq("item_id", params.get("historyId")).eq("kind", params.get("kind")).order("created_at");
      if (error) throw error;
      return NextResponse.json({ ok: true, events: data, session });
    }
    const result = params.get("view") === "dancers" ? await getAdminMediaDancers(db, user.id, params) : await getAdminMediaWorkspace(db, params);
    return NextResponse.json({ ok: true, ...result, session });
  } catch (error) { return apiError(error, "Unable to load media reviews."); }
}
export async function POST(request: Request) {
  try {
    const { client, user, session } = await createRequestSupabaseContext(request);
    await requireAdmin(client, user.id, "reviewer");
    const body = await readBoundedJsonObject(request, { maxBytes: 2048, invalidMessage: "Invalid review claim.", tooLargeMessage: "Review claim is too large." });
    const claim = await claimAdminMedia(createAdminSupabaseClient(), user.id, String(body.kind), String(body.id), body.version, body.release === true);
    return NextResponse.json({ ok: true, claim, session });
  } catch (error) { return apiError(error, "Unable to claim this upload."); }
}
