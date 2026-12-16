import { NextResponse } from "next/server";
import { apiError } from "@/src/lib/api";
import { readBoundedFormData } from "@/src/lib/bounded-form-data";
import { readBoundedJsonObject } from "@/src/lib/bounded-json-body";
import { requireAdmin, resetManagedVenuePageReview } from "@/src/lib/dancr/admin";
import { MAX_DANCR_RAW_UPLOAD_BYTES } from "@/src/lib/dancr/image-validation";
import {
  deleteVenueCoverImageByAdmin,
  deleteVenueLogoImageByAdmin,
  getVenueById,
  uploadVenueCoverImageByAdmin,
  uploadVenueLogoImageByAdmin,
} from "@/src/lib/dancr/venue";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { createRequestSupabaseContext } from "@/src/lib/supabase/request";
import { signedPreviewUrl } from "@/src/lib/dancr/signed-preview";
import { MODERATION_REVIEW_BUCKET } from "@/src/lib/dancr/image-moderation";
import { VENUE_MEDIA_REVIEW_MESSAGE } from "@/src/lib/dancr/venue-media-review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_VENUE_MEDIA_ACTION_BODY_BYTES = 4_096;
const MAX_VENUE_MEDIA_UPLOAD_BODY_BYTES = MAX_DANCR_RAW_UPLOAD_BYTES + 64 * 1024;

type VenueImageKind = "logo" | "cover";

function imageKind(value: FormDataEntryValue | string | null): VenueImageKind | null {
  return value === "logo" || value === "cover" ? value : null;
}

// Pending artwork belongs to the private editor only. The directory and
// publication checklist continue to use the approved logo.
export async function GET(request: Request) {
  try {
    const { client, session, user } = await createRequestSupabaseContext(request);
    await requireAdmin(client, user.id);
    const venueId = new URL(request.url).searchParams.get("venueId") || "";
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(venueId)) {
      return NextResponse.json({ ok: false, error: "Choose a valid club." }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const venue = await getVenueById(admin, venueId);
    // Only the latest submission can be offered here. Removing an approved
    // logo must not bring back an older pending upload against a blank club.
    const { data, error } = await admin.from("image_moderation_records")
      .select("id, user_id, updated_at, decision, status, temporary_storage_path, venue_media_context")
      .eq("upload_context", "venue_logo").eq("venue_media_context->>venueId", venue.id)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    const context = data?.venue_media_context;
    const path = data?.temporary_storage_path;
    let pending = null;
    if (data?.decision === "review" && data.status === "pending_review"
      && context?.venueId === venue.id && context.kind === "logo"
      && context.expectedPath === venue.logoStoragePath && context.expectedUpdatedAt === venue.logoUpdatedAt
      && path?.startsWith(`${data.user_id}/venue-logo/${venue.id}/`)) {
      const previewUrl = await signedPreviewUrl(admin, MODERATION_REVIEW_BUCKET, path);
      pending = { id: data.id, version: data.updated_at, previewUrl };
    }
    return NextResponse.json({ ok: true, pending, session: session || null, venue: {
      id: venue.id, logoImageUrl: venue.logoImageUrl, logoStoragePath: venue.logoStoragePath,
      page_review_status: venue.pageReviewStatus, page_review_notes: venue.pageReviewNotes,
      page_reviewed_at: venue.pageReviewedAt, page_review_sent_at: venue.pageReviewSentAt,
    } }, { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    return apiError(error, "Unable to load this club’s logo.");
  }
}

export async function POST(request: Request) {
  try {
    const { client, session, user } = await createRequestSupabaseContext(request);
    await requireAdmin(client, user.id);
    const form = await readBoundedFormData(request, {
      maxBytes: MAX_VENUE_MEDIA_UPLOAD_BODY_BYTES,
      invalidMessage: "Invalid club image upload request.",
      tooLargeMessage: "Club image upload request is too large.",
    });
    const venueId = String(form.get("venueId") || "").trim();
    const kind = imageKind(form.get("kind"));
    const file = form.get("file");
    if (!venueId || !kind || !(file instanceof Blob) || file.size === 0) {
      return NextResponse.json({ ok: false, error: "Club, image type, and image file are required." }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const venue = kind === "logo"
      ? await uploadVenueLogoImageByAdmin(admin, user.id, venueId, file)
      : await uploadVenueCoverImageByAdmin(admin, user.id, venueId, file);
    if (venue.mediaReviewPending) {
      return NextResponse.json({ ok: true, venue, pendingReview: true, message: VENUE_MEDIA_REVIEW_MESSAGE, session: session || null });
    }
    await resetManagedVenuePageReview(admin, user.id, venueId, `${kind} uploaded`);
    return NextResponse.json({ ok: true, venue, session: session || null });
  } catch (error) {
    return apiError(error, "Unable to upload club image.");
  }
}

export async function DELETE(request: Request) {
  try {
    const { client, session, user } = await createRequestSupabaseContext(request);
    await requireAdmin(client, user.id);
    const body = await readBoundedJsonObject(request, {
      maxBytes: MAX_VENUE_MEDIA_ACTION_BODY_BYTES,
      invalidMessage: "Invalid club media request.",
      tooLargeMessage: "Club media request is too large.",
    });
    const venueId = typeof body?.venueId === "string" ? body.venueId.trim() : "";
    const kind = imageKind(typeof body?.kind === "string" ? body.kind : null);
    if (!venueId || !kind) {
      return NextResponse.json({ ok: false, error: "Club and image type are required." }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const venue = kind === "logo"
      ? await deleteVenueLogoImageByAdmin(admin, venueId)
      : await deleteVenueCoverImageByAdmin(admin, venueId);
    await resetManagedVenuePageReview(admin, user.id, venueId, `${kind} removed`);
    return NextResponse.json({ ok: true, venue, session: session || null });
  } catch (error) {
    return apiError(error, "Unable to remove club image.");
  }
}
