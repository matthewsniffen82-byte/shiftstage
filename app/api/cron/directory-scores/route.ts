import { NextResponse } from "next/server";
import { authorizeCronRequest } from "@/src/lib/dancr/cron-auth";
import { warmDirectoryScores } from "@/src/lib/dancr/performance-placement";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { safeErrorMetadata } from "@/src/lib/security/safe-error-metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

export async function GET(request: Request) {
  const unauthorized = authorizeCronRequest(request);
  if (unauthorized) return unauthorized;
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const refreshed = await warmDirectoryScores(createAdminSupabaseClient());
    return NextResponse.json({ ok: true, refreshed }, { headers });
  } catch (error) {
    console.error("DIRECTORY_SCORES_UNAVAILABLE", safeErrorMetadata(error));
    return NextResponse.json({ ok: false }, { status: 503, headers });
  }
}
